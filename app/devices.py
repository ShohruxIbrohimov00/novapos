"""
Ishonchli qurilmalar — o'rnatilgan ilovada (PWA) PIN bilan kirish.

Oqim:
  1. Ilovada birinchi kirish — login + parol (/api/auth/login, remember_device=true).
     Server qurilma uchun tasodifiy 256-bit kalit yaratadi; qurilmaga {id, secret} qaytadi,
     bazada faqat sha256(secret) saqlanadi.
  2. Keyingi kirishlar — /api/auth/device-login: {device_id, device_secret, pin_code}.
     Kalit to'g'ri bo'lmasa PIN umuman tekshirilmaydi — PIN'ni boshqa joydan taxmin qilib bo'lmaydi.
  3. Shu qurilmada ketma-ket MAX_PIN_FAILS marta xato PIN — qurilma unutiladi (yana parol kerak).
  4. Xodimning token_version'i o'zgarsa (parol/PIN almashdi, "hamma qurilmadan chiqish",
     admin parolini tikladi yoki xodimni blokladi) — uning barcha qurilmalari bekor.
     Amalni bajargan qurilmaning o'zi esa rebind() bilan ishlashda davom etadi.
  5. "Faol qurilmalar"dan sessiya o'chirilsa — unga bog'langan qurilma ham bekor.
"""
import hashlib
import hmac
import secrets
import uuid
from typing import Optional

from fastapi import Request
from sqlalchemy.orm import Session

from app import models
from app.timezone_utils import now_tashkent

MAX_PIN_FAILS = 5
MAX_DEVICES = 20          # bitta xodimga faol qurilmalar (eng eskisi unutiladi)


def _now():
    return now_tashkent().replace(tzinfo=None)


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def enroll(db: Session, employee: models.Employee, request: Optional[Request]) -> dict:
    """Yangi ishonchli qurilma. Qaytadi: {"id", "secret"} — secret faqat shu javobda bor. Commit chaqiruvchida."""
    from app.sessions import describe_device
    ua = request.headers.get("user-agent") if request is not None else None
    secret = secrets.token_urlsafe(32)
    dev = models.TrustedDevice(
        id=uuid.uuid4().hex, employee_id=employee.id, secret_hash=_hash(secret),
        token_version=int(employee.token_version or 0), label=describe_device(ua)[:100],
        pin_fails=0, created_at=_now(), last_used_at=_now(),
    )
    db.add(dev)
    db.flush()
    active = (db.query(models.TrustedDevice)
              .filter(models.TrustedDevice.employee_id == employee.id, models.TrustedDevice.revoked_at.is_(None))
              .order_by(models.TrustedDevice.last_used_at.desc().nullslast(), models.TrustedDevice.created_at.desc())
              .all())
    for old in active[MAX_DEVICES:]:
        old.revoked_at = _now()
    return {"id": dev.id, "secret": secret}


def find(db: Session, device_id: str, secret: str) -> Optional[models.TrustedDevice]:
    """Kalit to'g'ri va qurilma bekor qilinmagan bo'lsa — qurilma. Aks holda None."""
    if not device_id or not secret or len(device_id) > 32 or len(secret) > 200:
        return None
    dev = db.get(models.TrustedDevice, device_id)
    if dev is None or dev.revoked_at is not None:
        return None
    if not hmac.compare_digest(dev.secret_hash, _hash(secret)):
        return None
    return dev


def still_valid(dev: models.TrustedDevice, employee: models.Employee) -> bool:
    return bool(employee and employee.is_active and int(dev.token_version) == int(employee.token_version or 0))


def revoke(dev: models.TrustedDevice) -> None:
    if dev.revoked_at is None:
        dev.revoked_at = _now()


def current_device_id(db: Session, request: Request) -> Optional[str]:
    """Shu so'rov qaysi ishonchli qurilmadan (token ichidagi sid → sessiya → device_id)."""
    sid = getattr(request.state, "sid", None)
    if not sid:
        return None
    s = db.get(models.AuthSession, sid)
    return s.device_id if s is not None else None


def rebind(db: Session, device_id: Optional[str], employee: models.Employee) -> Optional[str]:
    """token_version oshirilgandan keyin — amalni bajargan qurilma PIN bilan kirishda davom etadi."""
    if not device_id:
        return None
    dev = db.get(models.TrustedDevice, device_id)
    if dev is None or dev.revoked_at is not None or dev.employee_id != employee.id:
        return None
    dev.token_version = int(employee.token_version or 0)
    return dev.id


def revoke_for_sessions(db: Session, employee_id: int, session_ids: Optional[list], keep_sid: Optional[str]) -> int:
    """Sessiyalar bekor qilinganda — ularga bog'langan qurilmalar ham (shu qurilmadan tashqari)."""
    q = db.query(models.AuthSession.device_id).filter(
        models.AuthSession.employee_id == employee_id, models.AuthSession.device_id.isnot(None))
    if session_ids is not None:
        q = q.filter(models.AuthSession.id.in_(session_ids))
    keep_dev = None
    if keep_sid:
        s = db.get(models.AuthSession, keep_sid)
        keep_dev = s.device_id if s is not None else None
    ids = {d for (d,) in q.all() if d and d != keep_dev}
    if not ids:
        return 0
    return (db.query(models.TrustedDevice)
            .filter(models.TrustedDevice.id.in_(ids), models.TrustedDevice.employee_id == employee_id,
                    models.TrustedDevice.revoked_at.is_(None))
            .update({models.TrustedDevice.revoked_at: _now()}, synchronize_session=False))
