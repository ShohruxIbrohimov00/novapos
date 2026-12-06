"""
NovaPOS — Kassir ko'radigan ma'lumot
=====================================
Kassirga tannarx va foyda ko'rsatilmaydi: tovar qanchaga olib kelingani, sotuvdan qancha foyda
qolgani — do'kon egasining ma'lumoti. Javob yuborilishidan oldin shu maydonlar olib tashlanadi.

    return for_viewer(employee, _fmt(sale))
"""

from typing import Any

from app import models

# Tannarx / foyda maydonlari — qayerda uchrasa ham (ichma-ich ro'yxat va lug'atlarda ham)
COST_KEYS = frozenset({
    "price_in", "cost_price", "cost_amount", "item_profit", "total_cost", "total_profit", "profit",
    "margin", "supply_price", "ret_cost",
})


def role_of(employee: models.Employee) -> str:
    return employee.role.value if hasattr(employee.role, "value") else str(employee.role)


def is_admin(employee: models.Employee) -> bool:
    return role_of(employee) in ("admin", "super_admin")


def strip_costs(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: strip_costs(v) for k, v in obj.items() if k not in COST_KEYS}
    if isinstance(obj, list):
        return [strip_costs(v) for v in obj]
    return obj


def for_viewer(employee: models.Employee, obj: Any) -> Any:
    """Admin — hammasi; kassir — tannarx va foydasiz"""
    return obj if is_admin(employee) else strip_costs(obj)
