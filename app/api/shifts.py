"""
NovaPOS — Kassa smenasi
========================
  GET  /api/shifts/current            — mening ochiq smenam (X-hisobot bilan) yoki null
  POST /api/shifts/open               — smenani ochish (boshlang'ich naqd)
  POST /api/shifts/{id}/movement      — kassaga pul kiritish / kassadan olish
  POST /api/shifts/{id}/close         — yopish: sanalgan naqd → farq (Z-hisobot)
  GET  /api/shifts/                   — smenalar ro'yxati (admin — hammasi, kassir — o'ziniki)
  GET  /api/shifts/{id}               — bitta smena hisoboti
"""

import json
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.visibility import for_viewer
from app.audit import audit, audit_commit, fmt_money, fmt_qty
from app import cashbook, models
from app.database import get_db
from app.dependencies import get_current_employee
from app.timezone_utils import end_of_day

router = APIRouter(tags=["Shifts"])


class OpenIn(BaseModel):
    opening_cash: float = Field(ge=0, le=1e12)


class MovementIn(BaseModel):
    kind:   str   = Field(pattern="^(in|out)$")
    amount: float = Field(gt=0, le=1e12)
    reason: Optional[str] = Field(default=None, max_length=255)


class CloseIn(BaseModel):
    counted_cash: float = Field(ge=0, le=1e12)
    notes:        Optional[str] = Field(default=None, max_length=1000)


def _is_admin(e: models.Employee) -> bool:
    return cashbook.method_of(e.role) in ("admin", "super_admin")


def _need_store(e: models.Employee) -> None:
    if not e.store_id:
        raise HTTPException(400, "Smena faqat do'kon xodimlari uchun")


def _get_shift(db: Session, shift_id: int, e: models.Employee) -> models.CashShift:
    s = db.query(models.CashShift).filter(
        models.CashShift.id == shift_id, models.CashShift.store_id == e.store_id,
    ).first()
    # Kassir faqat o'z smenasini ko'radi
    if not s or (not _is_admin(e) and s.employee_id != e.id):
        raise HTTPException(404, "Smena topilmadi")
    return s


def _report(db: Session, s: models.CashShift) -> dict:
    # Yopilgan smena — yopilgan paytdagi o'zgarmas nusxa
    if s.closed_at and s.report_json:
        try:
            return json.loads(s.report_json)
        except ValueError:
            pass
    return cashbook.shift_report(db, s)


@router.get("/current")
def current_shift(db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee)):
    if not employee.store_id:
        return None
    s = cashbook.get_open_shift(db, employee.id)
    return for_viewer(employee, cashbook.shift_report(db, s)) if s else None


@router.post("/open")
def open_shift(data: OpenIn, db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee)):
    _need_store(employee)
    try:
        s = cashbook.open_shift(db, employee, data.opening_cash)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return for_viewer(employee, cashbook.shift_report(db, s))


@router.post("/{shift_id}/movement")
def add_movement(shift_id: int, data: MovementIn, db: Session = Depends(get_db),
                 employee: models.Employee = Depends(get_current_employee)):
    s = _get_shift(db, shift_id, employee)
    if s.employee_id != employee.id and not _is_admin(employee):
        raise HTTPException(403, "Faqat o'z smenangizga")
    try:
        cashbook.add_movement(db, s, employee, data.kind, data.amount, data.reason)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if data.kind == "out":
        audit_commit(db, employee, "shift.cash_out",
                     f"Smena #{s.id} ({s.employee_name}): kassadan {fmt_money(data.amount)} so'm olindi" + (f" — {data.reason}" if data.reason else ""),
                     entity="shift", entity_id=s.id)
    return for_viewer(employee, cashbook.shift_report(db, s))


@router.post("/{shift_id}/close")
def close_shift(shift_id: int, data: CloseIn, db: Session = Depends(get_db),
                employee: models.Employee = Depends(get_current_employee)):
    s = _get_shift(db, shift_id, employee)     # admin — kassir yopmay ketgan smenani ham yopa oladi
    try:
        rep = cashbook.close_shift(db, s, employee, data.counted_cash, data.notes)
    except ValueError as e:
        raise HTTPException(400, str(e))
    d = rep.get("difference") or 0
    audit_commit(db, employee, "shift.close",
                 f"Smena #{s.id} ({s.employee_name}) yopildi: kutilgan {fmt_money(rep['expected_cash'])}, sanalgan {fmt_money(rep['counted_cash'])}"
                 + ("" if not d else f", {'kamomad' if d < 0 else 'ortiqcha'} {fmt_money(abs(d))}"),
                 entity="shift", entity_id=s.id, details={"farq": d})
    return for_viewer(employee, rep)


@router.get("/")
def list_shifts(
    start_date:  Optional[str] = None,
    end_date:    Optional[str] = None,
    employee_id: Optional[int] = None,
    limit:       int = Query(100, le=500),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    _need_store(employee)
    q = db.query(models.CashShift).filter(models.CashShift.store_id == employee.store_id)
    if not _is_admin(employee):
        q = q.filter(models.CashShift.employee_id == employee.id)
    elif employee_id:
        q = q.filter(models.CashShift.employee_id == employee_id)
    try:
        if start_date:
            q = q.filter(models.CashShift.opened_at >= datetime.strptime(start_date, "%Y-%m-%d"))
        if end_date:
            q = q.filter(models.CashShift.opened_at <= end_of_day(datetime.strptime(end_date, "%Y-%m-%d")))
    except ValueError:
        raise HTTPException(400, "Sana YYYY-MM-DD bo'lsin")
    rows = q.order_by(models.CashShift.opened_at.desc()).limit(limit).all()
    out = []
    for s in rows:
        r = _report(db, s)
        out.append({k: r.get(k) for k in (
            "id", "employee_name", "opened_at", "closed_at", "is_open", "is_auto", "opening_cash",
            "expected_cash", "counted_cash", "difference", "net_sales", "sales_count", "cash_in", "card_in",
        )})
    return out


@router.get("/{shift_id}")
def get_shift(shift_id: int, db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee)):
    return for_viewer(employee, _report(db, _get_shift(db, shift_id, employee)))
