"""Xato javoblari — bitta format: {"detail": <o'zbekcha>, "code": ...}"""


def test_validation_error_format(client):
    r = client.post("/api/auth/login", json={"username": "x"})
    assert r.status_code == 422
    b = r.json()
    assert b["code"] == "validation" and b["detail"] == "Parol: majburiy"
    assert b["errors"] == [{"field": "Parol", "message": "majburiy"}]


def test_line_index_in_validation(store):
    r = store.post("/api/sales/checkout", dict(store_id=0, payment_method="naqd", paid_amount=0,
                   items=[dict(product_id=1, quantity=1), dict(product_id=1, quantity=-2)]))
    assert r.status_code == 422 and "Miqdor (2-qator)" in r.json()["detail"]


def test_http_error_format(client, store):
    r = client.get("/api/yoq-manzil")
    assert r.status_code == 404 and r.json() == {"detail": "Topilmadi", "code": "not_found"}
    assert r.headers.get("x-request-id")
    r = store.get("/api/audit/", h=store.cashier)
    assert r.status_code == 403 and r.json()["code"] == "forbidden" and "do'kon egasi" in r.json()["detail"]
    r = store.get("/api/products/999999")
    assert r.status_code == 404 and r.json()["code"] == "not_found"
