"""
NovaPOS — backend testlari.
Ishga tushirish (loyiha papkasida):   venv/bin/pytest -q
Har safar vaqtinchalik alohida SQLite bazada ishlaydi (novapos.db ga tegmaydi).
"""
import itertools
import os
import sys
import tempfile
from pathlib import Path

import pytest

# Muhit — app import qilinishidan OLDIN (database.py DATABASE_URL ni import paytida o'qiydi)
_TMP = tempfile.mkdtemp(prefix="novapos-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP}/test.db"
os.environ["ENVIRONMENT"] = "test"            # rate limit o'chadi
os.environ["SECRET_KEY"] = "test-secret-key-0123456789abcdef"
os.environ["SUPERADMIN_USERNAME"] = "root"
os.environ["SUPERADMIN_PASSWORD"] = "RootPass12345"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

_seq = itertools.count(1)


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:        # startup: jadvallar, superadmin
        yield c


class Store:
    """Bitta test do'koni: admin (va kerak bo'lsa kassir) nomidan so'rovlar."""

    def __init__(self, client: TestClient):
        self.c = client
        n = next(_seq)
        self.username = f"owner{n}"
        r = client.post("/api/auth/register-store", json=dict(
            store_name=f"Test do'kon {n}", full_name="Do'kon Egasi", username=self.username,
            password="Parol12345", pin_code="2580"))
        assert r.status_code == 200, r.text
        self.h = {"Authorization": f"Bearer {r.json()['access_token']}"}
        self._cashier = None

    # ── so'rovlar
    def get(self, url, h=None, **params):
        return self.c.get(url, params=params, headers=h or self.h)

    def post(self, url, json=None, h=None):
        return self.c.post(url, json=json if json is not None else {}, headers=h or self.h)

    def put(self, url, json, h=None):
        return self.c.put(url, json=json, headers=h or self.h)

    def ok(self, r, code=(200, 201)):
        assert r.status_code in (code if isinstance(code, tuple) else (code,)), r.text
        return r.json()

    # ── yordamchilar
    def product(self, name="Non", price_in=3000, price_out=4000, quantity=50, unit_type="dona", **kw):
        return self.ok(self.post("/api/products/", dict(name=name, price_in=price_in, price_out=price_out,
                                                         quantity=quantity, unit_type=unit_type, **kw)))

    def customer(self, name="Ali Valiyev"):
        return self.ok(self.post("/api/customers/", dict(full_name=name, phone=f"+99890{next(_seq):07d}")))

    def supplier(self, name="Ta'minot MChJ"):
        return self.ok(self.post("/api/suppliers/", dict(name=name)))

    def sell(self, items, method="naqd", paid=None, h=None, expect=200, **kw):
        body = dict(store_id=0, items=items, payment_method=method, paid_amount=paid if paid is not None else 10**9, **kw)
        r = self.post("/api/sales/checkout", body, h=h)
        assert r.status_code == expect, r.text
        return r.json()

    def qty(self, product_id):
        return self.ok(self.get(f"/api/products/{product_id}"))["quantity"]

    @property
    def cashier(self):
        """Kassir tokeni (birinchi chaqirilganda yaratiladi)"""
        if not self._cashier:
            u = f"{self.username}k"
            self.ok(self.post("/api/employees/", dict(full_name="Kassir Test", username=u, password="Kassir12345",
                                                      pin_code="7391", role="sotuvchi")))
            r = self.c.post("/api/auth/login", json=dict(username=u, password="Kassir12345"))
            self._cashier = {"Authorization": f"Bearer {self.ok(r)['access_token']}"}
        return self._cashier


@pytest.fixture
def store(client):
    return Store(client)
