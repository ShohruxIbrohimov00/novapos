"""
NovaPOS — Jurnal API (faqat admin)
  GET /api/audit/           — yozuvlar (sana, xodim, amal turi, qidiruv bo'yicha)
  GET /api/audit/actions    — amal turlari va nomlari
"""
import json
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

from app import models
from app.audit import ACTIONS
from app.database import get_db
from app.dependencies import get_current_employee
from app.timezone_utils import end_of_day

router = APIRouter(tags=["Audit"])


def _admin(e: models.Employee) -> None:
    r = e.role.value if hasattr(e.role, "value") else str(e.role)
    if r not in ("admin", "super_admin") or not e.store_id:
        raise HTTPException(403, "Jurnalni faqat do'kon egasi ko'radi")


@router.get("/actions")
def actions(employee: models.Employee = Depends(get_current_employee)):
    _admin(employee)
    return [{"value": k, "label": v} for k, v in ACTIONS.items()]


@router.get("/")
def list_audit(
    start_date:  Optional[str] = None,
    end_date:    Optional[str] = None,
    employee_id: Optional[int] = None,
    action:      Optional[str] = Query(None, max_length=40, description="masalan: sale (hammasi) yoki sale.cancel"),
    q:           Optional[str] = Query(None, max_length=100),
    limit:       int = Query(200, ge=1, le=1000),
    offset:      int = Query(0, ge=0),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    _admin(employee)
    A = models.AuditLog
    query = db.query(A).filter(A.store_id == employee.store_id)
    try:
        if start_date:
            query = query.filter(A.created_at >= datetime.strptime(start_date, "%Y-%m-%d"))
        if end_date:
            query = query.filter(A.created_at <= end_of_day(datetime.strptime(end_date, "%Y-%m-%d")))
    except ValueError:
        raise HTTPException(400, "Sana YYYY-MM-DD bo'lsin")
    if employee_id:
        query = query.filter(A.employee_id == employee_id)
    if action:
        # "sale" — sale.* hammasi; "sale.cancel" — aynan shu
        query = query.filter(A.action == action) if "." in action else query.filter(A.action.like(f"{action}.%"))
    if q and q.strip():
        t = f"%{q.strip()}%"
        query = query.filter(or_(A.summary.ilike(t), A.employee_name.ilike(t)))
    rows = query.order_by(desc(A.created_at), desc(A.id)).offset(offset).limit(limit).all()
    return [{
        "id": r.id, "action": r.action, "action_label": ACTIONS.get(r.action, r.action),
        "entity": r.entity, "entity_id": r.entity_id, "summary": r.summary,
        "details": json.loads(r.details) if r.details else None,
        "employee_id": r.employee_id, "employee_name": r.employee_name or "Tizim",
        "ip": r.ip, "created_at": r.created_at.isoformat() if r.created_at else None,
    } for r in rows]
