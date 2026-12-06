"""
Hisobotni Excel (.xlsx) ga chiqarish — bitta fayl, bir necha varaq:
  Xulosa · Sotuvlar · Tovarlar · Chiqimlar · Smenalar · Qarzdorlar · Ombor qoldig'i
Raqamlar hisobot sahifasidagi bilan bir xil bo'lishi uchun o'sha funksiyalar qayta ishlatiladi.
Til: uz | ru (interfeys tiliga qarab sarlavhalar).
"""
from __future__ import annotations

import io
from datetime import date, datetime

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session

from app import models

T = {
    "uz": {
        "summary": "Xulosa", "sales": "Sotuvlar", "products": "Tovarlar", "expenses": "Chiqimlar", "shifts": "Smenalar",
        "debtors": "Qarzdorlar", "stock": "Ombor qoldig'i",
        "period": "Davr", "store": "Do'kon", "generated": "Yaratilgan",
        "total_sales": "Sof savdo", "gross_sales": "Jami savdo (qaytarishgacha)", "returns": "Qaytarilgan", "sales_count": "Cheklar soni",
        "cash": "Naqd", "card": "Karta", "debt": "Nasiyaga berilgan", "total_profit": "Yalpi foyda", "expenses_sum": "Chiqimlar",
        "stock_loss": "Ombor zarari", "net_profit": "Sof foyda", "inventory_cost": "Ombor qiymati (tannarx)",
        "potential_profit": "Ombordagi kutilayotgan foyda", "customer_debt": "Mijozlar qarzi", "supplier_debt": "Ta'minotchilarga qarz",
        "date": "Sana", "receipt": "Chek №", "seller": "Sotuvchi", "customer": "Mijoz", "method": "To'lov turi", "amount": "Summa",
        "paid": "To'landi", "on_debt": "Qarzga", "profit": "Foyda", "status": "Holat", "cancelled": "Bekor qilingan", "ok": "Sotilgan",
        "name": "Nomi", "qty": "Miqdor", "category": "Turi", "note": "Izoh",
        "opened": "Ochildi", "closed": "Yopildi", "open_now": "Ochiq", "checks": "Cheklar", "expected": "Kassada bo'lishi kerak",
        "counted": "Sanalgan", "diff": "Farq (− kamomad)",
        "page": "Daftar beti", "phone": "Telefon", "debt_now": "Qarz",
        "barcode": "Shtrix-kod", "unit": "Birlik", "price_in": "Kelish narxi", "price_out": "Sotuv narxi",
        "cost_value": "Tannarx qiymati", "sale_value": "Sotuv qiymati",
        "m_naqd": "Naqd", "m_plastik": "Karta", "m_nasiya": "Nasiya", "m_aralash": "Aralash",
    },
    "ru": {
        "summary": "Итоги", "sales": "Продажи", "products": "Товары", "expenses": "Расходы", "shifts": "Смены",
        "debtors": "Должники", "stock": "Остатки",
        "period": "Период", "store": "Магазин", "generated": "Сформирован",
        "total_sales": "Чистая выручка", "gross_sales": "Выручка (до возвратов)", "returns": "Возвраты", "sales_count": "Кол-во чеков",
        "cash": "Наличные", "card": "Карта", "debt": "Отдано в долг", "total_profit": "Валовая прибыль", "expenses_sum": "Расходы",
        "stock_loss": "Потери склада", "net_profit": "Чистая прибыль", "inventory_cost": "Стоимость склада (себестоимость)",
        "potential_profit": "Ожидаемая прибыль склада", "customer_debt": "Долги клиентов", "supplier_debt": "Долг поставщикам",
        "date": "Дата", "receipt": "Чек №", "seller": "Продавец", "customer": "Клиент", "method": "Оплата", "amount": "Сумма",
        "paid": "Оплачено", "on_debt": "В долг", "profit": "Прибыль", "status": "Статус", "cancelled": "Отменён", "ok": "Продан",
        "name": "Наименование", "qty": "Кол-во", "category": "Категория", "note": "Комментарий",
        "opened": "Открыта", "closed": "Закрыта", "open_now": "Открыта", "checks": "Чеков", "expected": "Должно быть в кассе",
        "counted": "Пересчитано", "diff": "Разница (− недостача)",
        "page": "Стр. тетради", "phone": "Телефон", "debt_now": "Долг",
        "barcode": "Штрихкод", "unit": "Ед.", "price_in": "Закупочная цена", "price_out": "Цена продажи",
        "cost_value": "Сумма по себестоимости", "sale_value": "Сумма по продаже",
        "m_naqd": "Наличные", "m_plastik": "Карта", "m_nasiya": "В долг", "m_aralash": "Смешанная",
    },
}

MONEY = '#,##0'
QTY = '#,##0.###'
HEAD_FILL = PatternFill("solid", fgColor="1F4E79")
HEAD_FONT = Font(bold=True, color="FFFFFF")


def _dt(v) -> str:
    if not v:
        return ""
    if isinstance(v, str):
        try:
            v = datetime.fromisoformat(v.replace("Z", ""))
        except ValueError:
            return v
    return v.strftime("%d.%m.%Y %H:%M")


def _sheet(wb: Workbook, title: str, headers: list[str], rows: list[list], formats: dict[int, str] | None = None, first=False):
    ws = wb.active if first else wb.create_sheet()
    ws.title = title[:31]
    ws.append(headers)
    for c in ws[1]:
        c.fill, c.font = HEAD_FILL, HEAD_FONT
        c.alignment = Alignment(vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 30
    for r in rows:
        ws.append(r)
    for col, fmt in (formats or {}).items():
        for (cell,) in ws.iter_rows(min_row=2, min_col=col, max_col=col):
            cell.number_format = fmt
    for i, h in enumerate(headers, start=1):
        width = max([len(str(h))] + [len(str(r[i - 1])) for r in rows[:300] if i - 1 < len(r) and r[i - 1] is not None])
        ws.column_dimensions[get_column_letter(i)].width = min(45, max(10, width + 2))
    ws.freeze_panes = "A2"
    if rows:
        ws.auto_filter.ref = ws.dimensions
    return ws


def build_report_xlsx(db: Session, employee: models.Employee, start: date, end: date, lang: str = "uz") -> bytes:
    # Kech import — aylanma importlardan qochish
    from app.api.reports import get_dashboard, get_top_products, _time_range
    from app.api.shifts import list_shifts
    from app import crud

    t = T.get(lang, T["uz"])
    sid = employee.store_id
    start_dt, end_dt = _time_range("custom", start, end)
    store = db.get(models.Store, sid)
    period = f"{start:%d.%m.%Y} – {end:%d.%m.%Y}"
    wb = Workbook()

    # 1) Xulosa
    d = get_dashboard(period="custom", start_date=start, end_date=end, db=db, employee=employee)
    keys = ["total_sales", "gross_sales", "returns", "sales_count", "cash", "card", "debt", "total_profit",
            ("expenses", "expenses_sum"), "stock_loss", "net_profit", "inventory_cost", "potential_profit",
            "customer_debt", "supplier_debt"]
    rows = [[t["store"], store.name if store else ""], [t["period"], period], [t["generated"], _dt(datetime.now())], ["", ""]]
    for k in keys:
        src, label = (k if isinstance(k, tuple) else (k, k))
        rows.append([t[label], d.get(src, 0)])
    ws = _sheet(wb, t["summary"], [t["summary"], ""], rows, {2: MONEY}, first=True)
    ws.column_dimensions["A"].width = 36
    ws.column_dimensions["B"].width = 20
    for r in range(len(rows) - len(keys) + 1, len(rows) + 2):
        if ws.cell(r, 1).value in (t["net_profit"], t["total_sales"]):
            ws.cell(r, 1).font = ws.cell(r, 2).font = Font(bold=True)

    # 2) Sotuvlar
    S = models.Sale
    sales = db.query(S).filter(S.store_id == sid, S.created_at >= start_dt, S.created_at <= end_dt).order_by(S.created_at).all()
    rows = []
    for s in sales:
        m = s.payment_method.value if hasattr(s.payment_method, "value") else str(s.payment_method)
        debt = max(0.0, (s.total_amount or 0) - (s.paid_amount or 0)) if m == "nasiya" else 0
        rows.append([
            _dt(s.created_at), s.receipt_seq or s.receipt_number, s.employee.full_name if s.employee else "",
            s.customer.full_name if s.customer else "", t.get(f"m_{m}", m), s.total_amount, s.card_amount or 0,
            debt, s.total_profit, t["cancelled"] if s.is_cancelled else t["ok"],
        ])
    _sheet(wb, t["sales"], [t["date"], t["receipt"], t["seller"], t["customer"], t["method"], t["amount"], t["card"],
                            t["on_debt"], t["profit"], t["status"]], rows, {6: MONEY, 7: MONEY, 8: MONEY, 9: MONEY})

    # 3) Tovarlar (qaytarishlar ayirilgan)
    top = get_top_products(period="custom", start_date=start, end_date=end, limit=100000, db=db, employee=employee)
    _sheet(wb, t["products"], [t["name"], t["qty"], t["amount"], t["profit"]],
           [[p["name"], p["quantity"], p["total_amount"], p["total_profit"]] for p in top], {2: QTY, 3: MONEY, 4: MONEY})

    # 4) Chiqimlar
    E = models.Expense
    ex = db.query(E).filter(E.store_id == sid, E.created_at >= start_dt, E.created_at <= end_dt).order_by(E.created_at).all()
    _sheet(wb, t["expenses"], [t["date"], t["category"], t["amount"], t["method"], t["note"]],
           [[_dt(e.created_at), e.category, e.amount, t.get(f"m_{e.payment_method}", e.payment_method), e.notes or ""] for e in ex],
           {3: MONEY})

    # 5) Smenalar
    sh = list_shifts(start_date=start.isoformat(), end_date=end.isoformat(), employee_id=None, limit=500, db=db, employee=employee)
    _sheet(wb, t["shifts"], [t["seller"], t["opened"], t["closed"], t["checks"], t["total_sales"], t["cash"], t["card"],
                             t["expected"], t["counted"], t["diff"]],
           [[r["employee_name"], _dt(r["opened_at"]), t["open_now"] if r["is_open"] else _dt(r["closed_at"]), r["sales_count"],
             r["net_sales"], r["cash_in"], r["card_in"], r["expected_cash"], r["counted_cash"], r["difference"]]
            for r in reversed(sh)], {5: MONEY, 6: MONEY, 7: MONEY, 8: MONEY, 9: MONEY, 10: MONEY})

    # 6) Qarzdorlar (hozirgi holat)
    debtors = crud.get_customers_with_debt(db, sid)
    _sheet(wb, t["debtors"], [t["page"], t["customer"], t["phone"], t["debt_now"]],
           [[c.page_number, c.full_name, c.phone or "", c.current_debt] for c in debtors], {4: MONEY})

    # 7) Ombor qoldig'i (hozirgi holat)
    P = models.Product
    prods = db.query(P).filter(P.store_id == sid, P.is_deleted == False).order_by(P.name).all()  # noqa: E712
    _sheet(wb, t["stock"], [t["name"], t["barcode"], t["unit"], t["qty"], t["price_in"], t["price_out"], t["cost_value"], t["sale_value"]],
           [[p.name, p.barcode or p.short_code or "", p.unit_type.value if hasattr(p.unit_type, "value") else p.unit_type,
             p.quantity, p.price_in, p.price_out, round((p.quantity or 0) * (p.price_in or 0)), round((p.quantity or 0) * (p.price_out or 0))]
            for p in prods], {4: QTY, 5: MONEY, 6: MONEY, 7: MONEY, 8: MONEY})

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
