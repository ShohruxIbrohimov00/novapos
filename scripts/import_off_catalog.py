"""
NovaPOS umumiy bazasiga Open Food / Beauty / Products Facts'dan O'zbekistonda sotiladigan tovarlarni qo'shish.

Manba: https://openfoodfacts.org, https://openbeautyfacts.org, https://openproductsfacts.org
  • O'zbekistonda sotiladi deb belgilangan yoki O'zbekiston kodi (478) bilan boshlanadigan tovarlar
  • Rossiya (46) va Qozog'iston (487) tovarlari — faqat odamlar eng ko'p skanerlaydiganlari
Ma'lumotlar ODbL litsenziyasida (https://opendatacommons.org/licenses/odbl/1-0/) — © Open Food Facts mualliflari.

Ishlatish:
  python scripts/import_off_catalog.py prepare data/catalog_seed_off.json mahalliy1.json ... -- umumiy1.json ...
  python scripts/import_off_catalog.py load data/catalog_seed_off.json                   # bazaga yozish

Qoidalar:
  • Faqat haqiqiy xalqaro kodlar (catalog.is_global_barcode) va tushunarli nomlar: "Yogurt" kabi umumiy yoki
    chala nomlar olinmaydi — brend, hajm yoki kamida ikki so'z bo'lishi kerak.
  • Bazada bor kod: do'konlar yozgan yoki superadmin tahrirlagan bo'lsa — tegilmaydi; avvalgi importdan qolgan
    (hech kim tegmagan) yozuv — nomi va kategoriyasi yangilanadi.
  • Hammasi status="pending", locked=False: superadmin tekshirib tasdiqlaydi, do'konlar nomni tuzata oladi.
"""
import html
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

JUNK = re.compile(r"уценка|\btest|тест|incorrect|unknown|неизвест|^\W*$|^[\d\s.,]+$|https?:", re.I)
GENERIC = set("""water fruit milk juice chocolate bread product food snack yogurt yoghurt candy tea coffee cheese sugar salt
вода сок молоко хлеб товар йогурт кефир сметана творог сыр чай кофе сахар соль конфеты печенье шоколад мороженое
suv non sut shakar tuz choy qand yogurt kefir qatiq""".split())
# Bir so'zli bo'lsa ham hamma biladigan brendlar — olinadi
KNOWN = re.compile(r"^(fanta|sprite|pepsi|coca|mirinda|7 ?up|snickers|twix|mars|bounty|milka|oreo|nescaf|losk|syoss|clear|flint|dirol|orbit|"
                   r"lays|pringles|tide|ariel|persil|fairy|colgate|dove|nivea|nesquik|borjomi|lipton|raffaello|kinder|barni|adrenaline|red bull)", re.I)
LANGS = {"ru", "uz", "en", "tr", "kk", "uk", "xx", None, ""}
QTY = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:x|х|\*)?\s*(мл|ml|л|l|литр\w*|кг|kg|гр?|гр\.|gr?|шт\w*|pcs|таб\w*|пак\w*)\b\.?", re.I)
UNIT = {"ml": "ml", "мл": "ml", "l": "l", "л": "l", "kg": "kg", "кг": "kg", "g": "g", "gr": "g", "г": "g", "гр": "g"}

# Kategoriya: avval manba teglari, bo'lmasa nomdagi kalit so'z. Tartib muhim — aniqrog'i oldin.
CATS = [
    ("Bolalar ovqati",          r"baby-food|infant",                         r"nestogen|детск\w+ (?:пюре|смес|каш)|малыш|\bnan \d|nutrilon|bebi|фрутоняня|агуша"),
    ("Hayvonlar ozuqasi",       r"pet-food|cat-food|dog-food",               r"whiskas|вискас|pedigree|педигри|корм для|felix|kitekat"),
    ("Tamaki mahsulotlari",     r"tobacco|cigarette",                        r"сигарет|sigaret|marlboro|winston|\bkent\b|parliament|стики"),
    ("Spirtli ichimliklar",     r"alcoholic-beverages$|beers|wines|vodka",   r"пиво|\bpivo|водка|vodka|вино\b|коньяк|шампанск|\bbeer\b|виски|whisk|tuborg|efes|baltika|балтика"),
    ("Muzqaymoq",               r"ice-cream|frozen-dessert",                 r"морож|пломбир|muzqaymoq|эскимо|ice cream|рожок"),
    ("Choy va qahva",           r"en:teas|coffee|hot-beverage|herbal-teas",  r"\bчай|\bchoy\b|\btea\b|кофе|coffee|qahva|nescafe|jacobs|какао|капучино|cappuccino"),
    ("Ichimliklar",             r"sodas|waters|juices|soft-drinks|carbonated|energy-drinks|fruit-based-beverages|non-alcoholic|en:beverages$",
                                r"\bсок|напит|лимонад|газир|\bвода|cola|кола\b|fanta|sprite|pepsi|\bsuv\b|sharbat|energy|энергет|нектар|\bквас|juice|компот|морс|ice tea|7 ?up|mirinda"),
    ("Shirinliklar",            r"chocolate|candies|confection|biscuit|cakes|sweet-snack|bonbon|chewing|pastries|desserts$|sweet-spread|wafer",
                                r"шокол|конфет|печень|вафл|зефир|мармел|жеват|торт|батончик|пряник|халва|круассан|рулет|кекс|карамел|shokolad|konfet|pechen|vafli|snickers|twix|mars\b|bounty|orbit|dirol|chocolate|cookie|oreo|milka|nutella|драже|леден|шоко|мёд|варень|джем"),
    ("Sut mahsulotlari",        r"dairies|dairy|milks|yogurt|cheese|kefir|quark|smetana|cream",
                                r"молок|кефир|йогурт|сметан|творо|сыр\b|сырок|сливк|ряженк|\bsut\b|qatiq|yogurt|kefir|qaymoq|tvorog|\bмасло слив|айран|ayron|milk|cheese|тан\b"),
    ("Gazaklar",                r"crisps|chips|salty-snack|sunflower-seeds|nuts|appetizer|popcorn",
                                r"чипс|chips|сухар|семеч|семк|орех|арахис|фисташ|lay'?s|leys|лейс|pringles|cheetos|попкорн|снек|кириешк|chipsi|suxarik|крекер"),
    ("Sous va ziravorlar",      r"sauces|ketchup|mayonnais|condiment|spice|vinegar|salt",
                                r"кетчуп|майонез|соус|приправ|специ|горчиц|уксус|аджик|mayonez|ketchup|maggi|перец|соль"),
    ("O'simlik yog'i",          r"vegetable-oil|sunflower-oil|olive-oil|vegetable-fats", r"масло подсолн|растительн\w+ масло|оливков|yog'i|масло раст"),
    ("Makaron va yorma",        r"pastas|noodles|rices|groats|flours|buckwheat|oats|flakes|breakfast-cereal|cereal-grain|legumes",
                                r"макарон|вермиш|лапш|спагетти|\bрис\b|греч|крупа|овсян|хлопья|мука\b|горох|фасол|ролтон|доширак|guruch|makaron|lag'mon|геркулес|каша|мюсли|булгур|перлов|пшен"),
    ("Non mahsulotlari",        r"breads|bakery",                            r"хлеб|лаваш|батон\b|булоч|тосты|\bnon\b|лепешк|baget|bread"),
    ("Go'sht va kolbasa",       r"meats|sausage|hams|poultr",                r"колбас|сосиск|ветчин|сервелат|мясо|курин|говяд|kolbasa|sosiska|пельмен|котлет|наггетс|бекон"),
    ("Konserva va baliq",       r"seafood|fishes|canned",                    r"рыб|шпрот|тунец|сельд|икра|консерв|тушен|кукуруза слад|горошек|краб|кильк|сайра|огурц|лосос"),
    ("Maishiy kimyo",           r"laundry|household-chem|dishwash|cleaning|household-supplies",
                                r"порошок стир|стираль|для посуды|чистящ|отбелив|кондиционер для бел|освежитель|fairy|domestos|persil|ariel\b|\btide\b|туалетная бумага|пятновывод|миф\b"),
    ("Gigiyena va kosmetika",   r"hygiene|soap|shampoo|toothpaste|hair|deodorant|shower|cosmetic|suncare|shaving|cream|health-beauty|body",
                                r"шампун|мыло|зубн|дезодор|гель для|бальзам|крем\b|салфет|прокладк|подгуз|shampun|sovun|colgate|shampoo|soap|бритв|лосьон"),
]
CATS = [(n, re.compile(t), re.compile(w, re.I)) for n, t, w in CATS]


def _clean(s):
    s = html.unescape(str(s or ""))
    s = re.sub(r"[^\w\s.,%&+/()'’ʻ`\"«»№*:-]", " ", s)            # emoji va begona belgilar
    return re.sub(r"\s+", " ", s).strip(" .,-/*:")


def _brand(x):
    b = x.get("brands") or ""
    for v in (b if isinstance(b, list) else str(b).split(",")):
        raw = re.sub(r"^[a-z]{2}:", "", str(v).strip())
        v = _clean(re.split(r"\s+/\s+|\(", raw)[0])
        if raw == raw.lower():                                     # teg ko'rinishi: "coca-cola" → "Coca-Cola"
            v = re.sub(r"(^|[\s-])(\w)", lambda m: m[1] + m[2].upper(), v)
        if 2 <= len(v) <= 30 and not JUNK.search(v):
            return v
    return ""


def _qty(s):
    m = QTY.search(str(s or ""))
    if not m:
        return None
    n, u = float(m[1].replace(",", ".")), m[2].lower().rstrip(".")
    u = UNIT.get(u) or ("l" if u.startswith("литр") else "dona" if u.startswith(("шт", "pcs", "пак", "таб")) else None)
    if not u or not 0 < n < 10000 or (u == "dona" and n == 1):
        return None
    return f"{n:g} {u}"


def _key(s):
    return re.sub(r"[\W_]", "", s.lower())


def _name(x, strict):
    base = next((v for k in ("product_name_uz", "product_name_ru", "product_name", "product_name_en") if len(v := _clean(x.get(k))) >= 3), "")
    if not base or JUNK.search(base) or len(base) > 90:
        return None
    local = x.get("product_name_uz") or x.get("product_name_ru")
    if not local and (x.get("lang") not in LANGS or re.search(r"[À-ÖØ-öø-ÿ֐-ۿ぀-鿿]", base)):
        return None
    brand, qty = _brand(x), _qty(x.get("quantity"))
    in_name = QTY.search(base)
    words = [w for w in re.findall(r"[^\W\d_]{2,}", base)]
    if not words or (not brand and len(words) < 2 and not in_name and not KNOWN.search(base)) or (base.lower() in GENERIC and not brand):
        return None
    if strict and not (brand and (qty or in_name)):
        return None
    if base.isupper() and len(base) > 5:
        base = base.capitalize()
    has_brand = brand and (_key(brand) in _key(base))
    name = base if not brand or has_brand else f"{brand} {base}"
    if qty and not in_name:
        name += " " + qty
    return (name[0].upper() + name[1:])[:255]


def _category(x, name):
    tags = x.get("categories") or x.get("categories_tags") or []
    for cat, _, words in CATS:
        if words.search(name):
            return cat
    for cat, tag, _ in CATS:
        if any(tag.search(t) for t in tags if isinstance(t, str)):
            return cat
    return None


def prepare(dst, local, common):
    """local — O'zbekiston tovarlari; common — Rossiya/Qozog'iston (talab qattiqroq: brend + hajm, kamida 2 marta skanerlangan)"""
    from app.catalog import is_global_barcode
    rows = {}
    for files, strict in ((local, False), (common, True)):
        for f in files:
            for x in json.load(open(f, encoding="utf-8")):
                code = str(x.get("code") or "").strip()
                # 478000… — amalda berilmagan oraliq: to'qima kodlar; 978/979 — kitob
                if code in rows or not is_global_barcode(code) or code.startswith(("478000", "978", "979")):
                    continue
                if strict and "unique_scans_n" in x and (x.get("unique_scans_n") or 0) < 2:
                    continue
                n = _name(x, strict)
                if n:
                    rows[code] = {"barcode": code, "name": n, "unit_type": "dona", "category_name": _category(x, n)}
    out = {"source": "Open Food Facts, Open Beauty Facts, Open Products Facts (UZ; RU/KZ — ommaboplari)", "license": "ODbL 1.0",
           "attribution": "© Open Food Facts contributors, https://openfoodfacts.org", "items": sorted(rows.values(), key=lambda r: r["barcode"])}
    json.dump(out, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"tayyor: {len(rows)} ta -> {dst}")


def load(src):
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")     # aks holda DATABASE_URL topilmay, eski SQLite faylga yozilardi
    from app import models
    from app.catalog import is_global_barcode
    from app.database import SessionLocal
    data = json.load(open(src, encoding="utf-8"))
    db = SessionLocal()
    print(f"baza: {db.get_bind().dialect.name}")
    try:
        have = {i.barcode: i for i in db.query(models.CatalogProduct).all()}
        added = updated = 0
        for r in data["items"]:
            if not is_global_barcode(r["barcode"]):
                continue
            old = have.get(r["barcode"])
            if old is None:
                db.add(models.CatalogProduct(barcode=r["barcode"], name=r["name"], unit_type=r["unit_type"],
                                             category_name=r["category_name"], status="pending",
                                             locked=False, store_count=0))
                added += 1
            elif old.status == "pending" and not old.locked and not old.store_count \
                    and (old.name, old.category_name) != (r["name"], r["category_name"]):
                old.name, old.category_name = r["name"], r["category_name"]
                updated += 1
        db.commit()
        print(f"qo'shildi: {added}, yangilandi: {updated}, tegilmadi: {len(data['items']) - added - updated}, "
              f"katalogda jami: {db.query(models.CatalogProduct).count()}")
    finally:
        db.close()


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "prepare":
        files = sys.argv[3:]
        cut = files.index("--") if "--" in files else len(files)
        prepare(sys.argv[2], files[:cut], files[cut + 1:])
    elif len(sys.argv) >= 3 and sys.argv[1] == "load":
        load(sys.argv[2])
    else:
        print(__doc__)
