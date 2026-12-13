"""
NovaPOS — Superadmin Router v2.0
==================================
Tuzatilgan:
  ✅ get_current_employee — dependencies.py dan import
  ✅ create_access_token — dependencies.py dan import
  ✅ login-as-store — yangi token payload (employee_id, store_id, role)
  ✅ verify_super_admin — require_super_admin dependency
  ✅ _sync_store_block_status — saqland (muhim logika)
  ✅ Barcha boshqa logika — o'zgarmagan (yaxshi edi)
"""

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func
from datetime import datetime, timezone
from dateutil.relativedelta import relativedelta
import logging

from typing import Optional
from pydantic import BaseModel, Field

from app import models, catalog
from app.database import get_db
from app.timezone_utils import now_tashkent
from app.dependencies import get_current_employee, create_access_token

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Superadmin"])


# ─── Auth dependency ──────────────────────────────────────────
def verify_super_admin(
    employee: models.Employee = Depends(get_current_employee),
) -> models.Employee:
    role = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    if role != "super_admin":
        raise HTTPException(403, "Sizda bunday huquq yo'q!")
    return employee


# ─── Yordamchi ────────────────────────────────────────────────
def _sync_block(db: Session, store: models.Store) -> None:
    """
    ✅ Obuna tugaganda xodimlar endi o'chirilmaydi: cheklov har bir so'rovda
    402 orqali ishlaydi (dependencies._check_store_subscription), shunda do'kon
    egasi tizimga kirib to'lov chekini yubora oladi.
    Obuna faollashganda do'kon adminlari ochiladi (eski versiyada bloklangan bo'lsa).
    Kassirlarning holatiga tegilmaydi — ularni do'kon admini o'zi boshqaradi.
    """
    now = now_tashkent()
    active = store.subscription_expires_at is None or store.subscription_expires_at >= now
    if not active:
        return
    for emp in db.query(models.Employee).filter(models.Employee.store_id == store.id).all():
        role = emp.role.value if hasattr(emp.role, "value") else str(emp.role)
        if role == "admin":
            emp.is_active = True


# ═══════════════════════════════════════════════════════════════
# DASHBOARD
# ═══════════════════════════════════════════════════════════════

@router.get("/stats")
def get_stats(
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    S, R  = models.Store, models.SubscriptionRequest
    now   = now_tashkent()
    month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    first = month - relativedelta(months=5)

    # Tushum — tasdiqlangan sana bo'yicha (eski yozuvlarda u yo'q bo'lsa — yuborilgan sana), oxirgi 6 oy
    paid_at = func.coalesce(R.reviewed_at, R.created_at)
    months  = {(first + relativedelta(months=i)).strftime("%Y-%m"): {"sum": 0, "count": 0} for i in range(6)}
    for at, amount in db.query(paid_at, R.amount).filter(R.status == "approved", paid_at >= first):
        m = months.get(at.strftime("%Y-%m"))
        if m:
            m["sum"] += int(amount or 0); m["count"] += 1

    # E'tibor kerak: obunasi 7 kun ichida tugaydigan yoki oxirgi 30 kunda tugagan do'konlar
    soon = (db.query(S).filter(S.is_active == True, S.payment_status != "pending",
                               S.subscription_expires_at.isnot(None),
                               S.subscription_expires_at >= now - relativedelta(days=30),
                               S.subscription_expires_at <= now + relativedelta(days=7))
            .order_by(S.subscription_expires_at).limit(20).all())
    return {
        "total_stores":      db.query(S).count(),
        "active_stores":     db.query(S).filter(S.is_active == True,
                                                (S.subscription_expires_at.is_(None)) | (S.subscription_expires_at >= now)).count(),
        "pending_requests":  db.query(R).filter(R.status == "pending").count(),
        "total_revenue":     int(db.query(func.coalesce(func.sum(R.amount), 0)).filter(R.status == "approved").scalar() or 0),
        "new_stores_month":  db.query(S).filter(S.created_at >= month).count(),
        # Haqiqatan ishlatayotganlar: oxirgi 7 kunda kamida bitta chek
        "selling_stores":    db.query(func.count(func.distinct(models.Sale.store_id)))
                               .filter(models.Sale.created_at >= now - relativedelta(days=7)).scalar() or 0,
        "catalog_total":     db.query(models.CatalogProduct).filter(models.CatalogProduct.status != "hidden").count(),
        "revenue_months":    [{"month": k, **v} for k, v in months.items()],
        "attention": [
            {"id": s.id, "name": s.name, "phone": s.phone, "expires_at": s.subscription_expires_at.isoformat(),
             "days_left": (s.subscription_expires_at - now).days}
            for s in soon
        ],
    }


# ═══════════════════════════════════════════════════════════════
# TARIFLAR
# ═══════════════════════════════════════════════════════════════

@router.get("/tarifs")
def get_tarifs(db: Session = Depends(get_db)):
    """PUBLIC — hamma ko'rishi mumkin"""
    return [
        {"id": t.id, "name": t.name, "months": t.months, "price": int(t.price),
         "created_at": t.created_at.isoformat() if t.created_at else None}
        for t in db.query(models.Tarif).order_by(models.Tarif.months).all()
    ]


@router.post("/tarifs", status_code=201)
def create_tarif(
    data:  dict,
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    name   = str(data.get("name", "")).strip()
    months = data.get("months")
    price  = data.get("price")
    if not name or not months or price is None:
        raise HTTPException(400, "name, months, price kerak")
    try:
        months = int(months); price = float(price)
    except (ValueError, TypeError):
        raise HTTPException(400, "months int, price float bo'lsin")
    if months <= 0 or price <= 0:
        raise HTTPException(400, "months va price musbat bo'lsin")
    if db.query(models.Tarif).filter(models.Tarif.name == name).first():
        raise HTTPException(400, f"'{name}' allaqachon mavjud")
    t = models.Tarif(name=name, months=months, price=price)
    db.add(t); db.commit(); db.refresh(t)
    return {"id": t.id, "name": t.name, "months": t.months, "price": int(t.price)}


@router.patch("/tarifs/{tarif_id}")
def update_tarif(
    tarif_id: int,
    data:     dict,
    db:       Session         = Depends(get_db),
    admin:    models.Employee = Depends(verify_super_admin),
):
    t = db.query(models.Tarif).filter(models.Tarif.id == tarif_id).first()
    if not t: raise HTTPException(404, "Tarif topilmadi")
    if "name"   in data and data["name"]:
        new = str(data["name"]).strip()
        if db.query(models.Tarif).filter(models.Tarif.name == new, models.Tarif.id != tarif_id).first():
            raise HTTPException(400, f"'{new}' band")
        t.name = new
    try:
        months = int(data.get("months", t.months)); price = float(data.get("price", t.price))
    except (ValueError, TypeError):
        raise HTTPException(400, "Oy soni va narx raqam bo'lsin")
    if months <= 0 or price <= 0:
        raise HTTPException(400, "Oy soni va narx musbat bo'lsin")
    t.months, t.price = months, price
    db.commit(); db.refresh(t)
    return {"id": t.id, "name": t.name, "months": t.months, "price": int(t.price)}


@router.delete("/tarifs/{tarif_id}")
def delete_tarif(
    tarif_id: int,
    db:       Session         = Depends(get_db),
    admin:    models.Employee = Depends(verify_super_admin),
):
    t = db.query(models.Tarif).filter(models.Tarif.id == tarif_id).first()
    if not t: raise HTTPException(404, "Tarif topilmadi")
    if db.query(models.SubscriptionRequest).filter(models.SubscriptionRequest.tarif_id == tarif_id).first():
        raise HTTPException(400, "Bu tarif buyurtmalarda ishlatilgan")
    db.delete(t); db.commit()
    return {"status": "success", "message": f"'{t.name}' o'chirildi"}


# ═══════════════════════════════════════════════════════════════
# TO'LOV SOZLAMALARI
# ═══════════════════════════════════════════════════════════════

def _get_settings(db: Session) -> models.SystemSettings:
    s = db.query(models.SystemSettings).first()
    if not s:
        s = models.SystemSettings()
        db.add(s); db.commit(); db.refresh(s)
    return s


@router.get("/settings/payment")
@router.get("/payment-settings")
def get_payment_settings(
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    s = _get_settings(db)
    return {"card_number": s.card_number, "card_owner": s.card_owner, "support_phone": s.support_phone}


@router.patch("/settings/payment")
@router.post("/payment-settings")
@router.patch("/payment-settings")
def update_payment_settings(
    data:  dict,
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    s = _get_settings(db)
    if "card_number"   in data and data["card_number"]:   s.card_number   = str(data["card_number"]).strip()
    if "card_owner"    in data and data["card_owner"]:    s.card_owner    = str(data["card_owner"]).strip().upper()
    if "support_phone" in data and data["support_phone"]: s.support_phone = str(data["support_phone"]).strip()
    db.commit(); db.refresh(s)
    return {"status": "success", "card_number": s.card_number, "card_owner": s.card_owner, "support_phone": s.support_phone}


# ═══════════════════════════════════════════════════════════════
# TO'LOV SO'ROVLARI
# ═══════════════════════════════════════════════════════════════

@router.get("/requests")
def get_requests(
    status_filter: str = "pending",
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    q = db.query(models.SubscriptionRequest).options(
        joinedload(models.SubscriptionRequest.store),
        joinedload(models.SubscriptionRequest.employee),
        joinedload(models.SubscriptionRequest.tarif),
    )
    if status_filter != "all":
        q = q.filter(models.SubscriptionRequest.status == status_filter)
    reqs = q.order_by(models.SubscriptionRequest.created_at.desc()).all()
    return [
        {
            "id":          r.id,
            "amount":      int(r.amount),
            "plan_months": r.plan_months,
            "tarif_name":  r.tarif.name           if r.tarif    else "—",
            "store_id":    r.store_id,
            "store_name":  r.store.name            if r.store    else "Noma'lum",
            "admin_name":  r.employee.full_name    if r.employee else "Noma'lum",
            "proof_url":   r.proof_image_url,
            "status":      r.status,
            "created_at":  r.created_at.isoformat() if r.created_at else None,
        }
        for r in reqs
    ]


@router.post("/approve/{request_id}")
def approve_payment(
    request_id: int,
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    req = db.query(models.SubscriptionRequest).options(
        joinedload(models.SubscriptionRequest.store)
    ).filter(models.SubscriptionRequest.id == request_id).first()
    if not req:                      raise HTTPException(404, "So'rov topilmadi")
    if req.status != "pending":      raise HTTPException(400, f"Holat: '{req.status}'")
    store = req.store
    if not store:                    raise HTTPException(404, "Do'kon topilmadi")

    now        = now_tashkent()
    start_date = store.subscription_expires_at if (store.subscription_expires_at and store.subscription_expires_at > now) else now
    new_exp    = start_date + relativedelta(months=req.plan_months)

    store.subscription_expires_at = new_exp
    store.payment_status          = "active"
    store.is_active               = True
    req.status                    = "approved"
    req.reviewed_at               = now

    _sync_block(db, store)
    db.commit()

    logger.info(f"[APPROVE] Store #{store.id} → {new_exp.date()}")
    return {"status": "success", "message": f"{store.name} — {req.plan_months} oy uzaytirildi", "expires_at": new_exp.isoformat()}


@router.post("/reject/{request_id}")
def reject_payment(
    request_id: int,
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    req = db.query(models.SubscriptionRequest).options(
        joinedload(models.SubscriptionRequest.store)
    ).filter(models.SubscriptionRequest.id == request_id).first()
    if not req:                 raise HTTPException(404, "So'rov topilmadi")
    if req.status != "pending": raise HTTPException(400, f"Holat: '{req.status}'")

    req.status      = "rejected"
    req.reviewed_at = now_tashkent()
    store = req.store
    if store:
        now = now_tashkent()
        if store.subscription_expires_at and store.subscription_expires_at < now:
            # ✅ is_active o'zgartirilmaydi — aks holda egasi kirib qayta to'lay olmaydi (402 yetarli)
            store.payment_status = "expired"
        else:
            store.payment_status = "active"
    db.commit()
    return {"status": "success", "message": "So'rov rad etildi"}


# ═══════════════════════════════════════════════════════════════
# DO'KONLAR
# ═══════════════════════════════════════════════════════════════

@router.get("/stores")
def get_stores(
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    stores     = db.query(models.Store).order_by(models.Store.created_at.desc()).all()
    emp_counts = dict(
        db.query(models.Employee.store_id, func.count(models.Employee.id))
        .filter(models.Employee.is_active == True)
        .group_by(models.Employee.store_id).all()
    )
    now = now_tashkent()
    prod_counts = dict(db.query(models.Product.store_id, func.count(models.Product.id))
                       .filter(models.Product.is_deleted == False).group_by(models.Product.store_id).all())
    # Faollik: faqat cheklar SONI va oxirgi sotuv vaqti (do'kon savdosi summasi ko'rsatilmaydi)
    sales_7d = dict(db.query(models.Sale.store_id, func.count(models.Sale.id))
                    .filter(models.Sale.created_at >= now - relativedelta(days=7)).group_by(models.Sale.store_id).all())
    last_sale = dict(db.query(models.Sale.store_id, func.max(models.Sale.created_at)).group_by(models.Sale.store_id).all())
    return [
        {
            "product_count":  prod_counts.get(s.id, 0),
            "sales_7d":       sales_7d.get(s.id, 0),
            "last_sale_at":   last_sale[s.id].isoformat() if last_sale.get(s.id) else None,
            "id":             s.id,
            "name":           s.name,
            "phone":          s.phone,
            "address":        s.address,
            "is_active":      s.is_active,
            "emp_count":      emp_counts.get(s.id, 0),
            "payment_status": s.payment_status,
            "expires_at":     s.subscription_expires_at.isoformat() if s.subscription_expires_at else None,
            "days_left":      (s.subscription_expires_at - now).days if s.subscription_expires_at else None,
            "created_at":     s.created_at.isoformat() if s.created_at else None,
        }
        for s in stores
    ]


@router.get("/stores/{store_id}")
def get_store(
    store_id: int,
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    s = db.query(models.Store).filter(models.Store.id == store_id).first()
    if not s: raise HTTPException(404, "Do'kon topilmadi")
    now = now_tashkent()
    return {
        "id": s.id, "name": s.name, "phone": s.phone, "address": s.address,
        "is_active": s.is_active, "payment_status": s.payment_status,
        "expires_at": s.subscription_expires_at.isoformat() if s.subscription_expires_at else None,
        "days_left": (s.subscription_expires_at - now).days if s.subscription_expires_at else None,
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


@router.get("/stores/{store_id}/employees")
def get_store_employees(
    store_id: int,
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    if not db.query(models.Store).filter(models.Store.id == store_id).first():
        raise HTTPException(404, "Do'kon topilmadi")
    emps = db.query(models.Employee).filter(models.Employee.store_id == store_id).all()
    return [
        {"id": e.id, "full_name": e.full_name, "username": e.username,
         "role": e.role.value if hasattr(e.role, "value") else str(e.role),
         "is_active": e.is_active,
         "created_at": e.created_at.isoformat() if e.created_at else None}
        for e in emps
    ]


@router.patch("/stores/{store_id}/toggle")
def toggle_store(
    store_id: int,
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    s = db.query(models.Store).filter(models.Store.id == store_id).first()
    if not s: raise HTTPException(404, "Do'kon topilmadi")
    # ✅ Xodimlarga tegilmaydi: do'kon bloklangani har bir so'rovda va kirishda tekshiriladi.
    # (Avval blokdan chiqarishda do'kon egasi ataylab bloklagan kassirlar ham ochilib ketardi.)
    s.is_active = not s.is_active
    if s.is_active:
        _sync_block(db, s)   # eski versiyada bloklanganda o'chirilgan admin qayta ochiladi
    db.commit()
    return {"status": "success", "is_active": s.is_active,
            "message": f"Do'kon {'faollashtirildi' if s.is_active else 'bloklandi'}"}


@router.post("/stores/{store_id}/extend")
def extend_store(
    store_id: int,
    data:     dict,
    db:       Session         = Depends(get_db),
    admin:    models.Employee = Depends(verify_super_admin),
):
    s = db.query(models.Store).filter(models.Store.id == store_id).first()
    if not s: raise HTTPException(404, "Do'kon topilmadi")
    months = int(data.get("months", 0))
    if months <= 0: raise HTTPException(400, "months musbat bo'lsin")
    now        = now_tashkent()
    start      = s.subscription_expires_at if (s.subscription_expires_at and s.subscription_expires_at > now) else now
    s.subscription_expires_at = start + relativedelta(months=months)
    s.payment_status = "active"; s.is_active = True
    _sync_block(db, s); db.commit()
    logger.info(f"[EXTEND] Store #{store_id} +{months} oy — reason: {data.get('reason','—')}")
    return {"status": "success", "expires_at": s.subscription_expires_at.isoformat()}


def _delete_store_data(db: Session, store_id: int) -> None:
    """
    Do'konning BARCHA ma'lumotlari — bog'liqlik tartibida (avval bolalar).
    Avval faqat xodimlar o'chirilardi va savdosi bor do'konda FOREIGN KEY xatosi (500) chiqardi.
    """
    M = models
    # Umumiy bazadagi takliflari ham olib tashlanadi va katalog qayta hisoblanadi
    codes = [b for (b,) in db.query(M.CatalogContribution.barcode).filter(M.CatalogContribution.store_id == store_id)]
    db.query(M.CatalogContribution).filter(M.CatalogContribution.store_id == store_id).delete(synchronize_session=False)
    db.flush()
    for code in codes:
        catalog.recompute(db, code)
    sales     = db.query(M.Sale.id).filter(M.Sale.store_id == store_id)
    customers = db.query(M.Customer.id).filter(M.Customer.store_id == store_id)
    suppliers = db.query(M.Supplier.id).filter(M.Supplier.store_id == store_id)
    steps = [
        db.query(M.SaleReturn).filter(M.SaleReturn.sale_id.in_(sales)),
        db.query(M.SaleItem).filter(M.SaleItem.sale_id.in_(sales)),
        db.query(M.DebtPayment).filter(M.DebtPayment.customer_id.in_(customers)),
        db.query(M.SupplierPayment).filter(M.SupplierPayment.supplier_id.in_(suppliers)),
        db.query(M.SupplyBatch).filter(M.SupplyBatch.store_id == store_id),
        db.query(M.StockAdjustment).filter(M.StockAdjustment.store_id == store_id),
        db.query(M.AIProductScan).filter(M.AIProductScan.store_id == store_id),
        db.query(M.Expense).filter(M.Expense.store_id == store_id),
        db.query(M.Sale).filter(M.Sale.store_id == store_id),
        db.query(M.Product).filter(M.Product.store_id == store_id),
        db.query(M.Category).filter(M.Category.store_id == store_id),
        db.query(M.Customer).filter(M.Customer.store_id == store_id),
        db.query(M.Supplier).filter(M.Supplier.store_id == store_id),
        db.query(M.SubscriptionRequest).filter(M.SubscriptionRequest.store_id == store_id),
        db.query(M.Employee).filter(M.Employee.store_id == store_id),
    ]
    for q in steps:
        q.delete(synchronize_session=False)


@router.delete("/stores/{store_id}")
def delete_store(
    store_id: int,
    db:       Session         = Depends(get_db),
    admin:    models.Employee = Depends(verify_super_admin),
):
    s = db.query(models.Store).filter(models.Store.id == store_id).first()
    if not s: raise HTTPException(404, "Do'kon topilmadi")
    name = s.name
    _delete_store_data(db, store_id)
    db.delete(s); db.commit()
    logger.info(f"[DELETE] Store #{store_id} '{name}'")
    return {"status": "success", "message": f"'{name}' o'chirildi"}


@router.post("/login-as-store/{store_id}")
def login_as_store(
    store_id: int,
    request:  Request,
    db:       Session         = Depends(get_db),
    admin:    models.Employee = Depends(verify_super_admin),
):
    """Do'konga superadmin sifatida kirish (support)"""
    target = db.query(models.Employee).filter(
        models.Employee.store_id == store_id,
        models.Employee.role     == models.EmployeeRole.admin,
        models.Employee.is_active== True,
    ).first()
    if not target: raise HTTPException(404, "Bu do'konda faol admin topilmadi")

    # ✅ Kirish javobi bilan bir xil shakl (user_info) — avval "employee" qaytarilardi va
    # kassa do'kon ID'sisiz qolardi
    from app.api.auth import _make_token_response
    resp = _make_token_response(target, request, label="SuperAdmin (support)")
    resp["user_info"]["full_name"] = f"SUPPORT: {target.full_name}"
    resp["user_info"]["impersonated"] = True
    logger.warning(f"[IMPERSONATE] Admin #{admin.id} → Store #{store_id} '{target.username}'")
    return resp


@router.post("/run-expiry-check")
def run_expiry_check(
    db:    Session         = Depends(get_db),
    admin: models.Employee = Depends(verify_super_admin),
):
    """Muddati tugagan do'konlarni bulk bloklash (cron job uchun)"""
    now     = now_tashkent()
    expired = db.query(models.Store).filter(
        models.Store.subscription_expires_at < now,
        models.Store.payment_status != "pending",
        models.Store.is_active       == True,
    ).all()
    count = 0
    for s in expired:
        # is_active o'zgartirilmaydi — aks holda egasi kirib to'lay olmaydi
        s.payment_status = "expired"
        _sync_block(db, s)
        count += 1
    db.commit()
    logger.info(f"[EXPIRY] {count} ta do'kon bloklandi")
    return {"status": "success", "blocked_stores": count, "checked_at": now.isoformat()}

# ═══════════════════════════════════════════════════════════════
# UMUMIY MAHSULOT BAZASI (katalog)
# ═══════════════════════════════════════════════════════════════

class CatalogPatch(BaseModel):
    name:          Optional[str] = Field(None, max_length=255)
    unit_type:     Optional[str] = None
    category_name: Optional[str] = Field(None, max_length=100)
    status:        Optional[str] = None


@router.get("/catalog")
def catalog_list(
    status: str = "all",
    q: str = "",
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    _: models.Employee = Depends(verify_super_admin),
):
    limit = max(1, min(limit, 200))
    base = db.query(models.CatalogProduct)
    counts = {s: c for s, c in db.query(models.CatalogProduct.status, func.count()).group_by(models.CatalogProduct.status)}
    qry = base
    if status in catalog.STATUSES:
        qry = qry.filter(models.CatalogProduct.status == status)
    q = q.strip()
    if q:
        like = f"%{q}%"
        qry = qry.filter((models.CatalogProduct.name.ilike(like)) | (models.CatalogProduct.barcode.like(like)))
    total = qry.count()
    items = (qry.order_by(models.CatalogProduct.store_count.desc(), models.CatalogProduct.updated_at.desc())
             .offset(max(0, offset)).limit(limit).all())
    return {
        "total": total,
        "counts": {s: counts.get(s, 0) for s in ("pending", "verified", "hidden")},
        "items": [catalog.to_admin_dict(i) for i in items],
    }


def _catalog_item(db: Session, item_id: int) -> models.CatalogProduct:
    item = db.get(models.CatalogProduct, item_id)
    if not item:
        raise HTTPException(404, "Katalogda topilmadi")
    return item


@router.get("/catalog/{item_id}")
def catalog_detail(item_id: int, db: Session = Depends(get_db), _: models.Employee = Depends(verify_super_admin)):
    item = _catalog_item(db, item_id)
    rows = (db.query(models.CatalogContribution, models.Store.name)
            .join(models.Store, models.Store.id == models.CatalogContribution.store_id)
            .filter(models.CatalogContribution.barcode == item.barcode)
            .order_by(models.CatalogContribution.created_at).all())
    return {
        **catalog.to_admin_dict(item),
        "contributions": [
            {"store_id": c.store_id, "store_name": sname, "name": c.name, "unit_type": c.unit_type,
             "category_name": c.category_name}
            for c, sname in rows
        ],
    }


@router.patch("/catalog/{item_id}")
def catalog_update(item_id: int, data: CatalogPatch, db: Session = Depends(get_db),
                   _: models.Employee = Depends(verify_super_admin)):
    item = _catalog_item(db, item_id)
    d = data.model_dump(exclude_unset=True)
    if "name" in d:
        name = (d["name"] or "").strip()
        if not name:
            raise HTTPException(400, "Nom bo'sh bo'lmasin")
        item.name = name
    if "unit_type" in d:
        if d["unit_type"] not in catalog.UNITS:
            raise HTTPException(400, "Noto'g'ri o'lchov birligi")
        item.unit_type = d["unit_type"]
    if "category_name" in d:
        item.category_name = (d["category_name"] or "").strip() or None
    if any(k in d for k in ("name", "unit_type", "category_name")):
        item.locked = True
    if "status" in d:
        if d["status"] not in catalog.STATUSES:
            raise HTTPException(400, "Noto'g'ri holat")
        item.status = d["status"]
        item.locked = True
    item.updated_at = now_tashkent()
    db.commit(); db.refresh(item)
    return catalog.to_admin_dict(item)


@router.post("/catalog/{item_id}/unlock")
def catalog_unlock(item_id: int, db: Session = Depends(get_db), _: models.Employee = Depends(verify_super_admin)):
    """Qo'lda tahrirni bekor qilish — yana do'konlar takliflaridan hisoblanadi."""
    item = _catalog_item(db, item_id)
    item.locked = False
    if item.status == "hidden":
        item.status = "pending"
    barcode = item.barcode
    db.flush()
    item = catalog.recompute(db, barcode)
    db.commit()
    if item is None:
        return {"deleted": True}
    db.refresh(item)
    return catalog.to_admin_dict(item)


class CatalogCreate(BaseModel):
    barcode:       str = Field(max_length=20)
    name:          str = Field(max_length=255)
    unit_type:     str = "dona"
    category_name: Optional[str] = Field(None, max_length=100)


@router.post("/catalog", status_code=201)
def catalog_create(data: CatalogCreate, db: Session = Depends(get_db), _: models.Employee = Depends(verify_super_admin)):
    """Umumiy bazaga qo'lda mahsulot qo'shish — darhol tasdiqlangan."""
    code, name = data.barcode.strip(), " ".join(data.name.split())
    if not catalog.is_global_barcode(code):
        raise HTTPException(400, "Shtrix-kod noto'g'ri: zavod kodi bo'lsin (8, 12, 13 yoki 14 raqam)")
    if not name:
        raise HTTPException(400, "Nomini yozing")
    if data.unit_type not in catalog.UNITS:
        raise HTTPException(400, "Noto'g'ri o'lchov birligi")
    if db.query(models.CatalogProduct.id).filter(models.CatalogProduct.barcode == code).first():
        raise HTTPException(409, "Bu kod bazada bor — qidiruvdan topib tahrirlang")
    item = models.CatalogProduct(barcode=code, name=name, unit_type=data.unit_type, status="verified", locked=True,
                                 category_name=(data.category_name or "").strip() or None, store_count=0)
    db.add(item); db.commit(); db.refresh(item)
    return catalog.to_admin_dict(item)


class CatalogBulk(BaseModel):
    ids:    list[int] = Field(min_length=1, max_length=500)
    status: str


@router.post("/catalog/bulk")
def catalog_bulk(data: CatalogBulk, db: Session = Depends(get_db), _: models.Employee = Depends(verify_super_admin)):
    """Bir nechta yozuvni birdaniga tasdiqlash yoki yashirish."""
    if data.status not in ("verified", "hidden"):
        raise HTTPException(400, "Noto'g'ri holat")
    n = (db.query(models.CatalogProduct).filter(models.CatalogProduct.id.in_(data.ids))
         .update({"status": data.status, "locked": True, "updated_at": now_tashkent()}, synchronize_session=False))
    db.commit()
    return {"updated": n}


@router.post("/catalog/rebuild")
def catalog_rebuild(db: Session = Depends(get_db), _: models.Employee = Depends(verify_super_admin)):
    """Barcha do'konlardagi mavjud tovarlardan katalogni yig'ish."""
    return catalog.rebuild(db)
