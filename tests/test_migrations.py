"""Alembic: migratsiyalar modellarga mos (modelga ustun qo'shib, revision yozish unutilmasin)."""
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory


def test_db_at_head_and_matches_models(client):
    from app.database import _alembic_config, engine
    from app.models import Base
    head = ScriptDirectory.from_config(_alembic_config()).get_current_head()
    with engine.connect() as conn:
        ctx = MigrationContext.configure(conn, opts={"compare_type": True})
        assert ctx.get_current_revision() == head
        diff = compare_metadata(ctx, Base.metadata)
    assert diff == [], (
        "Modellar o'zgargan, lekin migratsiya yo'q. Yozing:  venv/bin/alembic revision --autogenerate -m \"...\"\n"
        + "\n".join(map(str, diff)))
