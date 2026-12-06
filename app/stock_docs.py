"""
NovaPOS — Ombor hujjatlari
===========================
  • Kirim hujjati (nakladnoy): bitta ta'minotchidan ko'p tovar, qisman to'lov / qarz.
  • Ta'minotchiga qaytarish: qoldiq kamayadi, ta'minotchi qarzi kamayadi (yoki pul qaytadi).
  • Inventarizatsiya: tovarlarni sanash (qoralama) → tasdiqlash (qoldiqlar tuzatiladi,
    kamomad/ortiqcha tannarxda hisoblanadi va hisobotda zarar sifatida ko'rinadi).
"""

from __future__ import annotations

from typing import Optional

from sqlalchemy.orm import Session

from app import crud, models
from app.money import som
from app.database import lock_store
from app.timezone_utils import now_tashkent


def _r(x) -> float:
    """Pul — butun so'm (app/money.py)"""
    return som(x)


def _q(x) -> float:
    return round(float(x or 0), 3)


def _unit(p: models.Product) -> str:
    return p.unit_type.value if hasattr(p.unit_type, "value") else str(p.unit_type or "dona")


def _store_product(db: Session, store_id: int, product_id: int) -> models.Product:
    p = db.query(models.Product).filter(
        models.Product.id == product_id, models.Product.store_id == store_id,
        models.Product.is_deleted == False,  # noqa: E712
    ).first()
    if not p:
        raise ValueError(f"Mahsulot topilmadi: ID={product_id}")
    return p


def _check_qty(p: models.Product, qty: float) -> float:
    qty = _q(qty)
    if qty <= 0:
        raise ValueError(f"'{p.name}': miqdor 0 dan katta bo'lsin")
    if _unit(p) in ("dona", "blok") and qty != int(qty):
        raise ValueError(f"'{p.name}' faqat butun sonda")
    return qty


# ============================================================
# KIRIM HUJJATI / TA'MINOTCHIGA QAYTARISH
# ============================================================

def create_supply_doc(
    db: Session, employee: models.Employee, *, kind: str, items: list[dict],
    supplier_id: Optional[int], doc_number: Optional[str], paid_amount: Optional[float],
    payment_method: str, notes: Optional[str], can_set_price_out: bool, from_cash: bool = False,
) -> models.SupplyDoc:
    if kind not in ("in", "return"):
        raise ValueError("Noto'g'ri hujjat turi")
    if not items:
        raise ValueError("Hujjatda tovar yo'q")
    if payment_method not in ("naqd", "plastik"):
        raise ValueError("To'lov turi: naqd yoki plastik")
    store_id = employee.store_id
    lock_store(db, store_id)

    supplier = None
    if supplier_id is not None:
        supplier = db.query(models.Supplier).filter(
            models.Supplier.id == supplier_id, models.Supplier.store_id == store_id,
            models.Supplier.is_active == True,  # noqa: E712
        ).first()
        if not supplier:
            raise ValueError("Ta'minotchi topilmadi")
    if kind == "return" and not supplier:
        raise ValueError("Qaytarish uchun ta'minotchini tanlang")

    # ── Qatorlar: bir tovar ikki marta yozilgan bo'lsa — birlashtiriladi
    lines: dict[int, dict] = {}
    for it in items:
        p = _store_product(db, store_id, int(it["product_id"]))
        qty = _check_qty(p, it["quantity"])
        price = it.get("price")
        price = _r(p.price_in if price is None else price)
        if price < 0:
            raise ValueError("Narx manfiy bo'lmasin")
        price_out = it.get("price_out")
        if price_out is not None and kind == "in":
            price_out = _r(price_out)
            if price_out != _r(p.price_out) and not can_set_price_out:
                raise ValueError("Sotuv narxini faqat admin o'zgartira oladi")
        else:
            price_out = None
        if p.id in lines:
            ln = lines[p.id]
            if ln["price"] != price:
                raise ValueError(f"'{p.name}' ikki xil narx bilan yozilgan — bitta qatorga birlashtiring")
            ln["qty"] = _q(ln["qty"] + qty)
            ln["price_out"] = price_out if price_out is not None else ln["price_out"]
        else:
            lines[p.id] = {"p": p, "qty": qty, "price": price, "price_out": price_out}

    total = _r(sum(ln["qty"] * ln["price"] for ln in lines.values()))

    if kind == "return":
        for ln in lines.values():
            if _q(ln["p"].quantity) < ln["qty"]:
                raise ValueError(f"'{ln['p'].name}' omborda {ln['p'].quantity:g}, qaytarishga {ln['qty']:g}")

    doc = models.SupplyDoc(
        store_id=store_id, supplier_id=supplier.id if supplier else None,
        supplier_name=supplier.name if supplier else None, kind=kind,
        doc_number=(doc_number or "").strip()[:50] or None, total_amount=total,
        payment_method=payment_method, notes=(notes or "").strip() or None,
        created_by=employee.id, created_by_name=employee.full_name, created_at=now_tashkent(),
    )
    db.add(doc)
    db.flush()

    for ln in lines.values():
        p = ln["p"]
        db.add(models.SupplyDocItem(
            doc_id=doc.id, product_id=p.id, product_name=p.name, unit_type=_unit(p),
            quantity=ln["qty"], price=ln["price"], total=_r(ln["qty"] * ln["price"]), price_out=ln["price_out"],
        ))

    if kind == "in":
        # ── Pul: to'langan qism va qarz
        paid = total if paid_amount is None else _r(paid_amount)
        if paid < 0 or paid > total + 0.01:
            raise ValueError("To'langan summa 0 va hujjat summasi orasida bo'lsin")
        debt = _r(total - paid)
        if debt > 0 and not supplier:
            raise ValueError("Qarzga olingan tovar uchun ta'minotchini tanlang")
        doc.paid_amount, doc.debt_amount = paid, debt

        for ln in lines.values():
            p = ln["p"]
            db.add(models.SupplyBatch(
                store_id=store_id, product_id=p.id, supplier_id=doc.supplier_id,
                supply_type=models.SupplyType.restock, quantity_received=ln["qty"], supply_price=ln["price"],
                price_out=ln["price_out"], total_cost=_r(ln["qty"] * ln["price"]), is_paid=debt <= 0,
                notes=f"Kirim #{doc.id}" + (f" (nakladnoy {doc.doc_number})" if doc.doc_number else ""),
                created_by=employee.id, doc_id=doc.id,
            ))
            crud.receive_into_stock(p, ln["qty"], ln["price"])
            if ln["price_out"] is not None and ln["price_out"] > 0:
                p.price_out = ln["price_out"]

        # Kassadan naqd to'langan bo'lsa — smenaning kutilgan naqdidan ayiriladi
        shift = None
        if from_cash and paid > 0:
            if payment_method != "naqd":
                raise ValueError("Kassadan faqat naqd to'lanadi")
            from app.cashbook import cash_shift_for_payment
            shift = cash_shift_for_payment(db, employee, paid)
        if supplier:
            supplier.total_supplied = _r(supplier.total_supplied + total)
            supplier.current_debt   = _r(supplier.current_debt + debt)
            if paid > 0:
                supplier.total_paid = _r(supplier.total_paid + paid)
                db.add(models.SupplierPayment(
                    supplier_id=supplier.id, amount=paid, payment_method=models.PaymentMethod(payment_method),
                    paid_by=employee.id, comment=f"Kirim #{doc.id} uchun to'lov", payment_date=now_tashkent(),
                    shift_id=shift.id if shift else None,
                ))
        elif shift:
            # Ta'minotchisiz (bozordan) — kassadan chiqim sifatida
            db.add(models.CashMovement(
                store_id=store_id, shift_id=shift.id, kind="out", amount=paid,
                reason=f"Kirim #{doc.id}" + (f" (nakladnoy {doc.doc_number})" if doc.doc_number else "") + " uchun to'lov",
                employee_id=employee.id, employee_name=employee.full_name,
            ))
    else:
        # ── Qaytarish: avval qarzdan ayiriladi, ortig'ini ta'minotchi naqd qaytaradi
        debt_reduce = _r(min(total, max(0.0, supplier.current_debt)))
        doc.debt_amount, doc.paid_amount = debt_reduce, _r(total - debt_reduce)
        # Ta'minotchi naqd qaytargan pul — kassaga kirim
        if from_cash and doc.paid_amount > 0:
            from app.cashbook import get_open_shift
            sh = get_open_shift(db, employee.id)
            if not sh:
                raise ValueError("Kassaga olish uchun smena ochiq bo'lishi kerak")
            db.add(models.CashMovement(
                store_id=store_id, shift_id=sh.id, kind="in", amount=doc.paid_amount,
                reason=f"Ta'minotchi qaytardi: {supplier.name} (#{doc.id})",
                employee_id=employee.id, employee_name=employee.full_name,
            ))
        supplier.current_debt   = _r(supplier.current_debt - debt_reduce)
        supplier.total_supplied = _r(max(0.0, supplier.total_supplied - total))
        for ln in lines.values():
            p = ln["p"]
            old = _q(p.quantity)
            p.quantity   = _q(old - ln["qty"])
            p.updated_at = now_tashkent()
            db.add(models.StockAdjustment(
                store_id=store_id, product_id=p.id, old_quantity=old, new_quantity=p.quantity,
                difference=-ln["qty"], reason=models.AdjustmentReason.return_item,
                notes=f"Ta'minotchiga qaytarildi: {supplier.name} (#{doc.id})",
                created_by=employee.id, cost_price=ln["price"],
            ))

    db.commit()
    db.refresh(doc)
    return doc


def supply_doc_out(d: models.SupplyDoc, with_items: bool = True) -> dict:
    out = {
        "id": d.id, "kind": d.kind, "supplier_id": d.supplier_id, "supplier_name": d.supplier_name,
        "doc_number": d.doc_number, "total_amount": d.total_amount, "paid_amount": d.paid_amount,
        "debt_amount": d.debt_amount, "payment_method": d.payment_method, "notes": d.notes,
        "created_by_name": d.created_by_name, "created_at": d.created_at.isoformat() if d.created_at else None,
        "items_count": len(d.items),
    }
    if with_items:
        out["items"] = [{
            "product_id": i.product_id, "product_name": i.product_name, "unit_type": i.unit_type,
            "quantity": i.quantity, "price": i.price, "total": i.total, "price_out": i.price_out,
        } for i in d.items]
    return out


# ============================================================
# INVENTARIZATSIYA
# ============================================================

def get_inventory(db: Session, store_id: int, doc_id: int) -> models.InventoryDoc:
    d = db.query(models.InventoryDoc).filter(
        models.InventoryDoc.id == doc_id, models.InventoryDoc.store_id == store_id,
    ).first()
    if not d:
        raise LookupError("Inventarizatsiya topilmadi")
    return d


def set_count(db: Session, doc: models.InventoryDoc, product_id: int, counted: float) -> models.InventoryItem:
    """Sanalgan miqdorni yozish. Tizimdagi qoldiq — birinchi sanalgan paytdagisi saqlanadi
    (sanash davomida sotuv bo'lsa ham farq to'g'ri chiqadi)."""
    if doc.status != "draft":
        raise ValueError("Bu inventarizatsiya yopilgan")
    p = _store_product(db, doc.store_id, product_id)
    counted = _q(counted)
    if counted < 0:
        raise ValueError("Miqdor manfiy bo'lmasin")
    if _unit(p) in ("dona", "blok") and counted != int(counted):
        raise ValueError(f"'{p.name}' faqat butun sonda")
    it = next((i for i in doc.items if i.product_id == p.id), None)
    if it:
        it.counted_qty = counted
        it.counted_at  = now_tashkent()
    else:
        it = models.InventoryItem(
            doc_id=doc.id, product_id=p.id, product_name=p.name, unit_type=_unit(p),
            expected_qty=_q(p.quantity), counted_qty=counted, cost_price=_r(p.price_in), counted_at=now_tashkent(),
        )
        db.add(it)
        doc.items.append(it)
    db.commit()
    return it


def inventory_totals(doc: models.InventoryDoc) -> dict:
    short = surplus = 0.0
    short_n = surplus_n = 0
    for i in doc.items:
        d = _q(i.counted_qty - i.expected_qty)
        if d < 0:
            short += -d * i.cost_price; short_n += 1
        elif d > 0:
            surplus += d * i.cost_price; surplus_n += 1
    return {"shortage_value": _r(short), "surplus_value": _r(surplus),
            "shortage_count": short_n, "surplus_count": surplus_n}


def apply_inventory(db: Session, doc: models.InventoryDoc, employee: models.Employee) -> list[models.Product]:
    """Tasdiqlash: har sanalgan tovar qoldig'i farq qadar tuzatiladi (sanashdan keyingi sotuvlar saqlanadi)."""
    lock_store(db, doc.store_id)
    db.refresh(doc)
    if doc.status != "draft":
        raise ValueError("Bu inventarizatsiya allaqachon yopilgan")
    if not doc.items:
        raise ValueError("Hech qaysi tovar sanalmagan")
    changed = []
    for i in doc.items:
        diff = _q(i.counted_qty - i.expected_qty)
        if diff == 0:
            continue
        p = db.query(models.Product).filter(models.Product.id == i.product_id).first()
        if not p:
            continue
        old = _q(p.quantity)
        p.quantity   = _q(max(0.0, old + diff))
        p.updated_at = now_tashkent()
        db.add(models.StockAdjustment(
            store_id=doc.store_id, product_id=p.id, old_quantity=old, new_quantity=p.quantity,
            difference=_q(p.quantity - old), reason=models.AdjustmentReason.inventory,
            notes=f"Inventarizatsiya #{doc.id}", created_by=employee.id, cost_price=i.cost_price,
        ))
        changed.append(p)
    t = inventory_totals(doc)
    doc.shortage_value, doc.surplus_value = t["shortage_value"], t["surplus_value"]
    doc.status, doc.applied_at, doc.applied_by_name = "applied", now_tashkent(), employee.full_name
    db.commit()
    return changed


def inventory_out(d: models.InventoryDoc, with_items: bool = True) -> dict:
    out = {
        "id": d.id, "status": d.status, "notes": d.notes, "created_by_name": d.created_by_name,
        "created_at": d.created_at.isoformat() if d.created_at else None,
        "applied_at": d.applied_at.isoformat() if d.applied_at else None,
        "applied_by_name": d.applied_by_name, "items_count": len(d.items),
        **inventory_totals(d),
    }
    if with_items:
        out["items"] = [{
            "product_id": i.product_id, "product_name": i.product_name, "unit_type": i.unit_type,
            "expected_qty": i.expected_qty, "counted_qty": i.counted_qty, "cost_price": i.cost_price,
            "difference": _q(i.counted_qty - i.expected_qty),
            "counted_at": i.counted_at.isoformat() if i.counted_at else None,
        } for i in sorted(d.items, key=lambda x: x.id or 0, reverse=True)]   # oxirgi qo'shilgan tepada; tahrirlansa joyi o'zgarmaydi
    return out
