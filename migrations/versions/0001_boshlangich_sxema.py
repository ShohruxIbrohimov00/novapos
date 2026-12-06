"""boshlangich sxema

Revision ID: 0001
Revises: 
Create Date: 2026-11-22 02:04:07.657846
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# Enum turlari — PostgreSQL'da bir marta yaratiladi (bir tur bir necha jadvalda ishlatiladi)
ENUMS = {
    'employeerole': ('super_admin', 'admin', 'cashier',),
    'unittype': ('dona', 'kg', 'litr', 'metr', 'blok',),
    'paymentmethod': ('naqd', 'plastik', 'nasiya', 'aralash',),
    'adjustmentreason': ('inventory', 'damage', 'return_item', 'correction', 'other',),
    'supplytype': ('initial', 'restock', 'return_', 'adjust',),
}


def _enum(name):
    return postgresql.ENUM(*ENUMS[name], name=name, create_type=False)


revision = '0001'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for name, values in ENUMS.items():
            postgresql.ENUM(*values, name=name).create(bind, checkfirst=True)

    op.create_table('data_migrations',
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.Column('applied_at', sa.DateTime(), nullable=True),
    sa.PrimaryKeyConstraint('name')
    )
    op.create_table('stores',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=255), nullable=False),
    sa.Column('phone', sa.String(length=50), nullable=True),
    sa.Column('address', sa.String(length=500), nullable=True),
    sa.Column('is_active', sa.Boolean(), nullable=True),
    sa.Column('payment_status', sa.String(length=20), nullable=True),
    sa.Column('subscription_expires_at', sa.DateTime(), nullable=True),
    sa.Column('receipt_seq', sa.Integer(), nullable=False),
    sa.Column('max_cashier_discount', sa.Float(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.Column('updated_at', sa.DateTime(), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('stores', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_stores_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_stores_is_active'), ['is_active'], unique=False)
        batch_op.create_index(batch_op.f('ix_stores_payment_status'), ['payment_status'], unique=False)

    op.create_table('system_settings',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('card_number', sa.String(length=25), nullable=True),
    sa.Column('card_owner', sa.String(length=100), nullable=True),
    sa.Column('support_phone', sa.String(length=20), nullable=True),
    sa.Column('updated_at', sa.DateTime(), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('tarifs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.Column('months', sa.Integer(), nullable=False),
    sa.Column('price', sa.Float(), nullable=False),
    sa.Column('is_active', sa.Boolean(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.CheckConstraint('months > 0', name='chk_tarif_months'),
    sa.CheckConstraint('price >= 0', name='chk_tarif_price'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('name')
    )
    with op.batch_alter_table('tarifs', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_tarifs_id'), ['id'], unique=False)

    op.create_table('categories',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.Column('description', sa.Text(), nullable=True),
    sa.Column('is_active', sa.Boolean(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('categories', schema=None) as batch_op:
        batch_op.create_index('idx_category_store', ['store_id', 'name'], unique=False)
        batch_op.create_index(batch_op.f('ix_categories_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_categories_store_id'), ['store_id'], unique=False)

    op.create_table('customers',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('full_name', sa.String(length=255), nullable=False),
    sa.Column('page_number', sa.Integer(), nullable=True),
    sa.Column('phone', sa.String(length=50), nullable=True),
    sa.Column('address', sa.String(length=500), nullable=True),
    sa.Column('current_debt', sa.Float(), nullable=False),
    sa.Column('total_debt_given', sa.Float(), nullable=True),
    sa.Column('total_debt_paid', sa.Float(), nullable=True),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('is_active', sa.Boolean(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.Column('last_purchase_date', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('customers', schema=None) as batch_op:
        batch_op.create_index('idx_customer_debt', ['store_id', 'current_debt'], unique=False)
        batch_op.create_index('idx_customer_store_phone', ['store_id', 'phone'], unique=False)
        batch_op.create_index(batch_op.f('ix_customers_full_name'), ['full_name'], unique=False)
        batch_op.create_index(batch_op.f('ix_customers_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_customers_is_active'), ['is_active'], unique=False)
        batch_op.create_index(batch_op.f('ix_customers_phone'), ['phone'], unique=False)
        batch_op.create_index(batch_op.f('ix_customers_store_id'), ['store_id'], unique=False)
        batch_op.create_index('ux_customer_store_page', ['store_id', 'page_number'], unique=True)

    op.create_table('employees',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=True),
    sa.Column('full_name', sa.String(length=100), nullable=False),
    sa.Column('username', sa.String(length=50), nullable=False),
    sa.Column('hashed_password', sa.String(length=255), nullable=False),
    sa.Column('pin_code', sa.String(length=255), nullable=False),
    sa.Column('role', _enum('employeerole'), nullable=True),
    sa.Column('is_active', sa.Boolean(), nullable=True),
    sa.Column('device_id', sa.String(length=255), nullable=True),
    sa.Column('last_seen_at', sa.DateTime(), nullable=True),
    sa.Column('token_version', sa.Integer(), nullable=False),
    sa.Column('failed_logins', sa.Integer(), nullable=False),
    sa.Column('locked_until', sa.DateTime(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('employees', schema=None) as batch_op:
        batch_op.create_index('idx_employee_store_role', ['store_id', 'role'], unique=False)
        batch_op.create_index(batch_op.f('ix_employees_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_employees_is_active'), ['is_active'], unique=False)
        batch_op.create_index(batch_op.f('ix_employees_role'), ['role'], unique=False)
        batch_op.create_index(batch_op.f('ix_employees_store_id'), ['store_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_employees_username'), ['username'], unique=True)

    op.create_table('suppliers',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=255), nullable=False),
    sa.Column('phone', sa.String(length=50), nullable=True),
    sa.Column('address', sa.String(length=500), nullable=True),
    sa.Column('current_debt', sa.Float(), nullable=False),
    sa.Column('total_supplied', sa.Float(), nullable=True),
    sa.Column('total_paid', sa.Float(), nullable=True),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('is_active', sa.Boolean(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('suppliers', schema=None) as batch_op:
        batch_op.create_index('idx_supplier_store_debt', ['store_id', 'current_debt'], unique=False)
        batch_op.create_index(batch_op.f('ix_suppliers_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_suppliers_is_active'), ['is_active'], unique=False)
        batch_op.create_index(batch_op.f('ix_suppliers_name'), ['name'], unique=False)
        batch_op.create_index(batch_op.f('ix_suppliers_store_id'), ['store_id'], unique=False)

    op.create_table('ai_product_scans',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('employee_id', sa.Integer(), nullable=True),
    sa.Column('image_url', sa.String(length=500), nullable=True),
    sa.Column('raw_response', sa.Text(), nullable=True),
    sa.Column('products_found', sa.Integer(), nullable=True),
    sa.Column('products_added', sa.Integer(), nullable=True),
    sa.Column('status', sa.String(length=20), nullable=True),
    sa.Column('error_message', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('ai_product_scans', schema=None) as batch_op:
        batch_op.create_index('idx_ai_scan_store', ['store_id', 'created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_ai_product_scans_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_ai_product_scans_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_ai_product_scans_store_id'), ['store_id'], unique=False)

    op.create_table('audit_logs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=True),
    sa.Column('employee_id', sa.Integer(), nullable=True),
    sa.Column('employee_name', sa.String(length=100), nullable=True),
    sa.Column('action', sa.String(length=40), nullable=False),
    sa.Column('entity', sa.String(length=20), nullable=True),
    sa.Column('entity_id', sa.Integer(), nullable=True),
    sa.Column('summary', sa.String(length=500), nullable=False),
    sa.Column('details', sa.Text(), nullable=True),
    sa.Column('ip', sa.String(length=64), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('audit_logs', schema=None) as batch_op:
        batch_op.create_index('idx_audit_store_date', ['store_id', 'created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_audit_logs_action'), ['action'], unique=False)
        batch_op.create_index(batch_op.f('ix_audit_logs_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_audit_logs_employee_id'), ['employee_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_audit_logs_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_audit_logs_store_id'), ['store_id'], unique=False)

    op.create_table('cash_shifts',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('employee_id', sa.Integer(), nullable=True),
    sa.Column('employee_name', sa.String(length=100), nullable=True),
    sa.Column('opened_at', sa.DateTime(), nullable=False),
    sa.Column('opening_cash', sa.Float(), nullable=False),
    sa.Column('is_auto', sa.Boolean(), nullable=False),
    sa.Column('closed_at', sa.DateTime(), nullable=True),
    sa.Column('closed_by', sa.Integer(), nullable=True),
    sa.Column('expected_cash', sa.Float(), nullable=True),
    sa.Column('counted_cash', sa.Float(), nullable=True),
    sa.Column('difference', sa.Float(), nullable=True),
    sa.Column('report_json', sa.Text(), nullable=True),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.ForeignKeyConstraint(['closed_by'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('cash_shifts', schema=None) as batch_op:
        batch_op.create_index('idx_shift_emp_open', ['employee_id', 'closed_at'], unique=False)
        batch_op.create_index('idx_shift_store_open', ['store_id', 'closed_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_cash_shifts_closed_at'), ['closed_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_cash_shifts_employee_id'), ['employee_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_cash_shifts_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_cash_shifts_opened_at'), ['opened_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_cash_shifts_store_id'), ['store_id'], unique=False)

    op.create_table('inventory_docs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.Column('created_by_name', sa.String(length=100), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.Column('applied_at', sa.DateTime(), nullable=True),
    sa.Column('applied_by_name', sa.String(length=100), nullable=True),
    sa.Column('shortage_value', sa.Float(), nullable=False),
    sa.Column('surplus_value', sa.Float(), nullable=False),
    sa.CheckConstraint("status IN ('draft', 'applied', 'cancelled')", name='chk_inventory_status'),
    sa.ForeignKeyConstraint(['created_by'], ['employees.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('inventory_docs', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_inventory_docs_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_inventory_docs_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_inventory_docs_status'), ['status'], unique=False)
        batch_op.create_index(batch_op.f('ix_inventory_docs_store_id'), ['store_id'], unique=False)

    op.create_table('products',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('category_id', sa.Integer(), nullable=True),
    sa.Column('name', sa.String(length=255), nullable=False),
    sa.Column('barcode', sa.String(length=50), nullable=True),
    sa.Column('short_code', sa.String(length=20), nullable=True),
    sa.Column('sku', sa.String(length=50), nullable=True),
    sa.Column('unit_type', _enum('unittype'), nullable=False),
    sa.Column('price_in', sa.Float(), nullable=False),
    sa.Column('price_out', sa.Float(), nullable=False),
    sa.Column('quantity', sa.Float(), nullable=False),
    sa.Column('min_stock_limit', sa.Float(), nullable=True),
    sa.Column('max_stock_limit', sa.Float(), nullable=True),
    sa.Column('description', sa.Text(), nullable=True),
    sa.Column('image_url', sa.String(length=500), nullable=True),
    sa.Column('is_deleted', sa.Boolean(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.Column('updated_at', sa.DateTime(), nullable=True),
    sa.CheckConstraint('price_in >= 0', name='chk_price_in_pos'),
    sa.CheckConstraint('price_out >= 0', name='chk_price_out_pos'),
    sa.CheckConstraint('quantity >= 0', name='chk_qty_pos'),
    sa.ForeignKeyConstraint(['category_id'], ['categories.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('products', schema=None) as batch_op:
        batch_op.create_index('idx_product_search', ['store_id', 'name', 'is_deleted'], unique=False)
        batch_op.create_index('idx_product_store_barcode', ['store_id', 'barcode'], unique=False)
        batch_op.create_index('idx_product_store_code', ['store_id', 'short_code'], unique=False)
        batch_op.create_index(batch_op.f('ix_products_barcode'), ['barcode'], unique=False)
        batch_op.create_index(batch_op.f('ix_products_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_products_is_deleted'), ['is_deleted'], unique=False)
        batch_op.create_index(batch_op.f('ix_products_name'), ['name'], unique=False)
        batch_op.create_index(batch_op.f('ix_products_short_code'), ['short_code'], unique=False)
        batch_op.create_index(batch_op.f('ix_products_store_id'), ['store_id'], unique=False)

    op.create_table('subscription_requests',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('employee_id', sa.Integer(), nullable=True),
    sa.Column('tarif_id', sa.Integer(), nullable=True),
    sa.Column('amount', sa.Float(), nullable=False),
    sa.Column('plan_months', sa.Integer(), nullable=False),
    sa.Column('proof_image_url', sa.String(length=500), nullable=True),
    sa.Column('status', sa.String(length=20), nullable=True),
    sa.Column('admin_note', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.Column('reviewed_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ),
    sa.ForeignKeyConstraint(['tarif_id'], ['tarifs.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('subscription_requests', schema=None) as batch_op:
        batch_op.create_index('idx_sub_req_status', ['status', 'created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_subscription_requests_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_subscription_requests_status'), ['status'], unique=False)

    op.create_table('supply_docs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('supplier_id', sa.Integer(), nullable=True),
    sa.Column('supplier_name', sa.String(length=255), nullable=True),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('doc_number', sa.String(length=50), nullable=True),
    sa.Column('total_amount', sa.Float(), nullable=False),
    sa.Column('paid_amount', sa.Float(), nullable=False),
    sa.Column('debt_amount', sa.Float(), nullable=False),
    sa.Column('payment_method', sa.String(length=10), nullable=False),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.Column('created_by_name', sa.String(length=100), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.CheckConstraint("kind IN ('in', 'return')", name='chk_supply_doc_kind'),
    sa.ForeignKeyConstraint(['created_by'], ['employees.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['supplier_id'], ['suppliers.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('supply_docs', schema=None) as batch_op:
        batch_op.create_index('idx_supply_doc_store_date', ['store_id', 'created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_docs_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_docs_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_docs_store_id'), ['store_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_docs_supplier_id'), ['supplier_id'], unique=False)

    op.create_table('cash_movements',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('shift_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('amount', sa.Float(), nullable=False),
    sa.Column('reason', sa.String(length=255), nullable=True),
    sa.Column('employee_id', sa.Integer(), nullable=True),
    sa.Column('employee_name', sa.String(length=100), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.CheckConstraint("kind IN ('in', 'out')", name='chk_cash_movement_kind'),
    sa.CheckConstraint('amount > 0', name='chk_cash_movement_pos'),
    sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['shift_id'], ['cash_shifts.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('cash_movements', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_cash_movements_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_cash_movements_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_cash_movements_shift_id'), ['shift_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_cash_movements_store_id'), ['store_id'], unique=False)

    op.create_table('expenses',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('amount', sa.Float(), nullable=False),
    sa.Column('category', sa.String(length=100), nullable=False),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('payment_method', sa.String(length=10), nullable=False),
    sa.Column('shift_id', sa.Integer(), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.CheckConstraint('amount > 0', name='chk_expense_pos'),
    sa.ForeignKeyConstraint(['created_by'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['shift_id'], ['cash_shifts.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('expenses', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_expenses_category'), ['category'], unique=False)
        batch_op.create_index(batch_op.f('ix_expenses_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_expenses_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_expenses_shift_id'), ['shift_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_expenses_store_id'), ['store_id'], unique=False)

    op.create_table('inventory_items',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('doc_id', sa.Integer(), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=False),
    sa.Column('product_name', sa.String(length=255), nullable=False),
    sa.Column('unit_type', sa.String(length=10), nullable=False),
    sa.Column('expected_qty', sa.Float(), nullable=False),
    sa.Column('counted_qty', sa.Float(), nullable=False),
    sa.Column('cost_price', sa.Float(), nullable=False),
    sa.Column('counted_at', sa.DateTime(), nullable=True),
    sa.CheckConstraint('counted_qty >= 0', name='chk_inventory_counted'),
    sa.ForeignKeyConstraint(['doc_id'], ['inventory_docs.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('inventory_items', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_inventory_items_doc_id'), ['doc_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_inventory_items_id'), ['id'], unique=False)
        batch_op.create_index('ux_inventory_item', ['doc_id', 'product_id'], unique=True)

    op.create_table('sales',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('employee_id', sa.Integer(), nullable=True),
    sa.Column('customer_id', sa.Integer(), nullable=True),
    sa.Column('total_amount', sa.Float(), nullable=False),
    sa.Column('total_cost', sa.Float(), nullable=False),
    sa.Column('total_profit', sa.Float(), nullable=False),
    sa.Column('payment_method', _enum('paymentmethod'), nullable=False),
    sa.Column('paid_amount', sa.Float(), nullable=False),
    sa.Column('card_amount', sa.Float(), nullable=False),
    sa.Column('change_amount', sa.Float(), nullable=True),
    sa.Column('receipt_number', sa.String(length=50), nullable=True),
    sa.Column('receipt_seq', sa.Integer(), nullable=True),
    sa.Column('client_uid', sa.String(length=64), nullable=True),
    sa.Column('shift_id', sa.Integer(), nullable=True),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('is_cancelled', sa.Boolean(), nullable=True),
    sa.Column('cancelled_by', sa.Integer(), nullable=True),
    sa.Column('cancelled_at', sa.DateTime(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.ForeignKeyConstraint(['cancelled_by'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['customer_id'], ['customers.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['shift_id'], ['cash_shifts.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('sales', schema=None) as batch_op:
        batch_op.create_index('idx_sale_store_date', ['store_id', 'created_at'], unique=False)
        batch_op.create_index('idx_sale_store_payment', ['store_id', 'payment_method'], unique=False)
        batch_op.create_index(batch_op.f('ix_sales_client_uid'), ['client_uid'], unique=False)
        batch_op.create_index(batch_op.f('ix_sales_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_sales_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_sales_is_cancelled'), ['is_cancelled'], unique=False)
        batch_op.create_index(batch_op.f('ix_sales_receipt_number'), ['receipt_number'], unique=True)
        batch_op.create_index(batch_op.f('ix_sales_shift_id'), ['shift_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_sales_store_id'), ['store_id'], unique=False)
        batch_op.create_index('ux_sale_store_seq', ['store_id', 'receipt_seq'], unique=True)

    op.create_table('stock_adjustments',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=False),
    sa.Column('old_quantity', sa.Float(), nullable=False),
    sa.Column('new_quantity', sa.Float(), nullable=False),
    sa.Column('difference', sa.Float(), nullable=False),
    sa.Column('reason', _enum('adjustmentreason'), nullable=True),
    sa.Column('cost_price', sa.Float(), nullable=False),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['created_by'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('stock_adjustments', schema=None) as batch_op:
        batch_op.create_index('idx_adj_product_date', ['product_id', 'created_at'], unique=False)
        batch_op.create_index('idx_adj_store_date', ['store_id', 'created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_stock_adjustments_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_stock_adjustments_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_stock_adjustments_product_id'), ['product_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_stock_adjustments_store_id'), ['store_id'], unique=False)

    op.create_table('supplier_payments',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('supplier_id', sa.Integer(), nullable=False),
    sa.Column('amount', sa.Float(), nullable=False),
    sa.Column('payment_method', _enum('paymentmethod'), nullable=False),
    sa.Column('payment_date', sa.DateTime(), nullable=True),
    sa.Column('paid_by', sa.Integer(), nullable=True),
    sa.Column('comment', sa.String(length=255), nullable=True),
    sa.Column('shift_id', sa.Integer(), nullable=True),
    sa.CheckConstraint('amount > 0', name='chk_supplier_pay_pos'),
    sa.ForeignKeyConstraint(['paid_by'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['shift_id'], ['cash_shifts.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['supplier_id'], ['suppliers.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('supplier_payments', schema=None) as batch_op:
        batch_op.create_index('idx_supplier_payment_date', ['supplier_id', 'payment_date'], unique=False)
        batch_op.create_index(batch_op.f('ix_supplier_payments_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_supplier_payments_payment_date'), ['payment_date'], unique=False)
        batch_op.create_index(batch_op.f('ix_supplier_payments_shift_id'), ['shift_id'], unique=False)

    op.create_table('supply_batches',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=False),
    sa.Column('supplier_id', sa.Integer(), nullable=True),
    sa.Column('supply_type', _enum('supplytype'), nullable=False),
    sa.Column('quantity_received', sa.Float(), nullable=False),
    sa.Column('supply_price', sa.Float(), nullable=False),
    sa.Column('price_out', sa.Float(), nullable=True),
    sa.Column('total_cost', sa.Float(), nullable=False),
    sa.Column('is_paid', sa.Boolean(), nullable=True),
    sa.Column('payment_due_date', sa.DateTime(), nullable=True),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.Column('doc_id', sa.Integer(), nullable=True),
    sa.CheckConstraint('quantity_received > 0', name='chk_supply_qty'),
    sa.CheckConstraint('supply_price >= 0', name='chk_supply_price'),
    sa.ForeignKeyConstraint(['created_by'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['doc_id'], ['supply_docs.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['supplier_id'], ['suppliers.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('supply_batches', schema=None) as batch_op:
        batch_op.create_index('idx_supply_product_date', ['product_id', 'created_at'], unique=False)
        batch_op.create_index('idx_supply_store_date', ['store_id', 'created_at'], unique=False)
        batch_op.create_index('idx_supply_store_type', ['store_id', 'supply_type'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_batches_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_batches_doc_id'), ['doc_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_batches_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_batches_is_paid'), ['is_paid'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_batches_store_id'), ['store_id'], unique=False)

    op.create_table('supply_doc_items',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('doc_id', sa.Integer(), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=True),
    sa.Column('product_name', sa.String(length=255), nullable=False),
    sa.Column('unit_type', sa.String(length=10), nullable=False),
    sa.Column('quantity', sa.Float(), nullable=False),
    sa.Column('price', sa.Float(), nullable=False),
    sa.Column('total', sa.Float(), nullable=False),
    sa.Column('price_out', sa.Float(), nullable=True),
    sa.CheckConstraint('price >= 0', name='chk_supply_doc_item_price'),
    sa.CheckConstraint('quantity > 0', name='chk_supply_doc_item_qty'),
    sa.ForeignKeyConstraint(['doc_id'], ['supply_docs.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('supply_doc_items', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_supply_doc_items_doc_id'), ['doc_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_supply_doc_items_id'), ['id'], unique=False)

    op.create_table('debt_payments',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('customer_id', sa.Integer(), nullable=False),
    sa.Column('sale_id', sa.Integer(), nullable=True),
    sa.Column('amount', sa.Float(), nullable=False),
    sa.Column('payment_method', _enum('paymentmethod'), nullable=False),
    sa.Column('payment_date', sa.DateTime(), nullable=True),
    sa.Column('received_by', sa.Integer(), nullable=True),
    sa.Column('comment', sa.String(length=255), nullable=True),
    sa.Column('shift_id', sa.Integer(), nullable=True),
    sa.CheckConstraint('amount > 0', name='chk_debt_payment_pos'),
    sa.ForeignKeyConstraint(['customer_id'], ['customers.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['received_by'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['sale_id'], ['sales.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['shift_id'], ['cash_shifts.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('debt_payments', schema=None) as batch_op:
        batch_op.create_index('idx_debt_payment_cust_date', ['customer_id', 'payment_date'], unique=False)
        batch_op.create_index(batch_op.f('ix_debt_payments_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_debt_payments_payment_date'), ['payment_date'], unique=False)
        batch_op.create_index(batch_op.f('ix_debt_payments_shift_id'), ['shift_id'], unique=False)

    op.create_table('sale_items',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('sale_id', sa.Integer(), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=False),
    sa.Column('product_name', sa.String(length=255), nullable=False),
    sa.Column('barcode', sa.String(length=50), nullable=True),
    sa.Column('quantity', sa.Float(), nullable=False),
    sa.Column('returned_quantity', sa.Float(), nullable=False),
    sa.Column('unit_price', sa.Float(), nullable=False),
    sa.Column('cost_price', sa.Float(), nullable=False),
    sa.Column('discount_percent', sa.Float(), nullable=True),
    sa.Column('discount_amount', sa.Float(), nullable=True),
    sa.Column('subtotal', sa.Float(), nullable=False),
    sa.Column('final_amount', sa.Float(), nullable=False),
    sa.Column('item_profit', sa.Float(), nullable=False),
    sa.CheckConstraint('quantity > 0', name='chk_sale_item_qty'),
    sa.CheckConstraint('returned_quantity >= 0', name='chk_sale_item_returned_qty'),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['sale_id'], ['sales.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('sale_items', schema=None) as batch_op:
        batch_op.create_index('idx_sale_item_product', ['product_id'], unique=False)
        batch_op.create_index('idx_sale_item_sale', ['sale_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_sale_items_id'), ['id'], unique=False)

    op.create_table('sale_returns',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('sale_id', sa.Integer(), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=True),
    sa.Column('product_name', sa.String(length=255), nullable=True),
    sa.Column('quantity', sa.Float(), nullable=False),
    sa.Column('refund_amount', sa.Float(), nullable=False),
    sa.Column('reason', sa.Text(), nullable=True),
    sa.Column('employee_id', sa.Integer(), nullable=True),
    sa.Column('employee_name', sa.String(length=100), nullable=True),
    sa.Column('cost_amount', sa.Float(), nullable=False),
    sa.Column('refund_method', sa.String(length=20), nullable=False),
    sa.Column('cash_amount', sa.Float(), nullable=False),
    sa.Column('debt_amount', sa.Float(), nullable=False),
    sa.Column('is_cancel', sa.Boolean(), nullable=False),
    sa.Column('shift_id', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=True),
    sa.CheckConstraint('quantity > 0', name='chk_return_qty'),
    sa.CheckConstraint('refund_amount >= 0', name='chk_return_amount'),
    sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['sale_id'], ['sales.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['shift_id'], ['cash_shifts.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('sale_returns', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_sale_returns_created_at'), ['created_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_sale_returns_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_sale_returns_sale_id'), ['sale_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_sale_returns_shift_id'), ['shift_id'], unique=False)



def downgrade() -> None:
    with op.batch_alter_table('sale_returns', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sale_returns_shift_id'))
        batch_op.drop_index(batch_op.f('ix_sale_returns_sale_id'))
        batch_op.drop_index(batch_op.f('ix_sale_returns_id'))
        batch_op.drop_index(batch_op.f('ix_sale_returns_created_at'))

    op.drop_table('sale_returns')
    with op.batch_alter_table('sale_items', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sale_items_id'))
        batch_op.drop_index('idx_sale_item_sale')
        batch_op.drop_index('idx_sale_item_product')

    op.drop_table('sale_items')
    with op.batch_alter_table('debt_payments', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_debt_payments_shift_id'))
        batch_op.drop_index(batch_op.f('ix_debt_payments_payment_date'))
        batch_op.drop_index(batch_op.f('ix_debt_payments_id'))
        batch_op.drop_index('idx_debt_payment_cust_date')

    op.drop_table('debt_payments')
    with op.batch_alter_table('supply_doc_items', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_supply_doc_items_id'))
        batch_op.drop_index(batch_op.f('ix_supply_doc_items_doc_id'))

    op.drop_table('supply_doc_items')
    with op.batch_alter_table('supply_batches', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_supply_batches_store_id'))
        batch_op.drop_index(batch_op.f('ix_supply_batches_is_paid'))
        batch_op.drop_index(batch_op.f('ix_supply_batches_id'))
        batch_op.drop_index(batch_op.f('ix_supply_batches_doc_id'))
        batch_op.drop_index(batch_op.f('ix_supply_batches_created_at'))
        batch_op.drop_index('idx_supply_store_type')
        batch_op.drop_index('idx_supply_store_date')
        batch_op.drop_index('idx_supply_product_date')

    op.drop_table('supply_batches')
    with op.batch_alter_table('supplier_payments', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_supplier_payments_shift_id'))
        batch_op.drop_index(batch_op.f('ix_supplier_payments_payment_date'))
        batch_op.drop_index(batch_op.f('ix_supplier_payments_id'))
        batch_op.drop_index('idx_supplier_payment_date')

    op.drop_table('supplier_payments')
    with op.batch_alter_table('stock_adjustments', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_stock_adjustments_store_id'))
        batch_op.drop_index(batch_op.f('ix_stock_adjustments_product_id'))
        batch_op.drop_index(batch_op.f('ix_stock_adjustments_id'))
        batch_op.drop_index(batch_op.f('ix_stock_adjustments_created_at'))
        batch_op.drop_index('idx_adj_store_date')
        batch_op.drop_index('idx_adj_product_date')

    op.drop_table('stock_adjustments')
    with op.batch_alter_table('sales', schema=None) as batch_op:
        batch_op.drop_index('ux_sale_store_seq')
        batch_op.drop_index(batch_op.f('ix_sales_store_id'))
        batch_op.drop_index(batch_op.f('ix_sales_shift_id'))
        batch_op.drop_index(batch_op.f('ix_sales_receipt_number'))
        batch_op.drop_index(batch_op.f('ix_sales_is_cancelled'))
        batch_op.drop_index(batch_op.f('ix_sales_id'))
        batch_op.drop_index(batch_op.f('ix_sales_created_at'))
        batch_op.drop_index(batch_op.f('ix_sales_client_uid'))
        batch_op.drop_index('idx_sale_store_payment')
        batch_op.drop_index('idx_sale_store_date')

    op.drop_table('sales')
    with op.batch_alter_table('inventory_items', schema=None) as batch_op:
        batch_op.drop_index('ux_inventory_item')
        batch_op.drop_index(batch_op.f('ix_inventory_items_id'))
        batch_op.drop_index(batch_op.f('ix_inventory_items_doc_id'))

    op.drop_table('inventory_items')
    with op.batch_alter_table('expenses', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_expenses_store_id'))
        batch_op.drop_index(batch_op.f('ix_expenses_shift_id'))
        batch_op.drop_index(batch_op.f('ix_expenses_id'))
        batch_op.drop_index(batch_op.f('ix_expenses_created_at'))
        batch_op.drop_index(batch_op.f('ix_expenses_category'))

    op.drop_table('expenses')
    with op.batch_alter_table('cash_movements', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_cash_movements_store_id'))
        batch_op.drop_index(batch_op.f('ix_cash_movements_shift_id'))
        batch_op.drop_index(batch_op.f('ix_cash_movements_id'))
        batch_op.drop_index(batch_op.f('ix_cash_movements_created_at'))

    op.drop_table('cash_movements')
    with op.batch_alter_table('supply_docs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_supply_docs_supplier_id'))
        batch_op.drop_index(batch_op.f('ix_supply_docs_store_id'))
        batch_op.drop_index(batch_op.f('ix_supply_docs_id'))
        batch_op.drop_index(batch_op.f('ix_supply_docs_created_at'))
        batch_op.drop_index('idx_supply_doc_store_date')

    op.drop_table('supply_docs')
    with op.batch_alter_table('subscription_requests', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_subscription_requests_status'))
        batch_op.drop_index(batch_op.f('ix_subscription_requests_id'))
        batch_op.drop_index('idx_sub_req_status')

    op.drop_table('subscription_requests')
    with op.batch_alter_table('products', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_products_store_id'))
        batch_op.drop_index(batch_op.f('ix_products_short_code'))
        batch_op.drop_index(batch_op.f('ix_products_name'))
        batch_op.drop_index(batch_op.f('ix_products_is_deleted'))
        batch_op.drop_index(batch_op.f('ix_products_id'))
        batch_op.drop_index(batch_op.f('ix_products_barcode'))
        batch_op.drop_index('idx_product_store_code')
        batch_op.drop_index('idx_product_store_barcode')
        batch_op.drop_index('idx_product_search')

    op.drop_table('products')
    with op.batch_alter_table('inventory_docs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_inventory_docs_store_id'))
        batch_op.drop_index(batch_op.f('ix_inventory_docs_status'))
        batch_op.drop_index(batch_op.f('ix_inventory_docs_id'))
        batch_op.drop_index(batch_op.f('ix_inventory_docs_created_at'))

    op.drop_table('inventory_docs')
    with op.batch_alter_table('cash_shifts', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_cash_shifts_store_id'))
        batch_op.drop_index(batch_op.f('ix_cash_shifts_opened_at'))
        batch_op.drop_index(batch_op.f('ix_cash_shifts_id'))
        batch_op.drop_index(batch_op.f('ix_cash_shifts_employee_id'))
        batch_op.drop_index(batch_op.f('ix_cash_shifts_closed_at'))
        batch_op.drop_index('idx_shift_store_open')
        batch_op.drop_index('idx_shift_emp_open')

    op.drop_table('cash_shifts')
    with op.batch_alter_table('audit_logs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_audit_logs_store_id'))
        batch_op.drop_index(batch_op.f('ix_audit_logs_id'))
        batch_op.drop_index(batch_op.f('ix_audit_logs_employee_id'))
        batch_op.drop_index(batch_op.f('ix_audit_logs_created_at'))
        batch_op.drop_index(batch_op.f('ix_audit_logs_action'))
        batch_op.drop_index('idx_audit_store_date')

    op.drop_table('audit_logs')
    with op.batch_alter_table('ai_product_scans', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_ai_product_scans_store_id'))
        batch_op.drop_index(batch_op.f('ix_ai_product_scans_id'))
        batch_op.drop_index(batch_op.f('ix_ai_product_scans_created_at'))
        batch_op.drop_index('idx_ai_scan_store')

    op.drop_table('ai_product_scans')
    with op.batch_alter_table('suppliers', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_suppliers_store_id'))
        batch_op.drop_index(batch_op.f('ix_suppliers_name'))
        batch_op.drop_index(batch_op.f('ix_suppliers_is_active'))
        batch_op.drop_index(batch_op.f('ix_suppliers_id'))
        batch_op.drop_index('idx_supplier_store_debt')

    op.drop_table('suppliers')
    with op.batch_alter_table('employees', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_employees_username'))
        batch_op.drop_index(batch_op.f('ix_employees_store_id'))
        batch_op.drop_index(batch_op.f('ix_employees_role'))
        batch_op.drop_index(batch_op.f('ix_employees_is_active'))
        batch_op.drop_index(batch_op.f('ix_employees_id'))
        batch_op.drop_index('idx_employee_store_role')

    op.drop_table('employees')
    with op.batch_alter_table('customers', schema=None) as batch_op:
        batch_op.drop_index('ux_customer_store_page')
        batch_op.drop_index(batch_op.f('ix_customers_store_id'))
        batch_op.drop_index(batch_op.f('ix_customers_phone'))
        batch_op.drop_index(batch_op.f('ix_customers_is_active'))
        batch_op.drop_index(batch_op.f('ix_customers_id'))
        batch_op.drop_index(batch_op.f('ix_customers_full_name'))
        batch_op.drop_index('idx_customer_store_phone')
        batch_op.drop_index('idx_customer_debt')

    op.drop_table('customers')
    with op.batch_alter_table('categories', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_categories_store_id'))
        batch_op.drop_index(batch_op.f('ix_categories_id'))
        batch_op.drop_index('idx_category_store')

    op.drop_table('categories')
    with op.batch_alter_table('tarifs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_tarifs_id'))

    op.drop_table('tarifs')
    op.drop_table('system_settings')
    with op.batch_alter_table('stores', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_stores_payment_status'))
        batch_op.drop_index(batch_op.f('ix_stores_is_active'))
        batch_op.drop_index(batch_op.f('ix_stores_id'))

    op.drop_table('stores')
    op.drop_table('data_migrations')
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for name, values in ENUMS.items():
            postgresql.ENUM(*values, name=name).drop(bind, checkfirst=True)
