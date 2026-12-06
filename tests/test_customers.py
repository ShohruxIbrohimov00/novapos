"""Nasiya daftari: mijoz bet raqami bilan topiladi."""


def test_page_numbers_auto_and_manual(store):
    a = store.customer("Ali Valiyev")
    b = store.customer("Vali Aliyev")
    assert (a["page_number"], b["page_number"]) == (1, 2)
    c = store.ok(store.post("/api/customers/", dict(full_name="Sardor", page_number=42)))
    assert c["page_number"] == 42
    assert store.ok(store.get("/api/customers/next-page"))["page_number"] == 43
    r = store.post("/api/customers/", dict(full_name="Boshqa", page_number=42))
    assert r.status_code == 400 and "42-bet band" in r.json()["detail"]
    r = store.c.patch(f"/api/customers/{a['id']}", json=dict(page_number=42), headers=store.h)
    assert r.status_code == 400
    r = store.c.patch(f"/api/customers/{a['id']}", json=dict(page_number=7), headers=store.h)
    assert r.status_code == 200 and r.json()["page_number"] == 7


def test_search_by_page_number_first(store):
    store.ok(store.post("/api/customers/", dict(full_name="Sardor", page_number=42)))
    store.ok(store.post("/api/customers/", dict(full_name="Karim", page_number=5, phone="+998900420000")))
    res = store.ok(store.get("/api/customers/", search="42"))
    assert res[0]["full_name"] == "Sardor"          # aynan 42-bet birinchi
    assert any(c["full_name"] == "Karim" for c in res)  # telefonida 42 bor


def test_deleted_customer_frees_page(store):
    c = store.ok(store.post("/api/customers/", dict(full_name="Eski", page_number=9)))
    store.ok(store.c.delete(f"/api/customers/{c['id']}", headers=store.h))
    n = store.ok(store.post("/api/customers/", dict(full_name="Yangi", page_number=9)))
    assert n["page_number"] == 9


def test_sale_shows_customer_page(store):
    p = store.product()
    c = store.ok(store.post("/api/customers/", dict(full_name="Sardor", page_number=42)))
    s = store.sell([dict(product_id=p["id"], quantity=1)], method="nasiya", paid=0, customer_id=c["id"])
    assert s["customer_page"] == 42


def test_debt_ledger(client, store):
    """Qarz daftari: davr boshi/oxiri, olingan/to'langan/qaytarilgan, har yozuvdan keyingi qoldiq"""
    from datetime import date, timedelta
    from conftest import Store
    p = store.product(price_out=10000, quantity=20)
    c = store.customer("Daftar Mijoz")
    s = store.sell([dict(product_id=p["id"], quantity=3)], method="nasiya", paid=10000, customer_id=c["id"])   # qarz 20 000
    store.ok(store.post("/api/customers/payment", dict(customer_id=c["id"], amount=5000, payment_method="naqd")))
    store.ok(store.post(f"/api/sales/{s['id']}/return", dict(product_id=p["id"], quantity=1, reason="test")))   # qarzdan −10 000
    today = date.today().isoformat()
    L = store.ok(store.get(f"/api/customers/{c['id']}/ledger", start_date=today, end_date=today))
    assert (L["opening"], L["taken"], L["paid"], L["returned"], L["closing"]) == (0, 20000, 5000, 10000, 5000)
    assert [r["type"] for r in L["rows"]] == ["debt", "payment", "return"]
    assert [r["balance"] for r in L["rows"]] == [20000, 15000, 5000]
    assert L["closing"] == store.ok(store.get(f"/api/customers/{c['id']}"))["current_debt"]
    # Keyingi oy — yozuv yo'q, qarz o'sha
    nxt = (date.today() + timedelta(days=40)).isoformat()
    F = store.ok(store.get(f"/api/customers/{c['id']}/ledger", start_date=nxt, end_date=nxt))
    assert F["rows"] == [] and F["opening"] == F["closing"] == 5000
    # Boshqa do'kon ko'rmaydi
    assert Store(client).get(f"/api/customers/{c['id']}/ledger").status_code == 404
