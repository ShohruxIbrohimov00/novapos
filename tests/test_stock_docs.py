"""Kirim hujjati, ta'minotchiga qaytarish, inventarizatsiya, o'rtacha tannarx (5-bosqich)."""


def test_supply_doc_partial_payment_and_average_cost(store):
    a = store.product(name="Non", price_in=3000, price_out=4000, quantity=10)
    b = store.product(name="Sut", price_in=9000, price_out=12000, quantity=0)
    sup = store.supplier()
    d = store.ok(store.post("/api/stock/supplies", dict(
        supplier_id=sup["id"], doc_number="N-15", paid_amount=50000, payment_method="naqd",
        items=[dict(product_id=a["id"], quantity=10, price=3500),
               dict(product_id=b["id"], quantity=5, price=9200, price_out=13000)])))
    assert d["total_amount"] == 35000 + 46000 and d["paid_amount"] == 50000 and d["debt_amount"] == 31000
    pa = store.ok(store.get(f"/api/products/{a['id']}"))
    assert pa["quantity"] == 20 and pa["price_in"] == 3250        # o'rtacha: (10×3000 + 10×3500) / 20
    pb = store.ok(store.get(f"/api/products/{b['id']}"))
    assert pb["quantity"] == 5 and pb["price_in"] == 9200 and pb["price_out"] == 13000
    s = store.ok(store.get(f"/api/suppliers/{sup['id']}"))
    assert s["current_debt"] == 31000 and s["total_supplied"] == 81000 and s["total_paid"] == 50000
    hist = store.ok(store.get(f"/api/suppliers/{sup['id']}/history"))
    assert any(h["type"] == "supply" and h.get("doc_id") == d["id"] for h in hist)


def test_supply_debt_requires_supplier(store):
    a = store.product()
    r = store.post("/api/stock/supplies", dict(paid_amount=0, items=[dict(product_id=a["id"], quantity=1, price=3000)]))
    assert r.status_code == 400


def test_cashier_has_no_stock_access(store):
    """Kassir omborga kira olmaydi: kirim, inventarizatsiya, ta'minotchilar, AI skan — faqat do'kon egasi"""
    a = store.product(price_out=4000)
    k = store.cashier
    assert store.post("/api/stock/supplies", dict(items=[dict(product_id=a["id"], quantity=3, price=3000)]), h=k).status_code == 403
    assert store.get("/api/stock/supplies", h=k).status_code == 403
    assert store.get("/api/stock/inventories", h=k).status_code == 403
    assert store.get("/api/suppliers/", h=k).status_code == 403
    assert store.get("/api/products/supply-history", h=k).status_code == 403
    assert store.post("/api/products/", dict(name="X", price_in=1, price_out=2, quantity=1), h=k).status_code == 403
    assert store.put(f"/api/products/{a['id']}", dict(name="Y"), h=k).status_code == 403
    assert store.qty(a["id"]) == 50


def test_supplier_return(store):
    a = store.product(price_in=3000, quantity=0)
    sup = store.supplier()
    store.ok(store.post("/api/stock/supplies", dict(supplier_id=sup["id"], paid_amount=0,
             items=[dict(product_id=a["id"], quantity=10, price=3000)])))
    assert store.ok(store.get(f"/api/suppliers/{sup['id']}"))["current_debt"] == 30000
    r = store.post("/api/stock/supplies", dict(kind="return", supplier_id=sup["id"],
                   items=[dict(product_id=a["id"], quantity=11)]))
    assert r.status_code == 400                     # omborda yetmaydi
    d = store.ok(store.post("/api/stock/supplies", dict(kind="return", supplier_id=sup["id"],
                 items=[dict(product_id=a["id"], quantity=4)])))
    assert d["total_amount"] == 12000 and d["debt_amount"] == 12000 and d["paid_amount"] == 0
    assert store.qty(a["id"]) == 6
    assert store.ok(store.get(f"/api/suppliers/{sup['id']}"))["current_debt"] == 18000
    # Qaytarish ombor zarari emas
    assert store.ok(store.get("/api/reports/dashboard"))["stock_loss"] == 0


def test_inventory_flow(store):
    a = store.product(name="Non", price_in=3000, quantity=20)
    b = store.product(name="Shakar", unit_type="kg", price_in=10000, price_out=13000, quantity=5)
    inv = store.ok(store.post("/api/stock/inventories", dict(notes="Oy oxiri")))
    i = inv["id"]
    store.ok(store.put(f"/api/stock/inventories/{i}/items", dict(product_id=a["id"], counted_qty=18)))
    # Sanagandan keyin sotuv bo'ldi — tasdiqlashda yo'qolmasligi kerak
    store.sell([dict(product_id=a["id"], quantity=1)])
    d = store.ok(store.put(f"/api/stock/inventories/{i}/items", dict(product_id=b["id"], counted_qty=5.5)))
    assert d["shortage_value"] == 6000 and d["surplus_value"] == 5000
    assert store.put(f"/api/stock/inventories/{i}/items", dict(product_id=a["id"], counted_qty=1.5)).status_code == 400
    assert store.post(f"/api/stock/inventories/{i}/apply", h=store.cashier).status_code == 403
    done = store.ok(store.post(f"/api/stock/inventories/{i}/apply"))
    assert done["status"] == "applied"
    assert store.qty(a["id"]) == 17                 # 20 − 1 sotuv − 2 kamomad
    assert store.qty(b["id"]) == 5.5
    assert store.put(f"/api/stock/inventories/{i}/items", dict(product_id=a["id"], counted_qty=1)).status_code == 400
    dash = store.ok(store.get("/api/reports/dashboard"))
    assert dash["stock_loss"] == 1000               # 6 000 kamomad − 5 000 ortiqcha
    assert dash["net_profit"] == dash["total_profit"] - dash["expenses"] - 1000


def test_inventory_cancel(store):
    a = store.product(quantity=5)
    inv = store.ok(store.post("/api/stock/inventories", {}))
    store.ok(store.put(f"/api/stock/inventories/{inv['id']}/items", dict(product_id=a["id"], counted_qty=0)))
    store.ok(store.post(f"/api/stock/inventories/{inv['id']}/cancel"))
    assert store.qty(a["id"]) == 5
    assert store.post(f"/api/stock/inventories/{inv['id']}/apply").status_code == 400


def test_other_store_isolation(client, store):
    from conftest import Store
    other = Store(client)
    a = store.product()
    assert other.post("/api/stock/supplies", dict(items=[dict(product_id=a["id"], quantity=1, price=1)])).status_code == 400
    inv = store.ok(store.post("/api/stock/inventories", {}))
    assert other.get(f"/api/stock/inventories/{inv['id']}").status_code == 404


def test_generate_internal_barcode(store):
    """Shtrix-kodi yo'q tovar: ichki EAN-13 (29 + do'kon + tartib), do'konda takrorlanmaydi; skanerda topiladi"""
    a = store.product(name="Ko'kat", price_out=2000)
    b = store.product(name="Non", price_out=4000)
    ca = store.ok(store.post(f"/api/products/{a['id']}/barcode"))["barcode"]
    cb = store.ok(store.post(f"/api/products/{b['id']}/barcode"))["barcode"]
    assert len(ca) == 13 and ca.startswith("29") and ca != cb
    digits = [int(x) for x in ca]
    assert (sum(d * (3 if i % 2 else 1) for i, d in enumerate(digits[:12])) + digits[12]) % 10 == 0
    assert store.post(f"/api/products/{a['id']}/barcode").status_code == 400          # allaqachon bor
    assert store.ok(store.get(f"/api/products/scan/{ca}"))["id"] == a["id"]
    assert store.post(f"/api/products/{a['id']}/barcode", h=store.cashier).status_code == 403


def test_generate_plu(store):
    """Kg tovarga PLU: eng kichik bo'sh raqam, takrorlanmaydi; bor bo'lsa — 400; sotuvchiga — 403"""
    store.product(name="Olma", unit_type="kg", short_code="1")
    a = store.product(name="Go'sht", unit_type="kg", price_out=120000)
    b = store.product(name="Kartoshka", unit_type="kg", price_out=6000)
    assert store.post(f"/api/products/{a['id']}/plu", h=store.cashier).status_code == 403
    pa = store.ok(store.post(f"/api/products/{a['id']}/plu"))["short_code"]
    pb = store.ok(store.post(f"/api/products/{b['id']}/plu"))["short_code"]
    assert (pa, pb) == ("2", "3")
    assert store.post(f"/api/products/{a['id']}/plu").status_code == 400
