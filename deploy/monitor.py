#!/usr/bin/env python3
"""
NovaPOS monitoring — har daqiqada (novapos-monitor.timer) tekshiradi va muammo bo'lsa Telegram'ga yozadi.

Tekshiruvlar:
  app     — ilova va baza (http://127.0.0.1:8000/health → database.status == healthy)
  site    — sayt tashqaridan (https://<SITE_HOST>/api/health → 200)
  disk    — diskda joy (band ≥ 85%)
  cert    — SSL sertifikat (14 kundan kam qolsa)
  backup  — oxirgi zaxira 26 soatdan eski bo'lsa
  reboot  — server qayta ishga tushganda (bir marta xabar)

Qoidalar: app/site — ketma-ket 2 marta xato bo'lsa xabar (qisqa qayta ishga tushishlar shovqin qilmasin);
muammo davom etsa — har 60 daqiqada eslatma; tiklansa — "tiklandi" xabari.

Qo'lda xabar:  monitor.py --event "matn"   (masalan zaxira xizmati yiqilganda OnFailure orqali)
Sozlamalar (.env): BACKUP_TG_TOKEN, BACKUP_TG_CHAT (zaxira kanali), ixtiyoriy MONITOR_TG_CHAT, SITE_HOST.
"""
import glob
import json
import os
import shutil
import socket
import ssl
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

APP_DIR = os.environ.get("APP_DIR", "/opt/novapos")
STATE = os.path.join(os.environ.get("STATE_DIRECTORY", "/var/lib/novapos-monitor"), "state.json")
FAILS_BEFORE_ALERT = 2
REMIND_EVERY = 3600
DISK_LIMIT = 85
CERT_DAYS = 14
BACKUP_MAX_AGE_H = 26


def env(key, default=""):
    if os.environ.get(key):
        return os.environ[key]
    try:
        with open(os.path.join(APP_DIR, ".env"), encoding="utf-8") as f:
            for line in f:
                if line.startswith(key + "="):
                    return line.split("=", 1)[1].strip()
    except OSError:
        pass
    return default


TOKEN = env("BACKUP_TG_TOKEN")
CHAT = env("MONITOR_TG_CHAT") or env("BACKUP_TG_CHAT")
HOST = env("SITE_HOST", "novapos.uz")


def send(text):
    if not TOKEN or not CHAT:
        print("Telegram sozlanmagan:", text)
        return False
    data = urllib.parse.urlencode({"chat_id": CHAT, "text": text, "disable_web_page_preview": "true"}).encode()
    for _ in range(3):
        try:
            with urllib.request.urlopen(f"https://api.telegram.org/bot{TOKEN}/sendMessage", data, timeout=20) as r:
                if r.status == 200:
                    return True
        except Exception as e:  # noqa: BLE001
            print("Telegram xato:", e)
            time.sleep(5)
    return False


def http(url, timeout=12):
    req = urllib.request.Request(url, headers={"User-Agent": "novapos-monitor"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read(20000).decode("utf-8", "replace")


# ── Tekshiruvlar: (ok, izoh) ───────────────────────────────────
def check_app():
    try:
        st, body = http("http://127.0.0.1:8000/health")
        db = (json.loads(body).get("database") or {}).get("status")
        if st == 200 and db == "healthy":
            return True, ""
        return False, f"baza holati: {db or 'nomalum'}"
    except Exception as e:  # noqa: BLE001
        return False, f"ilova javob bermayapti ({type(e).__name__})"


def check_site():
    try:
        st, _ = http(f"https://{HOST}/api/health", timeout=20)
        return st == 200, f"HTTP {st}"
    except Exception as e:  # noqa: BLE001
        return False, f"{HOST} ochilmayapti ({getattr(e, 'code', '') or type(e).__name__})"


def check_disk():
    u = shutil.disk_usage("/")
    pct = round(u.used * 100 / u.total)
    return pct < DISK_LIMIT, f"disk {pct}% band, {u.free // 2**30} GB bo'sh"


def check_cert():
    try:
        ctx = ssl.create_default_context()
        with socket.create_connection((HOST, 443), timeout=15) as s, ctx.wrap_socket(s, server_hostname=HOST) as t:
            exp = ssl.cert_time_to_seconds(t.getpeercert()["notAfter"])
        days = int((exp - time.time()) // 86400)
        return days >= CERT_DAYS, f"SSL sertifikat {days} kundan keyin tugaydi"
    except Exception as e:  # noqa: BLE001
        return False, f"SSL tekshirib bo'lmadi ({type(e).__name__})"


def check_backup():
    files = glob.glob(os.path.join(APP_DIR, "backups", "novapos_*.dump")) + \
            glob.glob(os.path.join(APP_DIR, "backups", "novapos_*.db.gz"))
    if not files:
        return False, "zaxira fayli yo'q"
    age_h = (time.time() - max(os.path.getmtime(f) for f in files)) / 3600
    return age_h < BACKUP_MAX_AGE_H, f"oxirgi zaxira {age_h:.0f} soat oldin"


CHECKS = {
    # nom: (funksiya, necha daqiqada bir, xabardagi nom)
    "app":    (check_app,    1,  "Ilova / baza"),
    "site":   (check_site,   1,  "Sayt"),
    "disk":   (check_disk,   10, "Disk"),
    "cert":   (check_cert,   360, "SSL sertifikat"),
    "backup": (check_backup, 30, "Zaxira"),
}


def load():
    try:
        with open(STATE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save(s):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    tmp = STATE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(s, f)
    os.replace(tmp, STATE)


def fmt_dur(sec):
    m = int(sec // 60)
    return f"{m // 60} soat {m % 60} daqiqa" if m >= 60 else f"{m} daqiqa"


def main():
    if len(sys.argv) >= 3 and sys.argv[1] == "--event":
        sys.exit(0 if send(f"⚠️ NovaPOS: {sys.argv[2]}") else 1)

    now = time.time()
    s = load()
    minute = int(now // 60)

    # Server qayta ishga tushganmi
    with open("/proc/uptime") as f:
        up = float(f.read().split()[0])
    boot = int(now - up)
    if s.get("boot") and abs(boot - s["boot"]) > 120:
        send(f"🔄 NovaPOS serveri qayta ishga tushdi ({datetime.now().strftime('%d.%m %H:%M')})")
    s["boot"] = boot

    for name, (fn, every, title) in CHECKS.items():
        c = s.setdefault(name, {"fails": 0, "alerted": 0, "since": 0})
        if minute % every and c["fails"] == 0:
            continue
        ok, info = fn()
        if ok:
            if c["alerted"]:
                send(f"✅ NovaPOS: {title} tiklandi ({fmt_dur(now - c['since'])} davom etdi)")
            s[name] = {"fails": 0, "alerted": 0, "since": 0}
            continue
        c["fails"] += 1
        c["since"] = c["since"] or now
        need = FAILS_BEFORE_ALERT if name in ("app", "site") else 1
        if c["fails"] >= need and (not c["alerted"] or now - c["alerted"] >= REMIND_EVERY):
            head = "❌" if not c["alerted"] else "⏰ Hali ham:"
            if send(f"{head} NovaPOS: {title} — {info}"):
                c["alerted"] = now
    s["checked_at"] = datetime.now(timezone.utc).isoformat()
    save(s)


if __name__ == "__main__":
    main()
