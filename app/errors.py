"""
NovaPOS — Xato javoblari (bitta format)
========================================
Har qanday xato:  {"detail": "<o'zbekcha xabar>", "code": "<kod>", ...qo'shimcha}
  • detail — foydalanuvchiga ko'rsatiladi (frontend shuni o'qiydi)
  • code   — dastur uchun: not_found, validation, forbidden, server_error ...
  • 422    — "errors": [{"field": "summa", "message": "kamida 0 bo'lsin"}]
  • 500    — "request_id": loglardan aynan shu xatoni topish uchun (javob sarlavhasida ham: X-Request-ID)
"""

from __future__ import annotations

import logging
import uuid

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("app.errors")

CODES = {
    400: "bad_request", 401: "unauthorized", 402: "subscription_expired", 403: "forbidden",
    404: "not_found", 405: "method_not_allowed", 409: "conflict", 413: "too_large",
    422: "validation", 429: "too_many_requests", 500: "server_error", 503: "unavailable",
}
DEFAULT_MESSAGES = {
    404: "Topilmadi", 405: "Bu amal bu manzilda ruxsat etilmagan", 401: "Kirish talab qilinadi",
    403: "Ruxsat yo'q", 413: "So'rov juda katta", 429: "Juda ko'p so'rov. Biroz kuting.",
}
# Starlette'ning inglizcha standart matnlari
_ENGLISH = {"Not Found", "Method Not Allowed", "Unauthorized", "Forbidden", "Not authenticated", "Request Entity Too Large"}

# Validatsiya xabarlarida maydon nomlari — o'zbekcha
FIELD_LABELS = {
    "amount": "Summa", "quantity": "Miqdor", "price": "Narx", "price_in": "Kelish narxi", "price_out": "Sotuv narxi",
    "paid_amount": "To'langan summa", "card_amount": "Karta summasi", "counted_cash": "Sanalgan naqd",
    "opening_cash": "Boshlang'ich naqd", "discount_percent": "Chegirma foizi", "discount_amount": "Chegirma summasi",
    "password": "Parol", "new_password": "Yangi parol", "old_password": "Eski parol", "username": "Login",
    "pin_code": "PIN", "new_pin": "Yangi PIN", "full_name": "Ism", "name": "Nomi", "phone": "Telefon",
    "items": "Tovarlar", "product_id": "Tovar", "customer_id": "Mijoz", "supplier_id": "Ta'minotchi",
    "payment_method": "To'lov turi", "category": "Turi", "page_number": "Daftar beti", "counted_qty": "Sanalgan miqdor",
    "quantity_received": "Kelgan miqdor", "supply_price": "Kelish narxi", "max_cashier_discount": "Chegirma chegarasi",
    "store_name": "Do'kon nomi", "kind": "Turi", "reason": "Sabab", "notes": "Izoh", "new_quantity": "Yangi qoldiq",
}


def _field(loc) -> str:
    parts = [str(p) for p in loc if p not in ("body", "query", "path")]
    if not parts:
        return "So'rov"
    name = parts[-1]
    if name.isdigit() and len(parts) > 1:          # items.0.quantity → "Miqdor (2-qator)"
        name = parts[-2]
    label = FIELD_LABELS.get(name, name)
    idx = next((int(p) for p in parts if p.isdigit()), None)
    return f"{label} ({idx + 1}-qator)" if idx is not None and label != FIELD_LABELS.get("items") else label


def _message(err: dict) -> str:
    t, ctx = err.get("type", ""), err.get("ctx") or {}
    if t == "missing":
        return "majburiy"
    if t in ("greater_than_equal",):
        return f"kamida {ctx.get('ge')} bo'lsin"
    if t == "greater_than":
        return f"{ctx.get('gt')} dan katta bo'lsin"
    if t == "less_than_equal":
        return f"ko'pi bilan {ctx.get('le')} bo'lsin"
    if t == "less_than":
        return f"{ctx.get('lt')} dan kichik bo'lsin"
    if t == "string_too_short":
        return f"kamida {ctx.get('min_length')} belgi bo'lsin"
    if t == "string_too_long":
        return f"ko'pi bilan {ctx.get('max_length')} belgi bo'lsin"
    if t in ("too_short",):
        return f"kamida {ctx.get('min_length')} ta bo'lsin"
    if t in ("too_long",):
        return f"ko'pi bilan {ctx.get('max_length')} ta bo'lsin"
    if t in ("int_parsing", "int_type", "float_parsing", "float_type", "int_from_float", "decimal_parsing"):
        return "son bo'lishi kerak"
    if t in ("bool_parsing", "bool_type"):
        return "ha/yo'q qiymati bo'lishi kerak"
    if t in ("string_type",):
        return "matn bo'lishi kerak"
    if t == "string_pattern_mismatch":
        return "noto'g'ri qiymat"
    if t == "enum":
        return f"quyidagilardan biri bo'lsin: {ctx.get('expected', '')}".replace("'", "")
    if t in ("json_invalid", "model_attributes_type", "dict_type", "model_type"):
        return "ma'lumot noto'g'ri formatda"
    if t == "list_type":
        return "ro'yxat bo'lishi kerak"
    if t in ("datetime_parsing", "datetime_type", "date_parsing", "date_type", "date_from_datetime_parsing"):
        return "sana noto'g'ri (YYYY-MM-DD)"
    if t == "value_error":
        # O'zimizning validatorlar o'zbekcha yozadi ("Savat bo'sh bo'lishi mumkin emas")
        return str(err.get("msg", "")).removeprefix("Value error, ")
    return str(err.get("msg", "noto'g'ri qiymat"))


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def request_id(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:10]
        request.state.request_id = rid
        response = await call_next(request)
        response.headers["X-Request-ID"] = rid
        return response

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        errors = [{"field": _field(e.get("loc", ())), "message": _message(e)} for e in exc.errors()]
        text = "; ".join(f"{e['field']}: {e['message']}" for e in errors) or "Ma'lumot noto'g'ri"
        return JSONResponse(status_code=422, content={"detail": text, "code": "validation", "errors": errors})

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        status, d = exc.status_code, exc.detail
        extra: dict = {}
        if isinstance(d, dict):                       # masalan 402: {"code": ..., "message": ..., "expires_at": ...}
            extra = {k: v for k, v in d.items() if k not in ("message", "detail")}
            msg = d.get("message") or d.get("detail") or DEFAULT_MESSAGES.get(status, "Xatolik")
        else:
            msg = d if isinstance(d, str) and d and d not in _ENGLISH else DEFAULT_MESSAGES.get(status, str(d or "Xatolik"))
        content = {"detail": msg, "code": extra.pop("code", None) or CODES.get(status, "error"), **extra}
        return JSONResponse(status_code=status, content=content, headers=getattr(exc, "headers", None))

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        rid = getattr(request.state, "request_id", None) or uuid.uuid4().hex[:10]
        logger.error(f"[{rid}] {request.method} {request.url.path}: {exc!r}", exc_info=True)
        return JSONResponse(status_code=500, headers={"X-Request-ID": rid}, content={
            "detail": f"Server xatosi yuz berdi. Qayta urinib ko'ring (kod: {rid})",
            "code": "server_error", "request_id": rid,
        })
