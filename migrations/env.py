"""Alembic muhiti — NovaPOS bazasi (app.database.engine) va modellari."""
from logging.config import fileConfig

from alembic import context

from app.database import engine
from app.models import Base

config = context.config
# Ilova ichidan chaqirilganda (init_db) loglar ilovaniki bo'lib qoladi
if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def run_migrations_online() -> None:
    connection = config.attributes.get("connection")
    if connection is not None:
        _run(connection)
        return
    with engine.connect() as conn:
        sqlite = conn.dialect.name == "sqlite"
        raw = conn.connection.dbapi_connection
        if sqlite:
            # Jadval qayta qurilganda (batch) DROP TABLE CASCADE bilan bog'liq qatorlarni o'chirmasin.
            # PRAGMA tranzaksiya ichida ishlamaydi — shuning uchun BEGIN'dan oldin, to'g'ridan-to'g'ri.
            raw.execute("PRAGMA foreign_keys=OFF")
        try:
            _run(conn)
            conn.commit()
            if sqlite:
                bad = raw.execute("PRAGMA foreign_key_check").fetchall()
                if bad:
                    import logging
                    logging.getLogger("alembic").warning(
                        f"foreign_key_check: {len(bad)} ta bog'lanmagan qator (masalan {bad[0]}) — eski ma'lumot")
        finally:
            if sqlite:
                raw.execute("PRAGMA foreign_keys=ON")


def _run(connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        render_as_batch=connection.dialect.name == "sqlite",   # SQLite: ALTER cheklangan — jadvalni qayta qurish
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    raise SystemExit("Offline rejim ishlatilmaydi")
run_migrations_online()
