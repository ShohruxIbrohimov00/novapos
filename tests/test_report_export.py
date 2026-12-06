"""Hisobot → Excel: varaqlar, raqamlar hisobot sahifasi bilan bir xil, faqat admin, ruscha sarlavhalar."""
import io
from datetime import date

import openpyxl


def test_report_export_xlsx(store):
    p = store.product(price_in=3000, price_out=5000, quantity=50)
    c = store.customer("Eksport Mijoz")
    store.sell([dict(product_id=p["id"], quantity=2)])
    store.sell([dict(product_id=p["id"], quantity=3)], method="nasiya", paid=5000, customer_id=c["id"])
    store.ok(store.post("/api/reports/expenses", dict(category="Ijara", amount=1000)))
    t = date.today().isoformat()
    q = f"start_date={t}&end_date={t}"

    r = store.c.get(f"/api/reports/export?{q}", headers=store.h)
    assert r.status_code == 200, r.text
    assert "spreadsheetml" in r.headers["content-type"] and ".xlsx" in r.headers["content-disposition"]
    wb = openpyxl.load_workbook(io.BytesIO(r.content))
    assert wb.sheetnames == ["Xulosa", "Sotuvlar", "Tovarlar", "Chiqimlar", "Smenalar", "Qarzdorlar", "Ombor qoldig'i"]

    dash = store.ok(store.get(f"/api/reports/dashboard?{q}"))
    summary = {row[0]: row[1] for row in wb["Xulosa"].iter_rows(values_only=True) if row[0]}
    assert summary["Sof savdo"] == dash["total_sales"] == 25000
    assert summary["Sof foyda"] == dash["net_profit"]
    assert wb["Sotuvlar"].max_row == 3                                   # sarlavha + 2 chek
    nasiya = [r for r in wb["Sotuvlar"].iter_rows(min_row=2, values_only=True) if r[4] == "Nasiya"][0]
    assert nasiya[7] == 10000                                            # 15 000 − 5 000 qarzga
    assert [r[3] for r in wb["Qarzdorlar"].iter_rows(min_row=2, values_only=True)] == [10000]
    assert wb["Tovarlar"]["B2"].value == 5

    ru = openpyxl.load_workbook(io.BytesIO(store.c.get(f"/api/reports/export?{q}&lang=ru", headers=store.h).content))
    assert ru.sheetnames[0] == "Итоги" and ru["Продажи"]["A1"].value == "Дата"

    assert store.c.get(f"/api/reports/export?{q}", headers=store.cashier).status_code == 403
    assert store.c.get(f"/api/reports/export?start_date={t}&end_date=2000-01-01", headers=store.h).status_code == 400
