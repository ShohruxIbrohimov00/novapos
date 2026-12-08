"""NovaPOS umumiy mahsulot bazasi (katalog)."""
import random

from app.catalog import is_global_barcode, normalize_name


def ean13(prefix: str = "478") -> str:
    """Tasodifiy, nazorat raqami to'g'ri EAN-13 (testlar bitta bazani bo'lishadi — kodlar takrorlanmasin)."""
    body = prefix + "".join(random.choice("0123456789") for _ in range(12 - len(prefix)))
    s = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(body))
    return body + str((10 - s % 10) % 10)


def add(api, barcode, name="Coca-Cola 1.5L", unit="dona", **kw):
    r = api.post("/api/products/", {"name": name, "barcode": barcode, "unit_type": unit,
                                    "price_in": 9000, "price_out": 12000, "quantity": 5, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def test_global_barcode_rules():
    good = ean13()
    assert is_global_barcode(good)
    bad = good[:-1] + str((int(good[-1]) + 1) % 10)
    assert not is_global_barcode(bad)                 # nazorat raqami xato
    assert not is_global_barcode(ean13("29"))         # do'kon ichki kodi
    assert not is_global_barcode(ean13("21"))         # tarozi yorlig'i
    assert not is_global_barcode("ABC123")
    assert not is_global_barcode("12345")
    assert is_global_barcode("96385074")              # EAN-8
    assert normalize_name("  Coca‑Cola,  1.5L. ") == normalize_name("coca‑cola 1.5l")


def test_lookup_from_other_store_without_prices(owner, other_owner):
    code = ean13()
    assert other_owner.get(f"/api/products/catalog/{code}").status_code == 404
    add(owner, code, "Pepsi 1L", unit="dona")
    r = other_owner.get(f"/api/products/catalog/{code}")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["name"] == "Pepsi 1L" and d["unit_type"] == "dona" and d["verified"] is False
    assert "price_in" not in d and "price_out" not in d and "quantity" not in d and "store_id" not in d


def test_two_stores_agree_verifies(client, owner, other_owner, superadmin):
    from tests.conftest import register
    code = ean13()
    add(owner, code, "Fanta 0.5L")
    add(other_owner, code, "fanta  0.5l")
    third = register(client)
    assert third.get(f"/api/products/catalog/{code}").json()["verified"] is True


def test_majority_name_wins(client, owner, other_owner):
    from tests.conftest import register
    code = ean13()
    add(owner, code, "Xato nom")
    add(other_owner, code, "Sprite 1L")
    s3 = register(client)
    add(s3, code, "Sprite 1L")
    d = register(client).get(f"/api/products/catalog/{code}").json()
    assert d["name"] == "Sprite 1L" and d["verified"] is True


def test_internal_codes_not_shared(owner, other_owner):
    p = add(owner, None, "Non")
    r = owner.post(f"/api/products/{p['id']}/barcode")
    code = r.json()["barcode"]
    assert code.startswith("29")
    assert other_owner.get(f"/api/products/catalog/{code}").status_code == 404


def test_barcode_change_withdraws_old(owner, other_owner):
    code1, code2 = ean13(), ean13()
    p = add(owner, code1, "Choy Ahmad 100g")
    r = owner.put(f"/api/products/{p['id']}", {"barcode": code2})
    assert r.status_code == 200, r.text
    assert other_owner.get(f"/api/products/catalog/{code1}").status_code == 404
    assert other_owner.get(f"/api/products/catalog/{code2}").json()["name"] == "Choy Ahmad 100g"


def test_rename_updates_contribution(owner, other_owner):
    code = ean13()
    p = add(owner, code, "Shakar")
    owner.put(f"/api/products/{p['id']}", {"name": "Shakar 1kg", "unit_type": "kg"})
    d = other_owner.get(f"/api/products/catalog/{code}").json()
    assert d["name"] == "Shakar 1kg" and d["unit_type"] == "kg"


def test_category_name_shared(owner, other_owner):
    code = ean13()
    cat = owner.post("/api/products/categories", {"name": "Ichimliklar"}).json()
    add(owner, code, "Nestle suv 0.5L", category_id=cat["id"])
    assert other_owner.get(f"/api/products/catalog/{code}").json()["category_name"] == "Ichimliklar"


def test_superadmin_edit_hide_and_lock(superadmin, owner, other_owner):
    code = ean13()
    add(owner, code, "Bonaqua 1L")
    lst = superadmin.get(f"/api/superadmin/catalog?q={code}").json()
    assert lst["total"] == 1
    item_id = lst["items"][0]["id"]

    r = superadmin.patch(f"/api/superadmin/catalog/{item_id}", {"name": "BonAqua 1 L", "status": "verified"})
    assert r.status_code == 200, r.text
    assert r.json()["locked"] is True
    # Do'kon boshqacha yozsa ham, superadmin nomi qoladi
    add(other_owner, code, "boshqa nom")
    assert owner.get(f"/api/products/catalog/{code}").json()["name"] == "BonAqua 1 L"

    det = superadmin.get(f"/api/superadmin/catalog/{item_id}").json()
    assert len(det["contributions"]) == 2

    superadmin.patch(f"/api/superadmin/catalog/{item_id}", {"status": "hidden"})
    assert other_owner.get(f"/api/products/catalog/{code}").status_code == 404

    r = superadmin.post(f"/api/superadmin/catalog/{item_id}/unlock")
    assert r.status_code == 200 and r.json()["locked"] is False


def test_catalog_admin_requires_superadmin(owner):
    assert owner.get("/api/superadmin/catalog").status_code == 403
    assert owner.post("/api/superadmin/catalog/rebuild").status_code == 403


def test_rebuild(superadmin, owner, db):
    from app import models
    code = ean13()
    p = add(owner, code, "Qatiq 0.5L")
    db.query(models.CatalogContribution).filter(models.CatalogContribution.barcode == code).delete()
    db.query(models.CatalogProduct).filter(models.CatalogProduct.barcode == code).delete()
    db.commit()
    assert owner.get(f"/api/products/catalog/{code}").status_code == 404
    r = superadmin.post("/api/superadmin/catalog/rebuild")
    assert r.status_code == 200 and r.json()["contributed"] >= 1
    assert owner.get(f"/api/products/catalog/{code}").json()["name"] == p["name"]


def test_store_delete_removes_contributions(client, superadmin):
    from tests.conftest import register
    a, b = register(client), register(client)
    code = ean13()
    add(a, code, "Olma sharbati 1L")
    superadmin.delete(f"/api/superadmin/stores/{a.store_id}")
    assert b.get(f"/api/products/catalog/{code}").status_code == 404
