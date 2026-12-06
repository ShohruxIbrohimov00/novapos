"""Nazorat: kassir chegirmasi chegarasi va "kim, qachon, nima qildi" jurnali (4-qism)."""


def _audit(store, **params):
    return store.ok(store.get("/api/audit/", **params))


def test_cashier_discount_limit(store):
    p = store.product(price_in=1000, price_out=10000, quantity=50)
    r = store.c.patch("/api/stores/me", json=dict(max_cashier_discount=10), headers=store.h)
    assert r.status_code == 200 and r.json()["max_cashier_discount"] == 10
    k = store.cashier
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=10**6,
                   items=[dict(product_id=p["id"], quantity=1, discount_percent=15)]), h=k)
    assert r.status_code == 400 and "ko'pi bilan 10%" in r.json()["detail"]
    # So'mdagi chegirma (chek chegirmasi ulushi) ham tekshiriladi
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=10**6,
                   items=[dict(product_id=p["id"], quantity=1, discount_amount=2000)]), h=k)
    assert r.status_code == 400
    assert store.sell([dict(product_id=p["id"], quantity=1, discount_percent=10)], h=k)["total_amount"] == 9000
    assert store.sell([dict(product_id=p["id"], quantity=1, discount_percent=50)])["total_amount"] == 5000   # admin — cheklanmagan
    # Chegarani olib tashlash
    store.c.patch("/api/stores/me", json=dict(max_cashier_discount=None), headers=store.h)
    assert store.sell([dict(product_id=p["id"], quantity=1, discount_percent=40)], h=k)["total_amount"] == 6000
    # Kassir sozlamani o'zgartira olmaydi
    assert store.c.patch("/api/stores/me", json=dict(max_cashier_discount=90), headers=k).status_code == 403


def test_audit_records_key_actions(store):
    p = store.product(name="Non", price_out=4000, quantity=10)
    store.c.put(f"/api/products/{p['id']}", json=dict(price_out=4500), headers=store.h)
    store.post(f"/api/products/{p['id']}/adjust-stock?new_quantity=8&reason=shikastlangan", {})
    s = store.sell([dict(product_id=p["id"], quantity=1, discount_percent=10)])
    store.ok(store.post(f"/api/sales/{s['id']}/cancel"))
    sh = store.ok(store.get("/api/shifts/current"))          # sotuvda avtomatik ochilgan
    sh = store.ok(store.post(f"/api/shifts/{sh['id']}/movement", dict(kind="in", amount=10000)))
    store.ok(store.post(f"/api/shifts/{sh['id']}/close", dict(counted_cash=sh["expected_cash"] - 1000)))
    store.c.patch("/api/stores/me", json=dict(max_cashier_discount=5), headers=store.h)

    rows = _audit(store)
    acts = {r["action"] for r in rows}
    assert {"product.create", "product.price", "stock.adjust", "sale.discount", "sale.cancel", "shift.close", "store.settings"} <= acts
    price = next(r for r in rows if r["action"] == "product.price")
    assert "4 000 → 4 500" in price["summary"] and price["details"]["sotuv narxi"] == [4000, 4500]
    assert price["employee_name"] == "Do'kon Egasi"
    close = next(r for r in rows if r["action"] == "shift.close")
    assert "kamomad 1 000" in close["summary"]
    # Filtr: "sale" — sale.* hammasi
    assert {r["action"] for r in _audit(store, action="sale")} == {"sale.discount", "sale.cancel"}
    assert all("Non" in r["summary"] for r in _audit(store, q="Non"))


def test_audit_admin_only_and_isolated(client, store):
    from conftest import Store
    store.product()
    assert store.get("/api/audit/", h=store.cashier).status_code == 403
    other = Store(client)
    assert all(r["action"] != "product.create" for r in other.ok(other.get("/api/audit/")))


def test_audit_employee_and_lockout(store):
    k = store.cashier                                    # xodim yaratildi
    emp = [e for e in store.ok(store.get("/api/employees/")) if e["username"].endswith("k")][0]
    store.ok(store.post(f"/api/employees/{emp['id']}/reset-pin", dict(new_pin="5926")))
    for _ in range(5):
        store.c.post("/api/auth/login", json=dict(username=emp["username"], password="Notogri123"))
    acts = [r["action"] for r in _audit(store, action="employee")] + [r["action"] for r in _audit(store, action="auth")]
    assert "employee.create" in acts and "employee.reset" in acts and "auth.locked" in acts


def test_cashier_sees_no_costs(store):
    """Kassir tannarx va foydani ko'rmaydi — tovarlar, chek, smena hisobotida ham"""
    p = store.product(price_in=3000, price_out=5000)
    k = store.cashier
    s = store.sell([dict(product_id=p["id"], quantity=2)], h=k)
    assert "cost_price" not in s["items"][0] and "item_profit" not in s["items"][0]
    prods = store.ok(store.get("/api/products/", h=k))
    assert prods and all("price_in" not in x for x in prods) and prods[0]["price_out"] == 5000
    assert "price_in" not in store.ok(store.get(f"/api/products/{p['id']}", h=k))
    hist = store.ok(store.get("/api/sales/history", h=k))
    assert all("cost_price" not in i for x in hist for i in x["items"])
    assert "profit" not in store.ok(store.get("/api/shifts/current", h=k))
    # Admin — hammasini ko'radi
    assert store.ok(store.get(f"/api/products/{p['id']}"))["price_in"] == 3000
    assert store.ok(store.get(f"/api/sales/{s['id']}"))["items"][0]["cost_price"] == 3000


def test_cashier_cannot_cancel_but_can_return(store):
    """Chekni bekor qilish — faqat do'kon egasi; kassir tovarni qaytara oladi"""
    p = store.product(price_out=5000, quantity=10)
    k = store.cashier
    s = store.sell([dict(product_id=p["id"], quantity=2)], h=k)
    assert store.post(f"/api/sales/{s['id']}/cancel", h=k).status_code == 403
    r = store.post(f"/api/sales/{s['id']}/return", dict(product_id=p["id"], quantity=1, reason="Sifatsiz"), h=k)
    assert r.status_code == 200, r.text
    assert store.qty(p["id"]) == 9
