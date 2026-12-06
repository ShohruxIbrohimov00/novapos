"""Chiqimlar va ta'minotchiga naqd to'lovlar smena kassasidan ayiriladi (3-qism)."""


def _expected(store):
    return store.ok(store.get("/api/shifts/current"))["expected_cash"]


def test_expense_from_cash(store):
    sh = store.ok(store.post("/api/shifts/open", dict(opening_cash=100000)))
    r = store.post("/api/reports/expenses", dict(amount=30000, category="Ijara", from_cash=True))
    assert r.status_code == 201 and r.json()["from_cash"] is True
    assert _expected(store) == 70000
    # Karta orqali chiqim kassaga ta'sir qilmaydi
    store.ok(store.post("/api/reports/expenses", dict(amount=5000, category="Internet", payment_method="plastik")))
    assert _expected(store) == 70000
    # Kassada yetarli naqd yo'q
    r = store.post("/api/reports/expenses", dict(amount=500000, category="Ta'mir", from_cash=True))
    assert r.status_code == 400 and "naqd yo'q" in r.json()["detail"]
    # Karta + kassadan — mumkin emas
    assert store.post("/api/reports/expenses", dict(amount=1, category="X", payment_method="plastik", from_cash=True)).status_code == 400
    rep = store.ok(store.get("/api/shifts/current"))
    assert rep["expenses_cash"] == 30000 and rep["outflows"][0]["kind"] == "expense"
    # Yopilgan smenadagi chiqimni o'chirib bo'lmaydi
    exp_id = r = store.ok(store.get("/api/reports/expenses-list"))[-1]["id"]
    store.ok(store.post(f"/api/shifts/{sh['id']}/close", dict(counted_cash=70000)))
    lst = store.ok(store.get("/api/reports/expenses-list"))
    cash_exp = [e for e in lst if e["from_cash"]][0]
    assert store.c.delete(f"/api/reports/expenses/{cash_exp['id']}", headers=store.h).status_code == 400


def test_expense_from_cash_needs_open_shift(store):
    r = store.post("/api/reports/expenses", dict(amount=1000, category="Boshqa", from_cash=True))
    assert r.status_code == 400 and "smena" in r.json()["detail"].lower()


def test_supplier_payment_from_cash(store):
    a = store.product(quantity=0)
    sup = store.supplier()
    store.ok(store.post("/api/stock/supplies", dict(supplier_id=sup["id"], paid_amount=0,
             items=[dict(product_id=a["id"], quantity=10, price=3000)])))
    store.ok(store.post("/api/shifts/open", dict(opening_cash=50000)))
    r = store.post("/api/suppliers/payment", dict(supplier_id=sup["id"], amount=20000, from_cash=True))
    assert r.status_code == 200, r.text
    assert _expected(store) == 30000
    assert store.ok(store.get(f"/api/suppliers/{sup['id']}"))["current_debt"] == 10000
    rep = store.ok(store.get("/api/shifts/current"))
    assert rep["supplier_cash"] == 20000 and "Ta'minotchi" in rep["outflows"][0]["reason"]


def test_supply_doc_paid_from_cash(store):
    a = store.product(quantity=0)
    sup = store.supplier()
    store.ok(store.post("/api/shifts/open", dict(opening_cash=100000)))
    # Ta'minotchi bilan, qisman to'lov kassadan
    store.ok(store.post("/api/stock/supplies", dict(supplier_id=sup["id"], paid_amount=10000, from_cash=True,
             items=[dict(product_id=a["id"], quantity=10, price=3000)])))
    assert _expected(store) == 90000
    # Ta'minotchisiz (bozordan) — to'liq kassadan
    store.ok(store.post("/api/stock/supplies", dict(from_cash=True, items=[dict(product_id=a["id"], quantity=1, price=4000)])))
    k = store.ok(store.get("/api/shifts/current"))
    assert k["expected_cash"] == 86000
    # Kassada yetmasa — kirim ham saqlanmaydi
    r = store.post("/api/stock/supplies", dict(from_cash=True, items=[dict(product_id=a["id"], quantity=1, price=99000)]))
    assert r.status_code == 400
    assert store.qty(a["id"]) == 11


def test_supplier_return_cash_into_drawer(store):
    a = store.product(quantity=0)
    sup = store.supplier()
    store.ok(store.post("/api/stock/supplies", dict(supplier_id=sup["id"], items=[dict(product_id=a["id"], quantity=10, price=3000)])))
    store.ok(store.post("/api/shifts/open", dict(opening_cash=0)))
    d = store.ok(store.post("/api/stock/supplies", dict(kind="return", supplier_id=sup["id"], from_cash=True,
                 items=[dict(product_id=a["id"], quantity=2)])))
    assert d["paid_amount"] == 6000                     # qarz yo'q edi — naqd qaytardi
    assert _expected(store) == 6000
