"""
NovaPOS — Database Models v2.1
================================
Tuzatilgan muammolar:
  ✅ Barcha datetime.utcnow() → now_tashkent() (UTC+5)
  ✅ func.now() o'rniga server_default bilan now_tashkent
  ✅ SaleReturn — product_name denormalized (JOIN yo'q)
  ✅ SaleItem — total property, returned_quantity tracking
  ✅ SupplyBatch — store_id, supply_type (initial/restock)
  ✅ StockAdjustment — store_id
  ✅ receipt_number — collision safe
  ✅ PaymentMethod — to'g'ri
  ✅ AIProductScan model
  ✅ OfflineQueue — offline operatsiyalar navbati
"""

from sqlalchemy import (
    Column, Integer, String, Float, ForeignKey,
    DateTime, Enum, Boolean, Text, Index, CheckConstraint
)
from sqlalchemy.orm import relationship, declarative_base
from sqlalchemy.sql import func
import enum

from app.timezone_utils import now_tashkent

Base = declarative_base()


# ============================================
# ENUMS
# ============================================

class UnitType(enum.Enum):
    dona  = "dona"
    kg    = "kg"
    litr  = "litr"
    metr  = "metr"
    blok  = "blok"

class PaymentMethod(enum.Enum):
    naqd    = "naqd"
    plastik = "plastik"
    nasiya  = "nasiya"
    aralash = "aralash"   # naqd + karta (faqat sotuvda)

class EmployeeRole(enum.Enum):
    super_admin = "super_admin"
    admin       = "admin"
    cashier     = "sotuvchi"

class AdjustmentReason(enum.Enum):
    inventory   = "inventarizatsiya"
    damage      = "shikastlangan"
    return_item = "qaytarish"
    correction  = "tuzatish"
    other       = "boshqa"

class SupplyType(enum.Enum):
    initial = "initial"    # Mahsulot qo'shilganda boshlang'ich qoldiq
    restock = "restock"    # Yetkazib beruvchidan kelgan kirim
    return_ = "return"     # Qaytarish natijasida qoldiq oshdi
    adjust  = "adjust"     # Inventarizatsiya tuzatish


# ============================================
# STORE
# ============================================

class Store(Base):
    __tablename__ = "stores"

    id                       = Column(Integer, primary_key=True, index=True)
    name                     = Column(String(255), nullable=False)
    phone                    = Column(String(50), nullable=True)
    address                  = Column(String(500), nullable=True)
    is_active                = Column(Boolean, default=True, index=True)
    payment_status           = Column(String(20), default="trial", index=True)
    subscription_expires_at  = Column(DateTime, nullable=True)
    # Ketma-ket chek raqami hisoblagichi (har do'konda 1, 2, 3...)
    receipt_seq              = Column(Integer, nullable=False, default=0)
    # Kassir beradigan eng katta chegirma, %. None — cheklanmagan (faqat tannarxdan past sotib bo'lmaydi)
    max_cashier_discount     = Column(Float, nullable=True)
    created_at               = Column(DateTime, default=now_tashkent)
    updated_at               = Column(DateTime, default=now_tashkent, onupdate=now_tashkent)

    # Relationships
    employees              = relationship("Employee",            back_populates="store", lazy="select")
    categories             = relationship("Category",            back_populates="store", lazy="select")
    products               = relationship("Product",             back_populates="store", lazy="select")
    customers              = relationship("Customer",            back_populates="store", lazy="select")
    sales                  = relationship("Sale",                back_populates="store", lazy="select")
    suppliers              = relationship("Supplier",            back_populates="store", lazy="select")
    expenses               = relationship("Expense",             back_populates="store", lazy="select")
    subscription_requests  = relationship("SubscriptionRequest", back_populates="store", lazy="select")


# ============================================
# EMPLOYEE
# ============================================

class Employee(Base):
    __tablename__ = "employees"

    id              = Column(Integer, primary_key=True, index=True)
    store_id        = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=True, index=True)
    full_name       = Column(String(100), nullable=False)
    username        = Column(String(50), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    pin_code        = Column(String(255), nullable=False)
    role            = Column(Enum(EmployeeRole), default=EmployeeRole.admin, index=True)
    is_active       = Column(Boolean, default=True, index=True)
    device_id       = Column(String(255), nullable=True)
    last_seen_at    = Column(DateTime, nullable=True)
    # ✅ Xavfsizlik: parol o'zgarsa / "hamma qurilmadan chiqish" — versiya oshadi, eski tokenlar bekor
    token_version   = Column(Integer, nullable=False, default=0)
    # ✅ Parol/PIN ni taxmin qilishdan himoya: ketma-ket xato urinishlar va vaqtinchalik bloklash
    failed_logins   = Column(Integer, nullable=False, default=0)
    locked_until    = Column(DateTime, nullable=True)
    created_at      = Column(DateTime, default=now_tashkent)

    store                  = relationship("Store",           back_populates="employees")
    sales                  = relationship("Sale",            back_populates="employee", foreign_keys="[Sale.employee_id]")
    performed_adjustments  = relationship("StockAdjustment", back_populates="employee")

    __table_args__ = (
        Index("idx_employee_store_role", "store_id", "role"),
    )


# ============================================
# CATEGORY
# ============================================

class Category(Base):
    __tablename__ = "categories"

    id          = Column(Integer, primary_key=True, index=True)
    store_id    = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    name        = Column(String(100), nullable=False)
    description = Column(Text, nullable=True)
    is_active   = Column(Boolean, default=True)
    created_at  = Column(DateTime, default=now_tashkent)

    store    = relationship("Store",   back_populates="categories")
    products = relationship("Product", back_populates="category")

    __table_args__ = (
        Index("idx_category_store", "store_id", "name"),
    )


# ============================================
# PRODUCT
# ============================================

class Product(Base):
    __tablename__ = "products"

    id               = Column(Integer, primary_key=True, index=True)
    store_id         = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id      = Column(Integer, ForeignKey("categories.id", ondelete="SET NULL"), nullable=True)
    name             = Column(String(255), nullable=False, index=True)
    barcode          = Column(String(50), nullable=True, index=True)
    short_code       = Column(String(20), nullable=True, index=True)
    sku              = Column(String(50), nullable=True)
    unit_type        = Column(Enum(UnitType), default=UnitType.dona, nullable=False)
    price_in         = Column(Float, nullable=False, default=0.0)
    price_out        = Column(Float, nullable=False, default=0.0)
    quantity         = Column(Float, default=0.0, nullable=False)
    min_stock_limit  = Column(Float, default=2.0)
    max_stock_limit  = Column(Float, nullable=True)
    description      = Column(Text, nullable=True)
    image_url        = Column(String(500), nullable=True)
    is_deleted       = Column(Boolean, default=False, index=True)
    created_at       = Column(DateTime, default=now_tashkent)
    updated_at       = Column(DateTime, default=now_tashkent, onupdate=now_tashkent)

    store      = relationship("Store",    back_populates="products")
    category   = relationship("Category", back_populates="products")
    sale_items = relationship("SaleItem", back_populates="product")
    batches    = relationship("SupplyBatch", back_populates="product")

    __table_args__ = (
        CheckConstraint("price_in >= 0",  name="chk_price_in_pos"),
        CheckConstraint("price_out >= 0", name="chk_price_out_pos"),
        CheckConstraint("quantity >= 0",  name="chk_qty_pos"),
        Index("idx_product_store_code",    "store_id", "short_code"),
        Index("idx_product_store_barcode", "store_id", "barcode"),
        Index("idx_product_search",        "store_id", "name", "is_deleted"),
    )


# ============================================
# SALE
# ============================================

class Sale(Base):
    __tablename__ = "sales"

    id              = Column(Integer, primary_key=True, index=True)
    store_id        = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    employee_id     = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True)
    customer_id     = Column(Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True)
    total_amount    = Column(Float, nullable=False)
    total_cost      = Column(Float, nullable=False, default=0.0)
    total_profit    = Column(Float, nullable=False, default=0.0)
    payment_method  = Column(Enum(PaymentMethod), nullable=False)
    paid_amount     = Column(Float, nullable=False, default=0.0)   # mijoz bergan jami (naqd + karta)
    # Yaxlitlash, so'm (85 500 → 85 000: −500). Qatorlar summasiga allaqachon taqsimlangan — faqat chekda ko'rsatish uchun
    rounding_amount = Column(Float, nullable=False, default=0.0, server_default="0")
    card_amount     = Column(Float, nullable=False, default=0.0)   # shundan karta orqali (plastik/aralash)
    change_amount   = Column(Float, default=0.0)
    receipt_number  = Column(String(50), unique=True, index=True)   # "{do'kon}-{raqam}" (eski: "CH-XXXXXXXX")
    receipt_seq     = Column(Integer, nullable=True)                 # do'kon ichidagi ketma-ket raqam: 1, 2, 3...
    client_uid      = Column(String(64), nullable=True, index=True)  # oflayn sotuv takrorlanmasligi uchun
    shift_id        = Column(Integer, ForeignKey("cash_shifts.id", ondelete="SET NULL"), nullable=True, index=True)
    notes           = Column(Text, nullable=True)
    # ✅ Chek summalari (total_amount/cost/profit) sotuvdan keyin O'ZGARMAYDI.
    # Qaytarish va bekor qilish — alohida SaleReturn hujjatlari (o'z sanasi bilan).
    is_cancelled    = Column(Boolean, default=False, index=True)
    cancelled_by    = Column(Integer, ForeignKey("employees.id"), nullable=True)
    cancelled_at    = Column(DateTime, nullable=True)
    created_at      = Column(DateTime, default=now_tashkent, index=True)

    store    = relationship("Store",    back_populates="sales")
    employee = relationship("Employee", back_populates="sales", foreign_keys=[employee_id])
    canceller= relationship("Employee", foreign_keys=[cancelled_by])
    customer = relationship("Customer", back_populates="sales")
    items    = relationship("SaleItem",   back_populates="sale", cascade="all, delete-orphan", lazy="select")
    returns  = relationship("SaleReturn", back_populates="sale",  lazy="select")

    __table_args__ = (
        Index("idx_sale_store_date",    "store_id", "created_at"),
        Index("idx_sale_store_payment", "store_id", "payment_method"),
        Index("ux_sale_store_seq",      "store_id", "receipt_seq", unique=True),
        # Oflayn sotuv ikki marta yozilmasin (bir do'konda bitta client_uid)
        Index("ux_sales_store_client_uid", "store_id", "client_uid", unique=True),
    )


# ============================================
# SALE ITEM
# ============================================

class SaleItem(Base):
    __tablename__ = "sale_items"

    id               = Column(Integer, primary_key=True, index=True)
    sale_id          = Column(Integer, ForeignKey("sales.id", ondelete="CASCADE"), nullable=False)
    product_id       = Column(Integer, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False)
    product_name     = Column(String(255), nullable=False)   # denormalized
    barcode          = Column(String(50), nullable=True)
    quantity         = Column(Float, nullable=False)
    # ✅ returned_quantity — qaytarilgan miqdorni kuzatish uchun
    returned_quantity = Column(Float, nullable=False, default=0.0)
    unit_price       = Column(Float, nullable=False)
    cost_price       = Column(Float, nullable=False)
    discount_percent = Column(Float, default=0.0)
    discount_amount  = Column(Float, default=0.0)
    subtotal         = Column(Float, nullable=False)
    final_amount     = Column(Float, nullable=False)
    item_profit      = Column(Float, nullable=False, default=0.0)

    sale    = relationship("Sale",    back_populates="items")
    product = relationship("Product", back_populates="sale_items")

    @property
    def total(self):
        return self.final_amount

    @property
    def net_quantity(self):
        """Haqiqiy sotilgan miqdor (qaytarilganlar chiqarilib)"""
        return round(self.quantity - self.returned_quantity, 3)

    __table_args__ = (
        CheckConstraint("quantity > 0", name="chk_sale_item_qty"),
        CheckConstraint("returned_quantity >= 0", name="chk_sale_item_returned_qty"),
        Index("idx_sale_item_sale",    "sale_id"),
        Index("idx_sale_item_product", "product_id"),
    )


# ============================================
# SALE RETURN
# ============================================

class SaleReturn(Base):
    __tablename__ = "sale_returns"

    id             = Column(Integer, primary_key=True, index=True)
    sale_id        = Column(Integer, ForeignKey("sales.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id     = Column(Integer, ForeignKey("products.id", ondelete="SET NULL"), nullable=True)
    product_name   = Column(String(255), nullable=True)    # denormalized
    quantity       = Column(Float, nullable=False)
    refund_amount  = Column(Float, nullable=False)
    reason         = Column(Text, nullable=True)
    employee_id    = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True)
    employee_name  = Column(String(100), nullable=True)    # denormalized
    cost_amount    = Column(Float, nullable=False, default=0.0)   # qaytgan tovar tannarxi (foydadan ayiriladi)
    refund_method  = Column(String(20), nullable=False, default="naqd")  # pul qaysi usulda qaytarildi
    cash_amount    = Column(Float, nullable=False, default=0.0)   # mijozga qo'lda qaytarilgan pul
    debt_amount    = Column(Float, nullable=False, default=0.0)   # mijoz qarzidan ayirilgan qismi
    is_cancel      = Column(Boolean, nullable=False, default=False)  # chek bekor qilinganda yozilgan
    shift_id       = Column(Integer, ForeignKey("cash_shifts.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at     = Column(DateTime, default=now_tashkent, index=True)

    sale     = relationship("Sale",     back_populates="returns")
    product  = relationship("Product")
    employee = relationship("Employee")

    __table_args__ = (
        CheckConstraint("quantity > 0",       name="chk_return_qty"),
        CheckConstraint("refund_amount >= 0", name="chk_return_amount"),
    )


# ============================================
# CUSTOMER
# ============================================

class Customer(Base):
    __tablename__ = "customers"

    id                 = Column(Integer, primary_key=True, index=True)
    store_id           = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    full_name          = Column(String(255), nullable=False, index=True)
    # Nasiya daftaridagi bet raqami: "meni 42-betga yozing" — kassada 42 yozilsa, mijoz chiqadi
    page_number        = Column(Integer, nullable=True)
    phone              = Column(String(50), nullable=True, index=True)
    address            = Column(String(500), nullable=True)
    current_debt       = Column(Float, default=0.0, nullable=False)
    total_debt_given   = Column(Float, default=0.0)
    total_debt_paid    = Column(Float, default=0.0)
    notes              = Column(Text, nullable=True)
    is_active          = Column(Boolean, default=True, index=True)
    created_at         = Column(DateTime, default=now_tashkent)
    last_purchase_date = Column(DateTime, nullable=True)

    store    = relationship("Store",       back_populates="customers")
    sales    = relationship("Sale",        back_populates="customer")
    payments = relationship("DebtPayment", back_populates="customer", cascade="all, delete-orphan")

    __table_args__ = (
        Index("idx_customer_store_phone", "store_id", "phone"),
        Index("idx_customer_debt",        "store_id", "current_debt"),
        Index("ux_customer_store_page",   "store_id", "page_number", unique=True),
    )


# ============================================
# DEBT PAYMENT
# ============================================

class DebtPayment(Base):
    __tablename__ = "debt_payments"

    id             = Column(Integer, primary_key=True, index=True)
    customer_id    = Column(Integer, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False)
    sale_id        = Column(Integer, ForeignKey("sales.id", ondelete="SET NULL"), nullable=True)
    amount         = Column(Float, nullable=False)
    payment_method = Column(Enum(PaymentMethod), nullable=False, default=PaymentMethod.naqd)
    payment_date   = Column(DateTime, default=now_tashkent, index=True)
    received_by    = Column(Integer, ForeignKey("employees.id"), nullable=True)
    comment        = Column(String(255), nullable=True)
    shift_id       = Column(Integer, ForeignKey("cash_shifts.id", ondelete="SET NULL"), nullable=True, index=True)

    customer = relationship("Customer", back_populates="payments")

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_debt_payment_pos"),
        Index("idx_debt_payment_cust_date", "customer_id", "payment_date"),
    )


# ============================================
# SUPPLIER
# ============================================

class Supplier(Base):
    __tablename__ = "suppliers"

    id              = Column(Integer, primary_key=True, index=True)
    store_id        = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    name            = Column(String(255), nullable=False, index=True)
    phone           = Column(String(50), nullable=True)
    address         = Column(String(500), nullable=True)
    current_debt    = Column(Float, default=0.0, nullable=False)
    total_supplied  = Column(Float, default=0.0)
    total_paid      = Column(Float, default=0.0)
    notes           = Column(Text, nullable=True)
    is_active       = Column(Boolean, default=True, index=True)
    created_at      = Column(DateTime, default=now_tashkent)

    store             = relationship("Store",           back_populates="suppliers")
    batches           = relationship("SupplyBatch",     back_populates="supplier", cascade="all, delete-orphan")
    supplier_payments = relationship("SupplierPayment", back_populates="supplier", cascade="all, delete-orphan")

    __table_args__ = (
        Index("idx_supplier_store_debt", "store_id", "current_debt"),
    )


# ============================================
# SUPPLY BATCH
# ============================================

class SupplyBatch(Base):
    __tablename__ = "supply_batches"

    id                 = Column(Integer, primary_key=True, index=True)
    store_id           = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id         = Column(Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    supplier_id        = Column(Integer, ForeignKey("suppliers.id", ondelete="SET NULL"), nullable=True)
    # ✅ supply_type — kirim turini aniqlash uchun (kirim tarixida to'g'ri ko'rsatish)
    supply_type        = Column(Enum(SupplyType), default=SupplyType.restock, nullable=False)
    quantity_received  = Column(Float, nullable=False)
    supply_price       = Column(Float, nullable=False)
    price_out          = Column(Float, nullable=True)
    total_cost         = Column(Float, nullable=False)
    is_paid            = Column(Boolean, default=True, index=True)
    payment_due_date   = Column(DateTime, nullable=True)
    notes              = Column(Text, nullable=True)
    created_at         = Column(DateTime, default=now_tashkent, index=True)
    created_by         = Column(Integer, ForeignKey("employees.id"), nullable=True)
    doc_id             = Column(Integer, ForeignKey("supply_docs.id", ondelete="SET NULL"), nullable=True, index=True)

    product  = relationship("Product",  back_populates="batches")
    supplier = relationship("Supplier", back_populates="batches")
    creator  = relationship("Employee", foreign_keys=[created_by])

    __table_args__ = (
        CheckConstraint("quantity_received > 0", name="chk_supply_qty"),
        CheckConstraint("supply_price >= 0",     name="chk_supply_price"),
        Index("idx_supply_store_date",   "store_id", "created_at"),
        Index("idx_supply_store_type",   "store_id", "supply_type"),
        Index("idx_supply_product_date", "product_id", "created_at"),
    )


# ============================================
# SUPPLIER PAYMENT
# ============================================

class SupplierPayment(Base):
    __tablename__ = "supplier_payments"

    id             = Column(Integer, primary_key=True, index=True)
    supplier_id    = Column(Integer, ForeignKey("suppliers.id", ondelete="CASCADE"), nullable=False)
    amount         = Column(Float, nullable=False)
    payment_method = Column(Enum(PaymentMethod), nullable=False, default=PaymentMethod.naqd)
    payment_date   = Column(DateTime, default=now_tashkent, index=True)
    paid_by        = Column(Integer, ForeignKey("employees.id"), nullable=True)
    comment        = Column(String(255), nullable=True)
    # Kassadan naqd berilgan bo'lsa — smena (kutilgan naqddan ayiriladi)
    shift_id       = Column(Integer, ForeignKey("cash_shifts.id", ondelete="SET NULL"), nullable=True, index=True)

    supplier = relationship("Supplier", back_populates="supplier_payments")

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_supplier_pay_pos"),
        Index("idx_supplier_payment_date", "supplier_id", "payment_date"),
    )


# ============================================
# EXPENSE
# ============================================

class Expense(Base):
    __tablename__ = "expenses"

    id         = Column(Integer, primary_key=True, index=True)
    store_id   = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    amount     = Column(Float, nullable=False)
    category   = Column(String(100), nullable=False, index=True)
    notes      = Column(Text, nullable=True)
    payment_method = Column(String(10), nullable=False, default="naqd")      # naqd | plastik
    # Kassadan (smenadagi naqddan) to'langan bo'lsa — o'sha smena; Z-hisobotda kutilgan naqddan ayiriladi
    shift_id   = Column(Integer, ForeignKey("cash_shifts.id", ondelete="SET NULL"), nullable=True, index=True)
    created_by = Column(Integer, ForeignKey("employees.id"), nullable=True)
    created_at = Column(DateTime, default=now_tashkent, index=True)

    store = relationship("Store", back_populates="expenses")

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_expense_pos"),
    )


# ============================================
# STOCK ADJUSTMENT
# ============================================

class StockAdjustment(Base):
    __tablename__ = "stock_adjustments"

    id           = Column(Integer, primary_key=True, index=True)
    store_id     = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id   = Column(Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    old_quantity = Column(Float, nullable=False)
    new_quantity = Column(Float, nullable=False)
    difference   = Column(Float, nullable=False)
    reason       = Column(Enum(AdjustmentReason), nullable=True)
    cost_price   = Column(Float, nullable=False, default=0.0)   # o'sha paytdagi tannarx (zarar hisobi uchun)
    notes        = Column(Text, nullable=True)
    created_at   = Column(DateTime, default=now_tashkent, index=True)
    created_by   = Column(Integer, ForeignKey("employees.id"))

    product  = relationship("Product")
    employee = relationship("Employee", back_populates="performed_adjustments")

    __table_args__ = (
        Index("idx_adj_store_date",    "store_id", "created_at"),
        Index("idx_adj_product_date",  "product_id", "created_at"),
    )


# ============================================
# AI PRODUCT SCAN
# ============================================

class AIProductScan(Base):
    __tablename__ = "ai_product_scans"

    id             = Column(Integer, primary_key=True, index=True)
    store_id       = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    employee_id    = Column(Integer, ForeignKey("employees.id"), nullable=True)
    image_url      = Column(String(500), nullable=True)
    raw_response   = Column(Text, nullable=True)
    products_found = Column(Integer, default=0)
    products_added = Column(Integer, default=0)
    status         = Column(String(20), default="pending")
    error_message  = Column(Text, nullable=True)
    created_at     = Column(DateTime, default=now_tashkent, index=True)

    __table_args__ = (
        Index("idx_ai_scan_store", "store_id", "created_at"),
    )


# ============================================
# TARIF & SUBSCRIPTION
# ============================================

class Tarif(Base):
    __tablename__ = "tarifs"

    id         = Column(Integer, primary_key=True, index=True)
    name       = Column(String(100), nullable=False, unique=True)
    months     = Column(Integer, nullable=False)
    price      = Column(Float, nullable=False)
    is_active  = Column(Boolean, default=True)
    created_at = Column(DateTime, default=now_tashkent)

    __table_args__ = (
        CheckConstraint("price >= 0",  name="chk_tarif_price"),
        CheckConstraint("months > 0",  name="chk_tarif_months"),
    )


class SubscriptionRequest(Base):
    __tablename__ = "subscription_requests"

    id              = Column(Integer, primary_key=True, index=True)
    store_id        = Column(Integer, ForeignKey("stores.id"), nullable=False)
    employee_id     = Column(Integer, ForeignKey("employees.id"))
    tarif_id        = Column(Integer, ForeignKey("tarifs.id"), nullable=True)
    amount          = Column(Float, nullable=False)
    plan_months     = Column(Integer, nullable=False, default=1)
    proof_image_url = Column(String(500), nullable=True)
    status          = Column(String(20), default="pending", index=True)
    admin_note      = Column(Text, nullable=True)
    created_at      = Column(DateTime, default=now_tashkent)
    reviewed_at     = Column(DateTime, nullable=True)

    store    = relationship("Store",    back_populates="subscription_requests")
    employee = relationship("Employee")
    tarif    = relationship("Tarif")

    __table_args__ = (
        Index("idx_sub_req_status", "status", "created_at"),
    )


# ============================================
# SYSTEM SETTINGS
# ============================================

class SystemSettings(Base):
    __tablename__ = "system_settings"

    id            = Column(Integer, primary_key=True)
    card_number   = Column(String(25), default="8600 0000 0000 0000")
    card_owner    = Column(String(100), default="NOVAPOS ADMIN")
    support_phone = Column(String(20), default="+998597551023")
    updated_at    = Column(DateTime, default=now_tashkent, onupdate=now_tashkent)

# ============================================
# KASSA SMENASI
# ============================================

class CashShift(Base):
    """Kassa smenasi — har bir xodimning o'z kassasi (pul qutisi).
    Ochilganda boshlang'ich naqd, yopilganda sanalgan naqd va kutilgan naqd bilan farq yoziladi."""
    __tablename__ = "cash_shifts"

    id            = Column(Integer, primary_key=True, index=True)
    store_id      = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    employee_id   = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True, index=True)
    employee_name = Column(String(100), nullable=True)
    opened_at     = Column(DateTime, default=now_tashkent, nullable=False, index=True)
    opening_cash  = Column(Float, nullable=False, default=0.0)
    is_auto       = Column(Boolean, nullable=False, default=False)   # sotuvda avtomatik ochilgan
    closed_at     = Column(DateTime, nullable=True, index=True)
    closed_by     = Column(Integer, ForeignKey("employees.id"), nullable=True)
    expected_cash = Column(Float, nullable=True)
    counted_cash  = Column(Float, nullable=True)
    difference    = Column(Float, nullable=True)     # sanalgan − kutilgan (minus = kamomad)
    report_json   = Column(Text, nullable=True)      # yopilgandagi Z-hisobot (o'zgarmas nusxa)
    notes         = Column(Text, nullable=True)

    movements = relationship("CashMovement", back_populates="shift", cascade="all, delete-orphan")

    __table_args__ = (
        Index("idx_shift_store_open", "store_id", "closed_at"),
        Index("idx_shift_emp_open",   "employee_id", "closed_at"),
    )


class CashMovement(Base):
    """Kassaga pul kiritish (masalan, mayda pul) yoki kassadan olish (inkassatsiya, xarajat)."""
    __tablename__ = "cash_movements"

    id            = Column(Integer, primary_key=True, index=True)
    store_id      = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    shift_id      = Column(Integer, ForeignKey("cash_shifts.id", ondelete="CASCADE"), nullable=False, index=True)
    kind          = Column(String(10), nullable=False)          # "in" | "out"
    amount        = Column(Float, nullable=False)
    reason        = Column(String(255), nullable=True)
    employee_id   = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True)
    employee_name = Column(String(100), nullable=True)
    created_at    = Column(DateTime, default=now_tashkent, index=True)

    shift = relationship("CashShift", back_populates="movements")

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_cash_movement_pos"),
        CheckConstraint("kind IN ('in', 'out')", name="chk_cash_movement_kind"),
    )


class DataMigration(Base):
    """Bir martalik ma'lumot ko'chirishlar (qayta bajarilmasligi uchun)."""
    __tablename__ = "data_migrations"

    name       = Column(String(100), primary_key=True)
    applied_at = Column(DateTime, default=now_tashkent)


# ============================================
# KIRIM HUJJATI (nakladnoy) va TA'MINOTCHIGA QAYTARISH
# ============================================

class SupplyDoc(Base):
    """Bitta nakladnoy — ko'p tovar. kind: 'in' (kirim) | 'return' (ta'minotchiga qaytarish)."""
    __tablename__ = "supply_docs"

    id              = Column(Integer, primary_key=True, index=True)
    store_id        = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    supplier_id     = Column(Integer, ForeignKey("suppliers.id", ondelete="SET NULL"), nullable=True, index=True)
    supplier_name   = Column(String(255), nullable=True)
    kind            = Column(String(10), nullable=False, default="in")
    doc_number      = Column(String(50), nullable=True)
    total_amount    = Column(Float, nullable=False, default=0.0)
    # Kirim: shu zahoti to'langan; qaytarish: ta'minotchi naqd qaytargan
    paid_amount     = Column(Float, nullable=False, default=0.0)
    # Kirim: qarzga yozilgan; qaytarish: qarzdan ayirilgan
    debt_amount     = Column(Float, nullable=False, default=0.0)
    payment_method  = Column(String(10), nullable=False, default="naqd")
    notes           = Column(Text, nullable=True)
    created_by      = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True)
    created_by_name = Column(String(100), nullable=True)
    created_at      = Column(DateTime, default=now_tashkent, index=True)

    items = relationship("SupplyDocItem", back_populates="doc", cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint("kind IN ('in', 'return')", name="chk_supply_doc_kind"),
        Index("idx_supply_doc_store_date", "store_id", "created_at"),
    )


class SupplyDocItem(Base):
    __tablename__ = "supply_doc_items"

    id           = Column(Integer, primary_key=True, index=True)
    doc_id       = Column(Integer, ForeignKey("supply_docs.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id   = Column(Integer, ForeignKey("products.id", ondelete="SET NULL"), nullable=True)
    product_name = Column(String(255), nullable=False)
    unit_type    = Column(String(10), nullable=False, default="dona")
    quantity     = Column(Float, nullable=False)
    price        = Column(Float, nullable=False)          # kelish narxi (qaytarishda — qaytarish narxi)
    total        = Column(Float, nullable=False)
    price_out    = Column(Float, nullable=True)           # yangi sotuv narxi (berilgan bo'lsa)

    doc = relationship("SupplyDoc", back_populates="items")

    __table_args__ = (
        CheckConstraint("quantity > 0", name="chk_supply_doc_item_qty"),
        CheckConstraint("price >= 0",   name="chk_supply_doc_item_price"),
    )


# ============================================
# INVENTARIZATSIYA HUJJATI
# ============================================

class InventoryDoc(Base):
    """Sanash: draft (sanalmoqda) → applied (qoldiqlar tuzatildi) | cancelled."""
    __tablename__ = "inventory_docs"

    id              = Column(Integer, primary_key=True, index=True)
    store_id        = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    status          = Column(String(10), nullable=False, default="draft", index=True)
    notes           = Column(Text, nullable=True)
    created_by      = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True)
    created_by_name = Column(String(100), nullable=True)
    created_at      = Column(DateTime, default=now_tashkent, index=True)
    applied_at      = Column(DateTime, nullable=True)
    applied_by_name = Column(String(100), nullable=True)
    shortage_value  = Column(Float, nullable=False, default=0.0)   # kamomad (tannarxda)
    surplus_value   = Column(Float, nullable=False, default=0.0)   # ortiqcha (tannarxda)

    items = relationship("InventoryItem", back_populates="doc", cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint("status IN ('draft', 'applied', 'cancelled')", name="chk_inventory_status"),
    )


class InventoryItem(Base):
    __tablename__ = "inventory_items"

    id           = Column(Integer, primary_key=True, index=True)
    doc_id       = Column(Integer, ForeignKey("inventory_docs.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id   = Column(Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    product_name = Column(String(255), nullable=False)
    unit_type    = Column(String(10), nullable=False, default="dona")
    expected_qty = Column(Float, nullable=False)     # sanalgan paytdagi tizimdagi qoldiq
    counted_qty  = Column(Float, nullable=False)
    cost_price   = Column(Float, nullable=False, default=0.0)
    counted_at   = Column(DateTime, default=now_tashkent)

    doc = relationship("InventoryDoc", back_populates="items")

    __table_args__ = (
        Index("ux_inventory_item", "doc_id", "product_id", unique=True),
        CheckConstraint("counted_qty >= 0", name="chk_inventory_counted"),
    )


# ============================================
# JURNAL — kim, qachon, nima qildi
# ============================================

class AuditLog(Base):
    """Muhim amallar: narx/qoldiq o'zgarishi, chek bekor qilish/qaytarish, xodimlar, smena farqi,
    chiqimlar, sozlamalar. O'chirilmaydi va tahrirlanmaydi."""
    __tablename__ = "audit_logs"

    id            = Column(Integer, primary_key=True, index=True)
    store_id      = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=True, index=True)
    employee_id   = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True, index=True)
    employee_name = Column(String(100), nullable=True)
    action        = Column(String(40), nullable=False, index=True)    # masalan: product.price, sale.cancel
    entity        = Column(String(20), nullable=True)                 # product | sale | employee | shift | ...
    entity_id     = Column(Integer, nullable=True)
    summary       = Column(String(500), nullable=False)               # odam o'qiydigan qisqa matn
    details       = Column(Text, nullable=True)                       # JSON: {"oldin": ..., "keyin": ...}
    ip            = Column(String(64), nullable=True)
    created_at    = Column(DateTime, default=now_tashkent, index=True)

    __table_args__ = (
        Index("idx_audit_store_date", "store_id", "created_at"),
    )


# ============================================
# AUTH SESSIONS — har bir kirish (qurilma) alohida
# ============================================

class AuthSession(Base):
    """Bitta kirish = bitta qurilma. Token ichida "sid" bo'ladi; sessiya bekor qilinsa token ishlamaydi.
    "Boshqa qurilmalardan chiqish" — ro'yxatdan tanlab bekor qilish uchun."""
    __tablename__ = "auth_sessions"

    id           = Column(String(32), primary_key=True)                     # uuid4().hex
    employee_id  = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at   = Column(DateTime, nullable=False, default=now_tashkent)
    last_seen_at = Column(DateTime, nullable=False, default=now_tashkent)
    ip           = Column(String(64), nullable=True)
    user_agent   = Column(String(300), nullable=True)
    label        = Column(String(100), nullable=True)                       # masalan "SuperAdmin (support)"
    revoked_at   = Column(DateTime, nullable=True)
    device_id    = Column(String(32), nullable=True, index=True)            # ishonchli qurilmadan (PIN) kirilgan bo'lsa


class TrustedDevice(Base):
    """O'rnatilgan ilova (PWA) — eslab qolingan qurilma: shu qurilmada PIN bilan kirish mumkin.
    Birinchi kirish login+parol bilan; server qurilmaga 256-bit maxfiy kalit beradi (bazada faqat SHA-256 xeshi).
    PIN bilan kirish = qurilma kaliti + PIN: kalitsiz (boshqa joydan) PIN'ni taxmin qilib bo'lmaydi.
    Bekor bo'ladi: revoked_at; xodimning token_version'i o'zgarsa (parol/PIN almashdi, hamma qurilmadan chiqish);
    shu qurilmada ketma-ket MAX_PIN_FAILS marta xato PIN."""
    __tablename__ = "trusted_devices"

    id            = Column(String(32), primary_key=True)                    # uuid4().hex — ochiq identifikator
    employee_id   = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    secret_hash   = Column(String(64), nullable=False)                      # sha256(secret) hex
    token_version = Column(Integer, nullable=False, default=0)              # yaratilgandagi employee.token_version
    label         = Column(String(100), nullable=True)                      # "iPhone · Ilova"
    pin_fails     = Column(Integer, nullable=False, default=0)
    created_at    = Column(DateTime, nullable=False, default=now_tashkent)
    last_used_at  = Column(DateTime, nullable=True)
    revoked_at    = Column(DateTime, nullable=True)

    employee      = relationship("Employee")


# ============================================
# NOVAPOS UMUMIY MAHSULOT BAZASI (do'konlararo katalog)
# ============================================

class CatalogProduct(Base):
    """Bitta haqiqiy (GTIN) shtrix-kod = bitta yozuv. Faqat nom, birlik, kategoriya nomi —
    narx, qoldiq va do'kon ma'lumotlari bu yerga HECH QACHON tushmaydi.
    status: pending — 1 do'kon taklifi; verified — 2+ do'kon bir xil yozgan yoki superadmin tasdiqlagan;
    hidden — superadmin yashirgan (hech kimga ko'rsatilmaydi)."""
    __tablename__ = "catalog_products"

    id             = Column(Integer, primary_key=True)
    barcode        = Column(String(20), nullable=False, unique=True, index=True)
    name           = Column(String(255), nullable=False)
    unit_type      = Column(String(10), nullable=False, default="dona")
    category_name  = Column(String(100), nullable=True)
    status         = Column(String(10), nullable=False, default="pending", index=True)
    locked         = Column(Boolean, nullable=False, default=False)   # superadmin tahrirlagan — takliflar nomni o'zgartirmaydi
    store_count    = Column(Integer, nullable=False, default=0)       # nechta do'konda bor
    created_at     = Column(DateTime, default=now_tashkent)
    updated_at     = Column(DateTime, default=now_tashkent, onupdate=now_tashkent)


class CatalogContribution(Base):
    """Har do'konning shu shtrix-kod uchun yozgan nomi (oxirgisi). Konsensus shulardan hisoblanadi."""
    __tablename__ = "catalog_contributions"

    id             = Column(Integer, primary_key=True)
    barcode        = Column(String(20), nullable=False, index=True)
    store_id       = Column(Integer, ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    name           = Column(String(255), nullable=False)
    unit_type      = Column(String(10), nullable=False, default="dona")
    category_name  = Column(String(100), nullable=True)
    created_at     = Column(DateTime, default=now_tashkent)
    updated_at     = Column(DateTime, default=now_tashkent, onupdate=now_tashkent)

    __table_args__ = (
        Index("uq_catalog_contrib_barcode_store", "barcode", "store_id", unique=True),
    )
