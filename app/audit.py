"""
NovaPOS — Jurnal (kim, qachon, nima qildi)
===========================================
audit(db, employee, "product.price", "Non: sotuv narxi 4 000 → 4 500", entity="product", entity_id=12,
      details={"oldin": 4000, "keyin": 4500})
Yozuv shu amal bilan birga saqlanadi (alohida commit qilinmaydi) — amal bekor bo'lsa, jurnal ham yozilmaydi.
"""

from __future__ import annotations

import json
from typing import Any, Optional

from sqlalchemy.orm import Session

from app import models
from app.timezone_utils import now_tashkent

# Amal turlari — frontend filtri va o'qiladigan nomlar uchun
ACTIONS = {
    "product.create":   "Tovar qo'shildi",
    "product.update":   "Tovar tahrirlandi",
    "product.price":    "Narx o'zgardi",
    "product.delete":   "Tovar o'chirildi",
    "stock.adjust":     "Qoldiq tuzatildi",
    "inventory.apply":  "Inventarizatsiya tasdiqlandi",
    "supply.create":    "Kirim",
    "supply.return":    "Ta'minotchiga qaytarish",
    "sale.cancel":      "Chek bekor qilindi",
    "sale.return":      "Tovar qaytarildi",
    "sale.discount":    "Chegirma bilan sotuv",
    "sale.below_cost":  "Tannarxdan arzon sotuv",
    "shift.close":      "Smena yopildi",
    "shift.cash_out":   "Kassadan pul olindi",
    "expense.create":   "Chiqim",
    "expense.delete":   "Chiqim o'chirildi",
    "supplier.pay":     "Ta'minotchiga to'lov",
    "supplier.debt":    "Ta'minotchi qarzi qo'lda yozildi",
    "customer.delete":  "Mijoz o'chirildi",
    "customer.page":    "Mijoz beti o'zgardi",
    "employee.create":  "Xodim qo'shildi",
    "employee.update":  "Xodim tahrirlandi",
    "employee.reset":   "Parol/PIN tiklandi",
    "employee.block":   "Xodim bloklandi/faollashtirildi",
    "employee.delete":  "Xodim o'chirildi",
    "auth.password":    "Parol/PIN o'zgartirildi",
    "auth.logout_all":  "Hamma qurilmalardan chiqildi",
    "auth.logout_devices": "Qurilmalardan chiqarildi",
    "auth.locked":      "Hisob vaqtincha bloklandi",
    "store.settings":   "Do'kon sozlamalari",
}


def audit(db: Session, employee: Optional[models.Employee], action: str, summary: str, *,
          entity: Optional[str] = None, entity_id: Optional[int] = None, details: Any = None,
          ip: Optional[str] = None, store_id: Optional[int] = None) -> None:
    db.add(models.AuditLog(
        store_id=store_id if store_id is not None else (employee.store_id if employee else None),
        employee_id=employee.id if employee else None,
        employee_name=employee.full_name if employee else None,
        action=action, entity=entity, entity_id=entity_id, summary=summary[:500],
        details=json.dumps(details, ensure_ascii=False, default=str) if details is not None else None,
        ip=ip, created_at=now_tashkent(),
    ))


def fmt_money(x) -> str:
    return f"{float(x or 0):,.0f}".replace(",", " ")


def diff(before: dict, after: dict, labels: dict[str, str]) -> tuple[list[str], dict]:
    """O'zgargan maydonlar: ["sotuv narxi 4 000 → 4 500"], {"sotuv narxi": [4000, 4500]}"""
    parts, changes = [], {}
    def show(v):
        if v is None or v == "":
            return "—"
        return fmt_money(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else str(v)

    for k, label in labels.items():
        if k in after and before.get(k) != after.get(k):
            a, b = before.get(k), after.get(k)
            parts.append(f"{label} {show(a)} → {show(b)}")
            changes[label] = [a, b]           # tafsilotda o'zbekcha nom
    return parts, changes


def audit_commit(db: Session, employee, action: str, summary: str, **kw) -> None:
    """Amal allaqachon saqlangan bo'lsa — jurnalni alohida saqlash."""
    audit(db, employee, action, summary, **kw)
    db.commit()


def fmt_qty(q) -> str:
    q = float(q or 0)
    return f"{q:g}"
