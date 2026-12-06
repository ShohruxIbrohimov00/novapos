import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { isAdmin } from '@/lib/auth';
import { cleanNumInput, dateTime, money, parseNum, qty as fmtQty } from '@/lib/format';
import { isWeight, UNIT_SHORT, type Product, type Unit } from '@/lib/products';
import { useAsync } from '@/lib/useAsync';
import { useProducts } from '@/lib/useProducts';
import { useScanner } from '@/lib/useScanner';
import { Badge, Button, EmptyState, IconButton, Page, Skeleton, Tabs, useConfirm, useToast } from '@/components/ui';
import { CameraScanner } from '@/components/CameraScanner';
import { ProductSearch } from '@/pages/pos/ProductSearch';
import { INV_STATUS, type InventoryDoc, type InventoryItem } from './docTypes';
import '../pos/pos.css';
import './products.css';
import './docs.css';

type Filter = 'all' | 'short' | 'over';

/** Ro'yxat: /products/inventory */
export function InventoryListPage() {
  const nav = useNavigate();
  const toast = useToast();
  const list = useAsync(() => api<InventoryDoc[]>('/api/stock/inventories'), []);
  const [busy, setBusy] = useState(false);
  const rows = list.data ?? [];

  const create = async () => {
    setBusy(true);
    try { const d = await api<InventoryDoc>('/api/stock/inventories', 'POST', {}); nav(`/products/inventory/${d.id}`); }
    catch (e) { toast.show(e instanceof ApiError ? e.message : 'Yaratilmadi', 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Page title="Inventarizatsiya" back={() => nav('/products')}
          actions={<Button icon="fa-plus" loading={busy} onClick={create}>Yangi sanash</Button>}>
      {list.loading && !list.data ? <Skeleton height={160} radius={14} /> : !rows.length ? (
        <EmptyState icon="fa-clipboard-check" title="Inventarizatsiya yo'q"
                    text="Javonlardagi tovarlarni skanerlab sanang — tizimdagi qoldiq bilan farq va zarar darhol ko'rinadi"
                    action={<Button icon="fa-plus" loading={busy} onClick={create}>Sanashni boshlash</Button>} />
      ) : (
        <ul className="doc-cards">
          {rows.map((d) => (
            <li key={d.id}>
              <button type="button" className="doc-card" onClick={() => nav(`/products/inventory/${d.id}`)}>
                <div className="doc-card__main">
                  <b>#{d.id} · {dateTime(d.created_at)}</b>
                  <small>{d.created_by_name}{d.notes ? ` · ${d.notes}` : ''} · {d.items_count} ta tovar sanalgan</small>
                </div>
                <div className="doc-card__side">
                  <Badge tone={INV_STATUS[d.status].tone}>{INV_STATUS[d.status].label}</Badge>
                  {d.shortage_value > 0 && <small className="tone-danger">−{money(d.shortage_value, false)}</small>}
                  {d.surplus_value > 0 && <small className="tone-success">+{money(d.surplus_value, false)}</small>}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

interface Row { product_id: number; product_name: string; unit_type: Unit; expected_qty: number | null; counted: string; cost: number; saved: boolean; difference: number }

/** Sanash: /products/inventory/:id */
export function InventoryPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const admin = isAdmin();
  const { products } = useProducts();
  const [doc, setDoc] = useState<InventoryDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [pending, setPending] = useState<Row[]>([]);          // qo'shilgan, lekin hali miqdor yozilmagan (vaznli)
  const [filter, setFilter] = useState<Filter>('all');
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputs = useRef(new Map<number, HTMLInputElement>());

  const load = useCallback(async () => {
    try { setDoc(await api<InventoryDoc>(`/api/stock/inventories/${id}`)); setError(null); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Yuklanmadi'); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const draft = doc?.status === 'draft';
  const items = useMemo(() => doc?.items ?? [], [doc?.items]);
  const byId = useMemo(() => new Map(items.map((i) => [i.product_id, i])), [items]);

  const focusRow = (pid: number) => setTimeout(() => { const el = inputs.current.get(pid); el?.focus(); el?.select(); }, 30);

  const save = useCallback(async (pid: number, value: number): Promise<boolean> => {
    try {
      const d = await api<InventoryDoc>(`/api/stock/inventories/${id}/items`, 'PUT', { product_id: pid, counted_qty: value });
      setDoc(d);
      setEdits((e) => { const n = { ...e }; delete n[pid]; return n; });
      setPending((p) => p.filter((r) => r.product_id !== pid));
      return true;
    } catch (e) { toast.show(e instanceof ApiError ? e.message : 'Saqlanmadi', 'error'); return false; }
  }, [id, toast]);

  const pick = useCallback((p: Product) => {
    if (!draft) return;
    const ex = byId.get(p.id);
    if (ex) {
      // Dona tovar yana skanerlandi — +1; vaznli — miqdor maydoniga
      if (!isWeight(p.unit_type)) save(p.id, ex.counted_qty + 1); else focusRow(p.id);
      return;
    }
    // Yangi dona tovar: 1 deb saqlanadi, keyin miqdor maydoniga (qator server javobidan keyin paydo bo'ladi)
    if (!isWeight(p.unit_type)) { save(p.id, 1).then((ok) => { if (ok) focusRow(p.id); }); return; }
    setPending((l) => (l.some((r) => r.product_id === p.id) ? l
      : [{ product_id: p.id, product_name: p.name, unit_type: p.unit_type, expected_qty: null, counted: '', cost: p.price_in, saved: false, difference: 0 }, ...l]));
    focusRow(p.id);
  }, [draft, byId, save]);

  const byCode = useCallback((code: string) => {
    const p = products.find((x) => x.barcode === code || x.short_code === code);
    if (p) pick(p); else toast.show(`"${code}" kodli tovar topilmadi`, 'error');
  }, [products, pick, toast]);
  useScanner(byCode);

  const commit = (pid: number, unit: Unit) => {
    const v = edits[pid];
    if (v === undefined) return;
    const n = parseNum(v);
    if (!Number.isFinite(n) || n < 0) { toast.show("Miqdorni to'g'ri yozing", 'error'); return; }
    if (!isWeight(unit) && n !== Math.floor(n)) { toast.show('Butun son yozing', 'error'); return; }
    save(pid, n);
  };

  const remove = async (pid: number) => {
    if (pending.some((r) => r.product_id === pid)) { setPending((p) => p.filter((r) => r.product_id !== pid)); return; }
    try { setDoc(await api<InventoryDoc>(`/api/stock/inventories/${id}/items/${pid}`, 'DELETE')); }
    catch (e) { toast.show(e instanceof ApiError ? e.message : "O'chmadi", 'error'); }
  };

  const apply = async () => {
    if (!doc) return;
    const ok = await confirm({
      title: 'Inventarizatsiyani tasdiqlash',
      message: `${doc.items_count} ta tovar qoldig'i sanalgan miqdorga tuzatiladi. Kamomad: ${money(doc.shortage_value)}, ortiqcha: ${money(doc.surplus_value)}. Sanalmagan tovarlar o'zgarmaydi. Buni ortga qaytarib bo'lmaydi.`,
      confirmText: 'Tasdiqlash', cancelText: 'Orqaga',
    });
    if (!ok) return;
    setBusy(true);
    try { setDoc(await api<InventoryDoc>(`/api/stock/inventories/${id}/apply`, 'POST')); toast.show('Qoldiqlar tuzatildi', 'success'); }
    catch (e) { toast.show(e instanceof ApiError ? e.message : 'Tasdiqlanmadi', 'error'); }
    finally { setBusy(false); }
  };

  const cancel = async () => {
    const ok = await confirm({ title: 'Sanashni bekor qilish', message: "Sanalganlar saqlanmaydi, qoldiqlar o'zgarmaydi.", confirmText: 'Sanashni bekor qilish', cancelText: 'Orqaga', danger: true });
    if (!ok) return;
    try { await api(`/api/stock/inventories/${id}/cancel`, 'POST'); nav('/products/inventory'); }
    catch (e) { toast.show(e instanceof ApiError ? e.message : 'Bekor qilinmadi', 'error'); }
  };

  const rows: Row[] = useMemo(() => {
    const saved = items.map((i: InventoryItem) => ({
      product_id: i.product_id, product_name: i.product_name, unit_type: i.unit_type, expected_qty: i.expected_qty,
      counted: edits[i.product_id] ?? String(i.counted_qty), cost: i.cost_price, saved: true, difference: i.difference,
    }));
    // Hali saqlanmagan (vaznli) qatorlar ham yozilayotgan qiymatni ko'rsatsin
    const all = [...pending.map((r) => ({ ...r, counted: edits[r.product_id] ?? r.counted })), ...saved];
    return filter === 'short' ? all.filter((r) => r.saved && r.difference < 0)
      : filter === 'over' ? all.filter((r) => r.saved && r.difference > 0) : all;
  }, [items, edits, pending, filter]);

  if (error) return <Page title="Inventarizatsiya" back={() => nav('/products/inventory')}><EmptyState icon="fa-triangle-exclamation" title={error} /></Page>;
  if (!doc) return <Page title="Inventarizatsiya" back={() => nav('/products/inventory')}><Skeleton height={200} radius={14} /></Page>;

  const notCounted = Math.max(0, products.length - items.length);

  return (
    <Page title={`Inventarizatsiya #${doc.id}`} back={() => nav('/products/inventory')}
          sub={<><Badge tone={INV_STATUS[doc.status].tone}>{INV_STATUS[doc.status].label}</Badge> {dateTime(doc.created_at)} · {doc.created_by_name}</>}
          actions={draft ? <>
            <Button variant="ghost" onClick={cancel}>Bekor qilish</Button>
            {admin && <Button icon="fa-check-double" loading={busy} disabled={!items.length} onClick={apply}>Tasdiqlash</Button>}
          </> : undefined}>
      <div className="inv-sum" role="status">
        <div><span>Sanalgan</span><b>{doc.items_count} ta</b>{draft && <small>sanalmagan {notCounted} ta — o'zgarmaydi</small>}</div>
        <div><span>Kamomad</span><b className="tone-danger">−{money(doc.shortage_value, false)}</b><small>{doc.shortage_count} ta tovar</small></div>
        <div><span>Ortiqcha</span><b className="tone-success">+{money(doc.surplus_value, false)}</b><small>{doc.surplus_count} ta tovar</small></div>
      </div>
      {draft && (
        <div className="inv-search">
          <ProductSearch products={products} onPick={pick} onCode={byCode} onCamera={() => setCamera(true)}
                         placeholder="Sanalayotgan tovarni skanerlang yoki qidiring" />
          {!admin && <p className="co-hint">Sanab bo'lgach administrator tasdiqlaydi.</p>}
        </div>
      )}
      <Tabs label="Filtr" value={filter} onChange={setFilter} items={[
        { value: 'all', label: 'Hammasi', count: items.length + pending.length },
        { value: 'short', label: 'Kamomad', count: doc.shortage_count },
        { value: 'over', label: 'Ortiqcha', count: doc.surplus_count },
      ]} />
      {!rows.length ? (
        <EmptyState icon="fa-barcode" title={draft ? 'Hali hech narsa sanalmagan' : "Ro'yxat bo'sh"}
                    text={draft ? 'Tovarni skanerlang: dona tovar har skanerda +1, vaznli tovarga miqdorni yozing' : undefined} />
      ) : (
        <ul className="inv-rows">
          {rows.map((r) => {
            const tone = !r.saved ? '' : r.difference < 0 ? 'is-short' : r.difference > 0 ? 'is-over' : 'is-ok';
            return (
              <li key={r.product_id} className={`inv-row ${tone}`}>
                <div className="inv-row__main">
                  <b>{r.product_name}</b>
                  <small>tizimda {r.expected_qty == null ? '—' : `${fmtQty(r.expected_qty)} ${UNIT_SHORT[r.unit_type]}`}</small>
                </div>
                <label className="inv-row__count">
                  <span className="sr-only">{r.product_name} — sanalgan</span>
                  <input ref={(el) => { if (el) inputs.current.set(r.product_id, el); else inputs.current.delete(r.product_id); }}
                         className="ui-input" inputMode="decimal" value={r.counted} disabled={!draft} placeholder="0"
                         onChange={(e) => setEdits((x) => ({ ...x, [r.product_id]: cleanNumInput(e.target.value, isWeight(r.unit_type)) }))}
                         onBlur={() => commit(r.product_id, r.unit_type)}
                         onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(r.product_id, r.unit_type); } }} />
                  <span className="inv-row__unit">{UNIT_SHORT[r.unit_type]}</span>
                </label>
                <div className="inv-row__diff">
                  {r.saved && r.difference !== 0 ? <>
                    <b>{r.difference > 0 ? '+' : ''}{fmtQty(r.difference)}</b>
                    <small>{r.difference > 0 ? '+' : '−'}{money(Math.abs(r.difference) * r.cost, false)}</small>
                  </> : r.saved ? <i className="fa-solid fa-check" aria-label="Farq yo'q" /> : <small>yozing</small>}
                </div>
                {draft && <IconButton icon="fa-xmark" label={`${r.product_name} — sanoqdan olib tashlash`} onClick={() => remove(r.product_id)} />}
              </li>
            );
          })}
        </ul>
      )}
      <CameraScanner open={camera} onClose={() => setCamera(false)} onScan={byCode} />
    </Page>
  );
}
