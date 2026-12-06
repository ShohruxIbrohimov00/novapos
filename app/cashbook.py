"""
NovaPOS — Kassa hisobi (smena va davr bo'yicha pul oqimi)
=========================================================
Bitta joyda hisoblanadi, hisobot / sotuv tarixi / smena hisoboti shu yerdan oladi.

Qoidalar:
  • Chek summasi o'zgarmaydi. Qaytarish va bekor qilish — alohida SaleReturn hujjati,
    o'z sanasi va smenasi bilan. Shuning uchun kechagi savdo bugungi qaytarishdan o'zgarmaydi.
  • Sof savdo = davrdagi cheklar − davrdagi qaytarishlar.
  • Kassadagi naqd = boshlang'ich + naqd sotuv + nasiyadagi oldindan to'lov + naqd qarz to'lovi
                     − naqd qaytarish + kiritilgan − olingan.
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app import models
from app.money import som
from app.database import lock_store
from app.timezone_utils import now_tashkent

METHODS = ("naqd", "plastik", "nasiya")


def method_of(v) -> str:
    return v.value if hasattr(v, "value") else str(v)


def _r(x) -> float:
    """Pul — butun so'm (app/money.py)"""
    return som(x)


# ============================================================
# SMENA
# ============================================================

def get_open_shift(db: Session, employee_id: int) -> Optional[models.CashShift]:
    return db.query(models.CashShift).filter(
        models.CashShift.employee_id == employee_id,
        models.CashShift.closed_at.is_(None),
    ).order_by(models.CashShift.opened_at.desc()).first()


def open_shift(db: Session, employee: models.Employee, opening_cash: float,
               auto: bool = False, commit: bool = True) -> models.CashShift:
    lock_store(db, employee.store_id)
    if get_open_shift(db, employee.id):
        raise ValueError("Sizda ochiq smena bor. Avval uni yoping.")
    shift = models.CashShift(
        store_id=employee.store_id, employee_id=employee.id, employee_name=employee.full_name,
        opening_cash=_r(opening_cash), is_auto=auto, opened_at=now_tashkent(),
    )
    db.add(shift)
    if commit:
        db.commit()
        db.refresh(shift)
    else:
        db.flush()
    return shift


def ensure_shift(db: Session, employee: models.Employee) -> Optional[models.CashShift]:
    """Sotuv uchun: ochiq smena bo'lmasa — avtomatik ochiladi (boshlang'ich naqd 0).
    Superadmin (do'konsiz) uchun smena yo'q."""
    if not employee.store_id:
        return None
    return get_open_shift(db, employee.id) or open_shift(db, employee, 0.0, auto=True)


def cash_shift_for_payment(db: Session, employee: models.Employee, amount: float) -> models.CashShift:
    """Kassadan naqd to'lov (chiqim, ta'minotchi): xodimning ochiq smenasi va kassada yetarli naqd bo'lishi shart.
    lock_store dan KEYIN chaqiriladi."""
    shift = get_open_shift(db, employee.id)
    if not shift:
        raise ValueError("Kassadan to'lash uchun smena ochiq bo'lishi kerak (Kassa → Smena)")
    have = shift_report(db, shift)["expected_cash"]
    if _r(amount) > have + 0.01:
        raise ValueError(f"Kassada buncha naqd yo'q: kutilgan qoldiq {have:,.0f} so'm".replace(",", " "))
    return shift


def add_movement(db: Session, shift: models.CashShift, employee: models.Employee,
                 kind: str, amount: float, reason: Optional[str]) -> models.CashMovement:
    lock_store(db, shift.store_id)
    db.refresh(shift)
    if shift.closed_at:
        raise ValueError("Smena yopilgan")
    if kind not in ("in", "out"):
        raise ValueError("Noto'g'ri tur")
    amount = _r(amount)
    if amount <= 0:
        raise ValueError("Summa 0 dan katta bo'lsin")
    if kind == "out":
        have = shift_report(db, shift)["expected_cash"]
        if amount > have + 0.01:
            raise ValueError(f"Kassada buncha naqd yo'q: kutilgan qoldiq {have:,.0f} so'm")
    mv = models.CashMovement(
        store_id=shift.store_id, shift_id=shift.id, kind=kind, amount=amount,
        reason=(reason or "").strip()[:255] or None,
        employee_id=employee.id, employee_name=employee.full_name,
    )
    db.add(mv)
    db.commit()
    db.refresh(mv)
    return mv


def close_shift(db: Session, shift: models.CashShift, employee: models.Employee,
                counted_cash: float, notes: Optional[str]) -> dict:
    lock_store(db, shift.store_id)
    db.refresh(shift)
    if shift.closed_at:
        raise ValueError("Smena allaqachon yopilgan")
    rep = shift_report(db, shift)
    counted = _r(counted_cash)
    shift.closed_at     = now_tashkent()
    shift.closed_by     = employee.id
    shift.expected_cash = rep["expected_cash"]
    shift.counted_cash  = counted
    shift.difference    = _r(counted - rep["expected_cash"])
    shift.notes         = (notes or "").strip() or None
    rep = shift_report(db, shift)          # yopilgan holat bilan
    shift.report_json   = json.dumps(rep, ensure_ascii=False, default=str)
    db.commit()
    return rep


# ============================================================
# HISOB-KITOB
# ============================================================

def _totals(db: Session, sale_filters: list, ret_filters: list, pay_filters: list) -> dict:
    """Umumiy hisob: berilgan filtrlar bo'yicha cheklar, qaytarishlar va qarz to'lovlari."""
    S, R, D = models.Sale, models.SaleReturn, models.DebtPayment

    # Cheklar (bekor qilinganlari ham — ularning bekor qilinishi qaytarish hujjatida)
    by_method = {m: 0.0 for m in METHODS}
    gross = cost = profit = upfront = 0.0
    mixed = 0
    for pm, total, c, p, paid, card, n in db.query(
        S.payment_method, func.sum(S.total_amount), func.sum(S.total_cost),
        func.sum(S.total_profit), func.sum(S.paid_amount), func.sum(S.card_amount), func.count(S.id),
    ).filter(*sale_filters).group_by(S.payment_method):
        m = method_of(pm)
        total = float(total or 0)
        if m == "aralash":
            # Aralash to'lov — naqd va karta qismlari tegishli ustunlarga
            card_part = float(card or 0)
            by_method["plastik"] += card_part
            by_method["naqd"]    += total - card_part
            mixed += n
        else:
            by_method[m] = by_method.get(m, 0.0) + total
        gross += total; cost += float(c or 0); profit += float(p or 0)
        if m == "nasiya":
            upfront += float(paid or 0)
    count = db.query(func.count(S.id)).filter(*sale_filters, S.is_cancelled == False).scalar() or 0  # noqa: E712
    cancelled = db.query(func.count(S.id)).filter(*sale_filters, S.is_cancelled == True).scalar() or 0  # noqa: E712

    # Qaytarishlar
    refund = ret_cost = debt_back = 0.0
    refund_out = {"naqd": 0.0, "plastik": 0.0}
    ret_count = 0
    for rm, rsum, rcost, cash, debt, n in db.query(
        R.refund_method, func.sum(R.refund_amount), func.sum(R.cost_amount),
        func.sum(R.cash_amount), func.sum(R.debt_amount), func.count(R.id),
    ).join(S, S.id == R.sale_id).filter(*ret_filters).group_by(R.refund_method):
        refund += float(rsum or 0); ret_cost += float(rcost or 0); debt_back += float(debt or 0)
        refund_out["plastik" if rm == "plastik" else "naqd"] += float(cash or 0)
        ret_count += n

    # Qarz to'lovlari
    debt_paid = {"naqd": 0.0, "plastik": 0.0}
    for pm, amount in db.query(D.payment_method, func.sum(D.amount)).filter(*pay_filters).group_by(D.payment_method):
        m = method_of(pm)
        debt_paid["plastik" if m == "plastik" else "naqd"] += float(amount or 0)

    cash_in = by_method["naqd"] + upfront + debt_paid["naqd"] - refund_out["naqd"]
    card_in = by_method["plastik"] + debt_paid["plastik"] - refund_out["plastik"]
    debt_given = by_method["nasiya"] - upfront - debt_back

    return {
        "sales_count":     count,
        "cancelled_count": cancelled,
        "gross_sales":     _r(gross),
        "by_method":       {k: _r(v) for k, v in by_method.items()},   # aralash — naqd/plastik ga bo'lingan
        "mixed_count":     mixed,
        "nasiya_upfront":  _r(upfront),
        "returns":         _r(refund),
        "returns_count":   ret_count,
        "returns_cash":    {k: _r(v) for k, v in refund_out.items()},
        "returns_debt":    _r(debt_back),
        "net_sales":       _r(gross - refund),
        "cost":            _r(cost - ret_cost),
        "profit":          _r(profit - (refund - ret_cost)),
        "debt_payments":   {k: _r(v) for k, v in debt_paid.items()},
        "cash_in":         _r(cash_in),
        "card_in":         _r(card_in),
        "debt_given":      _r(debt_given),
    }


def period_totals(db: Session, store_id: int, start: Optional[datetime], end: Optional[datetime],
                  employee_id: Optional[int] = None) -> dict:
    S, R, D = models.Sale, models.SaleReturn, models.DebtPayment
    sf = [S.store_id == store_id]
    rf = [S.store_id == store_id]
    pf = [D.customer_id.in_(db.query(models.Customer.id).filter(models.Customer.store_id == store_id))]
    if start:
        sf.append(S.created_at >= start); rf.append(R.created_at >= start); pf.append(D.payment_date >= start)
    if end:
        sf.append(S.created_at <= end); rf.append(R.created_at <= end); pf.append(D.payment_date <= end)
    if employee_id:
        sf.append(S.employee_id == employee_id)
        rf.append(R.employee_id == employee_id)
        pf.append(D.received_by == employee_id)
    return _totals(db, sf, rf, pf)


def shift_report(db: Session, shift: models.CashShift) -> dict:
    S, R, D, M = models.Sale, models.SaleReturn, models.DebtPayment, models.CashMovement
    t = _totals(db, [S.shift_id == shift.id], [R.shift_id == shift.id], [D.shift_id == shift.id])

    moves = db.query(M).filter(M.shift_id == shift.id).order_by(M.created_at).all()
    cash_added   = _r(sum(m.amount for m in moves if m.kind == "in"))
    cash_removed = _r(sum(m.amount for m in moves if m.kind == "out"))

    # Kassadan to'langan chiqimlar va ta'minotchiga naqd to'lovlar
    E, SP, SU = models.Expense, models.SupplierPayment, models.Supplier
    exps = db.query(E).filter(E.shift_id == shift.id).order_by(E.created_at).all()
    sups = db.query(SP, SU.name).join(SU, SU.id == SP.supplier_id).filter(SP.shift_id == shift.id) \
             .order_by(SP.payment_date).all()
    expenses_cash = _r(sum(e.amount for e in exps))
    supplier_cash = _r(sum(p.amount for p, _ in sups))
    outflows = [{"kind": "expense", "amount": _r(e.amount), "reason": e.category + (f" — {e.notes}" if e.notes else ""),
                 "created_at": e.created_at.isoformat() if e.created_at else None} for e in exps] + \
               [{"kind": "supplier", "amount": _r(p.amount), "reason": f"Ta'minotchi: {name}",
                 "created_at": p.payment_date.isoformat() if p.payment_date else None} for p, name in sups]
    outflows.sort(key=lambda x: x["created_at"] or "")

    expected = _r(shift.opening_cash + t["cash_in"] + cash_added - cash_removed - expenses_cash - supplier_cash)

    return {
        "id":            shift.id,
        "employee_id":   shift.employee_id,
        "employee_name": shift.employee_name,
        "opened_at":     shift.opened_at.isoformat() if shift.opened_at else None,
        "closed_at":     shift.closed_at.isoformat() if shift.closed_at else None,
        "is_open":       shift.closed_at is None,
        "is_auto":       bool(shift.is_auto),
        "opening_cash":  _r(shift.opening_cash),
        "cash_added":    cash_added,
        "cash_removed":  cash_removed,
        "expenses_cash": expenses_cash,       # kassadan to'langan chiqimlar
        "supplier_cash": supplier_cash,       # ta'minotchiga kassadan naqd
        "outflows":      outflows,
        "expected_cash": expected if shift.closed_at is None else _r(shift.expected_cash),
        "counted_cash":  None if shift.counted_cash is None else _r(shift.counted_cash),
        "difference":    None if shift.difference is None else _r(shift.difference),
        "notes":         shift.notes,
        "movements": [{
            "id": m.id, "kind": m.kind, "amount": _r(m.amount), "reason": m.reason,
            "employee_name": m.employee_name, "created_at": m.created_at.isoformat() if m.created_at else None,
        } for m in moves],
        **t,
    }
