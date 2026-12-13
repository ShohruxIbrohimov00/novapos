"""
NovaPOS — Umumiy mahsulot bazasi (katalog)
==========================================
Do'kon tovar qo'shganda (yoki nomini/kodini o'zgartirganda) shtrix-kod + nom + birlik + kategoriya nomi
katalogga "hissa" sifatida yoziladi. Boshqa do'kon shu kodni skanerlasa, forma o'zi to'ladi.

Qoidalar:
  • Faqat haqiqiy xalqaro kodlar (EAN-8, UPC-A, EAN-13, GTIN-14, nazorat raqami to'g'ri).
    Do'kon ichki / tarozi kodlari (EAN-13 "2…", UPC "2…"/"4…", EAN-8 "0…"/"2…") — har do'konda boshqa, olinmaydi.
  • Narx, qoldiq, do'kon nomi katalogga tushmaydi.
  • Bitta do'kon yozgani — "pending" (taklif). 2+ do'kon bir xil nom+birlik yozsa — "verified".
    Superadmin tahrirlasa — "locked": do'konlar takliflari nomni boshqa o'zgartirmaydi.
  • Katalog xatosi tovar saqlanishiga hech qachon to'sqinlik qilmaydi (contribute_safe).
"""
import logging
import re
from collections import defaultdict
from typing import Optional

from sqlalchemy.orm import Session

from app import models
from app.timezone_utils import now_tashkent

logger = logging.getLogger(__name__)

UNITS = {"dona", "kg", "litr", "metr", "blok"}
STATUSES = {"pending", "verified", "hidden"}
VERIFY_STORES = 2          # nechta do'kon bir xil yozsa — avtomatik tasdiqlanadi


def _check_digit_ok(code: str) -> bool:
    digits = [int(c) for c in code]
    body, check = digits[:-1], digits[-1]
    s = sum(d * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - s % 10) % 10 == check


def is_global_barcode(code: Optional[str]) -> bool:
    """Do'konlararo bir xil ma'noli (GTIN) kodmi."""
    if not code or not code.isdigit() or len(code) not in (8, 12, 13, 14):
        return False
    if not _check_digit_ok(code):
        return False
    n = len(code)
    if n == 13 and (code[0] == "2" or code[:2] in ("02", "04")):
        return False
    if n == 12 and code[0] in ("2", "4"):
        return False
    if n == 8 and code[0] in ("0", "2"):
        return False
    if n == 14 and code[1] == "2":
        return False
    return True


def normalize_name(name: str) -> str:
    s = (name or "").lower()
    s = re.sub(r"[ʻʼ‘’`´']", "'", s)
    s = re.sub(r"[\s,;]+", " ", s)
    return s.strip(" .")


def _unit(u) -> str:
    v = u.value if hasattr(u, "value") else str(u or "dona")
    return v if v in UNITS else "dona"


def recompute(db: Session, barcode: str) -> Optional[models.CatalogProduct]:
    """Hissalar asosida katalog yozuvini yangilash (commit qilmaydi)."""
    contribs = (db.query(models.CatalogContribution)
                .filter(models.CatalogContribution.barcode == barcode)
                .order_by(models.CatalogContribution.created_at, models.CatalogContribution.id).all())
    item = db.query(models.CatalogProduct).filter(models.CatalogProduct.barcode == barcode).first()
    if not contribs:
        if item and not item.locked:
            db.delete(item)
            return None
        if item:
            item.store_count = 0
        return item

    groups: dict[tuple, list] = defaultdict(list)
    for c in contribs:
        groups[(normalize_name(c.name), c.unit_type)].append(c)
    # eng ko'p do'kon yozgan variant; teng bo'lsa — birinchi yozilgani
    best = max(groups.values(), key=lambda g: (len(g), -contribs.index(g[0])))

    if item is None:
        item = models.CatalogProduct(barcode=barcode, status="pending", locked=False)
        db.add(item)
    item.store_count = len(contribs)
    if not item.locked:
        item.name = best[0].name
        item.unit_type = best[0].unit_type
        cats = [c.category_name for c in best if c.category_name] or \
               [c.category_name for c in contribs if c.category_name]
        item.category_name = max(set(cats), key=cats.count) if cats else None
        if item.status != "hidden":
            item.status = "verified" if len(best) >= VERIFY_STORES else "pending"
    item.updated_at = now_tashkent()
    return item


def _contribute(db: Session, store_id: int, barcode: str, name: str, unit, category_name: Optional[str]) -> None:
    c = db.query(models.CatalogContribution).filter(
        models.CatalogContribution.barcode == barcode,
        models.CatalogContribution.store_id == store_id,
    ).first()
    name = re.sub(r"\s+", " ", name or "").strip()[:255]
    if not name:
        return
    cat = (category_name or "").strip()[:100] or None
    if c is None:
        db.add(models.CatalogContribution(barcode=barcode, store_id=store_id, name=name,
                                          unit_type=_unit(unit), category_name=cat))
    else:
        c.name, c.unit_type, c.category_name = name, _unit(unit), cat
        c.updated_at = now_tashkent()
    db.flush()
    recompute(db, barcode)


def _withdraw(db: Session, store_id: int, barcode: str) -> None:
    n = db.query(models.CatalogContribution).filter(
        models.CatalogContribution.barcode == barcode,
        models.CatalogContribution.store_id == store_id,
    ).delete(synchronize_session=False)
    if n:
        db.flush()
        recompute(db, barcode)


def contribute_safe(db: Session, product: models.Product, old_barcode: Optional[str] = None) -> None:
    """Tovar saqlangandan KEYIN chaqiriladi. Xato bo'lsa — faqat katalog yozilmaydi, tovarga ta'siri yo'q."""
    try:
        if not product.store_id:
            return
        if old_barcode and old_barcode != product.barcode and is_global_barcode(old_barcode):
            _withdraw(db, product.store_id, old_barcode)
        if is_global_barcode(product.barcode):
            _contribute(db, product.store_id, product.barcode, product.name, product.unit_type,
                        product.category.name if product.category else None)
        db.commit()
    except Exception as e:   # noqa: BLE001
        db.rollback()
        logger.warning(f"Katalogga yozilmadi ({product.barcode}): {e}")


def lookup(db: Session, barcode: str) -> Optional[dict]:
    code = (barcode or "").strip()
    if not is_global_barcode(code):
        return None
    # UPC-A ikki xil yoziladi: 12 raqam yoki oldida 0 bilan 13 raqam — bu bitta kod
    codes = [code]
    if len(code) == 12:
        codes.append("0" + code)
    elif len(code) == 13 and code[0] == "0":
        codes.append(code[1:])
    item = db.query(models.CatalogProduct).filter(
        models.CatalogProduct.barcode.in_(codes),
        models.CatalogProduct.status != "hidden",
    ).order_by(models.CatalogProduct.store_count.desc()).first()
    if not item:
        return None
    return {
        "barcode": code,
        "name": item.name,
        "unit_type": item.unit_type,
        "category_name": item.category_name,
        "verified": item.status == "verified",
    }


def rebuild(db: Session) -> dict:
    """Mavjud barcha do'kon tovarlaridan katalogni yig'ish (bir martalik yoki qayta)."""
    rows = (db.query(models.Product)
            .filter(models.Product.is_deleted == False, models.Product.barcode.isnot(None))  # noqa: E712
            .order_by(models.Product.id).all())
    seen = 0
    for p in rows:
        if is_global_barcode(p.barcode):
            _contribute(db, p.store_id, p.barcode, p.name, p.unit_type, p.category.name if p.category else None)
            seen += 1
    db.commit()
    total = db.query(models.CatalogProduct).count()
    return {"products_scanned": len(rows), "contributed": seen, "catalog_total": total}


def to_admin_dict(item: models.CatalogProduct) -> dict:
    return {
        "id": item.id, "barcode": item.barcode, "name": item.name, "unit_type": item.unit_type,
        "category_name": item.category_name, "status": item.status, "locked": bool(item.locked),
        "store_count": item.store_count,
        "updated_at": item.updated_at.isoformat() if item.updated_at else None,
    }
