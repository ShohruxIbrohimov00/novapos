"""Faol qurilmalar: ro'yxat, parol bilan tanlab chiqarish, shu qurilmadan chiqish."""
import pytest

from app.sessions import describe_device
from tests.conftest import Api, login

IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
IPHONE_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
WINDOWS_EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"


def _login_ua(client, username, ua) -> Api:
    r = client.post("/api/auth/login", json={"username": username, "password": "pass1234"}, headers={"User-Agent": ua})
    assert r.status_code == 200, r.text
    d = r.json()
    return Api(client, d["access_token"], d["user_info"])


@pytest.mark.parametrize("ua,expected", [
    (IPHONE_SAFARI, "iPhone · Safari"),
    (IPHONE_APP, "iPhone · Ilova"),
    (ANDROID, "Android · Chrome"),
    (WINDOWS_EDGE, "Windows · Edge"),
    (None, "Noma'lum qurilma"),
    ("", "Noma'lum qurilma"),
])
def test_describe_device(ua, expected):
    assert describe_device(ua) == expected


def test_sessions_listed_with_current_first(client, owner):
    phone = _login_ua(client, owner.info["username"], IPHONE_APP)
    _login_ua(client, owner.info["username"], WINDOWS_EDGE)
    r = phone.get("/api/auth/sessions")
    assert r.status_code == 200, r.text
    rows = r.json()["sessions"]
    assert len(rows) == 3                      # ro'yxatdan o'tish + 2 ta kirish
    assert rows[0]["current"] is True and rows[0]["device"] == "iPhone · Ilova"
    assert sum(1 for x in rows if x["current"]) == 1
    assert {x["device"] for x in rows} >= {"iPhone · Ilova", "Windows · Edge"}


def test_revoke_selected_requires_password(client, owner):
    pc = _login_ua(client, owner.info["username"], WINDOWS_EDGE)
    sid = next(x["id"] for x in owner.get("/api/auth/sessions").json()["sessions"] if x["device"] == "Windows · Edge")
    r = owner.post("/api/auth/sessions/revoke", {"password": "xato-parol", "session_ids": [sid]})
    assert r.status_code == 400
    assert pc.get("/api/auth/me").status_code == 200      # hech narsa o'zgarmadi


def test_revoke_selected_only_that_device(client, owner):
    pc = _login_ua(client, owner.info["username"], WINDOWS_EDGE)
    phone = _login_ua(client, owner.info["username"], ANDROID)
    sid = next(x["id"] for x in owner.get("/api/auth/sessions").json()["sessions"] if x["device"] == "Windows · Edge")
    r = owner.post("/api/auth/sessions/revoke", {"password": "pass1234", "session_ids": [sid]})
    assert r.status_code == 200, r.text
    assert r.json()["revoked"] == 1
    assert pc.get("/api/auth/me").status_code == 401      # chiqarildi
    assert phone.get("/api/auth/me").status_code == 200   # boshqasi ishlayapti
    assert owner.get("/api/auth/me").status_code == 200   # shu qurilma ham
    devices = [x["device"] for x in owner.get("/api/auth/sessions").json()["sessions"]]
    assert "Windows · Edge" not in devices


def test_revoke_all_others_keeps_current(client, owner):
    a = _login_ua(client, owner.info["username"], WINDOWS_EDGE)
    b = _login_ua(client, owner.info["username"], ANDROID)
    r = owner.post("/api/auth/sessions/revoke", {"password": "pass1234"})
    assert r.status_code == 200, r.text
    assert r.json()["revoked"] == 2
    assert a.get("/api/auth/me").status_code == 401
    assert b.get("/api/auth/me").status_code == 401
    assert owner.get("/api/auth/me").status_code == 200
    rows = owner.get("/api/auth/sessions").json()["sessions"]
    assert len(rows) == 1 and rows[0]["current"]


def test_cannot_revoke_other_users_session(client, owner, other_owner):
    sid = other_owner.get("/api/auth/sessions").json()["sessions"][0]["id"]
    r = owner.post("/api/auth/sessions/revoke", {"password": "pass1234", "session_ids": [sid]})
    assert r.status_code == 200 and r.json()["revoked"] == 0
    assert other_owner.get("/api/auth/me").status_code == 200


def test_logout_current_revokes_token(client, owner):
    extra = login(client, owner.info["username"], "pass1234")
    assert extra.post("/api/auth/logout").status_code == 200
    assert extra.get("/api/auth/me").status_code == 401
    assert owner.get("/api/auth/me").status_code == 200


def test_change_password_drops_other_sessions_but_keeps_this_device(client, owner):
    other = login(client, owner.info["username"], "pass1234")
    r = owner.post("/api/auth/change-password", {"old_password": "pass1234", "new_password": "newpass5678"})
    assert r.status_code == 200, r.text
    me = Api(client, r.json()["access_token"], r.json()["user_info"])
    assert other.get("/api/auth/me").status_code == 401
    assert me.get("/api/auth/me").status_code == 200
    rows = me.get("/api/auth/sessions").json()["sessions"]
    assert len(rows) == 1 and rows[0]["current"]


def test_superadmin_support_session_is_labeled(client, owner, superadmin):
    r = superadmin.post(f"/api/superadmin/login-as-store/{owner.store_id}")
    assert r.status_code == 200, r.text
    labels = [x["label"] for x in owner.get("/api/auth/sessions").json()["sessions"]]
    assert "SuperAdmin (support)" in labels
