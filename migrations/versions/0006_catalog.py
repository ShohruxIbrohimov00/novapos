"""NovaPOS umumiy mahsulot bazasi (katalog)

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-08 10:00:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'catalog_products',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('barcode', sa.String(length=20), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('unit_type', sa.String(length=10), nullable=False),
        sa.Column('category_name', sa.String(length=100), nullable=True),
        sa.Column('status', sa.String(length=10), nullable=False),
        sa.Column('locked', sa.Boolean(), nullable=False),
        sa.Column('store_count', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('catalog_products', schema=None) as b:
        b.create_index(b.f('ix_catalog_products_barcode'), ['barcode'], unique=True)
        b.create_index(b.f('ix_catalog_products_status'), ['status'], unique=False)

    op.create_table(
        'catalog_contributions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('barcode', sa.String(length=20), nullable=False),
        sa.Column('store_id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('unit_type', sa.String(length=10), nullable=False),
        sa.Column('category_name', sa.String(length=100), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('catalog_contributions', schema=None) as b:
        b.create_index(b.f('ix_catalog_contributions_barcode'), ['barcode'], unique=False)
        b.create_index(b.f('ix_catalog_contributions_store_id'), ['store_id'], unique=False)
        b.create_index('uq_catalog_contrib_barcode_store', ['barcode', 'store_id'], unique=True)


def downgrade() -> None:
    op.drop_table('catalog_contributions')
    op.drop_table('catalog_products')
