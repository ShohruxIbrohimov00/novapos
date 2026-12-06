"""Sotuv: to'lov, narx, chegirma, qoldiq tekshiruvlari (1- va 4-bosqich)."""


def test_cash_sale_and_change(store):
    p = store.product(quantity=10)
    s = store.sell([dict(product_id=p["id"], quantity=2)], paid=10000)
    assert s["total_amount"] == 8000 and s["change_amount"] == 2000
    assert store.qty(p["id"]) == 8


def test_cash_underpaid_rejected(store):
    p = store.product()
    r = store.post("/api/sales/checkout", dict(store_id=0, items=[dict(product_id=p["id"], quantity=1)],
                                               payment_method="naqd", paid_amount=100))
    assert r.status_code == 400 and "yetarli emas" in r.json()["detail"]


def test_card_paid_equals_total(store):
    p = store.product()
    s = store.sell([dict(product_id=p["id"], quantity=1)], method="plastik", paid=0)
    assert s["paid_amount"] == 4000 and s["card_amount"] == 4000


def test_duplicate_lines_cannot_oversell(store):
    p = store.product(quantity=8)
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=10**6,
                   items=[dict(product_id=p["id"], quantity=6), dict(product_id=p["id"], quantity=6)]))
    assert r.status_code == 400
    assert store.qty(p["id"]) == 8


def test_tiny_and_fractional_quantities(store):
    kg = store.product(name="Shakar", unit_type="kg", price_in=10000, price_out=13000, quantity=5)
    pc = store.product()
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=10**6,
                   items=[dict(product_id=kg["id"], quantity=0.0001)]))
    assert r.status_code == 400                     # avval 500 edi
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=10**6,
                   items=[dict(product_id=pc["id"], quantity=1.5)]))
    assert r.status_code == 400                     # dona — butun son
    s = store.sell([dict(product_id=kg["id"], quantity=0.75)])
    assert s["total_amount"] == 9750


def test_cashier_cannot_change_price_or_sell_below_cost(store):
    p = store.product(price_in=3000, price_out=4000)
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=10**6,
                   items=[dict(product_id=p["id"], quantity=1, price_out=3500)]), h=store.cashier)
    assert r.status_code == 400 and "narxi o'zgargan" in r.json()["detail"]
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=10**6,
                   items=[dict(product_id=p["id"], quantity=1, discount_percent=90)]), h=store.cashier)
    assert r.status_code == 400 and "tannarx" in r.json()["detail"]
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=10**6,
                   items=[dict(product_id=p["id"], quantity=1, discount_amount=1500)]), h=store.cashier)
    assert r.status_code == 400                     # so'mdagi chegirma ham tekshiriladi
    s = store.sell([dict(product_id=p["id"], quantity=1, discount_amount=500)], h=store.cashier)
    assert s["total_amount"] == 3500                # tannarxdan yuqori chegirma — mumkin


def test_amount_discount_admin(store):
    p = store.product(price_out=4000)
    s = store.sell([dict(product_id=p["id"], quantity=3, discount_amount=1000)])
    assert s["total_amount"] == 11000
    assert s["items"][0]["discount_amount"] == 1000


def test_mixed_payment(store):
    p = store.product(price_out=4000, quantity=20)
    s = store.sell([dict(product_id=p["id"], quantity=8)], method="aralash", paid=20000, card_amount=15000)
    assert (s["total_amount"], s["card_amount"], s["change_amount"]) == (32000, 15000, 3000)
    r = store.post("/api/sales/checkout", dict(store_id=0, items=[dict(product_id=p["id"], quantity=1)],
                   payment_method="aralash", paid_amount=0, card_amount=4000))
    assert r.status_code == 400                     # hammasi kartadan — "plastik" bo'lishi kerak
    r = store.post("/api/sales/checkout", dict(store_id=0, items=[dict(product_id=p["id"], quantity=1)],
                   payment_method="aralash", paid_amount=500, card_amount=3000))
    assert r.status_code == 400                     # naqd yetmaydi


def test_offline_sale_is_idempotent(store):
    p = store.product(quantity=5)
    body = dict(store_id=0, items=[dict(product_id=p["id"], quantity=1)], payment_method="naqd",
                paid_amount=4000, client_uid="dev1-abc", is_offline=True)
    a = store.ok(store.post("/api/sales/checkout", body))
    b = store.ok(store.post("/api/sales/checkout", body))
    assert a["id"] == b["id"]
    assert store.qty(p["id"]) == 4


def test_rounding_down_and_up(store):
    """85 500 → 85 000 (mayda pul yo'q) yoki 86 000. Kassa va bekor qilishda aynan to'langan summa."""
    a = store.product(price_in=40000, price_out=50000, quantity=10)
    b = store.product(name="Sut", price_in=30000, price_out=35500, quantity=10)
    items = [dict(product_id=a["id"], quantity=1), dict(product_id=b["id"], quantity=1)]
    s = store.sell(items, paid=85000, rounding=-500)
    assert s["total_amount"] == 85000 and s["rounding_amount"] == -500 and s["change_amount"] == 0
    assert sum(i["final_amount"] for i in s["items"]) == 85000          # qatorlarga taqsimlangan
    up = store.sell(items, paid=86000, rounding=500)
    assert up["total_amount"] == 86000 and up["change_amount"] == 0
    sh = store.ok(store.get("/api/shifts/current"))
    assert sh["expected_cash"] == 85000 + 86000                         # kassada aynan olingan pul
    # Bekor qilish — mijozga to'lagani qaytadi (85 500 emas)
    c = store.ok(store.post(f"/api/sales/{s['id']}/cancel"))
    assert c["cash_refund"] == 85000
    assert store.ok(store.get("/api/shifts/current"))["expected_cash"] == 86000


def test_rounding_limits(store):
    p = store.product(price_in=500, price_out=1500, quantity=10)
    store.c.patch("/api/stores/me", json=dict(max_cashier_discount=0), headers=store.h)
    # Kassir chegirma bera olmasa ham — 1 000 so'mgacha yaxlitlash mumkin (chegirma emas)
    s = store.sell([dict(product_id=p["id"], quantity=1)], paid=1000, rounding=-500, h=store.cashier)
    assert s["total_amount"] == 1000
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=0, rounding=-1000,
                   items=[dict(product_id=p["id"], quantity=1)]))
    assert r.status_code == 422
