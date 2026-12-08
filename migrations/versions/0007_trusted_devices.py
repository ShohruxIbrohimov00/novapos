"""Ishonchli qurilmalar — o'rnatilgan ilovada PIN bilan kirish

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-08 12:30:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0007'
down_revision = '0006'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'trusted_devices',
        sa.Column('id', sa.String(length=32), nullable=False),
        sa.Column('employee_id', sa.Integer(), nullable=False),
        sa.Column('secret_hash', sa.String(length=64), nullable=False),
        sa.Column('token_version', sa.Integer(), nullable=False),
        sa.Column('label', sa.String(length=100), nullable=True),
        sa.Column('pin_fails', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('last_used_at', sa.DateTime(), nullable=True),
        sa.Column('revoked_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('trusted_devices', schema=None) as b:
        b.create_index(b.f('ix_trusted_devices_employee_id'), ['employee_id'], unique=False)

    with op.batch_alter_table('auth_sessions', schema=None) as b:
        b.add_column(sa.Column('device_id', sa.String(length=32), nullable=True))
        b.create_index(b.f('ix_auth_sessions_device_id'), ['device_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('auth_sessions', schema=None) as b:
        b.drop_index(b.f('ix_auth_sessions_device_id'))
        b.drop_column('device_id')
    with op.batch_alter_table('trusted_devices', schema=None) as b:
        b.drop_index(b.f('ix_trusted_devices_employee_id'))
    op.drop_table('trusted_devices')
