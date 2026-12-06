"""Pul (butun so'm), ketma-ket chek raqami, bir vaqtdagi sotuvlar (2-qism)."""
import threading

from conftest import Store


def test_money_is_whole_som(store):
    kg = store.product(name="Shakar", unit_type="kg", price_in=10000, price_out=13000, quantity=10)
    s = store.sell([dict(product_id=kg["id"], quantity=0.333)], paid=5000)
    assert s["total_amount"] == 4329 and s["change_amount"] == 671        # 4329.0, avval 4329.33 edi
    p = store.product(price_in=2000, price_out=3333, quantity=10)
    s = store.sell([dict(product_id=p["id"], quantity=1, discount_percent=10)])
    assert s["total_amount"] == 3000                                     # 3333 − 333 (333.3 emas)
    for it in s["items"]:
        assert it["final_amount"] == int(it["final_amount"])


def test_sequential_receipts_per_store(client, store):
    p = store.product(quantity=50)
    labels = [store.sell([dict(product_id=p["id"], quantity=1)])["receipt_label"] for _ in range(3)]
    assert labels == ["1", "2", "3"]
    other = Store(client)
    q = other.product(quantity=5)
    assert other.sell([dict(product_id=q["id"], quantity=1)])["receipt_label"] == "1"   # har do'konda o'z sanog'i
    found = store.ok(store.get("/api/sales/history", receipt="2"))
    assert len(found) == 1 and found[0]["receipt_label"] == "2"
    assert store.ok(store.get("/api/sales/history", receipt="#3"))[0]["receipt_label"] == "3"


def test_offline_duplicate_does_not_consume_number(store):
    p = store.product(quantity=5)
    body = dict(store_id=0, items=[dict(product_id=p["id"], quantity=1)], payment_method="naqd",
                paid_amount=4000, client_uid="dev-xyz", is_offline=True)
    a = store.ok(store.post("/api/sales/checkout", body))
    b = store.ok(store.post("/api/sales/checkout", body))
    c = store.sell([dict(product_id=p["id"], quantity=1)])
    assert a["receipt_label"] == b["receipt_label"] == "1" and c["receipt_label"] == "2"


def test_concurrent_sales_no_lost_updates(client, store):
    """40 ta kassa bir vaqtda 30 ta tovarni sotmoqchi: aniq 30 tasi o'tadi, qoldiq 0, chek raqamlari 1..30."""
    from app import crud, models, schemas
    from app.database import SessionLocal

    p = store.product(quantity=30)
    db = SessionLocal()
    emp = db.query(models.Employee).filter(models.Employee.username == store.username).one()
    store_id, emp_id = emp.store_id, emp.id
    db.close()

    ok, fail, errors = [], [], []
    start = threading.Barrier(40)

    def sell():
        s = SessionLocal()
        try:
            start.wait()
            data = schemas.SaleCreate(store_id=store_id, items=[schemas.SaleItemCreate(product_id=p["id"], quantity=1)],
                                      payment_method="naqd", paid_amount=4000)
            sale = crud.create_sale(s, data, emp_id, can_sell_below_cost=True)
            ok.append(sale.receipt_seq)
        except ValueError as e:
            fail.append(str(e))
        except Exception as e:                      # "database is locked" va h.k. — bo'lmasligi kerak
            errors.append(repr(e))
        finally:
            s.close()

    threads = [threading.Thread(target=sell) for _ in range(40)]
    for t in threads: t.start()
    for t in threads: t.join()

    assert not errors, errors[:3]
    assert len(ok) == 30 and len(fail) == 10
    assert sorted(ok) == list(range(1, 31))
    assert store.qty(p["id"]) == 0
    assert all("yetarli emas" in f for f in fail)


def test_concurrent_debt_payments(client, store):
    """Bir mijoz qarziga bir vaqtda 10 ta to'lov — qarz aniq kamayadi, manfiyga tushmaydi."""
    from app import crud, models, schemas
    from app.database import SessionLocal

    p = store.product(quantity=10)
    c = store.customer()
    store.sell([dict(product_id=p["id"], quantity=5)], method="nasiya", paid=0, customer_id=c["id"])   # qarz 20 000
    db = SessionLocal()
    emp_id = db.query(models.Employee.id).filter(models.Employee.username == store.username).scalar()
    db.close()
    errors, start = [], threading.Barrier(10)

    def pay():
        s = SessionLocal()
        try:
            start.wait()
            crud.create_debt_payment(s, schemas.DebtPaymentCreate(customer_id=c["id"], amount=3000), emp_id)
        except ValueError:
            pass                                    # qarzdan oshib ketadigan to'lov rad etiladi
        except Exception as e:
            errors.append(repr(e))
        finally:
            s.close()

    ts = [threading.Thread(target=pay) for _ in range(10)]
    for t in ts: t.start()
    for t in ts: t.join()
    assert not errors, errors[:3]
    debt = store.ok(store.get(f"/api/customers/{c['id']}"))["current_debt"]
    assert debt == 20000 - 6 * 3000                 # 6 tasi o'tadi (18 000), 7-si qarzdan oshadi
