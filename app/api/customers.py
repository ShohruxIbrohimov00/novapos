"""
NovaPOS — Customers Router v2.0
=================================
Tuzatilgan:
  ✅ get_current_employee — dependencies.py dan import (auth.py emas)
  ✅ get_customers — crud.search_customers, qarzga ko'ra sort
  ✅ get_customer_history — crud.get_customer_history (barcha sotuvlar)
  ✅ N+1 yo'q — item.product_name denormalized
  ✅ pay_debt — crud.create_debt_payment
  ✅ update_customer — yangi endpoint
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from typing import Optional

from app.audit import audit, audit_commit, fmt_money, fmt_qty
from app import cashbook, models, crud, schemas
from app.money import som
from app.database import get_db
from app.dependencies import get_current_employee

router = APIRouter(tags=["Customers"])


# ─── Helper ───────────────────────────────────────────────────
def _fmt(c: models.Customer) -> dict:
    return {
        "id":                 c.id,
        "store_id":           c.store_id,
        "full_name":          c.full_name,
        "page_number":        c.page_number,
        "phone":              c.phone,
        "address":            c.address,
        "notes":              c.notes,
        "current_debt":       som(c.current_debt     or 0),
        "total_debt_given":   som(c.total_debt_given or 0),
        "total_debt_paid":    som(c.total_debt_paid  or 0),
        "is_active":          c.is_active,
        "created_at":         c.created_at.isoformat()         if c.created_at         else None,
        "last_purchase_date": c.last_purchase_date.isoformat() if c.last_purchase_date else None,
    }


def _check_store(c: models.Customer, store_id: int) -> None:
    if not c or c.store_id != store_id:
        raise HTTPException(404, "Mijoz topilmadi")


# ─── Endpoints ────────────────────────────────────────────────

@router.get("/")
def get_customers(
    search:   Optional[str] = None,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """
    Barcha mijozlar — qarzga ko'ra saralangan.
    ?search=Ali  →  ism yoki telefon bo'yicha filter
    """
    customers = crud.search_customers(db, employee.store_id, search or "")
    s = (search or "").strip()
    # Bet raqami yozilgan bo'lsa — aynan shu bet birinchi, qolganlari qarzga ko'ra
    customers.sort(key=lambda c: (0 if s.isdigit() and c.page_number == int(s) else 1, -(c.current_debt or 0)))
    return [_fmt(c) for c in customers]


@router.post("/", status_code=201)
def create_customer(
    data:     schemas.CustomerCreate,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Yangi mijoz qo'shish. Bet raqami berilmasa — keyingi bo'sh bet."""
    try:
        return _fmt(crud.create_customer(db, data, employee.store_id))
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.get("/next-page")
def next_page(db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee)):
    """Yangi mijoz uchun daftardagi keyingi bo'sh bet"""
    return {"page_number": crud.next_customer_page(db, employee.store_id)}


@router.get("/search")
def search_customers(
    q:        str             = Query(..., min_length=1),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Qidiruv — ism yoki telefon"""
    return [_fmt(c) for c in crud.search_customers(db, employee.store_id, q)]


@router.get("/debtors")
def get_debtors(
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Faqat qarzdor mijozlar — eng katta qarzdan boshlab"""
    return [_fmt(c) for c in crud.get_customers_with_debt(db, employee.store_id)]


@router.post("/payment")
def pay_debt(
    payment:  schemas.DebtPaymentCreate,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """
    Mijoz qarzini to'lash.
    ✅ crud.create_debt_payment — qarz to'g'ri kamaytiriladi
    """
    c = crud.get_customer(db, payment.customer_id)
    _check_store(c, employee.store_id)

    if payment.amount <= 0:
        raise HTTPException(400, "Summa 0 dan katta bo'lishi kerak")

    try:
        crud.create_debt_payment(db, payment, employee.id,
                                 shift_id=getattr(cashbook.get_open_shift(db, employee.id), 'id', None))
    except ValueError as e:
        raise HTTPException(400, str(e))

    db.refresh(c)
    return _fmt(c)


@router.get("/{customer_id}")
def get_customer(
    customer_id: int,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    c = crud.get_customer(db, customer_id)
    _check_store(c, employee.store_id)
    return _fmt(c)


@router.patch("/{customer_id}")
def update_customer(
    customer_id: int,
    data:        schemas.CustomerUpdate,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    c = crud.get_customer(db, customer_id)
    _check_store(c, employee.store_id)
    if data.page_number is not None:
        try:
            crud.check_customer_page(db, employee.store_id, data.page_number, exclude_id=customer_id)
        except ValueError as e:
            raise HTTPException(400, str(e))
    if data.page_number is not None and data.page_number != c.page_number:
        audit(db, employee, "customer.page", f"{c.full_name}: daftar beti {c.page_number or '—'} → {data.page_number}",
              entity="customer", entity_id=c.id)
    updated = crud.update_customer(db, customer_id, data)
    return _fmt(updated)



@router.get("/{customer_id}/history")
def get_customer_history(
    customer_id: int,
    limit:       int          = Query(50, le=200),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """
    Mijoz tarixi — barcha sotuvlar + qarz to'lovlari.
    ✅ crud.get_customer_history — birlashtirilgan, sanaga ko'ra tartib.
    ✅ N+1 yo'q — item.product_name (denormalized) ishlatiladi.
    """
    c = crud.get_customer(db, customer_id)
    _check_store(c, employee.store_id)
    return crud.get_customer_history(db, customer_id, limit)


@router.get("/{customer_id}/ledger")
def get_customer_ledger(
    customer_id: int,
    start_date:  Optional[str] = None,
    end_date:    Optional[str] = None,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """
    Qarz daftari — davr bo'yicha (sukut: shu oy). Hech narsa o'chirilmaydi: istalgan oyni ko'rish mumkin.
    Har yozuvdan keyingi qarz qoldig'i bilan. Qoldiq mijozning joriy qarzidan orqaga hisoblanadi —
    eski ma'lumotlarda ham davr boshi/oxiri to'g'ri chiqadi.
      debt    — nasiya chek (qarzga yozilgan qismi)
      payment — qarz to'lovi
      return  — qaytarish/bekor qilish bilan qarzdan ayirilgani
    """
    from datetime import datetime, timedelta
    c = crud.get_customer(db, customer_id)
    _check_store(c, employee.store_id)
    try:
        today = datetime.now()
        start = datetime.strptime(start_date, "%Y-%m-%d") if start_date else today.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        end   = (datetime.strptime(end_date, "%Y-%m-%d") if end_date else today) + timedelta(days=1)   # tugash kuni ham kiradi
    except ValueError:
        raise HTTPException(400, "Sana YYYY-MM-DD bo'lsin")

    events = []        # (sana, qarzga ta'siri, yozuv)
    sales = db.query(models.Sale).filter(models.Sale.customer_id == c.id).all()
    for s in sales:
        debt = som(max(0.0, (s.total_amount or 0) - (s.paid_amount or 0)))
        if debt <= 0:
            continue
        events.append((s.created_at, debt, {
            "type": "debt", "sale_id": s.id, "receipt": crud.receipt_label(s), "amount": som(s.total_amount),
            "upfront": som(s.paid_amount or 0), "debt": debt, "cancelled": bool(s.is_cancelled),
            "employee": s.employee.full_name if s.employee else None,
            "items": [{"name": i.product_name, "qty": i.quantity, "price": i.unit_price} for i in s.items],
        }))
    rets = (db.query(models.SaleReturn).join(models.Sale, models.SaleReturn.sale_id == models.Sale.id)
              .filter(models.Sale.customer_id == c.id, models.SaleReturn.debt_amount > 0).all())
    for r in rets:
        events.append((r.created_at, -som(r.debt_amount), {
            "type": "return", "sale_id": r.sale_id, "receipt": crud.receipt_label(r.sale) if r.sale else None,
            "product": r.product_name, "quantity": r.quantity, "amount": som(r.debt_amount), "cancel": bool(r.is_cancel),
            "employee": r.employee_name,
        }))
    pays = db.query(models.DebtPayment).filter(models.DebtPayment.customer_id == c.id).all()
    for p in pays:
        emp = db.get(models.Employee, p.received_by) if p.received_by else None
        events.append((p.payment_date, -som(p.amount), {
            "type": "payment", "amount": som(p.amount), "note": p.comment,
            "method": p.payment_method.value if hasattr(p.payment_method, "value") else str(p.payment_method),
            "employee": emp.full_name if emp else None,
        }))
    events = [e for e in events if e[0] is not None]
    events.sort(key=lambda e: e[0])

    current = som(c.current_debt or 0)
    after_end   = sum(d for t, d, _ in events if t >= end)
    closing     = som(current - after_end)
    in_period   = [(t, d, row) for t, d, row in events if start <= t < end]
    opening     = som(closing - sum(d for _, d, _ in in_period))

    rows, bal = [], opening
    for t, d, row in in_period:
        bal = som(bal + d)
        rows.append({**row, "date": t.isoformat(), "balance": max(0.0, bal)})
    return {
        "customer": _fmt(c),
        "start": start.strftime("%Y-%m-%d"), "end": (end - timedelta(days=1)).strftime("%Y-%m-%d"),
        "opening": max(0.0, opening), "closing": max(0.0, closing),
        "taken":    som(sum(d for _, d, r in in_period if r["type"] == "debt")),
        "paid":     som(-sum(d for _, d, r in in_period if r["type"] == "payment")),
        "returned": som(-sum(d for _, d, r in in_period if r["type"] == "return")),
        "rows": rows,
    }


@router.delete("/{customer_id}")
def delete_customer(
    customer_id: int,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Soft delete — qarz bo'lsa ruxsat yo'q. ✅ Faqat admin."""
    role = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    if role not in ("admin", "super_admin"):
        raise HTTPException(403, "Mijozni faqat admin o'chira oladi")
    c = crud.get_customer(db, customer_id)
    _check_store(c, employee.store_id)

    if abs(c.current_debt or 0) > 0.01:
        raise HTTPException(400, f"Mijozning {c.current_debt:,.0f} so'm qarzi bor. Avval qarzni yoping.".replace(",", " "))

    audit(db, employee, "customer.delete", f"Mijoz o'chirildi: {c.full_name} ({c.page_number or '—'}-bet)",
          entity="customer", entity_id=c.id)
    c.is_active = False
    c.page_number = None          # bet bo'shaydi — boshqa mijozga berish mumkin
    db.commit()
    return {"message": f"'{c.full_name}' o'chirildi"}