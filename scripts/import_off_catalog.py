"""
NovaPOS umumiy bazasiga Open Food Facts'dan O'zbekistonda sotiladigan tovarlarni qo'shish.

Manba: Open Food Facts (https://openfoodfacts.org), countries = en:uzbekistan.
Ma'lumotlar ODbL litsenziyasida (https://opendatacommons.org/licenses/odbl/1-0/) — © Open Food Facts mualliflari.

Ishlatish:
  python scripts/import_off_catalog.py prepare off_raw.json data/catalog_seed_off.json   # tozalash
  python scripts/import_off_catalog.py load data/catalog_seed_off.json                   # bazaga yozish

Qoidalar:
  • Faqat haqiqiy xalqaro kodlar (catalog.is_global_barcode).
  • Bazada allaqachon bor kod — tegilmaydi (do'konlar yozgani ustun).
  • Hammasi status="pending", locked=False: superadmin tekshirib tasdiqlaydi, do'konlar nomni tuzata oladi.
"""
import html
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

JUNK = re.compile(r"уценка|test|тест|^\W*$|^\d+$", re.I)
GENERIC = {"water", "fruit", "milk", "juice", "chocolate", "bread", "product", "food", "snack",
           "вода", "сок", "молоко", "хлеб", "товар", "suv", "non", "sut"}


def _clean(s):
    s = html.unescape(s or "")
    s = re.sub(r"\s+", " ", s).strip(" .,-")
    return s


def _name(x):
    base = ""
    for k in ("product_name_uz", "product_name_ru", "product_name", "product_name_en", "generic_name"):
        v = _clean(x.get(k))
        if len(v) >= 3:
            base = v
            break
    if not base or JUNK.search(base):
        return None
    brands = [_clean(re.sub(r"^[a-z]{2}:", "", b).replace("-", " ") if re.sub(r"^[a-z]{2}:", "", b).islower() else re.sub(r"^[a-z]{2}:", "", b)) for b in (x.get("brands") or [])
              if isinstance(x.get("brands"), list)] if isinstance(x.get("brands"), list) else \
             [_clean(b) for b in str(x.get("brands") or "").split(",")]
    brand = next((b for b in brands if len(b) >= 2), "")
    if base.lower() in GENERIC and not brand:
        return None
    name = base
    if brand and brand.lower() not in name.lower():
        name = f"{brand} {name}"
    q = _clean(str(x.get("quantity") or ""))
    if q and re.search(r"\d", q) and re.search(r"[a-zа-я]", q, re.I) and q.lower() not in name.lower():
        name = f"{name} {q}"
    name = name[0].upper() + name[1:]
    return name[:255]


def prepare(src, dst):
    from app.catalog import is_global_barcode
    rows, seen = [], set()
    for x in json.load(open(src, encoding="utf-8")):
        code = str(x.get("code") or "").strip()
        if code in seen or not is_global_barcode(code):
            continue
        n = _name(x)
        if not n:
            continue
        seen.add(code)
        rows.append({"barcode": code, "name": n, "unit_type": "dona", "category_name": None})
    rows.sort(key=lambda r: r["barcode"])
    out = {"source": "Open Food Facts (countries: en:uzbekistan)", "license": "ODbL 1.0",
           "attribution": "© Open Food Facts contributors, https://openfoodfacts.org", "items": rows}
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    json.dump(out, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"tayyor: {len(rows)} ta -> {dst}")


def load(src):
    from app import models
    from app.catalog import is_global_barcode
    from app.database import SessionLocal
    data = json.load(open(src, encoding="utf-8"))
    db = SessionLocal()
    try:
        have = {b for (b,) in db.query(models.CatalogProduct.barcode).all()}
        added = 0
        for r in data["items"]:
            if r["barcode"] in have or not is_global_barcode(r["barcode"]):
                continue
            db.add(models.CatalogProduct(barcode=r["barcode"], name=r["name"], unit_type=r["unit_type"],
                                         category_name=r["category_name"], status="pending",
                                         locked=False, store_count=0))
            added += 1
        db.commit()
        print(f"qo'shildi: {added}, allaqachon bor edi: {len(data['items']) - added}, "
              f"katalogda jami: {db.query(models.CatalogProduct).count()}")
    finally:
        db.close()


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "prepare":
        prepare(sys.argv[2], sys.argv[3])
    elif len(sys.argv) >= 3 and sys.argv[1] == "load":
        load(sys.argv[2])
    else:
        print(__doc__)
