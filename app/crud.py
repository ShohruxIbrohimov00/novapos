"""
NovaPOS — CRUD Operations v2.1
================================
Tuzatilgan muammolar:
  ✅ Barcha datetime → now_tashkent() (UTC+5, Toshkent)
  ✅ return_sale_item() → SaleItem.returned_quantity yangilanadi
     (sotuv tarixida net miqdor to'g'ri ko'rinadi)
  ✅ create_product() → SupplyBatch supply_type=initial
  ✅ create_supply_batch() → supply_type=restock
  ✅ cancel_sale() → DebtPayment to'g'ri hisoblash
  ✅ get_sales_report() → faqat enum methodlar
  ✅ search_products() → List qaytaradi
  ✅ receipt_number → 3x retry
  ✅ adjust_stock() → SupplyBatch supply_type=adjust yoziladi
"""

from __future__ import annotations

from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy import and_, or_, func, desc
from typing import List, Optional
from datetime import datetime, timedelta
import re
import string
import random
import hashlib
import hmac
import logging

from app import models, schemas
from app.money import som
from app.database import lock_store, next_receipt_seq
from app.timezone_utils import now_tashkent, start_of_day, end_of_day, to_tashkent
from passlib.context import CryptContext

logger = logging.getLogger(__name__)

# ─── Password context ────────────────────────────────────────
pwd_context = CryptContext(
    schemes        = ["bcrypt"],
    deprecated     = "auto",
    truncate_error = False,
)


# ============================================================
# HELPERS
# ============================================================

def hash_password(password: str) -> str:
    """SHA-256 → bcrypt (72 bayt limit xavfsiz)"""
    if not password:
        return ""
    pre = hashlib.sha256(password.encode("utf-8")).hexdigest()
    return pwd_context.hash(pre)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        if not plain or not hashed:
            return False
        pre = hashlib.sha256(plain.encode("utf-8")).hexdigest()
        return pwd_context.verify(pre, hashed)
    except Exception:
        return False


_LEGACY_PIN_SALT = "novapos_2024_secure_pin_salt"


def _legacy_pin_hash(pin: str) -> str:
    return hashlib.sha256((pin + _LEGACY_PIN_SALT).encode()).hexdigest()


def hash_pin(pin: str) -> str:
    """✅ PIN bcrypt bilan (avval oddiy SHA-256 edi — 4 raqamli PIN bir zumda topilardi)"""
    return pwd_context.hash(pin)


def pin_needs_rehash(hashed: str) -> bool:
    return not (hashed or "").startswith("$2")


def verify_pin(plain: str, hashed: str) -> bool:
    if not plain or not hashed:
        return False
    if pin_needs_rehash(hashed):                       # eski SHA-256 format
        return hmac.compare_digest(_legacy_pin_hash(plain), hashed)
    try:
        return pwd_context.verify(plain, hashed)
    except Exception:
        return False


def receipt_label(sale) -> str:
    """Chekda ko'rsatiladigan raqam: do'kon ichidagi tartib raqami (1, 2, 3...)."""
    if getattr(sale, "receipt_seq", None):
        return str(sale.receipt_seq)
    return (sale.receipt_number or "").replace("CH-", "")


def _safe_val(v) -> str:
    return v.value if hasattr(v, "value") else str(v)


# ============================================================
# STORE
# ============================================================

def create_store(db: Session, data: schemas.StoreCreate) -> models.Store:
    store = models.Store(**data.model_dump())
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def get_store(db: Session, store_id: int) -> Optional[models.Store]:
    return db.query(models.Store).filter(models.Store.id == store_id).first()


def get_active_stores(db: Session) -> List[models.Store]:
    return db.query(models.Store).filter(models.Store.is_active == True).all()


def update_store(db: Session, store_id: int, data: dict) -> Optional[models.Store]:
    store = get_store(db, store_id)
    if not store:
        return None
    for k, v in data.items():
        if hasattr(store, k):
            setattr(store, k, v)
    store.updated_at = now_tashkent()
    db.commit()
    db.refresh(store)
    return store


# ============================================================
# EMPLOYEE
# ============================================================

def create_employee(db: Session, data: schemas.EmployeeCreate) -> models.Employee:
    d = data.model_dump(exclude={"password", "pin_code"})
    d["hashed_password"] = hash_password(data.password)
    d["pin_code"]        = hash_pin(data.pin_code)
    emp = models.Employee(**d)
    db.add(emp)
    db.commit()
    db.refresh(emp)
    return emp


def get_employee_by_username(db: Session, username: str) -> Optional[models.Employee]:
    return db.query(models.Employee).filter(
        models.Employee.username  == username,
        models.Employee.is_active == True,
    ).first()


def get_employee_by_id(db: Session, employee_id: int) -> Optional[models.Employee]:
    return db.query(models.Employee).filter(
        models.Employee.id        == employee_id,
        models.Employee.is_active == True,
    ).first()


def verify_employee_credentials(db: Session, username: str, password: str) -> Optional[models.Employee]:
    emp = get_employee_by_username(db, username)
    if not emp or not verify_password(password, emp.hashed_password):
        return None
    return emp


def verify_employee_pin(db: Session, username: str, pin: str) -> Optional[models.Employee]:
    emp = get_employee_by_username(db, username)
    if not emp or not emp.is_active or not verify_pin(pin, emp.pin_code):
        return None
    # Eski formatdagi PIN — birinchi muvaffaqiyatli kirishda bcrypt ga o'tkaziladi
    if pin_needs_rehash(emp.pin_code):
        try:
            emp.pin_code = hash_pin(pin)
            db.commit()
        except Exception:
            db.rollback()
    return emp


def get_store_employees(db: Session, store_id: int) -> List[models.Employee]:
    return db.query(models.Employee).filter(
        models.Employee.store_id  == store_id,
        models.Employee.is_active == True,
    ).order_by(models.Employee.full_name).all()


def update_employee(db: Session, emp_id: int, data: schemas.EmployeeUpdate) -> Optional[models.Employee]:
    emp = get_employee_by_id(db, emp_id)
    if not emp:
        return None
    d = data.model_dump(exclude_unset=True)
    if "password" in d:
        emp.hashed_password = hash_password(d.pop("password"))
    if "pin_code" in d:
        emp.pin_code = hash_pin(d.pop("pin_code"))
    for k, v in d.items():
        setattr(emp, k, v)
    db.commit()
    db.refresh(emp)
    return emp


def delete_employee(db: Session, emp_id: int) -> bool:
    emp = get_employee_by_id(db, emp_id)
    if not emp:
        return False
    emp.is_active = False
    db.commit()
    return True


# ============================================================
# SYSTEM SETTINGS
# ============================================================

def get_system_settings(db: Session) -> Optional[models.SystemSettings]:
    s = db.query(models.SystemSettings).first()
    if not s:
        s = models.SystemSettings()
        db.add(s)
        db.commit()
        db.refresh(s)
    return s


def update_system_settings(db: Session, data: dict) -> models.SystemSettings:
    s = get_system_settings(db)
    for k, v in data.items():
        if hasattr(s, k):
            setattr(s, k, v)
    db.commit()
    db.refresh(s)
    return s


# ============================================================
# CATEGORY
# ============================================================

def create_category(db: Session, data: schemas.CategoryCreate, store_id: int) -> models.Category:
    cat = models.Category(
        **data.model_dump(exclude={"store_id"}),
        store_id=store_id,
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return cat


def get_store_categories(db: Session, store_id: int) -> List[models.Category]:
    return db.query(models.Category).filter(
        models.Category.store_id  == store_id,
        models.Category.is_active == True,
    ).order_by(models.Category.name).all()


def delete_category(db: Session, cat_id: int) -> bool:
    cat = db.query(models.Category).filter(models.Category.id == cat_id).first()
    if not cat:
        return False
    cat.is_active = False
    db.commit()
    return True


# ============================================================
# PRODUCT
# ============================================================

def create_product(db: Session, data: schemas.ProductCreate, store_id: int,
                   created_by: Optional[int] = None) -> models.Product:
    d           = data.model_dump(exclude={"store_id"})
    d["store_id"] = store_id
    product       = models.Product(**d)
    db.add(product)
    db.flush()  # id olish uchun

    # ✅ Boshlang'ich qoldiq bo'lsa — SupplyBatch (supply_type=initial)
    if product.quantity > 0:
        batch = models.SupplyBatch(
            store_id          = store_id,
            product_id        = product.id,
            supplier_id       = None,
            supply_type       = models.SupplyType.initial,   # ← kirim tarixida 'Boshlang'ich qoldiq'
            quantity_received = product.quantity,
            supply_price      = product.price_in,
            total_cost        = som(product.quantity * product.price_in),
            is_paid           = True,
            notes             = "Mahsulot qo'shilganda boshlang'ich qoldiq",
            created_by        = created_by,
        )
        db.add(batch)

    db.commit()
    db.refresh(product)
    return product


def get_product(db: Session, product_id: int) -> Optional[models.Product]:
    return db.query(models.Product).filter(
        models.Product.id         == product_id,
        models.Product.is_deleted == False,
    ).first()


def get_store_products(
    db:       Session,
    store_id: int,
    limit:    int = 9999,
    skip:     int = 0,
) -> List[models.Product]:
    return db.query(models.Product).filter(
        models.Product.store_id   == store_id,
        models.Product.is_deleted == False,
    ).order_by(models.Product.name).offset(skip).limit(limit).all()


_INVISIBLE = re.compile(r"[\s\x00-\x1f\x7f\u200b-\u200f\u2060\ufeff]+")


def clean_barcode(code: Optional[str]) -> Optional[str]:
    """Shtrix-koddagi bo'sh joy va ko'rinmas belgilarni olib tashlaydi (skaner ba'zan qo'shib yuboradi)."""
    c = _INVISIBLE.sub("", code or "")
    return c or None


def barcode_variants(code: str) -> List[str]:
    """Bitta jismoniy shtrix-kodning yozilish shakllari: UPC-A (12 xona) = EAN-13 '0' + 12 xona.
    Kamera bir xil kodni 12 xonali, skaner 13 xonali o'qishi mumkin — ikkalasi bitta tovar."""
    out = [code]
    if code.isdigit():
        if len(code) == 12:
            out.append("0" + code)
        elif len(code) == 13 and code.startswith("0"):
            out.append(code[1:])
    return out


def find_barcode_owner(db: Session, store_id: int, code: Optional[str],
                       exclude_id: Optional[int] = None) -> Optional[models.Product]:
    """Shu do'konda bu shtrix-kodli (o'chirilmagan) tovar bormi — UPC/EAN shakllari ham hisobga olinadi."""
    code = clean_barcode(code)
    if not code:
        return None
    q = db.query(models.Product).filter(
        models.Product.store_id   == store_id,
        models.Product.is_deleted == False,
        models.Product.barcode.in_(barcode_variants(code)),
    )
    if exclude_id is not None:
        q = q.filter(models.Product.id != exclude_id)
    return q.first()


def get_product_by_identifier(db: Session, store_id: int, identifier: str) -> Optional[models.Product]:
    code = clean_barcode(identifier) or identifier
    return db.query(models.Product).filter(
        models.Product.store_id   == store_id,
        models.Product.is_deleted == False,
        or_(
            models.Product.barcode.in_(barcode_variants(code)),
            models.Product.short_code == code,
        ),
    ).first()


def search_products(
    db:       Session,
    store_id: int,
    query:    str = "",
    skip:     int = 0,
    limit:    int = 50,
) -> List[models.Product]:
    q = db.query(models.Product).filter(
        models.Product.store_id   == store_id,
        models.Product.is_deleted == False,
    )
    if query:
        q = q.filter(or_(
            models.Product.name.ilike(f"%{query}%"),
            models.Product.barcode    == query,
            models.Product.short_code == query,
        ))
    return q.order_by(models.Product.name).offset(skip).limit(limit).all()


def search_products_count(db: Session, store_id: int, query: str = "") -> int:
    q = db.query(func.count(models.Product.id)).filter(
        models.Product.store_id   == store_id,
        models.Product.is_deleted == False,
    )
    if query:
        q = q.filter(or_(
            models.Product.name.ilike(f"%{query}%"),
            models.Product.barcode    == query,
            models.Product.short_code == query,
        ))
    return q.scalar() or 0


def update_product(db: Session, product_id: int, data: schemas.ProductUpdate) -> models.Product:
    product = get_product(db, product_id)
    if not product:
        raise ValueError(f"Mahsulot topilmadi: {product_id}")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(product, k, v)
    product.updated_at = now_tashkent()
    db.commit()
    db.refresh(product)
    return product


def soft_delete_product(db: Session, product_id: int) -> bool:
    product = get_product(db, product_id)
    if not product:
        return False
    product.is_deleted = True
    product.short_code = None
    product.updated_at = now_tashkent()
    db.commit()
    return True


def get_low_stock_products(db: Session, store_id: int) -> List[models.Product]:
    return db.query(models.Product).filter(
        models.Product.store_id   == store_id,
        models.Product.is_deleted == False,
        models.Product.quantity   <= models.Product.min_stock_limit,
    ).order_by(models.Product.quantity).all()


def adjust_stock(
    db:           Session,
    product_id:   int,
    new_quantity: float,
    reason:       Optional["models.AdjustmentReason"],
    notes:        Optional[str],
    employee_id:  int,
    store_id:     int,
) -> models.StockAdjustment:
    """
    Inventarizatsiya — qoldiqni to'g'rilash.
    ✅ SupplyBatch ham yoziladi (kirim tarixida ko'rinish uchun, supply_type=adjust)
    """
    lock_store(db, store_id)
    product = get_product(db, product_id)
    if not product:
        raise ValueError("Mahsulot topilmadi")

    old_qty = product.quantity
    diff    = round(new_quantity - old_qty, 3)

    # StockAdjustment log
    adj = models.StockAdjustment(
        store_id     = store_id,
        product_id   = product_id,
        old_quantity = old_qty,
        new_quantity = new_quantity,
        difference   = diff,
        reason       = reason,
        notes        = notes,
        created_by   = employee_id,
        cost_price   = som(float(product.price_in or 0)),
    )
    db.add(adj)

    # ✅ Kirim tarixida ko'rinishi uchun SupplyBatch (faqat diff > 0 bo'lsa)
    if diff > 0:
        batch = models.SupplyBatch(
            store_id          = store_id,
            product_id        = product_id,
            supplier_id       = None,
            supply_type       = models.SupplyType.adjust,
            quantity_received = diff,
            supply_price      = product.price_in,
            total_cost        = som(diff * product.price_in),
            is_paid           = True,
            notes             = notes or (reason.value if hasattr(reason, "value") else reason) or "Inventarizatsiya tuzatish",
            created_by        = employee_id,
        )
        db.add(batch)

    product.quantity   = new_quantity
    product.updated_at = now_tashkent()
    db.commit()
    db.refresh(adj)
    return adj


# ============================================================
# SALE
# ============================================================

def find_sale_by_client_uid(db: Session, store_id: int, client_uid: Optional[str]) -> Optional[models.Sale]:
    if not client_uid:
        return None
    return db.query(models.Sale).filter(
        models.Sale.store_id   == store_id,
        models.Sale.client_uid == client_uid,
    ).first()


def create_sale(
    db:          Session,
    sale_data:   schemas.SaleCreate,
    employee_id: int,
    can_sell_below_cost: bool = False,
    shift_id: Optional[int] = None,
) -> models.Sale:
    """
    Sotuv yaratish.
    ✅ receipt_number collision → 3x retry
    ✅ Oversell himoya
    ✅ Nasiya → customer.current_debt to'g'ri
    ✅ Toshkent vaqti
    """

    # ✅ Shu do'kon sotuvlari navbat bilan: ikki kassa bir vaqtda sotsa ham qoldiq va chek raqami to'g'ri
    lock_store(db, sale_data.store_id)
    dup = find_sale_by_client_uid(db, sale_data.store_id, sale_data.client_uid)
    if dup:
        return dup                      # oflayn navbat qayta yubordi — ikki marta yozilmaydi

    # can_sell_below_cost = admin. Admin narxni o'zgartira oladi va tannarxdan arzon sota oladi.
    is_admin   = can_sell_below_cost
    is_offline = bool(sale_data.is_offline)
    # Kassir chegirmasi chegarasi (do'kon sozlamasi; None — cheklanmagan)
    disc_limit = db.query(models.Store.max_cashier_discount).filter(models.Store.id == sale_data.store_id).scalar()
    method     = _safe_val(sale_data.payment_method)

    # ── 1. Mahsulotlarni tekshirish ──────────────────────────
    items_data   = []
    total_amount = 0.0
    total_cost   = 0.0
    total_profit = 0.0
    need:     dict[int, float]          = {}   # bitta tovar bir necha qatorda bo'lsa — jami miqdor
    # Hamma tovar — bitta so'rovda (har qator uchun alohida emas)
    ids = {i.product_id for i in sale_data.items}
    products: dict[int, models.Product] = {p.id: p for p in db.query(models.Product).filter(
        models.Product.id.in_(ids), models.Product.is_deleted == False).all()} if ids else {}

    for item in sale_data.items:
        product = products.get(item.product_id)
        # ✅ Mahsulot aynan shu do'konniki va o'chirilmagan bo'lishi shart
        if (not product
                or product.store_id != sale_data.store_id
                or getattr(product, "is_deleted", False)):
            raise ValueError(f"Mahsulot topilmadi: ID={item.product_id}")
        products[product.id] = product

        qty = round(float(item.quantity), 3)
        if qty <= 0:
            raise ValueError(f"'{product.name}': miqdor juda kichik (kamida 0.001)")
        if (not is_offline and _safe_val(product.unit_type) in ("dona", "blok")
                and qty != int(qty)):
            raise ValueError(f"'{product.name}' faqat butun sonda sotiladi")
        need[product.id] = round(need.get(product.id, 0.0) + qty, 3)

        # ✅ Narx serverdagi narx bo'yicha. Kassir narxni o'zgartira olmaydi — savatdagi narx
        # eskirgan bo'lsa (admin narxni o'zgartirgan) sotuv to'xtatiladi.
        list_price = som(float(product.price_out or 0))
        unit_price = list_price if item.price_out is None else som(float(item.price_out))
        if unit_price < 0:
            raise ValueError("Narx manfiy bo'lishi mumkin emas")
        if not is_admin and not is_offline and abs(unit_price - list_price) > 0.01:
            raise ValueError(
                f"'{product.name}' narxi o'zgargan: endi {list_price:,.0f} so'm. "
                f"Savatdagi narxni yangilang."
            )

        subtotal        = som(qty * unit_price)
        if item.discount_amount is not None:
            # Chegirma so'mda (qator chegirmasi + chek chegirmasining ulushi)
            discount_amount = som(min(float(item.discount_amount), subtotal))
            discount_pct    = round(discount_amount / subtotal * 100, 2) if subtotal else 0.0
        else:
            discount_pct    = round(float(getattr(item, "discount_percent", 0) or 0), 2)
            discount_amount = som(subtotal * discount_pct / 100)
        final_amount    = som(subtotal - discount_amount)

        # ✅ Kassir chegirmasi — do'kon belgilagan foizdan oshmasin (yaxlitlash uchun 0.5% bardosh)
        if (not is_admin and not is_offline and disc_limit is not None and subtotal > 0
                and discount_amount / subtotal * 100 > float(disc_limit) + 0.5):
            raise ValueError(
                f"'{product.name}': chegirma {discount_amount / subtotal * 100:.0f}% — "
                f"kassir ko'pi bilan {float(disc_limit):g}% bera oladi. Kattaroq chegirmani admin beradi."
            )

        # ✅ Kassir tovarni tannarxdan arzon sota olmaydi — CHEGIRMADAN KEYINGI narx tekshiriladi
        cost_unit = som(float(product.price_in or 0))
        if (not is_admin and not is_offline
                and final_amount + 0.01 < som(cost_unit * qty)):
            raise ValueError(
                f"'{product.name}' chegirma bilan tannarxdan ({cost_unit:,.0f}) arzon bo'lib qoldi. "
                f"Bunday narxda faqat admin sota oladi."
            )
        # ✅ Foyda chegirmadan KEYINGI summadan hisoblanadi
        item_profit     = final_amount - som(product.price_in * qty)

        items_data.append({
            "product":          product,
            "quantity":         qty,
            "unit_price":       unit_price,
            "cost_price":       som(float(product.price_in)),
            "discount_percent": discount_pct,
            "discount_amount":  discount_amount,
            "subtotal":         subtotal,
            "final_amount":     final_amount,
            "item_profit":      item_profit,
        })
        total_amount += final_amount
        total_cost   += som(product.price_in * qty)
        total_profit += item_profit

    # ✅ Yaxlitlash (85 500 → 85 000 yoki 86 000 — mayda pul yo'q). Qatorlarga summasi bo'yicha
    # taqsimlanadi: qaytarish, bekor qilish, foyda va kassa hisobi o'z-o'zidan to'g'ri bo'ladi
    # (mijozga aynan to'lagani qaytariladi). Kassir chegirmasi limitiga kirmaydi — 1 000 so'mdan kam.
    rounding = som(float(sale_data.rounding or 0))
    if rounding:
        base = som(total_amount)
        if base <= 0 or base + rounding < 0:
            raise ValueError("Bu chekni yaxlitlab bo'lmaydi")
        order = sorted(range(len(items_data)), key=lambda k: items_data[k]["final_amount"], reverse=True)
        left = rounding
        for k in order[1:]:                          # eng katta qatordan boshqalari — ulushi bo'yicha
            d = items_data[k]
            share = max(som(rounding * d["final_amount"] / base), -d["final_amount"])
            d["final_amount"] = som(d["final_amount"] + share)
            d["item_profit"]  = som(d["item_profit"] + share)
            left = som(left - share)
        big = items_data[order[0]]                   # qolgan tiyinlar — eng katta qatorga
        if big["final_amount"] + left < 0:
            raise ValueError("Bu chekni yaxlitlab bo'lmaydi")
        big["final_amount"] = som(big["final_amount"] + left)
        big["item_profit"]  = som(big["item_profit"] + left)
        total_amount += rounding
        total_profit += rounding

    # ✅ Qoldiq — tovarning BARCHA qatorlari jami bo'yicha tekshiriladi.
    # Oflayn sotuv allaqachon bo'lib o'tgan (tovar mijozda) — qoldiq yetmasa ham yoziladi.
    if not is_offline:
        for pid, qty in need.items():
            p = products[pid]
            if round(p.quantity, 3) < qty:
                raise ValueError(
                    f"'{p.name}' yetarli emas: omborda {p.quantity:g}, savatda {qty:g}"
                )

    total_amount  = som(total_amount)
    total_cost    = som(total_cost)
    total_profit  = som(total_profit)
    paid_amount   = som(float(sale_data.paid_amount))

    # ── 2. To'lov tekshiruvi ──────────────────────────────────
    # Kassa summani so'mgacha yaxlitlaydi — 1 so'mgacha farqqa ruxsat
    card_amount = 0.0
    if method == "aralash":
        card_amount = som(float(sale_data.card_amount or 0))
        if card_amount <= 0:
            raise ValueError("Aralash to'lovda karta summasini kiriting")
        if card_amount >= total_amount:
            raise ValueError("Karta summasi chekdan kam bo'lsin (hammasi kartadan bo'lsa — Plastik tanlang)")
        cash_due = som(total_amount - card_amount)
        if not is_offline and paid_amount + 1 < cash_due:
            raise ValueError(f"Naqd yetarli emas: {paid_amount:,.0f} / {cash_due:,.0f}")
        change_amount = som(max(0.0, paid_amount - cash_due))
        paid_amount   = som(paid_amount + card_amount)      # mijoz bergan jami
    elif method == "naqd":
        if not is_offline and paid_amount + 1 < total_amount:
            raise ValueError(
                f"To'langan summa yetarli emas: {paid_amount:,.0f} / {total_amount:,.0f}"
            )
        change_amount = som(max(0.0, paid_amount - total_amount))
    elif method == "plastik":
        paid_amount   = total_amount          # karta aynan chek summasini yechadi
        card_amount   = total_amount
        change_amount = 0.0
    else:  # nasiya
        if paid_amount > total_amount + 1:
            if not is_offline:
                raise ValueError("Oldindan to'lov chek summasidan ko'p bo'lmasin")
        paid_amount   = min(paid_amount, total_amount)
        change_amount = 0.0

    # ── 2b. Nasiya tekshiruv ──────────────────────────────────
    if method == "nasiya":
        if not sale_data.customer_id:
            raise ValueError("Nasiya sotuvda mijoz tanlanishi shart")
    # ✅ Mijoz aynan shu do'konniki bo'lishi shart
    if sale_data.customer_id:
        cust = db.query(models.Customer).filter(
            models.Customer.id       == sale_data.customer_id,
            models.Customer.store_id == sale_data.store_id,
        ).first()
        if not cust:
            raise ValueError("Mijoz topilmadi")

    # ── 3. Ketma-ket chek raqami (do'kon ichida 1, 2, 3...) ───
    seq = next_receipt_seq(db, sale_data.store_id)
    db_sale = models.Sale(
        store_id       = sale_data.store_id,
        employee_id    = employee_id,
        customer_id    = sale_data.customer_id,
        total_amount   = total_amount,
        rounding_amount = rounding,
        total_cost     = total_cost,
        total_profit   = total_profit,
        payment_method = sale_data.payment_method,
        paid_amount    = paid_amount,
        card_amount    = card_amount,
        change_amount  = change_amount,
        notes          = sale_data.notes,
        receipt_seq    = seq,
        receipt_number = f"{sale_data.store_id}-{seq}",
        client_uid     = sale_data.client_uid,
        shift_id       = shift_id,
    )
    # Oflayn sotuv — haqiqiy sotilgan vaqt bilan yoziladi (kelajak va 30 kundan eski emas)
    if sale_data.is_offline and sale_data.offline_created_at:
        t = to_tashkent(sale_data.offline_created_at).replace(tzinfo=None)
        now = now_tashkent()
        if now - timedelta(days=30) <= t <= now + timedelta(minutes=5):
            db_sale.created_at = t
    db.add(db_sale)
    db.flush()

    # ── 4. SaleItem va qoldiq kamaytirish ────────────────────
    shortage_notes = []
    for d in items_data:
        db.add(models.SaleItem(
            sale_id           = db_sale.id,
            product_id        = d["product"].id,
            product_name      = d["product"].name,
            barcode           = d["product"].barcode,
            quantity          = d["quantity"],
            returned_quantity = 0.0,    # ✅ boshlang'ich
            unit_price        = d["unit_price"],
            cost_price        = d["cost_price"],
            discount_percent  = d["discount_percent"],
            discount_amount   = d["discount_amount"],
            subtotal          = d["subtotal"],
            final_amount      = d["final_amount"],
            item_profit       = d["item_profit"],
        ))
        left = round(d["product"].quantity - d["quantity"], 3)
        if left < 0:
            # Faqat oflayn sotuvda bo'lishi mumkin — qoldiq 0 da to'xtaydi, kamomad izohga yoziladi
            shortage_notes.append(f"{d['product'].name}: {abs(left):g} yetmagan")
            left = 0.0
        d["product"].quantity   = left
        d["product"].updated_at = now_tashkent()

    if shortage_notes:
        note = "⚠ Oflayn sotuv, omborda yetmagan: " + "; ".join(shortage_notes)
        db_sale.notes = f"{db_sale.notes}\n{note}" if db_sale.notes else note

    # ── 5. Nasiya → qarz qo'shish ────────────────────────────
    if _safe_val(sale_data.payment_method) == "nasiya" and sale_data.customer_id:
        customer = db.query(models.Customer).filter(
            models.Customer.id == sale_data.customer_id
        ).first()
        if customer:
            debt = som(total_amount - paid_amount)
            if debt > 0:
                customer.current_debt     = som(customer.current_debt     + debt)
                customer.total_debt_given = som(customer.total_debt_given + debt)
            customer.last_purchase_date = now_tashkent()

    db.commit()
    db.refresh(db_sale)
    return db_sale


def get_sale(db: Session, sale_id: int) -> Optional[models.Sale]:
    return db.query(models.Sale).options(
        joinedload(models.Sale.items),
        joinedload(models.Sale.employee),
        joinedload(models.Sale.customer),
        joinedload(models.Sale.returns),
    ).filter(models.Sale.id == sale_id).first()


def get_sales_history(
    db:             Session,
    store_id:       int,
    start_date:     Optional[datetime] = None,
    end_date:       Optional[datetime] = None,
    payment_method: Optional[str]      = None,
    employee_id:    Optional[int]      = None,
    limit:          int                = 100,
    skip:           int                = 0,
    include_cancelled: bool            = False,
) -> List[models.Sale]:
    q = db.query(models.Sale).options(
        # Ro'yxatlar — selectinload (JOIN qatorlarni ko'paytirmaydi, LIMIT to'g'ri ishlaydi)
        selectinload(models.Sale.items).joinedload(models.SaleItem.product),
        joinedload(models.Sale.employee),
        joinedload(models.Sale.customer),
        selectinload(models.Sale.returns),
    ).filter(models.Sale.store_id == store_id)
    if not include_cancelled:
        q = q.filter(models.Sale.is_cancelled == False)  # noqa: E712
    if start_date:
        q = q.filter(models.Sale.created_at >= start_date)
    if end_date:
        q = q.filter(models.Sale.created_at <= end_of_day(end_date))
    if payment_method:
        try:
            pm = models.PaymentMethod(payment_method)
            q  = q.filter(models.Sale.payment_method == pm)
        except ValueError:
            pass
    if employee_id:
        q = q.filter(models.Sale.employee_id == employee_id)

    return q.order_by(desc(models.Sale.created_at)).offset(skip).limit(limit).all()


def _reduce_customer_debt(db: Session, customer_id: int, amount: float, given: float) -> float:
    """Mijoz qarzini `amount` gacha kamaytiradi (joriy qarzdan oshmaydi).
    `given` — total_debt_given dan ayiriladigan summa. Haqiqatda ayirilgan summani qaytaradi."""
    customer = db.query(models.Customer).filter(models.Customer.id == customer_id).first()
    if not customer or amount <= 0:
        return 0.0
    reduce = som(min(amount, max(0.0, customer.current_debt)))
    customer.current_debt     = som(customer.current_debt - reduce)
    customer.total_debt_given = som(max(0.0, customer.total_debt_given - given))
    return reduce


def _make_return(
    db:          Session,
    sale:        models.Sale,
    product_id:  int,
    quantity:    float,
    reason:      Optional[str],
    employee:    Optional[models.Employee],
    shift_id:    Optional[int],
    is_cancel:   bool = False,
) -> models.SaleReturn:
    """Qaytarish hujjati (commit qilmaydi).
    ✅ Chek summasi O'ZGARMAYDI — qaytarish o'z sanasi bilan alohida yoziladi
    ✅ Bitta tovar chekda bir necha qatorda bo'lsa — qatorlar bo'yicha taqsimlanadi
    ✅ Nasiya: avval chekning to'lanmagan qismi qarzdan ayiriladi, qolgani mijozga naqd qaytariladi
    """
    lines = [i for i in sale.items if i.product_id == product_id]
    if not lines:
        raise ValueError("Bu mahsulot ushbu sotuvda (chekda) mavjud emas")
    product_name = lines[0].product_name

    max_returnable = round(sum(i.quantity - i.returned_quantity for i in lines), 3)
    quantity = round(float(quantity), 3)
    if quantity <= 0:
        raise ValueError("Miqdor juda kichik")
    if quantity > max_returnable + 1e-9:
        raise ValueError(f"Ko'pi bilan {max_returnable:g} ta {product_name} qaytarish mumkin")

    refund_amount = cost_amount = 0.0
    left = quantity
    for line in lines:
        if left <= 0:
            break
        take = round(min(round(line.quantity - line.returned_quantity, 3), left), 3)
        if take <= 0:
            continue
        unit_paid      = (line.final_amount / line.quantity) if line.quantity else 0.0
        refund_amount += unit_paid * take
        cost_amount   += line.cost_price * take
        line.returned_quantity = round(line.returned_quantity + take, 3)
        left = round(left - take, 3)
    refund_amount = som(refund_amount)
    cost_amount   = som(cost_amount)

    method = _safe_val(sale.payment_method)
    debt_amount = 0.0
    if method == "nasiya" and sale.customer_id:
        # Chekning hali qarzdan ayirilmagan to'lanmagan qismi
        already = db.query(func.coalesce(func.sum(models.SaleReturn.debt_amount), 0.0)).filter(
            models.SaleReturn.sale_id == sale.id).scalar() or 0.0
        unpaid = som(max(0.0, sale.total_amount - sale.paid_amount - already))
        part   = som(min(refund_amount, unpaid))
        debt_amount = _reduce_customer_debt(db, sale.customer_id, part, part)
    cash_amount = som(refund_amount - debt_amount)

    ret = models.SaleReturn(
        sale_id       = sale.id,
        product_id    = product_id,
        product_name  = product_name,
        quantity      = quantity,
        refund_amount = refund_amount,
        cost_amount   = cost_amount,
        refund_method = "plastik" if method == "plastik" else "naqd",
        cash_amount   = cash_amount,
        debt_amount   = debt_amount,
        is_cancel     = is_cancel,
        shift_id      = shift_id,
        reason        = reason,
        employee_id   = employee.id if employee else None,
        employee_name = employee.full_name if employee else "Noma'lum",
    )
    db.add(ret)

    product = db.query(models.Product).filter(models.Product.id == product_id).first()
    if product:
        product.quantity   = round(product.quantity + quantity, 3)
        product.updated_at = now_tashkent()
    return ret


def _lock_for_sale(db: Session, sale_id: int) -> None:
    sid = db.query(models.Sale.store_id).filter(models.Sale.id == sale_id).scalar()
    if sid:
        lock_store(db, sid)


def cancel_sale(
    db:           Session,
    sale_id:      int,
    cancelled_by: int,
    shift_id:     Optional[int] = None,
) -> models.Sale:
    """Chekni bekor qilish = qolgan hamma tovarni qaytarish hujjati (bugungi sana bilan).
    Chek summasi o'zgarmaydi; kechagi savdo bugungi bekor qilishdan o'zgarmaydi."""
    _lock_for_sale(db, sale_id)
    sale = db.query(models.Sale).options(joinedload(models.Sale.items)).filter(models.Sale.id == sale_id).first()
    if not sale:
        raise ValueError("Sotuv topilmadi")
    if sale.is_cancelled:
        raise ValueError("Bu sotuv allaqachon bekor qilingan")

    emp = db.query(models.Employee).filter(models.Employee.id == cancelled_by).first()
    remaining: dict[int, float] = {}
    for it in sale.items:
        remaining[it.product_id] = round(remaining.get(it.product_id, 0.0) + it.quantity - it.returned_quantity, 3)

    cash_refund = 0.0
    for pid, qty in remaining.items():
        if qty > 0:
            r = _make_return(db, sale, pid, qty, "Chek bekor qilindi", emp, shift_id, is_cancel=True)
            cash_refund += r.cash_amount

    sale.is_cancelled = True
    sale.cancelled_by = cancelled_by
    sale.cancelled_at = now_tashkent()
    db.commit()
    db.refresh(sale)
    sale.cash_refund = som(cash_refund)     # javob uchun (bazada saqlanmaydi)
    return sale


def return_sale_item(
    db:          Session,
    sale_id:     int,
    product_id:  int,
    quantity:    float,
    reason:      Optional[str],
    employee_id: int,
    shift_id:    Optional[int] = None,
) -> models.SaleReturn:
    _lock_for_sale(db, sale_id)
    sale = db.query(models.Sale).options(joinedload(models.Sale.items)).filter(models.Sale.id == sale_id).first()
    if not sale:
        raise ValueError("Sotuv topilmadi")
    if sale.is_cancelled:
        raise ValueError("Bekor qilingan sotuvdan mahsulot qaytarib bo'lmaydi")
    emp = db.query(models.Employee).filter(models.Employee.id == employee_id).first()
    ret = _make_return(db, sale, product_id, quantity, reason, emp, shift_id)
    db.commit()
    db.refresh(ret)
    ret.cash_refund = ret.cash_amount
    return ret



def get_sale_returns(db: Session, sale_id: int) -> List[models.SaleReturn]:
    return db.query(models.SaleReturn).filter(
        models.SaleReturn.sale_id == sale_id
    ).order_by(models.SaleReturn.created_at).all()


def get_sales_report(
    db:         Session,
    store_id:   int,
    start_date: datetime,
    end_date:   datetime,
) -> dict:
    sales = db.query(models.Sale).filter(
        models.Sale.store_id     == store_id,
        models.Sale.is_cancelled == False,
        models.Sale.created_at   >= start_date,
        models.Sale.created_at   <= end_of_day(end_date),
    ).all()

    breakdown = {"naqd": 0.0, "plastik": 0.0, "nasiya": 0.0}
    for sale in sales:
        m = _safe_val(sale.payment_method)
        if m in breakdown:
            breakdown[m] += sale.total_amount

    return {
        "summary": {
            "total_sales":  som(sum(s.total_amount  for s in sales)),
            "total_cost":   som(sum(s.total_cost    for s in sales)),
            "total_profit": som(sum(s.total_profit  for s in sales)),
            "sales_count":  len(sales),
        },
        "payments": {k: som(v) for k, v in breakdown.items()},
        "period": {
            "start": start_date.isoformat(),
            "end":   end_date.isoformat(),
        },
    }


# ============================================================
# CUSTOMER
# ============================================================

def next_customer_page(db: Session, store_id: int) -> int:
    """Daftardagi keyingi bo'sh bet: eng katta raqam + 1"""
    m = db.query(func.max(models.Customer.page_number)).filter(models.Customer.store_id == store_id).scalar()
    return int(m or 0) + 1


def check_customer_page(db: Session, store_id: int, page: int, exclude_id: Optional[int] = None) -> None:
    q = db.query(models.Customer).filter(models.Customer.store_id == store_id, models.Customer.page_number == page)
    if exclude_id:
        q = q.filter(models.Customer.id != exclude_id)
    busy = q.first()
    if busy:
        raise ValueError(f"{page}-bet band: {busy.full_name}" + ("" if busy.is_active else " (o'chirilgan)"))


def create_customer(db: Session, data: schemas.CustomerCreate, store_id: int) -> models.Customer:
    d = data.model_dump(exclude={"store_id"})
    if d.get("page_number"):
        check_customer_page(db, store_id, d["page_number"])
    else:
        d["page_number"] = next_customer_page(db, store_id)
    c = models.Customer(
        **d,
        store_id         = store_id,
        current_debt     = 0.0,
        total_debt_given = 0.0,
        total_debt_paid  = 0.0,
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    return c


def get_customer(db: Session, customer_id: int) -> Optional[models.Customer]:
    return db.query(models.Customer).filter(
        models.Customer.id        == customer_id,
        models.Customer.is_active == True,
    ).first()


def get_store_customers(db: Session, store_id: int) -> List[models.Customer]:
    return db.query(models.Customer).filter(
        models.Customer.store_id  == store_id,
        models.Customer.is_active == True,
    ).order_by(models.Customer.full_name).all()


def search_customers(db: Session, store_id: int, query: str = "") -> List[models.Customer]:
    q = db.query(models.Customer).filter(
        models.Customer.store_id  == store_id,
        models.Customer.is_active == True,
    )
    query = (query or "").strip()
    if query:
        conds = [models.Customer.full_name.ilike(f"%{query}%"), models.Customer.phone.ilike(f"%{query}%")]
        if query.isdigit():
            conds.append(models.Customer.page_number == int(query))     # daftar beti
        q = q.filter(or_(*conds))
    rows = q.order_by(models.Customer.full_name).all()
    if query.isdigit():
        # Aynan shu bet raqami — birinchi
        rows.sort(key=lambda c: 0 if c.page_number == int(query) else 1)
    return rows


def update_customer(db: Session, customer_id: int, data: schemas.CustomerUpdate) -> Optional[models.Customer]:
    c = get_customer(db, customer_id)
    if not c:
        return None
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(c, k, v)
    db.commit()
    db.refresh(c)
    return c


def get_customers_with_debt(db: Session, store_id: int) -> List[models.Customer]:
    return db.query(models.Customer).filter(
        models.Customer.store_id   == store_id,
        models.Customer.is_active  == True,
        models.Customer.current_debt > 0,
    ).order_by(desc(models.Customer.current_debt)).all()


def create_debt_payment(
    db:          Session,
    data:        schemas.DebtPaymentCreate,
    received_by: int,
    shift_id:    Optional[int] = None,
) -> models.DebtPayment:
    sid = db.query(models.Customer.store_id).filter(models.Customer.id == data.customer_id).scalar()
    if sid:
        lock_store(db, sid)
    customer = get_customer(db, data.customer_id)
    if not customer:
        raise ValueError("Mijoz topilmadi")
    if som(data.amount) > som(customer.current_debt):
        raise ValueError(
            f"To'lov ({data.amount}) qarzdan ({customer.current_debt}) katta"
        )
    payment = models.DebtPayment(
        customer_id    = data.customer_id,
        amount         = data.amount,
        payment_method = data.payment_method,
        comment        = data.comment,
        received_by    = received_by,
        shift_id       = shift_id,
    )
    db.add(payment)
    customer.current_debt    = som(customer.current_debt    - data.amount)
    customer.total_debt_paid = som(customer.total_debt_paid + data.amount)
    db.commit()
    db.refresh(payment)
    return payment


def get_customer_history(
    db:          Session,
    customer_id: int,
    limit:       int = 50,
) -> list:
    """Sotuvlar + to'lovlar — birlashtirilgan tarix"""
    sales = db.query(models.Sale).options(
        joinedload(models.Sale.items)
    ).filter(
        models.Sale.customer_id  == customer_id,
        models.Sale.is_cancelled == False,
    ).order_by(desc(models.Sale.created_at)).limit(limit).all()

    payments = db.query(models.DebtPayment).filter(
        models.DebtPayment.customer_id == customer_id,
    ).order_by(desc(models.DebtPayment.payment_date)).limit(limit).all()

    history = []
    for s in sales:
        history.append({
            "type":    "sale",
            "date":    s.created_at.isoformat(),
            "amount":  s.total_amount,
            "paid":    s.paid_amount,
            "debt":    som(s.total_amount - s.paid_amount),
            "receipt": receipt_label(s),
            "method":  _safe_val(s.payment_method),
            "items": [
                {
                    "name":  i.product_name,
                    "qty":   i.net_quantity,        # ✅ net (qaytarilganlar chiqarilib)
                    "price": i.unit_price,
                }
                for i in s.items
            ],
        })
    for p in payments:
        history.append({
            "type":   "payment",
            "date":   p.payment_date.isoformat(),
            "amount": p.amount,
            "method": _safe_val(p.payment_method),
            "note":   p.comment,
        })

    history.sort(key=lambda x: x["date"], reverse=True)
    return history[:limit]


# ============================================================
# SUPPLIER
# ============================================================

def create_supplier(db: Session, data: schemas.SupplierCreate, store_id: int) -> models.Supplier:
    s = models.Supplier(**data.model_dump(), store_id=store_id)
    db.add(s)
    db.commit()
    db.refresh(s)
    return s


def get_supplier(db: Session, supplier_id: int) -> Optional[models.Supplier]:
    return db.query(models.Supplier).filter(
        models.Supplier.id        == supplier_id,
        models.Supplier.is_active == True,
    ).first()


def get_store_suppliers(db: Session, store_id: int) -> List[models.Supplier]:
    return db.query(models.Supplier).filter(
        models.Supplier.store_id  == store_id,
        models.Supplier.is_active == True,
    ).order_by(models.Supplier.name).all()


def create_supply_batch(
    db:         Session,
    data:       schemas.SupplyBatchCreate,
    store_id:   int,
    created_by: int,
) -> models.SupplyBatch:
    """
    ✅ supply_type=restock (kirim tarixida to'g'ri ko'rinadi)
    ✅ is_paid=False → supplier.current_debt yangilanadi
    ✅ store_id yoziladi
    """
    lock_store(db, store_id)
    product = get_product(db, data.product_id)
    if not product:
        raise ValueError("Mahsulot topilmadi")

    total_cost = som(data.quantity_received * data.supply_price)

    batch = models.SupplyBatch(
        store_id          = store_id,
        product_id        = data.product_id,
        supplier_id       = data.supplier_id,
        supply_type       = models.SupplyType.restock,    # ← kirim tarixida 'Yetkazib beruvchi'
        quantity_received = data.quantity_received,
        supply_price      = data.supply_price,
        price_out         = data.price_out,
        total_cost        = total_cost,
        is_paid           = data.is_paid,
        created_by        = created_by,
    )
    db.add(batch)

    receive_into_stock(product, data.quantity_received, data.supply_price)
    if data.price_out and data.price_out > 0:
        product.price_out = data.price_out

    # ✅ Ta'minotchi hisobi: jami keltirilgan har doim, to'lanmagani — qarzga
    if data.supplier_id:
        supplier = get_supplier(db, data.supplier_id)
        if supplier:
            supplier.total_supplied = som(supplier.total_supplied + total_cost)
            if data.is_paid:
                supplier.total_paid   = som(supplier.total_paid + total_cost)
            else:
                supplier.current_debt = som(supplier.current_debt + total_cost)

    db.commit()
    db.refresh(batch)
    return batch


def receive_into_stock(product: models.Product, qty: float, price: float) -> None:
    """Kirim: qoldiq oshadi, tannarx — O'RTACHA (eski qoldiq va yangi kirim narxi bo'yicha).
    Misol: 10 ta × 3 000 bor edi, 10 ta × 3 500 keldi → tannarx 3 250."""
    old_q = max(0.0, float(product.quantity or 0))
    old_p = float(product.price_in or 0)
    qty, price = float(qty), float(price)
    if old_q > 0 and old_p > 0 and price > 0:
        # So'mda tiyin yo'q — butun so'mga yaxlitlanadi (8131.58 emas, 8132)
        product.price_in = float(round((old_q * old_p + qty * price) / (old_q + qty)))
    elif price > 0 or old_q <= 0:
        product.price_in = som(price)
    product.quantity   = round(old_q + qty, 3)
    product.updated_at = now_tashkent()


def get_supply_history(
    db:          Session,
    store_id:    int,
    product_id:  Optional[int]      = None,
    supplier_id: Optional[int]      = None,
    start_date:  Optional[datetime] = None,
    end_date:    Optional[datetime] = None,
    supply_type: Optional[str]      = None,
    limit:       int                = 100,
) -> List[models.SupplyBatch]:
    q = db.query(models.SupplyBatch).options(
        joinedload(models.SupplyBatch.product),
        joinedload(models.SupplyBatch.supplier),
        joinedload(models.SupplyBatch.creator),
    ).filter(
        models.SupplyBatch.store_id == store_id
    )
    if product_id:
        q = q.filter(models.SupplyBatch.product_id == product_id)
    if supplier_id:
        q = q.filter(models.SupplyBatch.supplier_id == supplier_id)
    if start_date:
        q = q.filter(models.SupplyBatch.created_at >= start_date)
    if end_date:
        q = q.filter(models.SupplyBatch.created_at <= end_of_day(end_date))
    if supply_type:
        try:
            st = models.SupplyType(supply_type)
            q  = q.filter(models.SupplyBatch.supply_type == st)
        except ValueError:
            pass
    return q.order_by(desc(models.SupplyBatch.created_at)).limit(limit).all()


def create_supplier_payment(
    db:      Session,
    data:    schemas.SupplierPaymentCreate,
    paid_by: int,
    shift_id: Optional[int] = None,
) -> models.SupplierPayment:
    sid = db.query(models.Supplier.store_id).filter(models.Supplier.id == data.supplier_id).scalar()
    if sid:
        lock_store(db, sid)
    supplier = get_supplier(db, data.supplier_id)
    if not supplier:
        raise ValueError("Ta'minotchi topilmadi")
    if som(data.amount) > som(supplier.current_debt):
        raise ValueError(
            f"To'lov ({data.amount}) qarzdan ({supplier.current_debt}) katta"
        )
    payment = models.SupplierPayment(
        **data.model_dump(exclude={"from_cash"}),
        paid_by=paid_by,
        shift_id=shift_id,
    )
    db.add(payment)
    supplier.current_debt = som(supplier.current_debt - data.amount)
    supplier.total_paid   = som(supplier.total_paid   + data.amount)
    db.commit()
    db.refresh(payment)
    return payment


# ============================================================
# EXPENSE
# ============================================================

def create_expense(
    db:          Session,
    data:        schemas.ExpenseCreate,
    store_id:    int,
    employee_id: int,
    payment_method: str = "naqd",
    shift_id:    Optional[int] = None,
) -> models.Expense:
    exp = models.Expense(
        **data.model_dump(exclude={"store_id"}),
        store_id   = store_id,
        created_by = employee_id,
        payment_method = payment_method,
        shift_id   = shift_id,
    )
    db.add(exp)
    db.commit()
    db.refresh(exp)
    return exp


def get_store_expenses(
    db:         Session,
    store_id:   int,
    start_date: Optional[datetime] = None,
    end_date:   Optional[datetime] = None,
    limit:      int                = 100,
) -> List[models.Expense]:
    q = db.query(models.Expense).filter(models.Expense.store_id == store_id)
    if start_date:
        q = q.filter(models.Expense.created_at >= start_date)
    if end_date:
        q = q.filter(models.Expense.created_at <= end_of_day(end_date))
    return q.order_by(desc(models.Expense.created_at)).limit(limit).all()