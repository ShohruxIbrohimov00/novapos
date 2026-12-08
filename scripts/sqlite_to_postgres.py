"""
NovaPOS — SQLite bazasini PostgreSQL'ga ko'chirish (bir martalik).

Ishlatish (ilova TO'XTATILGAN holda):
  SQLITE_URL=sqlite:////opt/novapos/novapos.db \
  DATABASE_URL=postgresql://novapos:PAROL@127.0.0.1:5432/novapos \
  venv/bin/python scripts/sqlite_to_postgres.py

Tartib:
  1. PostgreSQL'da sxema Alembic bilan yaratiladi (upgrade head) — bo'sh baza bo'lishi shart.
  2. Har jadval bog'liqlik tartibida (Base.metadata.sorted_tables) ko'chiriladi.
  3. id sequence'lari MAX(id)+1 ga o'rnatiladi.
  4. Har jadvalda qatorlar soni solishtiriladi — farq bo'lsa xato bilan chiqadi.
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

SQLITE_URL = os.environ["SQLITE_URL"]
PG_URL = os.environ["DATABASE_URL"]
if not PG_URL.startswith("postgresql"):
    raise SystemExit("DATABASE_URL PostgreSQL bo'lishi kerak")

from sqlalchemy import create_engine, inspect, select, text, func  # noqa: E402

from app import database  # noqa: E402  (DATABASE_URL'dan PG engine)
from app.models import Base  # noqa: E402

BATCH = 1000


def main():
    src = create_engine(SQLITE_URL)
    dst = database.engine

    with dst.connect() as c:
        tables = set(inspect(c).get_table_names())
    if tables - {"alembic_version"}:
        with dst.connect() as c:
            busy = [t for t in Base.metadata.sorted_tables
                    if t.name in tables and c.execute(select(func.count()).select_from(t)).scalar()]
        if busy:
            raise SystemExit(f"PostgreSQL bazasi bo'sh emas: {[t.name for t in busy][:5]}")

    print("1) Sxema (alembic upgrade head)...")
    from alembic import command
    command.upgrade(database._alembic_config(), "head")   # faqat sxema; ma'lumot migratsiyalari SQLite'dan keladi
    with dst.connect() as c:
        ver = c.execute(text("SELECT version_num FROM alembic_version")).scalar()
    with src.connect() as c:
        src_ver = c.execute(text("SELECT version_num FROM alembic_version")).scalar()
    print(f"   PG sxema: {ver}, SQLite sxema: {src_ver}")
    if ver != src_ver:
        raise SystemExit("Sxema versiyalari mos emas — avval SQLite'ni ham yangilang")

    src_tables = set(inspect(src).get_table_names())
    print("2) Ma'lumot ko'chirilmoqda...")
    counts = {}
    with src.connect() as s, dst.begin() as d:
        for t in Base.metadata.sorted_tables:
            if t.name not in src_tables:
                print(f"   {t.name}: SQLite'da yo'q — o'tkazildi")
                continue
            src_cols = {c["name"] for c in inspect(src).get_columns(t.name)}
            cols = [c for c in t.columns if c.name in src_cols]
            n = 0
            res = s.execute(select(*cols))
            while True:
                rows = res.fetchmany(BATCH)
                if not rows:
                    break
                d.execute(t.insert(), [dict(r._mapping) for r in rows])
                n += len(rows)
            counts[t.name] = n
            print(f"   {t.name}: {n}")

        print("3) Sequence'lar...")
        for t in Base.metadata.sorted_tables:
            pk = list(t.primary_key.columns)
            if len(pk) == 1 and pk[0].name == "id" and pk[0].autoincrement in (True, "auto"):
                seq = d.execute(text("SELECT pg_get_serial_sequence(:t, 'id')"), {"t": t.name}).scalar()
                if seq:
                    d.execute(text(f"SELECT setval('{seq}', COALESCE((SELECT MAX(id) FROM \"{t.name}\"), 0) + 1, false)"))

    print("4) Tekshiruv...")
    bad = []
    with dst.connect() as d:
        for name, n in counts.items():
            m = d.execute(text(f'SELECT COUNT(*) FROM "{name}"')).scalar()
            if m != n:
                bad.append((name, n, m))
        orphans = []
        for t in Base.metadata.sorted_tables:
            for fk in t.foreign_keys:
                q = (f'SELECT COUNT(*) FROM "{t.name}" a WHERE a."{fk.parent.name}" IS NOT NULL AND NOT EXISTS '
                     f'(SELECT 1 FROM "{fk.column.table.name}" b WHERE b."{fk.column.name}" = a."{fk.parent.name}")')
                k = d.execute(text(q)).scalar()
                if k:
                    orphans.append(f"{t.name}.{fk.parent.name}: {k}")
    if bad:
        raise SystemExit(f"Qatorlar soni mos emas: {bad}")
    print(f"   OK: {len(counts)} jadval, {sum(counts.values())} qator")
    if orphans:
        print("   Ogohlantirish — bog'lanmagan qatorlar (SQLite'dan kelgan eski ma'lumot):", orphans)


if __name__ == "__main__":
    main()
