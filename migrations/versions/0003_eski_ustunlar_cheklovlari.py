"""Eski bazalar: keyin qo'shilgan ustunlarning NOT NULL va FOREIGN KEY cheklovlari

Alembic'dan oldingi avtomatik migratsiya ustunlarni ALTER TABLE ... ADD COLUMN bilan qo'shgan —
SQLite'da NOT NULL va FOREIGN KEY'siz, PostgreSQL'da FOREIGN KEY'siz. Bu revision ularni
modellarga (0001) moslaydi. Yangi bazada hammasi bor — hech narsa qilinmaydi.

Revision ID: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

# jadval: [(ustun, tip, NULL o'rniga qiymat)]
NOT_NULL = {
    "employees":         [("token_version", sa.Integer(), 0), ("failed_logins", sa.Integer(), 0)],
    "expenses":          [("payment_method", sa.String(10), "naqd")],
    "sale_returns":      [("cost_amount", sa.Float(), 0), ("refund_method", sa.String(20), "naqd"),
                          ("cash_amount", sa.Float(), 0), ("debt_amount", sa.Float(), 0),
                          ("is_cancel", sa.Boolean(), False)],
    "sales":             [("card_amount", sa.Float(), 0)],
    "stock_adjustments": [("cost_price", sa.Float(), 0)],
    "stores":            [("receipt_seq", sa.Integer(), 0)],
}
# jadval: [(ustun, bog'langan jadval, ondelete)]
FOREIGN_KEYS = {
    "debt_payments":     [("shift_id", "cash_shifts", "SET NULL")],
    "expenses":          [("shift_id", "cash_shifts", "SET NULL")],
    "sale_returns":      [("shift_id", "cash_shifts", "SET NULL")],
    "sales":             [("shift_id", "cash_shifts", "SET NULL")],
    "supplier_payments": [("shift_id", "cash_shifts", "SET NULL")],
    "supply_batches":    [("doc_id", "supply_docs", "SET NULL")],
}


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    for table in sorted(set(NOT_NULL) | set(FOREIGN_KEYS)):
        cols = {c["name"]: c for c in insp.get_columns(table)}
        have_fk = {tuple(fk["constrained_columns"]) for fk in insp.get_foreign_keys(table)}
        nn = [(c, t, v) for c, t, v in NOT_NULL.get(table, []) if cols.get(c, {}).get("nullable")]
        fks = [(c, ref, od) for c, ref, od in FOREIGN_KEYS.get(table, []) if (c,) not in have_fk]
        if not nn and not fks:
            continue
        for col, _, value in nn:
            bind.execute(sa.text(f"UPDATE {table} SET {col} = :v WHERE {col} IS NULL"), {"v": value})
        with op.batch_alter_table(table) as b:
            for col, typ, _ in nn:
                b.alter_column(col, existing_type=typ, nullable=False)
            for col, ref, ondelete in fks:
                b.create_foreign_key(f"fk_{table}_{col}", ref, [col], ["id"], ondelete=ondelete)


def downgrade() -> None:
    pass    # cheklovlar 0001 sxemasining bir qismi
