"""
NovaPOS — Ombor hujjatlari API
================================
  POST /api/stock/supplies                       — kirim (kind=in) yoki ta'minotchiga qaytarish (kind=return)
  GET  /api/stock/supplies                       — hujjatlar ro'yxati
  GET  /api/stock/supplies/{id}                  — bitta hujjat (qatorlari bilan)
  POST /api/stock/inventories                    — yangi inventarizatsiya (qoralama)
  GET  /api/stock/inventories                    — ro'yxat
  GET  /api/stock/inventories/{id}               — sanalganlar
  PUT  /api/stock/inventories/{id}/items         — tovar sanog'ini yozish
  DELETE /api/stock/inventories/{id}/items/{pid} — sanoqdan olib tashlash
  POST /api/stock/inventories/{id}/apply         — tasdiqlash (faqat admin)
  POST /api/stock/inventories/{id}/cancel        — bekor qilish
"""

from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.audit import audit, audit_commit, fmt_money, fmt_qty
from app import models, stock_docs
from app.database import get_db
from app.dependencies import get_current_employee
from app.timezone_utils import end_of_day
from app.websocket_manager import ws_manager

router = APIRouter(tags=["Stock documents"])


def _is_admin(e: models.Employee) -> bool:
    r = e.role.value if hasattr(e.role, "value") else str(e.role)
    return r in ("admin", "super_admin")


def _need_store(e: models.Employee) -> None:
    if not e.store_id:
        raise HTTPException(400, "Faqat do'kon xodimlari uchun")


async def _broadcast(store_id: int, products: list) -> None:
    if products:
        await ws_manager.broadcast(store_id=store_id, event="stock_updated", data={"items": [{
            "product_id": p.id, "name": p.name, "new_qty": p.quantity, "barcode": p.barcode, "short_code": p.short_code,
        } for p in products]})


def _dates(q, col, start_date: Optional[str], end_date: Optional[str]):
    try:
        if start_date:
            q = q.filter(col >= datetime.strptime(start_date, "%Y-%m-%d"))
        if end_date:
            q = q.filter(col <= end_of_day(datetime.strptime(end_date, "%Y-%m-%d")))
    except ValueError:
        raise HTTPException(400, "Sana YYYY-MM-DD bo'lsin")
    return q


# ============================================================
# KIRIM / QAYTARISH
# ============================================================

class SupplyItemIn(BaseModel):
    product_id: int
    quantity:   float = Field(gt=0, le=1e9)
    price:      Optional[float] = Field(default=None, ge=0, le=1e12)   # bo'sh — joriy tannarx
    price_out:  Optional[float] = Field(default=None, ge=0, le=1e12)


class SupplyDocIn(BaseModel):
    kind:           str = Field(default="in", pattern="^(in|return)$")
    supplier_id:    Optional[int] = None
    doc_number:     Optional[str] = Field(default=None, max_length=50)
    # Kirim: shu zahoti to'langan summa (bo'sh — hammasi to'langan)
    paid_amount:    Optional[float] = Field(default=None, ge=0, le=1e12)
    payment_method: str = Field(default="naqd", pattern="^(naqd|plastik)$")
    # Kassadan (smenadagi naqddan) to'landi / ta'minotchi qaytargan naqd kassaga
    from_cash:      bool = False
    notes:          Optional[str] = Field(default=None, max_length=1000)
    items:          List[SupplyItemIn] = Field(min_length=1, max_length=500)


@router.post("/supplies", status_code=201)
async def create_supply(data: SupplyDocIn, db: Session = Depends(get_db),
                        employee: models.Employee = Depends(get_current_employee)):
    _need_store(employee)
    admin = _is_admin(employee)
    # Kassir kirim qila oladi; qaytarish va qarzga olish — pul masalasi, faqat admin
    if not admin and (data.kind == "return" or (data.paid_amount is not None)):
        raise HTTPException(403, "Qaytarish va qarzga kirimni faqat admin qiladi")
    try:
        doc = stock_docs.create_supply_doc(
            db, employee, kind=data.kind, items=[i.model_dump() for i in data.items],
            supplier_id=data.supplier_id, doc_number=data.doc_number, paid_amount=data.paid_amount,
            payment_method=data.payment_method, notes=data.notes, can_set_price_out=admin, from_cash=data.from_cash,
        )
    except ValueError as e:
        raise HTTPException(400, str(e))
    prods = db.query(models.Product).filter(models.Product.id.in_([i.product_id for i in doc.items])).all()
    await _broadcast(employee.store_id, prods)
    names = ", ".join(f"{i.product_name} {fmt_qty(i.quantity)}" for i in doc.items[:4]) + ("…" if len(doc.items) > 4 else "")
    if doc.kind == "in":
        audit_commit(db, employee, "supply.create",
                     f"Kirim #{doc.id}{' (' + doc.supplier_name + ')' if doc.supplier_name else ''}: {fmt_money(doc.total_amount)} so'm"
                     + (f", qarzga {fmt_money(doc.debt_amount)}" if doc.debt_amount else "") + f" — {names}",
                     entity="supply", entity_id=doc.id)
    else:
        audit_commit(db, employee, "supply.return",
                     f"Qaytarish #{doc.id} ({doc.supplier_name}): {fmt_money(doc.total_amount)} so'm — {names}",
                     entity="supply", entity_id=doc.id)
    return stock_docs.supply_doc_out(doc)


@router.get("/supplies")
def list_supplies(
    start_date: Optional[str] = None, end_date: Optional[str] = None,
    supplier_id: Optional[int] = None, kind: Optional[str] = Query(None, pattern="^(in|return)$"),
    limit: int = Query(200, le=1000),
    db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee),
):
    _need_store(employee)
    q = db.query(models.SupplyDoc).filter(models.SupplyDoc.store_id == employee.store_id)
    q = _dates(q, models.SupplyDoc.created_at, start_date, end_date)
    if supplier_id:
        q = q.filter(models.SupplyDoc.supplier_id == supplier_id)
    if kind:
        q = q.filter(models.SupplyDoc.kind == kind)
    return [stock_docs.supply_doc_out(d) for d in q.order_by(desc(models.SupplyDoc.created_at)).limit(limit)]


@router.get("/supplies/{doc_id}")
def get_supply(doc_id: int, db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee)):
    d = db.query(models.SupplyDoc).filter(
        models.SupplyDoc.id == doc_id, models.SupplyDoc.store_id == employee.store_id).first()
    if not d:
        raise HTTPException(404, "Hujjat topilmadi")
    return stock_docs.supply_doc_out(d)


# ============================================================
# INVENTARIZATSIYA
# ============================================================

class InventoryIn(BaseModel):
    notes: Optional[str] = Field(default=None, max_length=500)


class CountIn(BaseModel):
    product_id:  int
    counted_qty: float = Field(ge=0, le=1e9)


def _inv(db: Session, e: models.Employee, doc_id: int) -> models.InventoryDoc:
    _need_store(e)
    try:
        return stock_docs.get_inventory(db, e.store_id, doc_id)
    except LookupError as ex:
        raise HTTPException(404, str(ex))


@router.post("/inventories", status_code=201)
def create_inventory(data: InventoryIn, db: Session = Depends(get_db),
                     employee: models.Employee = Depends(get_current_employee)):
    _need_store(employee)
    d = models.InventoryDoc(store_id=employee.store_id, notes=(data.notes or "").strip() or None,
                            created_by=employee.id, created_by_name=employee.full_name)
    db.add(d); db.commit(); db.refresh(d)
    return stock_docs.inventory_out(d)


@router.get("/inventories")
def list_inventories(start_date: Optional[str] = None, end_date: Optional[str] = None,
                     db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee)):
    _need_store(employee)
    q = db.query(models.InventoryDoc).filter(models.InventoryDoc.store_id == employee.store_id)
    q = _dates(q, models.InventoryDoc.created_at, start_date, end_date)
    return [stock_docs.inventory_out(d, with_items=False)
            for d in q.order_by(desc(models.InventoryDoc.created_at)).limit(200)]


@router.get("/inventories/{doc_id}")
def get_inventory(doc_id: int, db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee)):
    return stock_docs.inventory_out(_inv(db, employee, doc_id))


@router.put("/inventories/{doc_id}/items")
def count_item(doc_id: int, data: CountIn, db: Session = Depends(get_db),
               employee: models.Employee = Depends(get_current_employee)):
    d = _inv(db, employee, doc_id)
    try:
        stock_docs.set_count(db, d, data.product_id, data.counted_qty)
    except ValueError as e:
        raise HTTPException(400, str(e))
    db.refresh(d)
    return stock_docs.inventory_out(d)


@router.delete("/inventories/{doc_id}/items/{product_id}")
def uncount_item(doc_id: int, product_id: int, db: Session = Depends(get_db),
                 employee: models.Employee = Depends(get_current_employee)):
    d = _inv(db, employee, doc_id)
    if d.status != "draft":
        raise HTTPException(400, "Bu inventarizatsiya yopilgan")
    for it in list(d.items):
        if it.product_id == product_id:
            d.items.remove(it)
    db.commit(); db.refresh(d)
    return stock_docs.inventory_out(d)


@router.post("/inventories/{doc_id}/apply")
async def apply_inventory(doc_id: int, db: Session = Depends(get_db),
                          employee: models.Employee = Depends(get_current_employee)):
    if not _is_admin(employee):
        raise HTTPException(403, "Inventarizatsiyani faqat admin tasdiqlaydi")
    d = _inv(db, employee, doc_id)
    try:
        changed = stock_docs.apply_inventory(db, d, employee)
    except ValueError as e:
        raise HTTPException(400, str(e))
    audit_commit(db, employee, "inventory.apply",
                 f"Inventarizatsiya #{d.id}: {len(d.items)} ta tovar, kamomad {fmt_money(d.shortage_value)}, ortiqcha {fmt_money(d.surplus_value)}",
                 entity="inventory", entity_id=d.id)
    await _broadcast(employee.store_id, changed)
    db.refresh(d)
    return stock_docs.inventory_out(d)


@router.post("/inventories/{doc_id}/cancel")
def cancel_inventory(doc_id: int, db: Session = Depends(get_db),
                     employee: models.Employee = Depends(get_current_employee)):
    d = _inv(db, employee, doc_id)
    if d.status != "draft":
        raise HTTPException(400, "Faqat tasdiqlanmagan inventarizatsiyani bekor qilish mumkin")
    if not _is_admin(employee) and d.created_by != employee.id:
        raise HTTPException(403, "Faqat o'zingiz boshlagan inventarizatsiyani bekor qilasiz")
    d.status = "cancelled"
    db.commit(); db.refresh(d)
    return stock_docs.inventory_out(d, with_items=False)
