"""Tutun sinovi: to'ldirilgan do'konda barcha o'qish endpointlari admin ham, sotuvchi ham uchun 5xx bermaydi.
(Ochiq smena, nasiya, qaytarish, bekor qilish, kirim, chiqim, yaxlitlash — hammasi bor holatda.)"""
from datetime import date


def test_all_read_endpoints_no_server_errors(store):
    p = store.product(price_in=3000, price_out=5000, quantity=50)
    w = store.product(name="Olma", price_in=8000, price_out=12000, quantity=20, unit_type="kg", short_code="77")
    c = store.customer("Smoke Mijoz")
    sup = store.supplier()
    k = store.cashier
    store.sell([dict(product_id=p["id"], quantity=2)], h=k)                                       # sotuvchi smenasi ochiq
    s = store.sell([dict(product_id=p["id"], quantity=3), dict(product_id=w["id"], quantity=1.25)],
                   method="nasiya", paid=5000, customer_id=c["id"], rounding=-500)
    store.ok(store.post(f"/api/sales/{s['id']}/return", dict(product_id=p["id"], quantity=1, reason="x")))
    x = store.sell([dict(product_id=p["id"], quantity=1)])
    store.ok(store.post(f"/api/sales/{x['id']}/cancel"))
    store.ok(store.post("/api/customers/payment", dict(customer_id=c["id"], amount=1000, payment_method="naqd")))
    store.ok(store.post("/api/stock/supplies", dict(supplier_id=sup["id"], paid_amount=0, items=[dict(product_id=p["id"], quantity=5, price=3000)])))
    store.ok(store.post("/api/reports/expenses", dict(category="Ijara", amount=1000)))
    sh = store.ok(store.get("/api/shifts/current"))
    t = date.today().isoformat()
    rng = dict(start_date=t, end_date=t)

    admin_urls = [
        "/api/auth/me", "/api/stores/me", "/api/products/", f"/api/products/{p['id']}", "/api/products/categories",
        "/api/products/supply-history", "/api/products/low-stock/list", f"/api/products/scan/{p['barcode'] or '77'}",
        "/api/sales/history", "/api/sales/summary", "/api/sales/returns", f"/api/sales/{s['id']}", f"/api/sales/{s['id']}/returns",
        "/api/customers/", "/api/customers/debtors", f"/api/customers/{c['id']}", f"/api/customers/{c['id']}/history",
        f"/api/customers/{c['id']}/ledger", "/api/customers/next-page",
        "/api/reports/dashboard", "/api/reports/top-products", "/api/reports/debtors", "/api/reports/expenses-list",
        "/api/suppliers/", f"/api/suppliers/{sup['id']}", f"/api/suppliers/{sup['id']}/history",
        "/api/stock/supplies", "/api/stock/inventories", "/api/shifts/", "/api/shifts/current", f"/api/shifts/{sh['id']}",
        "/api/employees/", "/api/audit/", "/api/audit/actions", "/api/subscriptions/tarifs", "/api/subscriptions/status",
    ]
    errors = []
    for u in admin_urls:
        for who, h in (("admin", store.h), ("sotuvchi", k)):
            r = store.get(u, h=h, **(rng if "?" not in u else {}))
            if r.status_code >= 500:
                errors.append(f"{who} {u} → {r.status_code} {r.text[:120]}")
    assert not errors, "\n".join(errors)
