"""
Faol qurilmalar (sessiyalar).

Har kirishda AuthSession yoziladi va token ichiga uning ID'si ("sid") qo'yiladi. Sessiya bekor
qilinsa (revoked_at), shu token bilan keyingi so'rov 401 oladi. "sid" siz eski tokenlar
token_version bo'yicha ishlashda davom etadi.
"""
import re
import uuid
from datetime import timedelta
from typing import Optional

from fastapi import Request
from sqlalchemy.orm import Session

from app import models
from app.timezone_utils import now_tashkent

# Token 30 kun yashaydi (dependencies.create_access_token) — undan eski sessiya ro'yxatda ko'rinmaydi
SESSION_TTL = timedelta(days=30)
# last_seen_at — daqiqada ko'pi bilan bir marta yoziladi
TOUCH_EVERY = 60


def _now():
    return now_tashkent().replace(tzinfo=None)


def create_session(db: Session, employee: models.Employee, request: Optional[Request],
                   label: Optional[str] = None, device_id: Optional[str] = None) -> str:
    from app import security
    sid = uuid.uuid4().hex
    ip = security.client_ip(request) if request is not None else None
    ua = (request.headers.get("user-agent") or "")[:300] if request is not None else None
    now = _now()
    db.add(models.AuthSession(id=sid, employee_id=employee.id, created_at=now, last_seen_at=now,
                              ip=(ip or "")[:64] or None, user_agent=ua or None, label=label,
                              device_id=device_id))
    db.commit()
    return sid


def check_and_touch(db: Session, employee: models.Employee, sid: str) -> bool:
    """Sessiya hali faolmi (shu xodimniki, bekor qilinmagan). Faol bo'lsa last_seen_at yangilanadi."""
    s = db.get(models.AuthSession, sid)
    if s is None or s.employee_id != employee.id or s.revoked_at is not None:
        return False
    now = _now()
    if not s.last_seen_at or (now - s.last_seen_at).total_seconds() > TOUCH_EVERY:
        try:
            s.last_seen_at = now
            db.commit()
        except Exception:
            db.rollback()
    return True


def is_active(db: Session, employee_id: int, sid: str) -> bool:
    s = db.get(models.AuthSession, sid)
    return bool(s and s.employee_id == employee_id and s.revoked_at is None)


def active_sessions(db: Session, employee: models.Employee) -> list:
    since = _now() - SESSION_TTL
    return (db.query(models.AuthSession)
            .filter(models.AuthSession.employee_id == employee.id,
                    models.AuthSession.revoked_at.is_(None),
                    models.AuthSession.created_at >= since)
            .order_by(models.AuthSession.last_seen_at.desc())
            .all())


def revoke(db: Session, employee_id: int, ids: Optional[list] = None, keep: Optional[str] = None) -> int:
    """Sessiyalarni bekor qilish. ids=None — hammasi. keep — shu sessiyaga tegilmaydi. Commit chaqiruvchida."""
    q = db.query(models.AuthSession).filter(models.AuthSession.employee_id == employee_id,
                                            models.AuthSession.revoked_at.is_(None))
    if ids is not None:
        if not ids:
            return 0
        q = q.filter(models.AuthSession.id.in_(ids))
    if keep:
        q = q.filter(models.AuthSession.id != keep)
    return q.update({models.AuthSession.revoked_at: _now()}, synchronize_session=False)


# ─── Qurilma nomi (User-Agent'dan) ──────────────────────────
_BROWSERS = (
    (r"YaBrowser/", "Yandex"), (r"EdgA?/|EdgiOS/", "Edge"), (r"OPR/|Opera", "Opera"),
    (r"SamsungBrowser/", "Samsung Internet"), (r"CriOS/", "Chrome"), (r"FxiOS/|Firefox/", "Firefox"),
    (r"Chrome/", "Chrome"), (r"Safari/", "Safari"),
)


def describe_device(ua: Optional[str]) -> str:
    """'iPhone · Safari', 'Android · Chrome', 'Windows · Edge'. Noma'lum bo'lsa — "Noma'lum qurilma"."""
    if not ua:
        return "Noma'lum qurilma"
    if re.search(r"iPhone|iPod", ua):
        os_name = "iPhone"
    elif "iPad" in ua:
        os_name = "iPad"
    elif "Android" in ua:
        os_name = "Android"
    elif "Windows" in ua:
        os_name = "Windows"
    elif "Mac OS X" in ua or "Macintosh" in ua:
        os_name = "Mac"
    elif "Linux" in ua:
        os_name = "Linux"
    else:
        os_name = None
    browser = None
    if os_name in ("iPhone", "iPad") and not re.search(r"Safari/", ua) and "CriOS" not in ua and "FxiOS" not in ua:
        browser = "Ilova"                       # bosh ekrandan ochilgan (standalone) — UA'da "Safari" bo'lmaydi
    else:
        for pat, name in _BROWSERS:
            if re.search(pat, ua):
                browser = name
                break
    if not os_name and not browser:
        return "Noma'lum qurilma"
    return " · ".join(x for x in (os_name, browser) if x)
