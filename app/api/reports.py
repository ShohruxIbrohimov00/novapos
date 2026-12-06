"""
NovaPOS — Reports Router v2.0
================================
Tuzatilgan:
  ✅ get_current_employee — dependencies.py dan import
  ✅ create_expense — crud.create_expense (created_by saqlanadi)
  ✅ get_dashboard — payment_method faqat enum qiymatlari (karta/click yo'q)
  ✅ get_time_range — helper funksiya saqland
  ✅ top_products — qaytarilganlar hisobga olinadi (eski kod yaxshi edi)
  ✅ get_expenses — crud.get_store_expenses
"""

from fastapi import APIRouter, Depends, HTTPException, Query, Body
from sqlalchemy.orm import Session
from sqlalchemy import func, desc
from typing import Optional
from datetime import datetime, timezone, date, time, timedelta
from app.audit import audit, audit_commit, fmt_money, fmt_qty
from app.websocket_manager import ws_manager, WSEvent
from app import models, crud, schemas, cashbook
from app.database import lock_store
from app.money import som
from app.database import get_db
from app.dependencies import get_current_employee
from app.timezone_utils import now_tashkent

def _admin_only(employee: models.Employee) -> None:
    """✅ Foyda, chiqim va hisobotlar faqat do'kon egasi (admin) uchun"""
    role = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    if role not in ("admin", "super_admin"):
        raise HTTPException(403, "Hisobotlar faqat admin uchun")


router = APIRouter(tags=["Reports"])


# ─── Helper ───────────────────────────────────────────────────
def _time_range(
    period:     str,
    start_date: Optional[date] = None,
    end_date:   Optional[date] = None,
) -> tuple[datetime, datetime]:
    # UTC emas, aynan Toshkent vaqtini olamiz
    tz_now = now_tashkent() 
    
    if start_date:
        actual_end = end_date if end_date else start_date
        # Sanalarni datetime ga o'girishda vaqt zonasi bilan o'giramiz
        return (
            datetime.combine(start_date, time.min).replace(tzinfo=None), # SQLite uchun
            datetime.combine(actual_end, time.max).replace(tzinfo=None),
        )

    if period == "week":
        return tz_now - timedelta(days=7), tz_now
    
    if period == "month":
        start = tz_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return start, tz_now
        
    # DEFAULT: TODAY (Bugun 00:00 dan hozirgacha)
    # Toshkent vaqti bo'yicha bugunni boshlanishini topamiz
    today_start = tz_now.replace(hour=0, minute=0, second=0, microsecond=0)
    
    # Muhim: Agar bazada vaqtlar UTC bo'lsa, solishtirishda muammo bo'lmasligi uchun
    # tzinfo'ni olib tashlaymiz (SQLite bilan ishlashda bu xavfsizroq)
    return today_start.replace(tzinfo=None), tz_now.replace(tzinfo=None)

# ─── Endpoints ────────────────────────────────────────────────

@router.get("/dashboard")
def get_dashboard(
    period:     str           = "today",
    start_date: Optional[date]= Query(None),
    end_date:   Optional[date]= Query(None),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    _admin_only(employee)
    start_dt, end_dt = _time_range(period, start_date, end_date)
    store_id = employee.store_id

    # ✅ Savdo, foyda va pul oqimi — cashbook: qaytarish o'z sanasi bilan ayiriladi
    t = cashbook.period_totals(db, store_id, start_dt, end_dt)

    # Ombor qiymati
    inv = db.query(
        func.coalesce(func.sum(models.Product.quantity * models.Product.price_in),  0).label("cost"),
        func.coalesce(func.sum(models.Product.quantity * models.Product.price_out), 0).label("sales_val"),
    ).filter(
        models.Product.store_id   == store_id,
        models.Product.is_deleted == False,
    ).first()

    # Chiqimlar
    expenses_sum = db.query(
        func.coalesce(func.sum(models.Expense.amount), 0)
    ).filter(
        models.Expense.store_id   == store_id,
        models.Expense.created_at >= start_dt,
        models.Expense.created_at <= end_dt,
    ).scalar() or 0.0

    # ✅ Ombor zarari: kamomad (inventarizatsiya, shikast, tuzatish) − ortiqcha, tannarxda.
    # Ta'minotchiga qaytarish zarar emas — hisobga olinmaydi.
    SA = models.StockAdjustment
    adj = db.query(SA.difference, SA.cost_price).filter(
        SA.store_id == store_id, SA.created_at >= start_dt, SA.created_at <= end_dt,
        SA.reason != models.AdjustmentReason.return_item,
    ).all()
    stock_short = sum(-d * (c or 0) for d, c in adj if d < 0)
    stock_over  = sum(d * (c or 0) for d, c in adj if d > 0)
    stock_loss  = som(stock_short - stock_over)

    # Ta'minotchi qarzi
    supplier_debt = db.query(
        func.coalesce(func.sum(models.Supplier.current_debt), 0)
    ).filter(models.Supplier.store_id == store_id).scalar() or 0.0

    # Mijoz qarzi
    customer_debt = db.query(
        func.coalesce(func.sum(models.Customer.current_debt), 0)
    ).filter(
        models.Customer.store_id  == store_id,
        models.Customer.is_active == True,
    ).scalar() or 0.0

    return {
        "total_sales":       t["net_sales"],          # sof savdo (qaytarishlar ayirilgan)
        "gross_sales":       t["gross_sales"],
        "total_profit":      t["profit"],
        "sales_count":       t["sales_count"],
        "cash":              t["cash_in"],            # kassaga tushgan naqd (qaytarilgan naqd ayirilgan)
        "card":              t["card_in"],
        "debt":              t["debt_given"],         # shu davrda qarzga berilgan
        "returns":           t["returns"],
        "inventory_cost":    som(float(inv.cost)),
        "potential_profit":  som(float(inv.sales_val) - float(inv.cost)),
        "expenses":          som(float(expenses_sum)),
        "supplier_debt":     som(float(supplier_debt)),
        "customer_debt":     som(float(customer_debt)),
        "stock_loss":        stock_loss,              # ombor zarari (minus — ortiqcha chiqqan)
        "net_profit":        som(t["profit"] - float(expenses_sum) - stock_loss),
    }


@router.get("/export")
def export_report(
    start_date: date           = Query(...),
    end_date:   date           = Query(...),
    lang:       str            = Query("uz", pattern="^(uz|ru)$"),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Hisobot → Excel (.xlsx): xulosa, sotuvlar, tovarlar, chiqimlar, smenalar, qarzdorlar, ombor qoldig'i"""
    from fastapi.responses import Response
    from app.report_export import build_report_xlsx
    _admin_only(employee)
    if end_date < start_date:
        raise HTTPException(400, "Tugash sanasi boshlanishidan oldin bo'lmasin")
    if (end_date - start_date).days > 400:
        raise HTTPException(400, "Bir yo'la ko'pi bilan 1 yillik hisobot chiqarish mumkin")
    data = build_report_xlsx(db, employee, start_date, end_date, lang)
    name = f"novapos_{'otchet' if lang == 'ru' else 'hisobot'}_{start_date:%Y%m%d}-{end_date:%Y%m%d}.xlsx"
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/top-products")
def get_top_products(
    period:     str           = "today",
    start_date: Optional[date]= Query(None),
    end_date:   Optional[date]= Query(None),
    limit:      int           = Query(10, le=50),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    _admin_only(employee)
    start_dt, end_dt = _time_range(period, start_date, end_date)
    store_id = employee.store_id

    # Davrda sotilgan (chek sanasi bo'yicha) − davrda qaytarilgan (qaytarish sanasi bo'yicha)
    SI, S, R = models.SaleItem, models.Sale, models.SaleReturn
    agg: dict = {}
    for pid, name, qty, amount, profit in db.query(
        SI.product_id, SI.product_name, func.sum(SI.quantity), func.sum(SI.final_amount), func.sum(SI.item_profit),
    ).join(S).filter(
        S.store_id == store_id, S.created_at >= start_dt, S.created_at <= end_dt,
    ).group_by(SI.product_id, SI.product_name):
        a = agg.setdefault(pid, {"name": name, "quantity": 0.0, "total_amount": 0.0, "total_profit": 0.0})
        a["quantity"] += float(qty or 0); a["total_amount"] += float(amount or 0); a["total_profit"] += float(profit or 0)
    for pid, name, qty, refund, cost in db.query(
        R.product_id, R.product_name, func.sum(R.quantity), func.sum(R.refund_amount), func.sum(R.cost_amount),
    ).join(S, S.id == R.sale_id).filter(
        S.store_id == store_id, R.created_at >= start_dt, R.created_at <= end_dt,
    ).group_by(R.product_id, R.product_name):
        a = agg.setdefault(pid, {"name": name, "quantity": 0.0, "total_amount": 0.0, "total_profit": 0.0})
        a["quantity"] -= float(qty or 0); a["total_amount"] -= float(refund or 0)
        a["total_profit"] -= float(refund or 0) - float(cost or 0)

    results = [
        {"name": a["name"], "quantity": round(a["quantity"], 3),
         "total_amount": som(a["total_amount"]), "total_profit": som(a["total_profit"])}
        for a in agg.values() if a["quantity"] > 0.0005
    ]
    results.sort(key=lambda x: x["quantity"], reverse=True)
    return results[:limit]


@router.get("/debtors")
def get_debtors(
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Qarzdor mijozlar"""
    from app.api.customers import _fmt as _cfmt
    return [_cfmt(c) for c in crud.get_customers_with_debt(db, employee.store_id)]


@router.post("/expenses", status_code=201)
async def create_expense(
    amount:   float           = Body(..., gt=0),
    category: str             = Body(...),
    notes:    Optional[str]   = Body(None),
    payment_method: str       = Body("naqd", pattern="^(naqd|plastik)$"),
    from_cash: bool           = Body(False),     # kassadan (smenadagi naqddan) to'landi
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Chiqim qo'shish va barchaga xabar berish. ✅ Faqat admin.
    from_cash — pul kassadan olindi: smenaning kutilgan naqdidan ayiriladi (Z-hisobot to'g'ri chiqadi)."""
    role = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    if role not in ("admin", "super_admin"):
        raise HTTPException(403, "Chiqimni faqat admin qo'sha oladi")
    category = (category or "").strip()[:100] or "Boshqa"
    data = schemas.ExpenseCreate(amount=som(amount), category=category, notes=notes)
    lock_store(db, employee.store_id)
    shift_id = None
    if from_cash:
        if payment_method != "naqd":
            raise HTTPException(400, "Kassadan faqat naqd to'lanadi")
        try:
            shift_id = cashbook.cash_shift_for_payment(db, employee, data.amount).id
        except ValueError as e:
            raise HTTPException(400, str(e))
    exp  = crud.create_expense(db, data, employee.store_id, employee.id, payment_method=payment_method, shift_id=shift_id)
    audit_commit(db, employee, "expense.create",
                 f"Chiqim: {exp.category} {fmt_money(exp.amount)} so'm ({'kassadan' if shift_id else payment_method})"
                 + (f" — {exp.notes}" if exp.notes else ""), entity="expense", entity_id=exp.id)
    
    # WebSocket orqali xabar yuboramiz (Analitika yangilanishi uchun)
    await ws_manager.broadcast(
        store_id=employee.store_id,
        event="expense_added",
        data={"amount": exp.amount, "category": exp.category}
    )
    
    return {
        "id":         exp.id,
        "amount":     exp.amount,
        "category":   exp.category,
        "notes":      exp.notes,
        "payment_method": exp.payment_method,
        "from_cash":  exp.shift_id is not None,
        "created_at": exp.created_at.isoformat() if exp.created_at else None,
    }

@router.get("/expenses-list")
def get_expenses(
    period:     str           = "today",
    start_date: Optional[date]= Query(None),
    end_date:   Optional[date]= Query(None),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    _admin_only(employee)
    start_dt, end_dt = _time_range(period, start_date, end_date)
    expenses = crud.get_store_expenses(db, employee.store_id, start_dt, end_dt)
    return [
        {
            "id":         e.id,
            "amount":     e.amount,
            "category":   e.category,
            "notes":      e.notes,
            "payment_method": e.payment_method or "naqd",
            "from_cash":  e.shift_id is not None,
            "created_at": e.created_at.isoformat() if e.created_at else None,
        }
        for e in expenses
    ]


@router.delete("/expenses/{expense_id}")
def delete_expense(
    expense_id: int,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    _admin_only(employee)
    exp = db.query(models.Expense).filter(
        models.Expense.id       == expense_id,
        models.Expense.store_id == employee.store_id,
    ).first()
    if not exp:
        raise HTTPException(404, "Chiqim topilmadi")
    if exp.shift_id:
        sh = db.query(models.CashShift).filter(models.CashShift.id == exp.shift_id).first()
        if sh and sh.closed_at:
            raise HTTPException(400, "Bu chiqim yopilgan smenaga tegishli (Z-hisobot) — o'chirib bo'lmaydi")
    audit(db, employee, "expense.delete", f"Chiqim o'chirildi: {exp.category} {fmt_money(exp.amount)} so'm",
          entity="expense", entity_id=exp.id)
    db.delete(exp)
    db.commit()
    return {"message": "Chiqim o'chirildi"}