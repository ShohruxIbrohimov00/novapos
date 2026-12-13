"""
NovaPOS — AI Scan Router (ai_scan.py)
=======================================
POST /api/ai/scan          — rasm → AI (Groq yoki Gemini) → mahsulotlar ro'yxati
POST /api/ai/scan-excel    — .xlsx → mahsulotlar ro'yxati
POST /api/ai/confirm       — tasdiqlangan mahsulotlarni bazaga qo'shish
GET  /api/ai/scan/history  — scan tarixi
"""

import os
import re
import base64
import json
import logging
import httpx

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime, timezone
from pydantic import BaseModel

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from app import models, crud, schemas, catalog
from app.database import get_db
from app.timezone_utils import now_tashkent
from app.dependencies import get_current_employee
from app.websocket_manager import ws_manager

logger = logging.getLogger(__name__)
router = APIRouter(tags=["AI Scan"])

# ─── Config ───────────────────────────────────────────────────
# GROQ_API_KEY bo'lsa — Groq, aks holda GEMINI_API_KEY bo'lsa — Gemini.
GROQ_URL     = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODEL   = os.getenv("GROQ_VISION_MODEL", "").strip() or "qwen/qwen3.8-27b"   # rasm o'qiy oladigan model bo'lishi shart
GROQ_MAX_B64 = 4 * 1024 * 1024        # Groq base64 rasm chegarasi
GEMINI_MODEL = "gemini-2.5-flash"


def _key(name: str) -> str:
    return os.getenv(name, "").strip()



MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_MIME    = {"image/jpeg", "image/png", "image/webp"}

def _build_prompt(categories: list[str]) -> str:
    """
    Kategoriyalar ro'yxati bilan dinamik prompt yaratadi.
    AI mavjud kategoriyalardan birini tanlaydi yoki yangi taklif qiladi.
    """
    cats_str = ", ".join(f'"{c}"' for c in categories) if categories else '"Boshqa"'

    return f"""Siz omborxona uchun mahsulot ma'lumotlarini tanib oluvchi AIsiz.
Quyidagi rasm/faylda mahsulotlar jadvali bor.

Har bir mahsulot qatori uchun JSON arrayni qaytaring:
[
  {{
    "name":          "Mahsulot nomi (to'liq, o'zbekcha yoki ruscha)",
    "barcode":       "shtrix-kod yoki null",
    "quantity":      0,
    "unit_type":     "dona yoki kg yoki litr yoki metr yoki blok",
    "price_in":      0,
    "price_out":     0,
    "category_name": "Kategoriya nomi",
    "confidence":    0.95
  }}
]

BIRLIK QOIDALARI (unit_type):
- Sanab sotiluvchi narsalar (non, shisha, quti, dona): "dona"
- Og'irlik bilan sotiluvchi (go'sht, sabzavot, don): "kg"
- Hajm bilan sotiluvchi (sut, yog', ichimlik): "litr"
- Uzunlik bilan sotiluvchi (mato, ip, sim): "metr"
- To'liq quti/paket sotiluvchi: "blok"
- Shubha bo'lsa — "dona"

KATEGORIYA QOIDALARI (category_name):
Mavjud kategoriyalar: {cats_str}
- Agar mahsulot yuqoridagi kategoriyalardan biriga mos kelsa — o'sha nomni yoz (aynan shu ko'rinishda)
- Agar hech biriga to'g'ri kelmasa — eng mos yangi nom yoz (o'zbekcha, qisqa)
- Masalan: "Oziq-ovqat", "Ichimliklar", "Kimyo", "Sut mahsulotlari" va hokazo

UMUMIY QOIDALAR:
- Faqat JSON array qaytaring, boshqa hech narsa yozmang
- Narxlar faqat son (vergulsiz): 12000 (to'g'ri), "12,000" (noto'g'ri)
- Miqdor ham faqat son: 15.5 (to'g'ri)
- Bo'sh yoki o'qib bo'lmaydigan qatorlarni o'tkazib yuboring
- confidence: 0.0 dan 1.0 gacha
- Ko'rinmasa yoki bo'sh bo'lsa — null yozing
"""


# ═══════════════════════════════════════════════════════════════
# SCHEMAS
# ═══════════════════════════════════════════════════════════════

class AIScannedProduct(BaseModel):
    name:          str
    barcode:       Optional[str]   = None
    quantity:      float           = 0
    unit_type:     str             = "dona"
    price_in:      Optional[float] = None
    price_out:     Optional[float] = None
    category_name: Optional[str]   = None   # ← AI tanlaydi
    confidence:    float           = 1.0


class AIConfirmItem(BaseModel):
    name:                str
    barcode:             Optional[str]   = None
    quantity:            float           = 0
    unit_type:           str             = "dona"
    price_in:            Optional[float] = None
    price_out:           Optional[float] = None
    category_name:       Optional[str]   = None   # ← AI tanlagan yoki foydalanuvchi o'zgartirgan
    existing_product_id: Optional[int]   = None


class AIConfirmRequest(BaseModel):
    products: List[AIConfirmItem]
    scan_id:  Optional[int] = None


class AIScanResponse(BaseModel):
    products:      List[AIScannedProduct]
    total_found:   int
    scan_id:       Optional[int] = None
    error_message: Optional[str] = None


# ═══════════════════════════════════════════════════════════════
# AI CHAQIRUVI
# ═══════════════════════════════════════════════════════════════
# Do'kon egasiga texnik tafsilot (kalit, model nomi) ko'rsatilmaydi — u faqat server logida.

async def _post_ai(name: str, url: str, payload: dict, headers: Optional[dict] = None) -> dict:
    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            resp = await client.post(url, json=payload, headers=headers)
    except httpx.TimeoutException:
        logger.error(f"[{name}] Timeout")
        raise HTTPException(504, "AI javob bermadi. Qayta urinib ko'ring.")
    except httpx.HTTPError as e:
        logger.error(f"[{name}] Ulanish xatosi: {type(e).__name__}")
        raise HTTPException(502, "AI xizmatiga ulanib bo'lmadi. Birozdan keyin qayta urinib ko'ring.")

    if resp.status_code == 429:
        wait = resp.headers.get("Retry-After", "60").split(".")[0]
        logger.error(f"[{name}] 429 — limit, Retry-After: {wait}")
        raise HTTPException(429, f"AI hozir band. {wait} soniyadan keyin qayta urinib ko'ring.")
    if resp.status_code != 200:
        logger.error(f"[{name}] {resp.status_code}: {resp.text[:400]}")
        if resp.status_code in (401, 403, 404):
            raise HTTPException(503, "AI xizmati sozlamasida xato. NovaPOS yordamiga yozing.")
        if resp.status_code in (400, 413):
            raise HTTPException(400, "AI bu rasmni o'qiy olmadi. Boshqa, aniqroq rasm bilan urinib ko'ring.")
        raise HTTPException(502, "AI xizmatida vaqtinchalik xato. Qayta urinib ko'ring.")
    try:
        return resp.json()
    except ValueError:
        logger.error(f"[{name}] JSON emas: {resp.text[:300]}")
        raise HTTPException(502, "AI javobi tushunarsiz keldi. Qayta urinib ko'ring.")


async def _ask_groq(prompt: str, image_b64: str, mime_type: str) -> str:
    if len(image_b64) > GROQ_MAX_B64:
        raise HTTPException(400, "Rasm juda katta (3 MB dan kichik bo'lsin)")
    data = await _post_ai("Groq", GROQ_URL, {
        "model": GROQ_MODEL,
        "temperature": 0.1,
        "max_completion_tokens": 6000,
        "reasoning_effort": "none",           # jadvalni ko'chirish uchun "o'ylash" shart emas — tezroq va limit tejaladi
        "messages": [{"role": "user", "content": [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{image_b64}"}},
        ]}],
    }, {"Authorization": f"Bearer {_key('GROQ_API_KEY')}"})
    choice = (data.get("choices") or [{}])[0]
    if choice.get("finish_reason") == "length":
        logger.warning("[Groq] javob uzunlik chegarasida kesildi")
    return (choice.get("message") or {}).get("content") or ""


async def _ask_gemini(prompt: str, image_b64: str, mime_type: str) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    data = await _post_ai("Gemini", url, {
        "contents": [{"parts": [{"text": prompt}, {"inline_data": {"mime_type": mime_type, "data": image_b64}}]}],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 8192},
    }, {"x-goog-api-key": _key("GEMINI_API_KEY")})
    cands = data.get("candidates") or []
    if not cands:
        logger.error(f"[Gemini] candidates bo'sh: {data.get('promptFeedback')}")
        raise HTTPException(502, "AI rasmni tahlil qilmadi. Aniqroq rasm bilan urinib ko'ring.")
    if cands[0].get("finishReason") == "MAX_TOKENS":
        logger.warning("[Gemini] javob uzunlik chegarasida kesildi")
    return "".join(p.get("text", "") for p in (cands[0].get("content") or {}).get("parts", []))


def _parse_items(text: str) -> List[dict]:
    """AI matnidan tovarlar. Atrofidagi izoh/``` e'tiborsiz; javob o'rtada kesilgan bo'lsa — to'liq yozilgan
    qatorlar baribir olinadi."""
    start = text.find("[")
    if start < 0:
        start = text.find("{")
    if start < 0:
        return []
    dec, items, i = json.JSONDecoder(), [], start
    while (i := text.find("{", i)) >= 0:
        try:
            obj, i = dec.raw_decode(text, i)
        except json.JSONDecodeError:
            i += 1
            continue
        if isinstance(obj, dict):
            inner = next((v for v in obj.values() if isinstance(v, list) and v and isinstance(v[0], dict)), None)
            items.extend(inner if inner and "name" not in obj else [obj])
    return [x for x in items if isinstance(x, dict) and x.get("name")]


async def _call_ai(image_b64: str, mime_type: str, categories: list = None) -> List[dict]:
    prompt = _build_prompt(categories or [])
    if _key("GROQ_API_KEY"):
        text = await _ask_groq(prompt, image_b64, mime_type)
    elif _key("GEMINI_API_KEY"):
        text = await _ask_gemini(prompt, image_b64, mime_type)
    else:
        raise HTTPException(503, "Rasmdan o'qish hali yoqilmagan. Excel orqali qo'shishingiz mumkin.")
    items = _parse_items(text)
    logger.info(f"[AI] {len(items)} mahsulot topildi")
    if not items and text.strip() not in ("", "[]"):
        logger.warning(f"[AI] ro'yxat topilmadi: {text[:200]}")
    return items


def _safe_barcode(v) -> tuple[Optional[str], bool]:
    """(kod, shubhali). AI raqamni tashlab ketishi yoki adashtirishi mumkin: uzun kodning nazorat raqami
    to'g'ri kelmasa — kod olinmaydi (xato kod omborga tushsa, kassada tovar topilmaydi)."""
    code = re.sub(r"\s", "", str(v or ""))
    if not code or code.lower() in ("null", "none", "-", "—"):
        return None, False
    if code.isdigit() and len(code) >= 8:
        store_code = len(code) == 13 and code[0] == "2" and catalog._check_digit_ok(code)   # do'kon ichki / tarozi kodi
        if not (catalog.is_global_barcode(code) or store_code):
            return None, True
    return code[:50], False


def _num(v) -> float:
    """"12 000", "12,000", "1 234,50", 12000 → son; o'qilmasa 0"""
    if isinstance(v, (int, float)):
        return float(v)
    s = "".join(c for c in str(v or "") if c.isdigit() or c in ".,")
    if not s:
        return 0.0
    sep = max(s.rfind("."), s.rfind(","))
    if sep >= 0 and (len(s) - sep - 1 in (1, 2) or s[:sep] == "0"):      # 12,5 · 1234.50 · 0.125 kg; qolgani — minglik ajratgich
        s = s[:sep].replace(".", "").replace(",", "") + "." + s[sep + 1:]
    else:
        s = s.replace(".", "").replace(",", "")
    try:
        return float(s)
    except ValueError:
        return 0.0


# ═══════════════════════════════════════════════════════════════
# OYLIK LIMIT — rasmdan AI orqali kiritish. Excel — cheksiz.
# ═══════════════════════════════════════════════════════════════

AI_PHOTO_MONTHLY_LIMIT = int(os.getenv("AI_PHOTO_MONTHLY_LIMIT", "10"))
EXCEL_MARK = "excel"


def _month_bounds():
    now = now_tashkent()
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    nxt = (start.replace(year=start.year + 1, month=1) if start.month == 12 else start.replace(month=start.month + 1))
    return start, nxt


def _photo_quota(db: Session, store_id: int) -> dict:
    start, nxt = _month_bounds()
    used = db.query(models.AIProductScan).filter(
        models.AIProductScan.store_id == store_id,
        models.AIProductScan.created_at >= start, models.AIProductScan.created_at < nxt,
        (models.AIProductScan.image_url.is_(None)) | (models.AIProductScan.image_url != EXCEL_MARK),
    ).count()
    return {"limit": AI_PHOTO_MONTHLY_LIMIT, "used": used, "left": max(0, AI_PHOTO_MONTHLY_LIMIT - used),
            "resets_on": nxt.date().isoformat()}


@router.get("/quota")
def photo_quota(db: Session = Depends(get_db), employee: models.Employee = Depends(get_current_employee)):
    """Shu oy rasmdan AI orqali kiritish: limit, ishlatilgan, qolgan, yangilanish sanasi"""
    return _photo_quota(db, employee.store_id)


# ═══════════════════════════════════════════════════════════════
# RASM YUKLASH → AI
# ═══════════════════════════════════════════════════════════════

@router.post("/scan", response_model=AIScanResponse)
async def scan_image(
    file:     UploadFile      = File(...),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Rasm yuklash → AI tahlili → mahsulotlar ro'yxati"""
    if file.content_type not in ALLOWED_MIME:
        raise HTTPException(400, "Faqat JPG, PNG, WebP rasmlari qabul qilinadi")

    q = _photo_quota(db, employee.store_id)
    if q["left"] <= 0:
        raise HTTPException(429, f"Bu oy rasmdan AI orqali kiritish limiti tugadi ({q['limit']} ta). "
                                 f"{q['resets_on'][8:10]}.{q['resets_on'][5:7]} dan yangilanadi. Excel orqali cheksiz qo'shish mumkin.")

    content = await file.read()
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(400, "Fayl hajmi 10 MB dan oshmasin")

    # Mavjud kategoriyalarni DB dan olib AI'ga beramiz
    try:
        cats = crud.get_store_categories(db, employee.store_id)
        cat_names = [c.name for c in cats]
    except Exception:
        cat_names = []

    image_b64    = base64.b64encode(content).decode()
    raw_products = await _call_ai(image_b64, file.content_type, cat_names)

    # AIProductScan log
    scan_record = None
    try:
        scan_record = models.AIProductScan(
            store_id       = employee.store_id,
            employee_id    = employee.id,
            products_found = len(raw_products),
            status         = "pending",
            created_at     = now_tashkent(),
        )
        db.add(scan_record)
        db.commit()
        db.refresh(scan_record)
    except Exception as e:
        logger.warning(f"AIProductScan log xato (kritik emas): {e}")

    products = []
    for p in raw_products:
        if not p.get("name"):
            continue
        try:
            code, doubtful = _safe_barcode(p.get("barcode"))
            unit = (p.get("unit_type") or "dona").lower().strip()
            if unit not in {"dona","kg","litr","metr","blok"}:
                unit = "dona"
            products.append(AIScannedProduct(
                name          = str(p.get("name", "")).strip(),
                barcode       = code,
                quantity      = _num(p.get("quantity")),
                unit_type     = unit,
                price_in      = _num(p.get("price_in")) or None,
                price_out     = _num(p.get("price_out")) or None,
                category_name = str(p["category_name"]).strip() if p.get("category_name") else None,
                confidence    = min(float(p.get("confidence") or 1.0), 0.7 if doubtful else 1.0),
            ))
        except (ValueError, TypeError) as e:
            logger.warning(f"Mahsulot parse xato ({p.get('name')}): {e} — o'tkazildi")

    return AIScanResponse(
        products    = products,
        total_found = len(products),
        scan_id     = scan_record.id if scan_record else None,
    )

@router.get("/scan/{scan_id:int}")
async def get_scan_detail(
    scan_id: int,
    db: Session = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee)
):
    # Bu endpoint scan_id orqali skanerlangan mahsulotlarni 
    # bazadan (yoki keshdan) qaytarishi kerak. 
    # Hozircha sizda skanerlangan mahsulotlar DBda alohida saqlanmayapti, 
    # faqat umumiy log saqlanyapti.
    scan = db.query(models.AIProductScan).filter(
        models.AIProductScan.id == scan_id,
        models.AIProductScan.store_id == employee.store_id
    ).first()
    
    if not scan:
        raise HTTPException(status_code=404, detail="Scan natijasi topilmadi")
    
    return scan
    
    
# ═══════════════════════════════════════════════════════════════
# EXCEL YUKLASH
# ═══════════════════════════════════════════════════════════════

@router.post("/scan-excel", response_model=AIScanResponse)
async def scan_excel(
    file:     UploadFile      = File(...),
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    """Excel (.xlsx va .xls) ni parse qilib mahsulotlar ro'yxatini qaytaradi"""
    fname = (file.filename or "").lower()
    if not fname.endswith((".xlsx", ".xls")):
        raise HTTPException(400, "Faqat .xlsx yoki .xls fayl qabul qilinadi")

    content = await file.read()
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(400, "Fayl hajmi 10 MB dan oshmasin")

    try:
        from io import BytesIO

        VALID_UNITS = {"dona", "kg", "litr", "metr", "blok"}
        products    = []

        def safe_float(v, default=0.0):
            try:
                if v is None or str(v).strip() in ("", "—", "-", "None", "nan"):
                    return default
                return float(str(v).replace(",","").replace(" ","").replace("\xa0",""))
            except (ValueError, TypeError):
                return default

        def _parse_ws(ws_rows):
            """
            Ikki format qo'llab-quvvatlanadi:
            YANGI 6 ustun: A=№, B=Nom, C=Barcode, D=Miqdor, E=Kelish, F=Sotuv
            ESKI 8 ustun:  A=№, B=Nom, C=Barcode, D=Miqdor, E=Birlik, F=Kelish, G=Sotuv, H=Kategoriya
            """
            result = []
            for row in ws_rows:
                try:
                    name = str(row[1]).strip() if len(row) > 1 and row[1] not in (None, "") else ""
                except: name = ""
                if not name or name.lower().strip(" ★*") in ("none", "nan", "mahsulot nomi", "nomi", "nomlanishi", "tovar", "tovar nomi", "mahsulot", "name"):
                    continue

                try:
                    barcode = str(row[2]).strip() if len(row) > 2 and row[2] not in (None, "") else None
                    if barcode and barcode.lower() in ("none","nan","—","-","barcode","plu/barcode"): barcode = None
                except: barcode = None

                # Format aniqlaymiz: E ustunida birlik bor bo'lsa — eski 8 ustun format
                try:
                    e_val = str(row[4]).strip().lower() if len(row) > 4 and row[4] not in (None, "") else ""
                except: e_val = ""

                if e_val in VALID_UNITS:
                    # Eski format: E=Birlik, F=Kelish, G=Sotuv
                    unit      = e_val
                    price_in  = safe_float(row[5] if len(row) > 5 else None) or None
                    price_out = safe_float(row[6] if len(row) > 6 else None) or None
                else:
                    # Yangi format: E=Kelish, F=Sotuv (birlikni AI aniqlaydi)
                    unit      = "dona"   # AI o'zi tanlaydi
                    price_in  = safe_float(row[4] if len(row) > 4 else None) or None
                    price_out = safe_float(row[5] if len(row) > 5 else None) or None

                result.append(AIScannedProduct(
                    name      = name,
                    barcode   = barcode,
                    quantity  = safe_float(row[3] if len(row) > 3 else None),
                    unit_type = unit,
                    price_in  = price_in,
                    price_out = price_out,
                    confidence= 1.0,
                ))
            return result

        if fname.endswith(".xlsx"):
            # openpyxl — .xlsx uchun
            import openpyxl
            wb = openpyxl.load_workbook(BytesIO(content), data_only=True)
            ws = wb.active
            # ✅ 1-qatordan: namunada ma'lumot 2-qatordan boshlanadi (avval 5-qatordan o'qilib,
            # birinchi 3 ta tovar yo'qolardi). Sarlavha qatori nomidan tanilib o'tkaziladi.
            rows = list(ws.iter_rows(min_row=1, values_only=True))
            products = _parse_ws(rows)

        else:
            # .xls uchun — xlrd ishlatamiz
            try:
                import xlrd
                wb_xls = xlrd.open_workbook(file_contents=content)
                ws_xls = wb_xls.sheet_by_index(0)
                rows = []
                for i in range(0, ws_xls.nrows):
                    rows.append([ws_xls.cell_value(i, j) for j in range(ws_xls.ncols)])
                products = _parse_ws(rows)
            except ImportError:
                # xlrd yo'q bo'lsa — .xls ni rasm sifatida Gemini ga yuborib bo'lmaydi
                # Foydalanuvchiga .xlsx ga o'tkazishni so'raymiz
                raise HTTPException(
                    400,
                    "Eski .xls format uchun 'xlrd' kutubxonasi kerak. "
                    "Iltimos faylni .xlsx formatiga o'tkazing yoki: pip install xlrd"
                )

    except Exception as e:
        logger.error(f"Excel parse xato: {e}")
        raise HTTPException(400, f"Excel faylni o'qib bo'lmadi: {str(e)}")

    # Scan log
    scan_record = None
    try:
        scan_record = models.AIProductScan(
            store_id       = employee.store_id,
            employee_id    = employee.id,
            image_url      = EXCEL_MARK,          # rasm limitiga kirmaydi
            products_found = len(products),
            status         = "pending",
            created_at     = now_tashkent(),
        )
        db.add(scan_record)
        db.commit()
        db.refresh(scan_record)
    except Exception as e:
        logger.warning(f"AIProductScan log xato: {e}")

    return AIScanResponse(
        products    = products,
        total_found = len(products),
        scan_id     = scan_record.id if scan_record else None,
    )


# ═══════════════════════════════════════════════════════════════
# TASDIQLASH — AQLLI QO'SHISH
# ═══════════════════════════════════════════════════════════════

@router.post("/confirm")
async def confirm_scan(
    data:     AIConfirmRequest,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    added_new   = 0
    added_stock = 0
    errors      = 0
    error_list  = []
    # ✅ Narxni faqat admin o'zgartiradi (Ombor sahifasidagi qoida bilan bir xil)
    role     = employee.role.value if hasattr(employee.role, "value") else str(employee.role)
    is_admin = role in ("admin", "super_admin")

    # Kategoriya cache — nom → id
    cat_cache: dict[str, int] = {}

    def _get_or_create_category(cat_name: Optional[str]) -> Optional[int]:
        """Kategoriya nomidan ID oladi, yo'q bo'lsa yaratadi"""
        if not cat_name or not cat_name.strip():
            return None
        name = cat_name.strip()
        if name in cat_cache:
            return cat_cache[name]
        # DB dan qidirish
        cat = db.query(models.Category).filter(
            models.Category.store_id  == employee.store_id,
            models.Category.name      == name,
            models.Category.is_active == True,
        ).first()
        if not cat:
            # Yangi kategoriya yaratish
            try:
                cat = models.Category(
                    store_id  = employee.store_id,
                    name      = name,
                    is_active = True,
                )
                db.add(cat)
                db.flush()
            except Exception as e:
                logger.warning(f"Kategoriya yaratishda xato ({name}): {e}")
                return None
        cat_cache[name] = cat.id
        return cat.id

    for item in data.products:
        if not item.name.strip():
            continue

        try:
            # ── PYDANTIC BUG FIX: mutable flag ──────────────
            # item.existing_product_id ni o'zgartirib bo'lmaydi (immutable)
            # Shuning uchun alohida flag ishlatamiz
            use_existing_id = item.existing_product_id
            handled = False  # bu item qayta ishlandi yoki yo'q

            # ── YO'L 1: MAVJUD MAHSULOTGA QO'SHISH ──────────
            if use_existing_id:
                existing = db.query(models.Product).filter(
                    models.Product.id         == use_existing_id,
                    models.Product.store_id   == employee.store_id,
                    models.Product.is_deleted == False,
                ).first()

                if existing:
                    # Miqdor qo'shish — supply_price 0 bo'lmasligi kerak
                    supply_price = item.price_in or existing.price_in or 0
                    if supply_price <= 0:
                        supply_price = existing.price_in or 1  # kamida 1

                    if item.quantity and item.quantity > 0:
                        batch_data = schemas.SupplyBatchCreate(
                            product_id        = existing.id,
                            quantity_received = item.quantity,
                            supply_price      = supply_price,
                            price_out         = (item.price_out or existing.price_out or 0) if is_admin else None,
                            is_paid           = True,
                            supplier_id       = None,
                        )
                        crud.create_supply_batch(db, batch_data, employee.store_id, employee.id)

                    # Narxlar o'zgargan bo'lsa — yangilash
                    changed = False
                    if not is_admin:
                        pass   # kassir: narxlarga tegilmaydi
                    elif item.price_out and item.price_out > 0 and item.price_out != existing.price_out:
                        existing.price_out = item.price_out
                        changed = True
                    if is_admin and item.price_in and item.price_in > 0 and item.price_in != existing.price_in:
                        existing.price_in = item.price_in
                        changed = True
                    if changed:
                        existing.updated_at = now_tashkent()
                        db.commit()

                    db.refresh(existing)
                    added_stock += 1
                    handled = True

                    await ws_manager.broadcast(
                        store_id = employee.store_id,
                        event    = "stock_updated",
                        data     = {"items": [{
                            "product_id": existing.id,
                            "name":       existing.name,
                            "new_qty":    existing.quantity,
                            "barcode":    existing.barcode,
                            "short_code": existing.short_code,
                        }]},
                    )
                else:
                    # ID topilmadi — yangi yaratishga o'tamiz
                    logger.warning(f"existing_product_id={use_existing_id} topilmadi → yangi yaratiladi: {item.name}")

            if handled:
                continue

            # ── YO'L 2: BARCODE ORQALI TEKSHIRISH ───────────
            if item.barcode:
                barcode_exist = db.query(models.Product).filter(
                    models.Product.store_id   == employee.store_id,
                    models.Product.barcode    == item.barcode,
                    models.Product.is_deleted == False,
                ).first()

                if barcode_exist:
                    supply_price = item.price_in or barcode_exist.price_in or 1
                    if item.quantity and item.quantity > 0:
                        batch_data = schemas.SupplyBatchCreate(
                            product_id        = barcode_exist.id,
                            quantity_received = item.quantity,
                            supply_price      = supply_price,
                            price_out         = (item.price_out or barcode_exist.price_out or 0) if is_admin else None,
                            is_paid           = True,
                            supplier_id       = None,
                        )
                        crud.create_supply_batch(db, batch_data, employee.store_id, employee.id)
                    added_stock += 1
                    continue

            # ── YO'L 3: YANGI MAHSULOT YARATISH ─────────────
            # ✅ Sotuv narxisiz tovar yaratilmaydi (kassada 0 so'mga sotilib ketardi)
            if not item.price_out or item.price_out <= 0:
                errors += 1
                error_list.append(f"{item.name.strip()}: sotuv narxi yo'q")
                continue
            # Kategoriya ID olish yoki yaratish
            category_id = _get_or_create_category(item.category_name)

            product_data = schemas.ProductCreate(
                name        = item.name.strip(),
                barcode     = item.barcode   or None,
                short_code  = None,
                unit_type   = item.unit_type or "dona",
                quantity    = item.quantity  or 0,
                price_in    = item.price_in  or 0,
                price_out   = item.price_out or 0,
                category_id = category_id,
                description = None,
            )
            new_product = crud.create_product(db, product_data, employee.store_id, created_by=employee.id)
            catalog.contribute_safe(db, new_product)
            added_new  += 1

            await ws_manager.broadcast(
                store_id = employee.store_id,
                event    = "product_added",
                data     = {
                    "product_id":   new_product.id,
                    "name":         new_product.name,
                    "quantity":     new_product.quantity,
                    "price_out":    new_product.price_out,
                    "barcode":      new_product.barcode,
                    "category_id":  new_product.category_id,
                    "added_by":     employee.full_name,
                    "source":       "ai_scan",
                },
            )

        except Exception as e:
            errors += 1
            error_list.append(f"{item.name}: {str(e)}")
            logger.error(f"AI confirm xato [{item.name}]: {e}", exc_info=True)

    # Kategoriya commit (agar yangi yaratilgan bo'lsa)
    try:
        db.commit()
    except Exception:
        pass

    # Scan record yangilash
    if data.scan_id:
        try:
            scan = db.query(models.AIProductScan).filter(
                models.AIProductScan.id == data.scan_id
            ).first()
            if scan:
                scan.products_added = added_new + added_stock
                scan.status         = "success" if not errors else "partial"
                scan.error_message  = "; ".join(error_list[:3]) if error_list else None
                db.commit()
        except Exception as e:
            logger.warning(f"Scan record yangilashda xato: {e}")

    return {
        "status":      "success" if not errors else "partial",
        "added_new":   added_new,
        "added_stock": added_stock,
        "added_count": added_new + added_stock,
        "error_count": errors,
        "errors":      error_list[:5] if error_list else [],
    }


# ═══════════════════════════════════════════════════════════════
# SCAN TARIXI
# ═══════════════════════════════════════════════════════════════

@router.get("/scan/history")
def get_scan_history(
    limit:    int             = 20,
    db:       Session         = Depends(get_db),
    employee: models.Employee = Depends(get_current_employee),
):
    try:
        scans = db.query(models.AIProductScan).filter(
            models.AIProductScan.store_id == employee.store_id
        ).order_by(
            models.AIProductScan.created_at.desc()
        ).limit(limit).all()

        return [{
            "id":             s.id,
            "products_found": s.products_found,
            "products_added": s.products_added,
            "status":         s.status,
            "error_message":  s.error_message,
            "created_at":     s.created_at.isoformat() if s.created_at else None,
        } for s in scans]
    except Exception as e:
        logger.warning(f"Scan history xato: {e}")
        return []