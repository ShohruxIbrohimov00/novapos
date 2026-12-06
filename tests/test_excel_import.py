"""Excel orqali tovar qo'shish: AI kaliti bo'lmasa ham ishlaydi (Excel — oddiy o'qish, AI chaqirilmaydi)."""
import io
import os
import openpyxl

TEMPLATE = os.path.join(os.path.dirname(__file__), "..", "webapp", "static", "shablon", "novapos_mahsulot.xlsx")


def _xlsx(rows):
    wb = openpyxl.Workbook(); ws = wb.active
    ws.append(["№", "Mahsulot nomi", "Barcode", "Miqdor", "Kelish", "Sotuv"])
    for r in rows:
        ws.append(r)
    b = io.BytesIO(); wb.save(b); return b.getvalue()


def _upload(store, content, name="t.xlsx"):
    return store.c.post("/api/ai/scan-excel", files={"file": (name, content)}, headers=store.h)


def test_template_file_parses(store, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    r = _upload(store, open(TEMPLATE, "rb").read(), "novapos_mahsulot.xlsx")
    assert r.status_code == 200, r.text


def test_excel_import_end_to_end_without_ai_key(store, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    content = _xlsx([[1, "Excel Choy 100g", "4780000000017", 10, "12 000", 15000],
                     [2, "Excel Shakar", None, 5, 9000, 12000]])
    r = _upload(store, content)
    assert r.status_code == 200, r.text
    items = r.json()["products"]
    assert [p["name"] for p in items] == ["Excel Choy 100g", "Excel Shakar"]
    assert items[0]["price_in"] == 12000 and items[0]["price_out"] == 15000 and items[0]["quantity"] == 10
    done = store.ok(store.post("/api/ai/confirm", dict(scan_id=r.json().get("scan_id"), products=[
        dict(name=p["name"], barcode=p.get("barcode"), quantity=p["quantity"], unit_type=p.get("unit_type") or "dona",
             price_in=p["price_in"], price_out=p["price_out"], category_name=None, existing_product_id=None) for p in items])))
    assert done["added_new"] == 2
    found = store.ok(store.get("/api/products/scan/4780000000017"))
    assert found["name"] == "Excel Choy 100g" and found["quantity"] == 10


def test_excel_rejects_other_files(store):
    assert _upload(store, b"hello", "a.csv").status_code == 400


def test_photo_monthly_limit(store, monkeypatch):
    """Rasmdan AI: oyiga 10 ta (muvaffaqiyatli). Xato bo'lsa — limitdan ketmaydi. Excel — limitga kirmaydi."""
    from app.api import ai_scan

    async def fake(*a, **k):
        return [{"name": "Rasm tovar", "price_out": 1000}]

    async def boom(*a, **k):
        raise ai_scan.HTTPException(502, "AI xato")

    png = ("a.png", b"\x89PNG fake", "image/png")
    up = lambda: store.c.post("/api/ai/scan", files={"file": png}, headers=store.h)  # noqa: E731
    assert store.ok(store.get("/api/ai/quota"))["left"] == 10
    monkeypatch.setattr(ai_scan, "_call_gemini", boom)
    assert up().status_code == 502
    _upload(store, _xlsx([[1, "X", None, 1, 1, 2]]))                       # Excel
    q = store.ok(store.get("/api/ai/quota"))
    assert q["used"] == 0 and q["limit"] == 10
    monkeypatch.setattr(ai_scan, "_call_gemini", fake)
    for _ in range(10):
        assert up().status_code == 200
    r = up()
    assert r.status_code == 429 and "limit" in r.json()["detail"]
    assert store.ok(store.get("/api/ai/quota"))["left"] == 0
