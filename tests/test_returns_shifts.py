"""Qaytarish va bekor qilish hujjatlari, kassa smenasi (2-bosqich)."""


def test_return_keeps_sale_total_and_reduces_net(store):
    p = store.product(quantity=10)
    s = store.sell([dict(product_id=p["id"], quantity=3)], paid=12000)
    r = store.ok(store.post(f"/api/sales/{s['id']}/return", dict(product_id=p["id"], quantity=1)))
    assert r["refund_amount"] == 4000 and r["cash_refund"] == 4000
    sale = store.ok(store.get(f"/api/sales/{s['id']}"))
    assert sale["total_amount"] == 12000 and sale["net_amount"] == 8000   # chek summasi o'zgarmaydi
    summ = store.ok(store.get("/api/sales/summary"))
    assert summ["gross"] == 12000 and summ["total"] == 8000 and summ["returns_amount"] == 4000
    assert store.qty(p["id"]) == 8


def test_return_across_duplicate_lines(store):
    p = store.product(quantity=10)
    s = store.sell([dict(product_id=p["id"], quantity=2), dict(product_id=p["id"], quantity=3, discount_percent=10)])
    r = store.ok(store.post(f"/api/sales/{s['id']}/return", dict(product_id=p["id"], quantity=4)))
    assert r["refund_amount"] == 8000 + 2 * 3600
    r = store.post(f"/api/sales/{s['id']}/return", dict(product_id=p["id"], quantity=2))
    assert r.status_code == 400                     # faqat 1 ta qolgan


def test_nasiya_return_splits_debt_and_cash(store):
    p = store.product(quantity=10)
    c = store.customer()
    s = store.sell([dict(product_id=p["id"], quantity=2)], method="nasiya", paid=6000, customer_id=c["id"])
    assert store.ok(store.get(f"/api/customers/{c['id']}"))["current_debt"] == 2000
    r = store.ok(store.post(f"/api/sales/{s['id']}/return", dict(product_id=p["id"], quantity=2)))
    assert r["cash_refund"] == 6000                 # oldindan to'langani — naqd qaytadi
    assert store.ok(store.get(f"/api/customers/{c['id']}"))["current_debt"] == 0


def test_cancel_after_debt_paid_refunds_cash(store):
    p = store.product(quantity=10)
    c = store.customer()
    s = store.sell([dict(product_id=p["id"], quantity=1)], method="nasiya", paid=0, customer_id=c["id"])
    store.ok(store.post("/api/customers/payment", dict(customer_id=c["id"], amount=4000)))
    r = store.ok(store.post(f"/api/sales/{s['id']}/cancel"))
    assert r["cash_refund"] == 4000
    assert store.ok(store.get(f"/api/customers/{c['id']}"))["current_debt"] == 0
    assert store.qty(p["id"]) == 10
    rets = store.ok(store.get("/api/sales/returns"))
    assert any(x["is_cancel"] and x["sale_id"] == s["id"] for x in rets)


def test_cashier_cannot_cancel(store):
    p = store.product()
    s = store.sell([dict(product_id=p["id"], quantity=1)])
    assert store.post(f"/api/sales/{s['id']}/cancel", h=store.cashier).status_code == 403


def test_shift_expected_cash(store):
    p = store.product(price_out=4000, quantity=50)
    c = store.customer()
    sh = store.ok(store.post("/api/shifts/open", dict(opening_cash=100000)))
    assert store.post("/api/shifts/open", dict(opening_cash=1)).status_code == 400
    s1 = store.sell([dict(product_id=p["id"], quantity=5)], paid=20000)                       # +20 000 naqd
    store.sell([dict(product_id=p["id"], quantity=2)], method="plastik", paid=0)               # karta
    s3 = store.sell([dict(product_id=p["id"], quantity=3)], method="nasiya", paid=5000, customer_id=c["id"])  # +5 000
    store.sell([dict(product_id=p["id"], quantity=2)], method="aralash", paid=3000, card_amount=5000)       # +3 000 naqd
    store.ok(store.post("/api/customers/payment", dict(customer_id=c["id"], amount=2000)))                   # +2 000
    store.ok(store.post(f"/api/sales/{s1['id']}/return", dict(product_id=p["id"], quantity=1)))               # −4 000
    store.ok(store.post(f"/api/sales/{s3['id']}/cancel"))                                                       # −7 000
    store.ok(store.post(f"/api/shifts/{sh['id']}/movement", dict(kind="in", amount=10000)))
    assert store.post(f"/api/shifts/{sh['id']}/movement", dict(kind="out", amount=10**7)).status_code == 400
    store.ok(store.post(f"/api/shifts/{sh['id']}/movement", dict(kind="out", amount=50000)))
    x = store.ok(store.get("/api/shifts/current"))
    # 100 000 + 20 000 + 5 000 + 3 000 + 2 000 − 4 000 − 7 000 + 10 000 − 50 000
    assert x["expected_cash"] == 79000
    assert x["by_method"]["plastik"] == 8000 + 5000
    z = store.ok(store.post(f"/api/shifts/{sh['id']}/close", dict(counted_cash=78000)))
    assert z["difference"] == -1000 and not z["is_open"]
    assert store.post(f"/api/shifts/{sh['id']}/close", dict(counted_cash=0)).status_code == 400


def test_sale_auto_opens_shift(store):
    p = store.product()
    assert store.ok(store.get("/api/shifts/current")) is None
    s = store.sell([dict(product_id=p["id"], quantity=1)])
    cur = store.ok(store.get("/api/shifts/current"))
    assert cur["is_auto"] and s["shift_id"] == cur["id"]


def test_shift_list_and_detail_with_open_shift(store):
    """Ochiq smena bilan ro'yxat va tafsilot (admin ham, sotuvchi ham) — xatosiz; sotuvchiga foyda ko'rinmaydi"""
    p = store.product(price_in=3000, price_out=5000, quantity=20)
    k = store.cashier
    store.sell([dict(product_id=p["id"], quantity=2)], h=k)                   # sotuvchining smenasi ochiladi
    rows = store.ok(store.get("/api/shifts/"))
    assert rows and rows[0]["is_open"] and rows[0]["net_sales"] == 10000
    sid = rows[0]["id"]
    assert store.ok(store.get(f"/api/shifts/{sid}"))["profit"] == 4000
    mine = store.ok(store.get(f"/api/shifts/{sid}", h=k))
    assert "profit" not in mine and mine["net_sales"] == 10000
    assert store.ok(store.get("/api/shifts/", h=k))[0]["id"] == sid
