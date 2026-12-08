"""Xavfsizlik: parol/PIN talablari, hisobni bloklash, sessiyalarni bekor qilish."""
import itertools

from conftest import Store

_n = itertools.count(1)


def _reg(client, password="Parol12345", pin="2580"):
    u = f"sec{next(_n)}"
    return u, client.post("/api/auth/register-store", json=dict(store_name="X do'kon", full_name="Egasi Test",
                                                                username=u, password=password, pin_code=pin))


def test_weak_password_and_pin_rejected(client):
    for pw in ("1234", "parol123", "abcdefgh", "12345678"):
        assert _reg(client, password=pw)[1].status_code == 400, pw
    for pin in ("1111", "1234", "4321", "12a4", "123"):
        assert _reg(client, pin=pin)[1].status_code == 400, pin
    assert _reg(client)[1].status_code == 200


def test_lockout_after_wrong_passwords(client):
    u, r = _reg(client)
    for _ in range(5):
        assert client.post("/api/auth/login", json=dict(username=u, password="Notogri123")).status_code == 401
    r = client.post("/api/auth/login", json=dict(username=u, password="Parol12345"))
    assert r.status_code == 429 and "daqiqa" in r.json()["detail"]      # to'g'ri parol bilan ham — kutish kerak


def test_pin_bruteforce_locks(client):
    """Eslab qolingan qurilmada ham 5 xato PIN — qurilma unutiladi va hisob vaqtincha bloklanadi."""
    u, _ = _reg(client)
    dev = client.post("/api/auth/login", json=dict(username=u, password="Parol12345", remember_device=True)).json()["device"]
    body = lambda pin: dict(device_id=dev["id"], device_secret=dev["secret"], pin_code=pin)  # noqa: E731
    for pin in ("0001", "0002", "0003", "0004", "0005"):
        client.post("/api/auth/device-login", json=body(pin))
    assert client.post("/api/auth/device-login", json=body("2580")).status_code == 401      # qurilma unutildi
    assert client.post("/api/auth/login", json=dict(username=u, password="Parol12345")).status_code == 429


def test_success_resets_counter(client):
    u, _ = _reg(client)
    for _ in range(4):
        client.post("/api/auth/login", json=dict(username=u, password="Notogri123"))
    assert client.post("/api/auth/login", json=dict(username=u, password="Parol12345")).status_code == 200
    for _ in range(4):
        client.post("/api/auth/login", json=dict(username=u, password="Notogri123"))
    assert client.post("/api/auth/login", json=dict(username=u, password="Parol12345")).status_code == 200


def test_password_change_revokes_old_tokens(store):
    old = store.h
    other_device = {"Authorization": "Bearer " + store.c.post("/api/auth/login", json=dict(
        username=store.username, password="Parol12345")).json()["access_token"]}
    r = store.post("/api/auth/change-password", dict(old_password="Parol12345", new_password="Yangi2026parol"))
    assert r.status_code == 200 and r.json()["access_token"]
    assert store.get("/api/auth/me", h=old).status_code == 401
    assert store.get("/api/auth/me", h=other_device).status_code == 401
    new = {"Authorization": "Bearer " + r.json()["access_token"]}
    assert store.get("/api/auth/me", h=new).status_code == 200            # shu qurilma davom etadi
    r = store.post("/api/auth/change-password", dict(old_password="Yangi2026parol", new_password="123"), h=new)
    assert r.status_code == 400


def test_logout_all(store):
    phone = {"Authorization": "Bearer " + store.c.post("/api/auth/login", json=dict(
        username=store.username, password="Parol12345")).json()["access_token"]}
    r = store.post("/api/auth/logout-all")
    assert r.status_code == 200
    assert store.get("/api/auth/me", h=phone).status_code == 401
    assert store.get("/api/auth/me", h={"Authorization": "Bearer " + r.json()["access_token"]}).status_code == 200


def test_admin_reset_and_block_revoke_cashier(store):
    k = store.cashier
    assert store.get("/api/auth/me", h=k).status_code == 200
    emp = [e for e in store.ok(store.get("/api/employees/")) if e["username"].endswith("k")][0]
    assert store.post(f"/api/employees/{emp['id']}/reset-password", dict(new_password="1234")).status_code in (400, 422)
    store.ok(store.post(f"/api/employees/{emp['id']}/reset-password", dict(new_password="Kassa2026yangi")))
    assert store.get("/api/auth/me", h=k).status_code == 401
    k2 = {"Authorization": "Bearer " + store.c.post("/api/auth/login", json=dict(
        username=emp["username"], password="Kassa2026yangi")).json()["access_token"]}
    store.ok(store.c.patch(f"/api/employees/{emp['id']}/toggle", headers=store.h))     # bloklash
    assert store.get("/api/auth/me", h=k2).status_code == 401


def test_unknown_login_and_forged_token(client):
    assert client.post("/api/auth/login", json=dict(username="yoq_odam", password="Parol12345")).status_code == 401
    from jose import jwt
    forged = jwt.encode({"sub": "1", "role": "super_admin", "tv": 0}, "novapos-super-secret-change-in-production-2024", algorithm="HS256")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 401


def test_body_limit_and_headers(client):
    r = client.post("/api/auth/login", content=b"x", headers={"Content-Type": "application/json", "Content-Length": str(20 * 1024 * 1024)})
    assert r.status_code == 413
    h = client.get("/app/login").headers
    assert "frame-ancestors 'self'" in h.get("content-security-policy", "")
    assert h.get("x-content-type-options") == "nosniff"


def test_store_isolation(client, store):
    other = Store(client)
    p = store.product()
    c = store.customer()
    s = store.sell([dict(product_id=p["id"], quantity=1)])
    for url in (f"/api/products/{p['id']}", f"/api/customers/{c['id']}", f"/api/sales/{s['id']}"):
        assert other.get(url).status_code == 404, url
    assert other.post(f"/api/sales/{s['id']}/cancel").status_code == 404
    assert other.post("/api/customers/payment", dict(customer_id=c["id"], amount=1)).status_code == 404


def test_username_available(client, store):
    ok = lambda u: client.get("/api/auth/username-available", params={"u": u}).json()
    assert ok(store.username) == {"available": False, "reason": "taken"}
    assert ok(store.username.upper()) == {"available": False, "reason": "taken"}    # katta-kichik harf farqsiz
    assert ok("yangi_dokon_xyz") == {"available": True, "reason": None}
    assert ok("ab")["reason"] == "format" and ok("bo'sh joy")["reason"] == "format"


def test_staff_limits(store):
    """Do'konda 1 ta admin va ko'pi bilan 3 ta faol sotuvchi — qo'shish, faollashtirish va rol o'zgartirishda ham"""
    import itertools
    n = itertools.count(1)
    def add(role="sotuvchi"):
        return store.post("/api/employees/", dict(full_name="Sotuvchi", username=f"{store.username}s{next(n)}",
                                                   password="Parol12345", pin_code="5926", role=role))
    ids = [store.ok(add())["id"] for _ in range(3)]
    r = add()
    assert r.status_code == 400 and "3" in r.json()["detail"]
    assert add("admin").status_code == 400                       # egasi allaqachon admin
    r = store.c.patch(f"/api/employees/{ids[0]}", json=dict(role="admin"), headers=store.h)
    assert r.status_code == 400 and "1 ta admin" in r.json()["detail"]
    # Bloklangan sotuvchining o'rniga yangisi; eski sotuvchini qayta yoqib bo'lmaydi
    store.ok(store.c.patch(f"/api/employees/{ids[0]}/toggle", headers=store.h))
    store.ok(add())
    assert store.c.patch(f"/api/employees/{ids[0]}/toggle", headers=store.h).status_code == 400
