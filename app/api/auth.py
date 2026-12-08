"""
NovaPOS — Auth Router v2.1
============================
Tuzatilgan:
  ✅ create_access_token — dependencies.py dan import
  ✅ get_current_employee — dependencies.py dan import
  ✅ Token payload: sub = employee_id (string), + store_id, role, full_name
  ✅ Rate limiting — login: 5/min, PIN: 10/min, register: 3/min
  ✅ async def + Request parametr — slowapi uchun shart
"""

import os
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Body, Request
from sqlalchemy.orm import Session
from datetime import datetime, timedelta, timezone
import logging

from app import models, crud
from app.database import get_db
from app.timezone_utils import now_tashkent
from app.dependencies import get_current_employee, create_access_token
from app import sessions, devices
from app.rate_limiter import limiter, login_limit, pin_limit, api_limit, reg_limit
from app import security
from app.audit import audit

logger = logging.getLogger(__name__)

def _now():
    """Toshkent vaqti, naive (bazadagi boshqa vaqtlar bilan bir xil)"""
    return now_tashkent()

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

# Mavjud bo'lmagan login uchun "soxta" tekshiruv — javob vaqti bir xil bo'lsin
_DUMMY_HASH = crud.hash_password("novapos-timing-guard")


# ─── Subscription check (ichki helper) ───────────────────────
def _check_subscription(store: models.Store) -> None:
    """Obuna muddatini tekshirish. Super admin o'tkazib yuboriladi."""
    if not store or not store.subscription_expires_at:
        return
    if store.subscription_expires_at < _now():
        code = (
            "SUBSCRIPTION_EXPIRED_PENDING"
            if store.payment_status == "pending"
            else "SUBSCRIPTION_EXPIRED"
        )
        msg = (
            "Obuna muddati tugagan. To'lovingiz tekshirilmoqda (24 soat ichida)."
            if store.payment_status == "pending"
            else "Obuna muddati tugagan! Iltimos, to'lovni amalga oshiring."
        )
        raise HTTPException(402, {
            "code":       code,
            "message":    msg,
            "expires_at": store.subscription_expires_at.isoformat(),
        })


def _make_token_response(employee: models.Employee, request: Request | None = None, label: str | None = None,
                         device_id: str | None = None) -> dict:
    """Token + user_info response yasash. Har chaqiruv — yangi qurilma sessiyasi (app/sessions.py)."""
    from sqlalchemy.orm import object_session
    store    = employee.store
    role_val = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    db       = object_session(employee)
    sid      = sessions.create_session(db, employee, request, label, device_id) if db is not None else None
    token    = create_access_token(employee, employee.store_id, sid)

    return {
        "access_token": token,
        "token_type":   "bearer",
        "user_info": {
            "user_id":        employee.id,
            "store_id":       employee.store_id,
            "full_name":      employee.full_name,
            "username":       employee.username,
            "role":           role_val,
            "store_name":     store.name            if store else "",
            "payment_status": store.payment_status  if store else "active",
            "expires_at":     store.subscription_expires_at.isoformat()
                              if store and store.subscription_expires_at else None,
        },
    }


# ─── Endpoints ────────────────────────────────────────────────

_USERNAME_RE = r"[a-z0-9_.]{3,30}"


@router.get("/username-available")
@limiter.limit("9999/minute" if os.getenv("ENVIRONMENT") == "test" else "30/minute")
async def username_available(request: Request, u: str = "", db: Session = Depends(get_db)):
    """Ro'yxatdan o'tishda login bandligini yozish paytida ko'rsatish (forma yuborilmasdan)."""
    import re as _re
    u = (u or "").strip().lower()
    if not _re.fullmatch(_USERNAME_RE, u):
        return {"available": False, "reason": "format"}
    taken = db.query(models.Employee.id).filter(models.Employee.username == u).first() is not None
    return {"available": not taken, "reason": "taken" if taken else None}


@router.post("/register-store")
@reg_limit
async def register_store(
    request:    Request,
    store_name: str = Body(...),
    full_name:  str = Body(...),
    username:   str = Body(...),
    password:   str = Body(...),
    pin_code:   str = Body(...),
    phone:      str = Body(None),
    remember_device: bool = Body(False),
    db: Session = Depends(get_db),
):
    """Yangi do'kon + admin (30 kunlik trial). Limit: 3/daqiqa.
    remember_device — o'rnatilgan ilovadan: qurilma eslab qolinadi (keyin PIN bilan kirish)."""
    store_name = store_name.strip()
    username   = username.strip().lower()

    full_name  = (full_name or "").strip()
    if not store_name:
        raise HTTPException(400, "Do'kon nomi bo'sh bo'lishi mumkin emas")
    if len(full_name) < 2:
        raise HTTPException(400, "Ismingizni yozing")
    import re as _re
    if not _re.fullmatch(r"[a-z0-9_.]{3,30}", username):
        raise HTTPException(400, "Login: 3–30 ta lotin harf, raqam, _ yoki . (bo'sh joysiz)")
    security.check_password(password, username)
    security.check_pin(pin_code)

    if db.query(models.Employee).filter(models.Employee.username == username).first():
        raise HTTPException(400, "Bu login band. Boshqa login tanlang.")

    try:
        store = models.Store(
            name                    = store_name,
            phone                   = phone,
            subscription_expires_at = _now() + timedelta(days=30),
            is_active               = True,
            payment_status          = "trial",
        )
        db.add(store); db.flush()

        employee = models.Employee(
            store_id        = store.id,
            full_name       = full_name.strip(),
            username        = username,
            hashed_password = crud.hash_password(password),
            pin_code        = crud.hash_pin(pin_code),
            role            = models.EmployeeRole.admin,
            is_active       = True,
        )
        db.add(employee); db.flush()
        db.commit()
        db.refresh(employee)
        db.refresh(store)
        employee.store = store

        device = devices.enroll(db, employee, request) if remember_device else None
        resp = _make_token_response(employee, request, device_id=device and device["id"])
        if device:
            resp["device"] = device
        resp["message"] = "Do'kon yaratildi! 30 kunlik sinov davri berildi."
        resp["user_info"]["trial_ends"] = store.subscription_expires_at.isoformat()
        return resp

    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"register_store error: {e}", exc_info=True)
        raise HTTPException(500, "Xatolik yuz berdi")


@router.post("/login")
@login_limit
async def login(
    request:  Request,
    username: str = Body(...),
    password: str = Body(...),
    remember_device: bool = Body(False),
    db: Session = Depends(get_db),
):
    """Login + parol. remember_device — o'rnatilgan ilovadan: qurilma eslab qolinadi va keyingi
    kirishlar shu qurilmada PIN bilan (/device-login). Superadmin uchun qurilma eslab qolinmaydi."""
    # Username'ni tozalash va kichik harfga o'tkazish
    clean_username = username.strip().lower()
    
    # Bazadan qidirish
    employee = db.query(models.Employee).filter(models.Employee.username == clean_username).first()

    if not employee:
        # ✅ Mavjud bo'lmagan login ham bir xil vaqt oladi — login borligini aniqlab bo'lmasin
        crud.verify_password(password, _DUMMY_HASH)
        logger.warning(f"Login failure: User {clean_username} not found")
        raise HTTPException(401, "Login yoki parol noto'g'ri")

    security.ensure_not_locked(employee)
    if not crud.verify_password(password, employee.hashed_password):
        logger.warning(f"Login failure: Wrong password for {clean_username}")
        security.register_failure(db, employee)
        raise HTTPException(401, "Login yoki parol noto'g'ri")
    security.register_success(db, employee)
    if not employee.is_active:
        raise HTTPException(403, "Hisobingiz bloklangan. Do'kon admini bilan bog'laning.")
    if employee.store is not None and not employee.store.is_active:
        raise HTTPException(403, "Do'kon bloklangan. NovaPOS bilan bog'laning.")

    # Obunani tekshirish
    role_val = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    # ✅ Obuna tugagan bo'lsa ham kirishga ruxsat beriladi — aks holda do'kon
    # egasi Sozlamalar sahifasiga kirib to'lov chekini yubora olmaydi.
    # Boshqa barcha API so'rovlari dependencies._check_store_subscription da 402 qaytaradi.
    device = None
    if remember_device and role_val != "super_admin":
        device = devices.enroll(db, employee, request)
    resp = _make_token_response(employee, request, device_id=device and device["id"])
    if device:
        resp["device"] = device
    return resp


@router.post("/login-pin")
@pin_limit
async def login_pin(request: Request):
    """Eski usul (login + PIN istalgan joydan) o'chirildi: PIN faqat eslab qolingan qurilmada (/device-login)."""
    raise HTTPException(410, {"code": "PIN_LOGIN_MOVED",
                              "message": "PIN bilan kirish faqat o'rnatilgan ilovada. Login va parol bilan kiring."})


_DEVICE_UNKNOWN = "Bu qurilma eslab qolinmagan. Login va parol bilan kiring."


@router.post("/device-login")
@pin_limit
async def device_login(
    request:       Request,
    device_id:     str = Body(...),
    device_secret: str = Body(...),
    pin_code:      str = Body(...),
    db: Session = Depends(get_db),
):
    """Eslab qolingan qurilmada PIN bilan kirish. Qurilma kaliti to'g'ri bo'lmasa PIN tekshirilmaydi."""
    dev = devices.find(db, device_id, device_secret)
    if dev is None:
        raise HTTPException(401, {"code": "DEVICE_UNKNOWN", "message": _DEVICE_UNKNOWN})
    employee = dev.employee
    role_val = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    if role_val == "super_admin" or not devices.still_valid(dev, employee):
        devices.revoke(dev); db.commit()
        msg = (_DEVICE_UNKNOWN if employee.is_active
               else "Hisobingiz bloklangan. Do'kon admini bilan bog'laning.")
        raise HTTPException(401, {"code": "DEVICE_UNKNOWN", "message": msg})

    security.ensure_not_locked(employee)
    if not crud.verify_pin(pin_code, employee.pin_code):
        dev.pin_fails = int(dev.pin_fails or 0) + 1
        left = devices.MAX_PIN_FAILS - dev.pin_fails
        if left <= 0:
            devices.revoke(dev)
            audit(db, None, "auth.device_forgotten",
                  f"{employee.full_name} (@{employee.username}): {devices.MAX_PIN_FAILS} marta noto'g'ri PIN — "
                  f"qurilma ({dev.label or '-'}) unutildi", entity="employee", entity_id=employee.id,
                  store_id=employee.store_id, ip=security.client_ip(request))
        security.register_failure(db, employee)        # commit shu yerda
        if left <= 0:
            raise HTTPException(401, {"code": "DEVICE_UNKNOWN",
                                      "message": "PIN ko'p marta noto'g'ri kiritildi. Login va parol bilan kiring."})
        raise HTTPException(401, {"code": "PIN_WRONG", "message": f"PIN noto'g'ri. Yana {left} ta urinish qoldi.",
                                  "attempts_left": left})

    if crud.pin_needs_rehash(employee.pin_code):
        employee.pin_code = crud.hash_pin(pin_code)
    dev.pin_fails = 0
    dev.last_used_at = now_tashkent().replace(tzinfo=None)
    security.register_success(db, employee)
    if employee.store is not None and not employee.store.is_active:
        raise HTTPException(403, "Do'kon bloklangan. NovaPOS bilan bog'laning.")
    db.commit()
    return _make_token_response(employee, request, device_id=dev.id)


@router.post("/device/forget")
async def device_forget(
    device_id:     str = Body(...),
    device_secret: str = Body(...),
    db: Session = Depends(get_db),
):
    """"Bu qurilmadan o'chirish" — shu qurilmada endi PIN bilan kirib bo'lmaydi."""
    dev = devices.find(db, device_id, device_secret)
    if dev is not None:
        devices.revoke(dev)
        db.commit()
    return {"ok": True}


@router.post("/verify-pin")
@pin_limit
async def verify_pin(
    request:  Request,
    pin_code: str = Body(..., embed=True),
    remember_device: bool = Body(False, embed=True),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """
    remember_device — shu ilova hali eslab qolinmagan bo'lsa (yangilanishdan oldin kirilgan): endi eslab qolinadi
    va joriy sessiya shu qurilmaga bog'lanadi. Token parol bilan olingan, PIN hozir tasdiqlandi.

    Ilova qulfi: ilova to'liq yopilib qayta ochilganda joriy foydalanuvchi PIN'ni tasdiqlaydi.
    Yangi sessiya yaratilmaydi ("Faol qurilmalar" ro'yxati to'lib ketmasin).
    Noto'g'ri urinishlar kirishdagi kabi hisoblanadi (ketma-ket xatoda hisob vaqtincha bloklanadi).
    """
    security.ensure_not_locked(employee)
    if not employee.pin_code or not crud.verify_pin(pin_code, employee.pin_code):
        security.register_failure(db, employee)
        raise HTTPException(400, "PIN noto'g'ri")
    security.register_success(db, employee)
    role_val = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    sid = getattr(request.state, "sid", None)
    if remember_device and sid and role_val != "super_admin" and not devices.current_device_id(db, request):
        device = devices.enroll(db, employee, request)
        s = db.get(models.AuthSession, sid)
        if s is not None:
            s.device_id = device["id"]
        db.commit()
        return {"ok": True, "device": device}
    return {"ok": True}


@router.get("/me")
async def get_me(
    request:  Request,
    employee: models.Employee = Depends(get_current_employee),
):
    """Joriy foydalanuvchi ma'lumotlari"""
    store     = employee.store
    role_val  = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    days_left = None
    if store and store.subscription_expires_at:
        days_left = (store.subscription_expires_at - _now()).days

    return {
        "id":        employee.id,
        "username":  employee.username,
        "full_name": employee.full_name,
        "role":      role_val,
        "store": {
            "id":             store.id             if store else None,
            "name":           store.name           if store else None,
            "payment_status": store.payment_status if store else "active",
            "expires_at":     store.subscription_expires_at.isoformat()
                              if store and store.subscription_expires_at else None,
            "days_left":      days_left,
        },
    }


@router.post("/change-password")
async def change_password(
    request:      Request,
    old_password: str = Body(...),
    new_password: str = Body(...),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    security.ensure_not_locked(employee)
    if not crud.verify_password(old_password, employee.hashed_password):
        security.register_failure(db, employee)
        raise HTTPException(400, "Eski parol noto'g'ri")
    security.check_password(new_password, employee.username)
    employee.hashed_password = crud.hash_password(new_password)
    # ✅ Boshqa qurilmalardagi sessiyalar (va eslab qolingan qurilmalar) bekor, shu qurilma — yangi token bilan davom etadi
    dev_id = devices.current_device_id(db, request)
    security.revoke_sessions(employee)
    dev_id = devices.rebind(db, dev_id, employee)
    audit(db, employee, "auth.password", f"{employee.full_name}: parol o'zgartirildi", entity="employee", entity_id=employee.id,
          ip=security.client_ip(request))
    db.commit()
    return {"message": "Parol o'zgartirildi. Boshqa qurilmalardan chiqildi.", **_make_token_response(employee, request, device_id=dev_id)}


@router.post("/change-pin")
async def change_pin(
    request:  Request,
    old_pin:  str = Body(...),
    new_pin:  str = Body(...),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    security.ensure_not_locked(employee)
    if not crud.verify_pin(old_pin, employee.pin_code):
        security.register_failure(db, employee)
        raise HTTPException(400, "Eski PIN noto'g'ri")
    security.check_pin(new_pin)
    employee.pin_code = crud.hash_pin(new_pin)
    dev_id = devices.current_device_id(db, request)
    security.revoke_sessions(employee)
    dev_id = devices.rebind(db, dev_id, employee)
    audit(db, employee, "auth.password", f"{employee.full_name}: PIN o'zgartirildi", entity="employee", entity_id=employee.id,
          ip=security.client_ip(request))
    db.commit()
    return {"message": "PIN kod o'zgartirildi. Boshqa qurilmalardan chiqildi.", **_make_token_response(employee, request, device_id=dev_id)}


@router.post("/logout-all")
async def logout_all(
    request:  Request,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Hamma qurilmalardan chiqish (telefon yo'qolsa). Shu qurilma yangi token bilan qoladi."""
    dev_id = devices.current_device_id(db, request)
    security.revoke_sessions(employee)
    dev_id = devices.rebind(db, dev_id, employee)
    audit(db, employee, "auth.logout_all", f"{employee.full_name}: hamma qurilmalardan chiqdi", entity="employee", entity_id=employee.id,
          ip=security.client_ip(request))
    db.commit()
    return {"message": "Boshqa barcha qurilmalardan chiqildi", **_make_token_response(employee, request, device_id=dev_id)}

# ─── Faol qurilmalar ──────────────────────────────────────────

@router.get("/sessions")
async def list_sessions(
    request:  Request,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Shu hisobga kirilgan faol qurilmalar (shu qurilma birinchi)."""
    current = getattr(request.state, "sid", None)
    rows = [{
        "id":           s.id,
        "device":       sessions.describe_device(s.user_agent),
        "label":        s.label,
        "ip":           s.ip,
        "created_at":   s.created_at.isoformat() if s.created_at else None,
        "last_seen_at": s.last_seen_at.isoformat() if s.last_seen_at else None,
        "current":      s.id == current,
        "remembered":   bool(s.device_id),
    } for s in sessions.active_sessions(db, employee)]
    rows.sort(key=lambda r: not r["current"])
    return {"sessions": rows, "current_known": current is not None}


@router.post("/sessions/revoke")
async def revoke_sessions_selected(
    request:     Request,
    password:    str               = Body(...),
    session_ids: Optional[List[str]] = Body(None),
    db:          Session           = Depends(get_db),
    employee:    models.Employee   = Depends(get_current_employee),
):
    """Tanlangan qurilmalardan chiqarish (session_ids bo'sh/None — shu qurilmadan boshqa hammasi).
    Login paroli bilan tasdiqlanadi. Shu qurilmaga tegilmaydi."""
    security.ensure_not_locked(employee)
    if not crud.verify_password(password, employee.hashed_password):
        security.register_failure(db, employee)
        raise HTTPException(400, "Parol noto'g'ri")
    security.register_success(db, employee)
    current = getattr(request.state, "sid", None)
    ids = None if not session_ids else [str(i) for i in session_ids][:200]
    devices.revoke_for_sessions(db, employee.id, ids, keep_sid=current)
    n = sessions.revoke(db, employee.id, ids, keep=current)
    audit(db, employee, "auth.logout_devices", f"{employee.full_name}: {n} ta qurilmadan chiqarildi",
          entity="employee", entity_id=employee.id, ip=security.client_ip(request))
    db.commit()
    return {"message": f"{n} ta qurilmadan chiqarildi" if n else "Chiqariladigan qurilma topilmadi", "revoked": n}


@router.post("/logout")
async def logout_current(
    request:  Request,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Shu qurilmadan chiqish — sessiya ro'yxatdan o'chadi (token ham bekor)."""
    current = getattr(request.state, "sid", None)
    if current:
        sessions.revoke(db, employee.id, [current])
        db.commit()
    return {"message": "Chiqildi"}
