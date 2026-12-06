"""
NovaPOS — Pul: hamma summa butun so'mda
========================================
O'zbek so'mida tiyin amalda ishlatilmaydi, kassa ham chekni so'mgacha yaxlitlaydi.
Avval summalar 2 xona kasr bilan hisoblanardi (0.333 kg × 13 000 = 4 329.33) va
"to'landi 4 329" bilan solishtirganda 1 so'mlik farqlar chiqardi.

Qoida: har bir summa (qator, chegirma, foyda, qaytarish, qarz) hisoblangan zahoti
butun so'mga yaxlitlanadi — 0.5 va undan yuqori — tepaga (kassadagi odatiy qoida).
Hisob Decimal orqali: 0.1 + 0.2 kabi ikkilik kasr xatolari ta'sir qilmaydi.

Bazada ustunlar Float bo'lib qoladi: butun sonlar Float'da 2^53 gacha (9 kvadrillion so'm) aniq saqlanadi.
"""

from decimal import ROUND_HALF_UP, Decimal


def som(x) -> float:
    """Butun so'mga yaxlitlash: 4329.33 → 4329, 4329.5 → 4330, -12.5 → -13"""
    if x is None:
        return 0.0
    return float(Decimal(str(x)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
