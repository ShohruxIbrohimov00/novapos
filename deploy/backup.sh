#!/usr/bin/env bash
# NovaPOS bazasini zaxiralash — ilova ishlab turgan paytda ham xavfsiz.
#   PostgreSQL: pg_dump (custom format, siqilgan)   SQLite: online backup + gzip
# Har kuni 03:00 da systemd timer orqali ishlaydi (deploy/novapos-backup.{service,timer}).
# Qo'lda:  sudo -u novapos /opt/novapos/deploy/backup.sh
# Tiklash (PostgreSQL):  pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" novapos_YYYY-MM-DD_HHMM.dump
set -euo pipefail
APP_DIR="${APP_DIR:-/opt/novapos}"
DEST="${DEST:-$APP_DIR/backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"

if [ -z "${DATABASE_URL:-}" ]; then
  DATABASE_URL="$(grep -E '^DATABASE_URL=' "$APP_DIR/.env" | tail -1 | cut -d= -f2-)"
fi
DATABASE_URL="${DATABASE_URL:-sqlite:///./novapos.db}"

mkdir -p "$DEST"
umask 077
STAMP="$(date +%Y-%m-%d_%H%M)"

case "$DATABASE_URL" in
  postgresql*|postgres*)
    OUT="$DEST/novapos_$STAMP.dump"
    pg_dump --format=custom --compress=6 --no-owner --file="$OUT.part" "${DATABASE_URL/postgresql+psycopg2/postgresql}"
    pg_restore --list "$OUT.part" > /dev/null          # fayl butunligini tekshirish
    mv "$OUT.part" "$OUT"
    ;;
  sqlite*)
    DB="${DATABASE_URL#sqlite:///}"; case "$DB" in /*) ;; *) DB="$APP_DIR/${DB#./}";; esac
    OUT="$DEST/novapos_$STAMP.db"
    "$APP_DIR/venv/bin/python" - "$DB" "$OUT" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1]); dst = sqlite3.connect(sys.argv[2])
src.backup(dst); dst.close(); src.close()
PY
    gzip -f "$OUT"; OUT="$OUT.gz"
    ;;
  *) echo "Noma'lum DATABASE_URL" >&2; exit 1 ;;
esac

# Yuklangan to'lov cheklari ham
tar -czf "$DEST/uploads_$STAMP.tar.gz" -C "$APP_DIR/webapp/static" uploads 2>/dev/null || true

find "$DEST" \( -name 'novapos_*.dump' -o -name 'novapos_*.db.gz' -o -name 'uploads_*.tar.gz' \) \
     -mtime +"$KEEP_DAYS" -delete
echo "$(date '+%F %T') OK: $OUT ($(du -h "$OUT" | cut -f1))"

# ── Serverdan tashqariga nusxa: Telegram yopiq kanali ──────────────
# .env: BACKUP_TG_TOKEN=<bot token>, BACKUP_TG_CHAT=<kanal id, masalan -100...>
envval() { grep -E "^$1=" "$APP_DIR/.env" 2>/dev/null | tail -1 | cut -d= -f2-; }
TG_TOKEN="${BACKUP_TG_TOKEN:-$(envval BACKUP_TG_TOKEN)}"
TG_CHAT="${BACKUP_TG_CHAT:-$(envval BACKUP_TG_CHAT)}"
if [ -n "$TG_TOKEN" ] && [ -n "$TG_CHAT" ]; then
  tg_send() {   # fayl, izoh
    local size; size=$(stat -c %s "$1")
    if [ "$size" -gt $((49 * 1024 * 1024)) ]; then
      echo "Telegram: $1 juda katta ($size bayt, chegara 50 MB) — yuborilmadi" >&2; return 1
    fi
    curl -sS --fail --max-time 300 --retry 3 --retry-delay 10 \
      -F "chat_id=$TG_CHAT" -F "document=@$1" --form-string "caption=$2" \
      "https://api.telegram.org/bot$TG_TOKEN/sendDocument" > /dev/null
  }
  FAIL=0
  tg_send "$OUT" "NovaPOS zaxira · $(date '+%d.%m.%Y %H:%M') · $(du -h "$OUT" | cut -f1)" || FAIL=1
  UP="$DEST/uploads_$STAMP.tar.gz"
  [ -s "$UP" ] && { tg_send "$UP" "Yuklangan cheklar · $(date '+%d.%m.%Y')" || FAIL=1; }
  if [ "$FAIL" = 1 ]; then echo "$(date '+%F %T') XATO: Telegram'ga yuborilmadi" >&2; exit 1; fi
  echo "$(date '+%F %T') Telegram'ga yuborildi"
fi
