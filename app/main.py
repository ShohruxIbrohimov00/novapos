"""
NovaPOS — Main Application v2.2
=================================
  ✅ Timezone — Toshkent (UTC+5) barcha joyda
  ✅ WebSocket — JWT token validatsiya (store_id verify)
  ✅ WebSocket — asyncio.wait_for timeout xavfsiz
  ✅ WebSocket — WSEvent konstantlari ishlatiladi
  ✅ CORS — environment ga qarab
  ✅ Global exception handler
  ✅ Structured logging
  ✅ AI (Gemini) router
  ✅ /health — ws_manager.get_all_stats()
  ✅ Superadmin — backend yonganda avtomatik yaratiladi (.env dan)
"""

import os
import secrets
import logging
import asyncio
from contextlib import asynccontextmanager

# ✅ .env ENG BIRINCHI yuklanadi — app.database / app.dependencies import paytida
# DATABASE_URL va SECRET_KEY ni o'qiydi. Avval load_dotenv() keyinroq chaqirilgani
# uchun .env dagi qiymatlar e'tiborsiz qolardi.
from dotenv import load_dotenv
load_dotenv()

from fastapi import Depends, FastAPI, Request, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.responses import HTMLResponse, FileResponse, JSONResponse, RedirectResponse
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field

from app.database import init_db, check_db_health, SessionLocal
from app.websocket_manager import ws_manager, WSEvent
from app.dependencies import decode_ws_token, require_admin
from app.rate_limiter import limiter, rate_limit_handler, client_error_limit
from app.timezone_utils import now_tashkent
from slowapi.errors import RateLimitExceeded

from app.api import (
    auth, products, sales, reports,
    customers, suppliers, subscriptions,
    superadmin, employees, stores,
)
from app.api import ai_scan, shifts, stock_docs, audit as audit_api
from app import models, crud, security, errors

# ─── Logging ──────────────────────────────────────────────────
logging.basicConfig(
    level   = logging.INFO,
    format  = "%(asctime)s [%(levelname)s] %(name)s — %(message)s",
    datefmt = "%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)

# ─── Environment ──────────────────────────────────────────────
ENVIRONMENT   = os.getenv("ENVIRONMENT", "development")
ALLOWED_HOSTS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
IS_PRODUCTION = ENVIRONMENT == "production"
# ✅ Production: CORS faqat aniq sayt(lar)ga — "*" yoki bo'sh bo'lsa server ishga tushmaydi
if IS_PRODUCTION and (not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS):
    raise RuntimeError("ALLOWED_ORIGINS .env da sayt manzili bilan berilishi shart (masalan: https://pos.sizningdomen.uz)")

# ─── Paths ────────────────────────────────────────────────────
BASE_DIR   = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEBAPP_DIR = os.path.join(BASE_DIR, "webapp")
STATIC_DIR = os.path.join(WEBAPP_DIR, "static")

os.makedirs(os.path.join(STATIC_DIR, "uploads", "proofs"),   exist_ok=True)
os.makedirs(os.path.join(STATIC_DIR, "uploads", "ai_scans"), exist_ok=True)

# ─── Timezone: OS darajasida ham set qilamiz (Linux) ─────────
if os.name != "nt":
    os.environ["TZ"] = "Asia/Tashkent"
    try:
        import time
        time.tzset()
        logger.info("✅ OS timezone: Asia/Tashkent")
    except Exception:
        pass


# ============================================
# SUPERADMIN AUTO-CREATE
# ============================================

def create_initial_superadmin() -> None:
    """
    Superadminni yaratishda crud.hash_password dan foydalanamiz.
    Bu SHA256 + BCYPT zanjirini to'g'ri ishlatilishini ta'minlaydi.
    """
    username = os.getenv("SUPERADMIN_USERNAME", "").strip().lower() # Har doim kichik harf
    password = os.getenv("SUPERADMIN_PASSWORD", "").strip()
    fullname = os.getenv("SUPERADMIN_FULLNAME", "Super Admin").strip()

    if not username or not password:
        logger.warning("⚠️ SUPERADMIN_USERNAME yoki SUPERADMIN_PASSWORD .env da topilmadi")
        return
    weak = security.password_problem(password, username)
    if weak:
        if IS_PRODUCTION:
            # ✅ Hamma do'konlarni boshqaradigan hisob — oddiy parol bilan internetga chiqmasin
            raise RuntimeError(f"SUPERADMIN_PASSWORD kuchsiz: {weak}. .env da kuchli parol qo'ying.")
        logger.warning(f"⚠️  SUPERADMIN_PASSWORD kuchsiz ({weak}) — serverga chiqarishdan oldin almashtiring")

    db = SessionLocal()
    try:
        # Avval mavjudligini tekshiramiz
        exists = db.query(models.Employee).filter(models.Employee.username == username).first()
        
        if exists:
            # Agar parol o'zgargan bo'lsa, uni yangilab qo'yish mantiqi (ixtiyoriy)
            # Hozircha shunchaki borligini aytamiz
            logger.debug(f"✅ Superadmin '{username}' allaqachon mavjud")
            return

        # DIQQAT: crud.hash_password ishlatamiz!
        # Bu SHA256(password) -> bcrypt(hash) zanjirini yaratadi
        new_admin = models.Employee(
            full_name       = fullname,
            username        = username,
            hashed_password = crud.hash_password(password), # ✅ TO'G'RI HASH
            pin_code        = crud.hash_pin(secrets.token_hex(16)),  # PIN bilan kirish yopiq
            role            = models.EmployeeRole.super_admin,
            is_active       = True,
            store_id        = None,
        )
        db.add(new_admin)
        db.commit()
        logger.info(f"✨ Superadmin yaratildi: '{username}'")

    except Exception as e:
        db.rollback()
        logger.error(f"❌ Superadmin yaratishda xato: {e}")
    finally:
        db.close()

# ============================================
# LIFESPAN
# ============================================

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"🚀 NovaPOS v2.2 ishga tushmoqda... [{ENVIRONMENT}]")
    logger.info(f"🕐 Server vaqti: {now_tashkent().strftime('%Y-%m-%d %H:%M:%S')} (Toshkent UTC+5)")
    try:
        init_db()
        logger.info("✅ Database tayyor")

        # Superadminni tekshirish va kerak bo'lsa yaratish
        create_initial_superadmin()

    except Exception as e:
        logger.error(f"❌ Ishga tushishda xato: {e}")
        raise
    yield
    logger.info("🛑 NovaPOS to'xtatilmoqda...")


# ============================================
# FASTAPI APP
# ============================================

app = FastAPI(
    title       = "NovaPOS Smart POS",
    description = "PWA Point of Sale — Real-time WebSocket + AI Scan",
    version     = "2.2.0",
    lifespan    = lifespan,
    docs_url    = None if IS_PRODUCTION else "/docs",
    redoc_url   = None if IS_PRODUCTION else "/redoc",
)

# ─── Kiruvchi matnni tozalash (XSS) ───────────────────────────
from app.sanitize import SanitizeJSONMiddleware
app.add_middleware(SanitizeJSONMiddleware)

# ─── Rate Limiter ─────────────────────────────────────────────
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_handler)

# ─── CORS ─────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins     = ["*"] if not IS_PRODUCTION else ALLOWED_HOSTS,
    allow_credentials = False,          # cookie ishlatilmaydi — token sarlavhada
    allow_methods     = ["*"],
    allow_headers     = ["*"],
)


# ─── So'rov hajmi chegarasi (katta so'rov bilan serverni qotirib bo'lmasin) ───
MAX_BODY = 15 * 1024 * 1024     # eng katta yuklash — AI uchun rasm (10 MB) + zaxira


@app.middleware("http")
async def limit_body_size(request: Request, call_next):
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > MAX_BODY:
        return JSONResponse(status_code=413, content={"detail": "So'rov juda katta (ko'pi bilan 15 MB)"})
    return await call_next(request)


# Ilova sahifalari uchun CSP: skript va uslublar faqat o'z serverimizdan (inline — mavzu/kirish tekshiruvi uchun),
# wasm-unsafe-eval — iPhone'dagi shtrix-kod o'quvchi (WebAssembly; eval'ga ruxsat bermaydi),
# ulanish — o'z serverimiz va QZ Tray (kompyuterdagi printer dasturi)
_CSP = ("default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; "
        "connect-src 'self' ws: wss: wss://localhost:8181 ws://localhost:8182; worker-src 'self'; "
        "frame-src 'self' about:; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'")

# ─── Xavfsizlik sarlavhalari ──────────────────────────────────
@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    if "text/html" in response.headers.get("content-type", ""):
        response.headers.setdefault("Content-Security-Policy", _CSP)
    h = response.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("X-Frame-Options", "SAMEORIGIN")
    h.setdefault("Referrer-Policy", "same-origin")
    h.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
    if IS_PRODUCTION:
        h.setdefault("Strict-Transport-Security", "max-age=31536000")
    # Yuklangan fayllar hech qachon sahifa sifatida bajarilmasin
    if request.url.path.startswith("/static/uploads/"):
        h["Content-Security-Policy"] = "default-src 'none'; img-src 'self'; sandbox"
    return response


# ─── Xato javoblari — bitta format: {"detail": ..., "code": ...} (app/errors.py) ───
errors.install(app)


# ─── Static & Templates ───────────────────────────────────────
if os.path.exists(STATIC_DIR):
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

templates = Jinja2Templates(directory=os.path.join(WEBAPP_DIR, "templates"))


# ─── PWA Files ────────────────────────────────────────────────
@app.get("/sw.js")
async def service_worker():
    path = os.path.join(WEBAPP_DIR, "sw.js")
    if os.path.exists(path):
        return FileResponse(path, media_type="application/javascript",
                            headers={"Cache-Control": "no-cache"})
    raise HTTPException(404, "sw.js topilmadi")

@app.get("/manifest.json")
async def manifest():
    path = os.path.join(STATIC_DIR, "manifest.json")
    if os.path.exists(path):
        return FileResponse(path, media_type="application/manifest+json")
    raise HTTPException(404, "manifest.json topilmadi")


# ─── Brauzerdagi xatolar (React ErrorBoundary) ────────────────
# Do'kondagi telefonda sahifa xato bersa — serverning logida ko'rinadi.
# Kirishsiz ham ishlaydi (xato kirish sahifasida bo'lishi mumkin), shuning uchun
# qat'iy cheklangan: IP bo'yicha 10/daqiqa, matnlar qisqartiriladi, bazaga yozilmaydi.
client_logger = logging.getLogger("novapos.client")

class ClientError(BaseModel):
    message: str = Field("", max_length=500)
    stack:   str = Field("", max_length=4000)
    url:     str = Field("", max_length=300)
    version: str = Field("", max_length=40)

@app.post("/api/client-errors", status_code=204, include_in_schema=False)
@client_error_limit
async def client_error(request: Request, err: ClientError):
    client_logger.warning(
        "[client] %s | url=%s version=%s ua=%s\n%s",
        err.message, err.url, err.version or "-",
        (request.headers.get("user-agent") or "")[:200], err.stack,
    )


# ============================================
# ⚡ WEBSOCKET — REAL-TIME
# ============================================

WS_TIMEOUT = 60   # sekund

@app.websocket("/ws/{store_id}")
async def websocket_endpoint(websocket: WebSocket, store_id: int):
    """
    Real-time kanal — har bir do'kon uchun.

    Ulanish:
        const ws = new WebSocket(`wss://domain/ws/${storeId}?token=${jwt_token}`)

    Client → Server:
        "ping"   → server "pong" javob beradi
    """
    token = websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4001, reason="Token kerak")
        return

    try:
        payload = decode_ws_token(token, store_id)
    except Exception as e:
        logger.warning(f"[WS] Store {store_id} — token xato: {e}")
        await websocket.close(code=4003, reason="Token noto'g'ri")
        return

    employee_id   = payload["employee_id"]
    employee_name = payload["full_name"]
    role          = payload["role"]

    # ✅ Xodim bloklangan yoki parol o'zgargan bo'lsa — eski token bilan ulanib bo'lmaydi
    _db = SessionLocal()
    try:
        _emp = _db.query(models.Employee).filter(models.Employee.id == employee_id).first()
        _ok = bool(_emp and _emp.is_active and int(_emp.token_version or 0) == payload.get("tv", 0))
        if _ok and payload.get("sid"):
            from app import sessions
            _ok = sessions.is_active(_db, employee_id, str(payload["sid"]))
    finally:
        _db.close()
    if not _ok:
        await websocket.close(code=4003, reason="Sessiya tugagan")
        return

    conn = await ws_manager.connect(
        websocket     = websocket,
        store_id      = store_id,
        employee_id   = employee_id,
        employee_name = employee_name,
        role          = role,
    )

    await ws_manager.broadcast_except(
        store_id     = store_id,
        event        = WSEvent.EMPLOYEE_ACTIVITY,
        data         = {
            "employee_id":   employee_id,
            "employee_name": employee_name,
            "role":          role,
            "action":        "login",
            "timestamp":     conn.connected_at.isoformat(),
            "online_count":  ws_manager.get_connections_count(store_id),
        },
        exclude_conn = conn,
    )

    await ws_manager.send_personal(conn, WSEvent.CONNECTED, {
        "store_id":      store_id,
        "employee_id":   employee_id,
        "employee_name": employee_name,
        "role":          role,
        "online_count":  ws_manager.get_connections_count(store_id),
        "server_time":   now_tashkent().isoformat(),
    })

    try:
        while True:
            try:
                msg = await asyncio.wait_for(
                    websocket.receive_text(),
                    timeout=WS_TIMEOUT,
                )
                if msg == "ping":
                    await websocket.send_text("pong")
            except asyncio.TimeoutError:
                logger.info(f"[WS] Store {store_id} — {employee_name} timeout, yopildi")
                break
            except WebSocketDisconnect:
                break
    except Exception as e:
        logger.warning(f"[WS] Store {store_id} — {employee_name} kutilmagan xato: {e}")
    finally:
        await ws_manager.disconnect(conn, store_id)
        await ws_manager.broadcast(
            store_id = store_id,
            event    = WSEvent.EMPLOYEE_ACTIVITY,
            data     = {
                "employee_id":   employee_id,
                "employee_name": employee_name,
                "role":          role,
                "action":        "logout",
                "timestamp":     now_tashkent().isoformat(),
                "online_count":  ws_manager.get_connections_count(store_id),
            },
        )


# ============================================
# API ROUTERS
# ============================================

app.include_router(auth.router)
app.include_router(products.router,      prefix="/api/products",      tags=["Products"])
app.include_router(sales.router,         prefix="/api/sales",         tags=["Sales"])
app.include_router(customers.router,     prefix="/api/customers",     tags=["Customers"])
app.include_router(reports.router,       prefix="/api/reports",       tags=["Reports"])
# Ombor hujjatlari, ta'minotchilar, AI skan — faqat do'kon egasi (kassir tannarx va qarzlarni ko'rmaydi)
_ADMIN = [Depends(require_admin)]
app.include_router(suppliers.router,     prefix="/api/suppliers",     tags=["Suppliers"], dependencies=_ADMIN)
app.include_router(subscriptions.router, prefix="/api/subscriptions", tags=["Subscriptions"])
app.include_router(superadmin.router,    prefix="/api/superadmin",    tags=["Superadmin"])
app.include_router(employees.router,     prefix="/api/employees",     tags=["Employees"])
app.include_router(stores.router,        prefix="/api/stores",        tags=["Stores"])
app.include_router(ai_scan.router,       prefix="/api/ai",            tags=["AI Scan"], dependencies=_ADMIN)
app.include_router(shifts.router,        prefix="/api/shifts",        tags=["Shifts"])
app.include_router(stock_docs.router,    prefix="/api/stock",         tags=["Stock documents"], dependencies=_ADMIN)
app.include_router(audit_api.router,     prefix="/api/audit",         tags=["Audit"])


# ============================================
# FRONTEND PAGES
# ============================================

def _page(template: str):
    async def _handler(request: Request):
        return templates.TemplateResponse(template, {"request": request})
    return _handler

app.get("/",                        response_class=HTMLResponse)(_page("index.html"))
# ✅ Kirish va ro'yxatdan o'tish React'ga ko'chirildi
@app.get("/login")
async def login_redirect():
    return RedirectResponse("/app/login", status_code=302)

@app.get("/register")
async def register_redirect():
    return RedirectResponse("/app/register", status_code=302)
# ✅ Kassa React'ga ko'chirildi
@app.get("/pos")
async def pos_redirect():
    return RedirectResponse("/app/pos", status_code=302)
# ✅ Sotuv tarixi React'ga ko'chirildi
@app.get("/sales")
@app.get("/sales/history")
async def sales_redirect():
    return RedirectResponse("/app/sales", status_code=302)
# ✅ Ombor React'ga ko'chirildi — eski manzillar yangisiga yo'naltiriladi
@app.get("/products")
async def products_redirect():
    return RedirectResponse("/app/products", status_code=302)

@app.get("/products/add")
async def product_add_redirect():
    return RedirectResponse("/app/products/new", status_code=302)

@app.get("/products/supply-history")
async def supply_history_redirect():
    return RedirectResponse("/app/products/supply-history", status_code=302)

@app.get("/products/edit/{product_id}")
async def product_edit_redirect(product_id: int):
    return RedirectResponse(f"/app/products/{product_id}", status_code=302)
# ✅ Hisobot React'ga ko'chirildi
@app.get("/reports")
async def reports_redirect():
    return RedirectResponse("/app/reports", status_code=302)
# ✅ Sozlamalar React'ga ko'chirildi
@app.get("/settings")
async def settings_redirect():
    return RedirectResponse("/app/settings", status_code=302)
# ✅ Mijozlar sahifasi React'ga ko'chirildi — eski manzil yangisiga yo'naltiriladi
@app.get("/customers")
async def customers_redirect():
    return RedirectResponse("/app/customers", status_code=302)


# ── React ilovasi (frontend/ → webapp/static/app/) ─────────────
APP_INDEX = os.path.join(STATIC_DIR, "app", "index.html")

@app.get("/app", include_in_schema=False)
@app.get("/app/{path:path}", include_in_schema=False)
async def react_app(path: str = ""):
    if not os.path.exists(APP_INDEX):
        raise HTTPException(404, "Frontend build qilinmagan: cd frontend && npm run build")
    # index.html keshlanmaydi — yangi versiya darhol yetib boradi (fayllar nomida hash bor)
    return FileResponse(APP_INDEX, media_type="text/html", headers={"Cache-Control": "no-cache"})

# ✅ AI Scan React'ga ko'chirildi
@app.get("/ai-scan")
@app.get("/ai-scan/confirm")
async def ai_scan_redirect():
    return RedirectResponse("/app/products/ai", status_code=302)

# ✅ Superadmin React'ga ko'chirildi
@app.get("/superadmin")
@app.get("/superadmin/{sub:path}")
async def superadmin_redirect(sub: str = ""):
    return RedirectResponse("/app/superadmin" + (f"/{sub}" if sub in ("stores", "requests") else ""), status_code=302)


# ============================================
# HEALTH CHECK
# ============================================

@app.get("/health")
async def health_check():
    return {
        "status":      "healthy",
        "system":      "NovaPOS",
        "version":     "2.2.0",
        "environment": ENVIRONMENT,
        "server_time": now_tashkent().isoformat(),
        "timezone":    "Asia/Tashkent (UTC+5)",
        "database":    check_db_health(),
        "websocket": {
            "total_connections": ws_manager.total_connections,
            "rooms":             ws_manager.get_all_stats(),
        },
    }

@app.get("/api/health")
async def api_health():
    return {
        "status":      "ok",
        "message":     "NovaPOS ishlamoqda",
        "server_time": now_tashkent().isoformat(),
    }


# ============================================
# RUN (dev)
# ============================================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "app.main:app",
        host      = "0.0.0.0",
        port      = 8000,
        reload    = True,
        log_level = "info",
    )