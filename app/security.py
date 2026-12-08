"""
NovaPOS — Xavfsizlik qoidalari (bitta joyda)
=============================================
  • SECRET_KEY: production'da majburiy va kuchli bo'lishi shart — aks holda server ishga tushmaydi.
  • Parol va PIN talablari (yangi qo'yilganda tekshiriladi; eski parollar ishlayveradi).
  • Hisobni vaqtincha bloklash: ketma-ket xato parol/PIN — 5 daqiqa, ko'p bo'lsa — 30 daqiqa.
    (IP bo'yicha cheklov tunnel/nginx orqasida hamma uchun bitta IP bo'lgani uchun yetarli emas.)
  • Haqiqiy mijoz IP'si — faqat mahalliy proksi (nginx, cloudflared) yuborgan sarlavhadan.
"""

from __future__ import annotations

import logging
import os
import re
import secrets
from datetime import timedelta
from pathlib import Path

from fastapi import HTTPException, Request

from app.timezone_utils import now_tashkent

logger = logging.getLogger(__name__)

ENVIRONMENT   = os.getenv("ENVIRONMENT", "development")
IS_PRODUCTION = ENVIRONMENT == "production"

_OLD_DEFAULT_SECRET = "novapos-super-secret-change-in-production-2024"


# ============================================================
# SECRET_KEY
# ============================================================

def load_secret_key() -> str:
    """Production: .env dagi SECRET_KEY (kamida 32 belgi) — bo'lmasa server ishga tushmaydi.
    Ishlab chiqish: berilmagan bo'lsa — tasodifiy kalit yaratilib `.secret_key` fayliga saqlanadi
    (server qayta ishga tushganda ham sessiyalar saqlanadi)."""
    key = (os.getenv("SECRET_KEY") or "").strip()
    weak = not key or key == _OLD_DEFAULT_SECRET or len(key) < 32
    if IS_PRODUCTION and weak:
        raise RuntimeError(
            "SECRET_KEY .env da berilmagan yoki juda qisqa (kamida 32 belgi). Yaratish: "
            "python -c \"import secrets; print(secrets.token_hex(32))\""
        )
    if not weak:
        return key
    path = Path(__file__).resolve().parents[1] / ".secret_key"
    try:
        if path.exists() and len(path.read_text().strip()) >= 32:
            return path.read_text().strip()
        key = secrets.token_hex(32)
        path.write_text(key)
        os.chmod(path, 0o600)
    except OSError:
        key = secrets.token_hex(32)
    logger.warning("⚠️  SECRET_KEY berilmagan — ishlab chiqish uchun tasodifiy kalit ishlatilmoqda (.secret_key)")
    return key


# ============================================================
# PAROL va PIN talablari
# ============================================================

_COMMON = {
    "password", "parol", "qwerty", "qwerty123", "admin", "admin123", "12345678", "123456789", "1234567890",
    "11111111", "00000000", "iloveyou", "abc12345", "password1", "parol123", "novapos", "novapos123",
}


def password_problem(password: str, username: str = "") -> str | None:
    """Yangi parol talablari: kamida 8 belgi, harf va raqam, oddiy emas, logindan farqli."""
    p = password or ""
    if len(p) < 8:
        return "Parol kamida 8 belgi bo'lsin"
    if len(p) > 128:
        return "Parol juda uzun"
    if not re.search(r"[A-Za-zА-Яа-яЎўҚқҒғҲҳ]", p) or not re.search(r"\d", p):
        return "Parolda harf ham, raqam ham bo'lsin"
    if p.lower() in _COMMON or (username and username.lower() in p.lower()):
        return "Bu parol juda oddiy — boshqasini tanlang"
    return None


def check_password(password: str, username: str = "") -> None:
    err = password_problem(password, username)
    if err:
        raise HTTPException(400, err)


def pin_problem(pin: str) -> str | None:
    """PIN: 4–8 raqam; bir xil raqamlar (1111) va ketma-ket (1234, 4321) — yo'q."""
    p = pin or ""
    if not p.isdigit() or not 4 <= len(p) <= 8:
        return "PIN 4–8 ta raqamdan iborat bo'lsin"
    if len(set(p)) == 1:
        return "PIN bir xil raqamlardan iborat bo'lmasin"
    digits = [int(c) for c in p]
    steps = {b - a for a, b in zip(digits, digits[1:])}
    if steps in ({1}, {-1}):
        return "PIN ketma-ket raqamlar bo'lmasin (1234 kabi)"
    return None


def check_pin(pin: str) -> None:
    err = pin_problem(pin)
    if err:
        raise HTTPException(400, err)


# ============================================================
# HISOBNI VAQTINCHA BLOKLASH
# ============================================================

LOCK_AFTER  = 5     # shuncha ketma-ket xatodan keyin
LOCK_SHORT  = 5     # daqiqa
LOCK_LONG   = 30    # daqiqa — 10 va undan ko'p xato


def ensure_not_locked(employee) -> None:
    until = getattr(employee, "locked_until", None)
    if until and until > now_tashkent():
        mins = max(1, int((until - now_tashkent()).total_seconds() // 60) + 1)
        raise HTTPException(429, f"Juda ko'p noto'g'ri urinish. {mins} daqiqadan keyin qayta urinib ko'ring.")


def register_failure(db, employee) -> None:
    employee.failed_logins = (employee.failed_logins or 0) + 1
    n = employee.failed_logins
    if n >= LOCK_AFTER:
        employee.locked_until = now_tashkent() + timedelta(minutes=LOCK_LONG if n >= 2 * LOCK_AFTER else LOCK_SHORT)
        logger.warning(f"[auth] '{employee.username}' {n} marta xato — vaqtincha bloklandi")
        if n in (LOCK_AFTER, 2 * LOCK_AFTER):
            from app.audit import audit
            audit(db, None, "auth.locked", f"{employee.full_name} (@{employee.username}): {n} marta noto'g'ri parol/PIN — hisob vaqtincha bloklandi",
                  entity="employee", entity_id=employee.id, store_id=employee.store_id)
    db.commit()


def register_success(db, employee) -> None:
    if employee.failed_logins or employee.locked_until:
        employee.failed_logins = 0
        employee.locked_until = None
        db.commit()


# ============================================================
# Haqiqiy IP (rate limit uchun)
# ============================================================

_LOCAL = {"127.0.0.1", "::1", "localhost"}


def client_ip(request: Request) -> str:
    """Mahalliy proksi (nginx, cloudflared) orqali kelgan so'rov — asl IP sarlavhadan.
    Boshqa manbadan kelgan sarlavhalarga ishonilmaydi (soxtalashtirish mumkin)."""
    peer = request.client.host if request.client else ""
    if peer in _LOCAL:
        h = request.headers
        ip = h.get("cf-connecting-ip") or (h.get("x-forwarded-for") or "").split(",")[0].strip() or h.get("x-real-ip")
        if ip:
            return ip
    return peer or "unknown"


def revoke_sessions(employee) -> None:
    """Xodimning barcha tokenlarini bekor qilish (keyingi so'rovda 401)."""
    employee.token_version = int(employee.token_version or 0) + 1
    # Ro'yxatdagi qurilmalar ham bekor (ular baribir token_version bo'yicha ishlamay qoladi)
    from sqlalchemy.orm import object_session
    db = object_session(employee)
    if db is not None and employee.id is not None:
        from app import sessions
        sessions.revoke(db, employee.id)
