"""
NovaPOS — sinov uchun do'konga ~100 ta tovar qo'shish (minimarket assortimenti).

    venv/bin/python scripts/seed_demo_products.py <admin_login>

• Shtrix-kodli tovarlar — nazorat raqami to'g'ri EAN-13 (478 — O'zbekiston prefiksi; kodlar SINOV uchun,
  haqiqiy mahsulot qadog'idagi kod bilan mos kelmaydi)
• Tarozidagi tovarlar (kg) — PLU kodi bilan, shtrix-kodsiz
• Non, somsa kabi tovarlar — kodsiz (kassada tezkor tugma bo'lib chiqadi)
• Bir nechtasi kam qolgan va tugagan — kassada ko'rinishini sinash uchun
Qayta ishga tushirish xavfsiz: shu nomli tovar bo'lsa — o'tkazib yuboriladi.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import crud, models, schemas  # noqa: E402
from app.database import SessionLocal  # noqa: E402


def ean13(n: int) -> str:
    body = f"478{n:09d}"
    s = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(body))
    return body + str((10 - s % 10) % 10)


# (kategoriya, nomi, birlik, kelish, sotish, qoldiq, kod: "ean" | "plu:NNN" | None)
P = [
    ("Non va un mahsulotlari", "Non (tandir)", "dona", 3000, 4000, 60, None),
    ("Non va un mahsulotlari", "Patir non", "dona", 5000, 7000, 25, None),
    ("Non va un mahsulotlari", "Somsa", "dona", 4500, 6000, 30, None),
    ("Non va un mahsulotlari", "Baton oq non", "dona", 3500, 4500, 40, "ean"),
    ("Non va un mahsulotlari", "Qora non (javdar)", "dona", 4500, 6000, 15, "ean"),
    ("Non va un mahsulotlari", "Un oliy nav 2 kg", "dona", 14000, 17000, 30, "ean"),
    ("Non va un mahsulotlari", "Makaron spagetti 400 g", "dona", 7000, 9000, 45, "ean"),
    ("Non va un mahsulotlari", "Makaron shoxcha 400 g", "dona", 6500, 8500, 40, "ean"),
    ("Non va un mahsulotlari", "Lag'mon xamiri 500 g", "dona", 8000, 10500, 3, "ean"),

    ("Sut mahsulotlari", "Sut 3.2% 1 l", "dona", 9500, 12000, 36, "ean"),
    ("Sut mahsulotlari", "Sut 2.5% 0.9 l", "dona", 8500, 11000, 24, "ean"),
    ("Sut mahsulotlari", "Qatiq 1 l", "dona", 9000, 11500, 20, "ean"),
    ("Sut mahsulotlari", "Kefir 1% 0.9 l", "dona", 9500, 12000, 18, "ean"),
    ("Sut mahsulotlari", "Smetana 20% 400 g", "dona", 13000, 16500, 15, "ean"),
    ("Sut mahsulotlari", "Tvorog 9% 200 g", "dona", 11000, 14000, 12, "ean"),
    ("Sut mahsulotlari", "Sariyog' 72.5% 200 g", "dona", 22000, 27000, 20, "ean"),
    ("Sut mahsulotlari", "Pishloq Gollandskiy", "kg", 85000, 105000, 6.4, "plu:301"),
    ("Sut mahsulotlari", "Qurt", "kg", 60000, 80000, 3.2, "plu:302"),
    ("Sut mahsulotlari", "Yogurt qulupnayli 120 g", "dona", 5000, 6500, 0, "ean"),
    ("Sut mahsulotlari", "Tuxum C1 10 dona", "dona", 15000, 18000, 30, "ean"),

    ("Go'sht va kolbasa", "Mol go'shti (lahm)", "kg", 92000, 110000, 14.5, "plu:101"),
    ("Go'sht va kolbasa", "Qo'y go'shti", "kg", 98000, 118000, 9.8, "plu:102"),
    ("Go'sht va kolbasa", "Tovuq go'shti (butun)", "kg", 32000, 39000, 20, "plu:103"),
    ("Go'sht va kolbasa", "Tovuq son", "kg", 36000, 44000, 12.3, "plu:104"),
    ("Go'sht va kolbasa", "Qiyma (mol)", "kg", 88000, 105000, 4.1, "plu:105"),
    ("Go'sht va kolbasa", "Kolbasa doktorskaya 500 g", "dona", 38000, 46000, 16, "ean"),
    ("Go'sht va kolbasa", "Sosiska sutli 1 kg", "dona", 52000, 63000, 10, "ean"),
    ("Go'sht va kolbasa", "Kolbasa servelat 350 g", "dona", 42000, 52000, 8, "ean"),
    ("Go'sht va kolbasa", "Qazi", "kg", 180000, 220000, 2.5, "plu:106"),

    ("Meva va sabzavot", "Kartoshka", "kg", 4000, 5500, 80, "plu:1"),
    ("Meva va sabzavot", "Piyoz", "kg", 3000, 4500, 60, "plu:2"),
    ("Meva va sabzavot", "Sabzi (sariq)", "kg", 3500, 5000, 50, "plu:3"),
    ("Meva va sabzavot", "Pomidor", "kg", 12000, 16000, 25, "plu:4"),
    ("Meva va sabzavot", "Bodring", "kg", 9000, 12000, 18, "plu:5"),
    ("Meva va sabzavot", "Olma (Semerenko)", "kg", 11000, 15000, 30, "plu:6"),
    ("Meva va sabzavot", "Banan", "kg", 17000, 22000, 22, "plu:7"),
    ("Meva va sabzavot", "Limon", "kg", 20000, 26000, 6, "plu:8"),
    ("Meva va sabzavot", "Uzum (qora kishmish)", "kg", 18000, 24000, 0, "plu:9"),
    ("Meva va sabzavot", "Bulg'or qalampiri", "kg", 14000, 19000, 9, "plu:10"),
    ("Meva va sabzavot", "Sarimsoq", "kg", 25000, 34000, 4, "plu:11"),
    ("Meva va sabzavot", "Ko'kat (shivit, kashnich)", "dona", 1500, 2500, 40, None),
    ("Meva va sabzavot", "Karam", "kg", 3000, 4500, 35, "plu:12"),

    ("Ichimliklar", "Suv gazsiz 1.5 l", "dona", 3500, 5000, 72, "ean"),
    ("Ichimliklar", "Suv gazli 1.5 l", "dona", 3800, 5500, 48, "ean"),
    ("Ichimliklar", "Suv gazsiz 0.5 l", "dona", 2000, 3000, 96, "ean"),
    ("Ichimliklar", "Coca-Cola 1.5 l", "dona", 11000, 14000, 30, "ean"),
    ("Ichimliklar", "Fanta 1 l", "dona", 8500, 11000, 24, "ean"),
    ("Ichimliklar", "Sprite 1 l", "dona", 8500, 11000, 4, "ean"),
    ("Ichimliklar", "Sharbat olma 1 l", "dona", 13000, 16500, 18, "ean"),
    ("Ichimliklar", "Sharbat shaftoli 1 l", "dona", 13000, 16500, 15, "ean"),
    ("Ichimliklar", "Energetik 0.45 l", "dona", 9000, 12000, 36, "ean"),
    ("Ichimliklar", "Muzli choy limonli 1 l", "dona", 8000, 10500, 20, "ean"),
    ("Ichimliklar", "Kvas 1.5 l", "dona", 9000, 12000, 0, "ean"),

    ("Choy va qahva", "Ko'k choy 95-raqam 100 g", "dona", 9000, 12000, 40, "ean"),
    ("Choy va qahva", "Qora choy paketli 100 ta", "dona", 22000, 28000, 15, "ean"),
    ("Choy va qahva", "Qora choy bargli 250 g", "dona", 24000, 30000, 12, "ean"),
    ("Choy va qahva", "Qahva eruvchan 95 g", "dona", 42000, 52000, 10, "ean"),
    ("Choy va qahva", "Qahva 3-in-1 (1 dona)", "dona", 1800, 2500, 120, "ean"),
    ("Choy va qahva", "Kakao 100 g", "dona", 16000, 20000, 6, "ean"),

    ("Bakaleya", "Guruch Lazer", "kg", 17000, 21000, 70, "plu:201"),
    ("Bakaleya", "Guruch Devzira", "kg", 26000, 32000, 40, "plu:202"),
    ("Bakaleya", "Shakar", "kg", 11500, 14000, 90, "plu:203"),
    ("Bakaleya", "Shakar 1 kg qadoqda", "dona", 12500, 15000, 30, "ean"),
    ("Bakaleya", "Tuz yodlangan 1 kg", "dona", 2500, 3500, 40, "ean"),
    ("Bakaleya", "Paxta yog'i 1 l", "dona", 21000, 25500, 36, "ean"),
    ("Bakaleya", "Kungaboqar yog'i 1 l", "dona", 19000, 23500, 30, "ean"),
    ("Bakaleya", "No'xat", "kg", 14000, 18000, 25, "plu:204"),
    ("Bakaleya", "Mosh", "kg", 16000, 20000, 20, "plu:205"),
    ("Bakaleya", "Grechka 900 g", "dona", 15000, 19000, 14, "ean"),
    ("Bakaleya", "Gerkules 500 g", "dona", 8000, 10500, 2, "ean"),
    ("Bakaleya", "Ziravor zira 50 g", "dona", 6000, 8000, 25, "ean"),
    ("Bakaleya", "Qalampir qora maydalangan 50 g", "dona", 5000, 7000, 20, "ean"),

    ("Konservalar va souslar", "Tomat pastasi 500 g", "dona", 13000, 16500, 25, "ean"),
    ("Konservalar va souslar", "Mayonez 400 g", "dona", 12000, 15000, 30, "ean"),
    ("Konservalar va souslar", "Ketchup 450 g", "dona", 11000, 14000, 22, "ean"),
    ("Konservalar va souslar", "Tushonka mol go'shti 325 g", "dona", 28000, 35000, 12, "ean"),
    ("Konservalar va souslar", "Baliq konservasi (saira)", "dona", 16000, 20000, 18, "ean"),
    ("Konservalar va souslar", "Ko'k no'xat konserva", "dona", 10000, 13000, 15, "ean"),
    ("Konservalar va souslar", "Makkajo'xori konserva", "dona", 11000, 14000, 4, "ean"),
    ("Konservalar va souslar", "Tuzlangan bodring 1 l", "dona", 17000, 22000, 10, "ean"),

    ("Shirinliklar", "Shokolad sutli 90 g", "dona", 13000, 16500, 30, "ean"),
    ("Shirinliklar", "Shokolad bateyka 50 g", "dona", 7000, 9000, 48, "ean"),
    ("Shirinliklar", "Pechenye savdogar", "kg", 26000, 34000, 8.5, "plu:401"),
    ("Shirinliklar", "Konfet assorti", "kg", 55000, 70000, 6.2, "plu:402"),
    ("Shirinliklar", "Vafli 200 g", "dona", 8000, 10500, 25, "ean"),
    ("Shirinliklar", "Saqich (1 dona)", "dona", 1500, 2500, 100, "ean"),
    ("Shirinliklar", "Muzqaymoq plombir", "dona", 5000, 7000, 0, "ean"),
    ("Shirinliklar", "Pista qovurilgan 100 g", "dona", 18000, 23000, 15, "ean"),
    ("Shirinliklar", "Chips 90 g", "dona", 10000, 13000, 30, "ean"),
    ("Shirinliklar", "Kirieshki 60 g", "dona", 4000, 5500, 40, "ean"),
    ("Shirinliklar", "Pishiriq (keks)", "dona", 6000, 8000, 3, None),

    ("Gigiyena", "Tish pastasi 100 ml", "dona", 14000, 18000, 20, "ean"),
    ("Gigiyena", "Tish cho'tkasi", "dona", 9000, 12000, 15, "ean"),
    ("Gigiyena", "Sovun 90 g", "dona", 5000, 7000, 40, "ean"),
    ("Gigiyena", "Shampun 400 ml", "dona", 32000, 40000, 10, "ean"),
    ("Gigiyena", "Hojatxona qog'ozi 4 dona", "dona", 11000, 14500, 24, "ean"),
    ("Gigiyena", "Salfetka nam 15 dona", "dona", 6000, 8000, 30, "ean"),
    ("Gigiyena", "Tagliklar 4-o'lcham 36 dona", "dona", 95000, 115000, 5, "ean"),

    ("Maishiy kimyo", "Kir yuvish kukuni 3 kg", "dona", 65000, 79000, 8, "ean"),
    ("Maishiy kimyo", "Idish yuvish vositasi 500 ml", "dona", 12000, 15500, 20, "ean"),
    ("Maishiy kimyo", "Oqartiruvchi 1 l", "dona", 9000, 12000, 12, "ean"),
    ("Maishiy kimyo", "Axlat paketi 30 dona", "dona", 9000, 12000, 25, "ean"),
    ("Maishiy kimyo", "Gugurt", "dona", 800, 1500, 60, "ean"),
    ("Maishiy kimyo", "Batareyka AA 2 dona", "dona", 9000, 13000, 2, "ean"),
]


def main(login: str) -> None:
    db = SessionLocal()
    try:
        emp = db.query(models.Employee).filter(models.Employee.username == login.strip().lower()).first()
        if not emp or not emp.store_id:
            raise SystemExit(f"'{login}' — bunday do'kon egasi topilmadi")
        sid = emp.store_id
        cats = {c.name: c.id for c in db.query(models.Category).filter(models.Category.store_id == sid)}
        have = {n for (n,) in db.query(models.Product.name).filter(models.Product.store_id == sid, models.Product.is_deleted == False)}  # noqa: E712
        used_codes = {c for (c,) in db.query(models.Product.barcode).filter(models.Product.store_id == sid) if c}
        added = 0
        for i, (cat, name, unit, p_in, p_out, qty, code) in enumerate(P, start=1):
            if name in have:
                continue
            if cat not in cats:
                cats[cat] = crud.create_category(db, schemas.CategoryCreate(name=cat), sid).id
            barcode = short = None
            if code == "ean":
                n = 1000 + i
                while ean13(n) in used_codes:
                    n += 1000
                barcode = ean13(n); used_codes.add(barcode)
            elif code and code.startswith("plu:"):
                short = code[4:]
            crud.create_product(db, schemas.ProductCreate(
                name=name, unit_type=unit, price_in=p_in, price_out=p_out, quantity=qty,
                min_stock_limit=3 if unit == "kg" else 5, category_id=cats[cat], barcode=barcode, short_code=short,
            ), sid, created_by=emp.id)
            added += 1
        total = db.query(models.Product).filter(models.Product.store_id == sid, models.Product.is_deleted == False).count()  # noqa: E712
        print(f"Qo'shildi: {added} ta tovar. Do'konda jami: {total} ta, {len(cats)} ta kategoriya.")
    finally:
        db.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Foydalanish: venv/bin/python scripts/seed_demo_products.py <admin_login>")
    main(sys.argv[1])
