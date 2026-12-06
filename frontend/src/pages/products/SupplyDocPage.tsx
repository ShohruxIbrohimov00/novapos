import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { isAdmin } from '@/lib/auth';
import { cleanNumInput, money, parseNum, qty as fmtQty } from '@/lib/format';
import { isWeight, UNIT_SHORT, type Product, type Unit } from '@/lib/products';
import { useProducts } from '@/lib/useProducts';
import { useScanner } from '@/lib/useScanner';
import { Button, EmptyState, Field, IconButton, Page, Select, Tabs, useToast } from '@/components/ui';
import { CameraScanner } from '@/components/CameraScanner';
import { ProductSearch } from '@/pages/pos/ProductSearch';
import { CashToggle, useOpenShift } from '@/components/shift/CashToggle';
import { useSuppliers } from './data';
import type { SupplyDoc } from './docTypes';
import '../pos/pos.css';
import './products.css';
import './docs.css';

type Kind = 'in' | 'return';
type Pay = 'full' | 'part' | 'debt';
interface Line { id: number; name: string; unit: Unit; qty: string; price: string; priceOut: string; stock: number; cost: number; sell: number }
interface Draft { kind: Kind; supplier: number | null; docNo: string; lines: Line[]; pay: Pay; paid: string; method: 'naqd' | 'plastik'; fromCash?: boolean }

const DRAFT_KEY = 'supply_draft_v1';
const EMPTY: Draft = { kind: 'in', supplier: null, docNo: '', lines: [], pay: 'full', paid: '', method: 'naqd', fromCash: true };

function loadDraft(): Draft {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') }; } catch { return EMPTY; }
}

const lineTotal = (l: Line) => {
  const q = parseNum(l.qty), p = l.price === '' ? l.cost : parseNum(l.price);
  return Number.isFinite(q) && Number.isFinite(p) ? Math.round(q * p) : 0;
};

/** Kirim hujjati (nakladnoy): bitta ta'minotchidan ko'p tovar. Yoki ta'minotchiga qaytarish. */
export function SupplyDocPage() {
  const nav = useNavigate();
  const toast = useToast();
  const admin = isAdmin();
  const [params] = useSearchParams();
  const { products } = useProducts();
  const suppliers = useSuppliers();
  const [d, setD] = useState<Draft>(() => {
    const x = loadDraft();
    return params.get('return') && admin ? { ...x, kind: 'return' } : x;
  });
  const [busy, setBusy] = useState(false);
  const shift = useOpenShift();
  const [camera, setCamera] = useState(false);
  const qtyRefs = useRef(new Map<number, HTMLInputElement>());
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  // Qoralama saqlanadi — sahifadan chiqib ketsa ham yo'qolmaydi
  useEffect(() => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* yopiq */ } }, [d]);

  const add = useCallback((p: Product) => {
    setD((x) => {
      const ex = x.lines.find((l) => l.id === p.id);
      if (ex) {
        // Dona tovar qayta skanerlansa — +1; vaznli — miqdor maydoniga
        if (!isWeight(p.unit_type)) {
          const q = (parseNum(ex.qty) || 0) + 1;
          return { ...x, lines: x.lines.map((l) => (l.id === p.id ? { ...l, qty: String(q) } : l)) };
        }
        return x;
      }
      return { ...x, lines: [{ id: p.id, name: p.name, unit: p.unit_type, qty: isWeight(p.unit_type) ? '' : '1', price: '',
                               priceOut: '', stock: p.quantity, cost: p.price_in, sell: p.price_out }, ...x.lines] };
    });
    setTimeout(() => { const el = qtyRefs.current.get(p.id); el?.focus(); el?.select(); }, 30);
  }, []);

  const byCode = useCallback((code: string) => {
    const p = products.find((x) => x.barcode === code || x.short_code === code);
    if (p) add(p); else toast.show(`"${code}" kodli tovar topilmadi`, 'error');
  }, [products, add, toast]);
  useScanner(byCode);

  const setLine = (id: number, patch: Partial<Line>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const removeLine = (id: number) => setD((x) => ({ ...x, lines: x.lines.filter((l) => l.id !== id) }));

  const total = useMemo(() => d.lines.reduce((s, l) => s + lineTotal(l), 0), [d.lines]);
  const sup = suppliers.find((s) => s.id === d.supplier);
  const paidNum = d.pay === 'full' ? total : d.pay === 'debt' ? 0 : Math.round(parseNum(d.paid) || 0);
  const debt = Math.max(0, total - paidNum);
  const supDebt = sup?.current_debt ?? 0;
  const retFromDebt = Math.min(total, supDebt);

  const errors = useMemo(() => {
    const e: Record<number, string> = {};
    for (const l of d.lines) {
      const q = parseNum(l.qty);
      if (!Number.isFinite(q) || q <= 0) e[l.id] = 'Miqdorni kiriting';
      else if (!isWeight(l.unit) && q !== Math.floor(q)) e[l.id] = 'Butun son bo\'lsin';
      else if (d.kind === 'return' && q > l.stock) e[l.id] = `Omborda ${fmtQty(l.stock)} ${UNIT_SHORT[l.unit]}`;
      else if (l.price !== '' && !Number.isFinite(parseNum(l.price))) e[l.id] = 'Narx noto\'g\'ri';
    }
    return e;
  }, [d.lines, d.kind]);

  const save = async () => {
    if (!d.lines.length) { toast.show("Hujjatga tovar qo'shing", 'error'); return; }
    if (Object.keys(errors).length) { toast.show(Object.values(errors)[0], 'error'); return; }
    if (d.kind === 'return' && !d.supplier) { toast.show("Qaytarish uchun ta'minotchini tanlang", 'error'); return; }
    if (d.kind === 'in' && debt > 0 && !d.supplier) { toast.show("Qarzga olish uchun ta'minotchini tanlang", 'error'); return; }
    if (d.kind === 'in' && d.pay === 'part' && (paidNum <= 0 || paidNum >= total)) { toast.show("Qisman to'lov summasi 0 va jami orasida bo'lsin", 'error'); return; }
    setBusy(true);
    try {
      const doc = await api<SupplyDoc>('/api/stock/supplies', 'POST', {
        kind: d.kind, supplier_id: d.supplier, doc_number: d.docNo.trim() || null, payment_method: d.method,
        // Kassadan to'landi (kirim) / ta'minotchi qaytargan naqd kassaga (qaytarish)
        from_cash: (d.fromCash ?? true) && !!shift && (d.kind === 'return' ? total > retFromDebt : d.method === 'naqd' && paidNum > 0),
        paid_amount: d.kind === 'in' && admin && d.pay !== 'full' ? paidNum : null,
        items: d.lines.map((l) => ({
          product_id: l.id, quantity: parseNum(l.qty),
          price: l.price === '' ? null : parseNum(l.price),
          price_out: d.kind === 'in' && admin && l.priceOut !== '' ? parseNum(l.priceOut) : null,
        })),
      });
      toast.show(d.kind === 'in' ? `Kirim saqlandi: ${doc.items_count} xil tovar, ${money(doc.total_amount)}`
        : `Qaytarildi: ${money(doc.total_amount)}${doc.paid_amount > 0 ? ` — ta'minotchi ${money(doc.paid_amount)} naqd qaytaradi` : ''}`, 'success');
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* yopiq */ }
      setD({ ...EMPTY });
      nav('/products/supply-history?t=docs');
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : 'Saqlanmadi', 'error');
    } finally { setBusy(false); }
  };

  const clear = () => { setD({ ...EMPTY, kind: d.kind }); };

  return (
    <Page title={d.kind === 'in' ? 'Kirim hujjati' : "Ta'minotchiga qaytarish"} back={() => nav('/products/supply-history?t=docs')}
          sub={d.lines.length ? `${d.lines.length} xil tovar · qoralama saqlanadi` : undefined}>
      <div className="doc-layout">
        <section className="pf-card doc-head" aria-label="Hujjat">
          {admin && (
            <Tabs label="Hujjat turi" value={d.kind} onChange={(k: Kind) => set({ kind: k })}
                  items={[{ value: 'in', label: 'Kirim' }, { value: 'return', label: "Ta'minotchiga qaytarish" }]} />
          )}
          <div className="pf-grid2">
            <Select<number | null> label="Ta'minotchi" value={d.supplier} onChange={(v) => set({ supplier: v })}
                    placeholder={d.kind === 'return' ? 'Tanlang' : 'Tanlanmagan'} required={d.kind === 'return'}
                    options={[...(d.kind === 'in' ? [{ value: null, label: 'Tanlanmagan' }] : []),
                      ...suppliers.map((s) => ({ value: s.id, label: s.name, hint: (s.current_debt ?? 0) > 0 ? `qarz ${money(s.current_debt, false)}` : undefined }))]} />
            <Field label="Nakladnoy raqami" value={d.docNo} maxLength={50} placeholder="Ixtiyoriy" onChange={(e) => set({ docNo: e.target.value })} />
          </div>
        </section>

        <section className="pf-card doc-lines" aria-label="Tovarlar">
          <ProductSearch products={products} onPick={add} onCode={byCode} onCamera={() => setCamera(true)}
                         placeholder="Tovar qidirish yoki skanerlash" />
          {!d.lines.length ? (
            <EmptyState icon="fa-truck-ramp-box" title="Tovar qo'shilmagan" text="Shtrix-kodni skanerlang yoki nomini yozing" />
          ) : (
            <ul className="doc-list">
              {d.lines.map((l) => (
                <li key={l.id} className={`doc-line${errors[l.id] ? ' has-error' : ''}`}>
                  <div className="doc-line__top">
                    <b>{l.name}</b>
                    <small>omborda {fmtQty(l.stock)} {UNIT_SHORT[l.unit]} · tannarx {money(l.cost, false)}</small>
                    <IconButton icon="fa-xmark" label={`${l.name} — olib tashlash`} onClick={() => removeLine(l.id)} />
                  </div>
                  <div className="doc-line__fields">
                    <label><span>Miqdor, {UNIT_SHORT[l.unit]}</span>
                      <input ref={(el) => { if (el) qtyRefs.current.set(l.id, el); else qtyRefs.current.delete(l.id); }}
                             className="ui-input" inputMode="decimal" value={l.qty}
                             onChange={(e) => setLine(l.id, { qty: cleanNumInput(e.target.value, isWeight(l.unit)) })} /></label>
                    <label><span>{d.kind === 'in' ? 'Kelish narxi' : 'Qaytarish narxi'}</span>
                      <input className="ui-input" inputMode="decimal" value={l.price} placeholder={money(l.cost, false)}
                             onChange={(e) => setLine(l.id, { price: cleanNumInput(e.target.value) })} /></label>
                    {d.kind === 'in' && admin && (
                      <label><span>Sotuv narxi</span>
                        <input className="ui-input" inputMode="decimal" value={l.priceOut} placeholder={money(l.sell, false)}
                               onChange={(e) => setLine(l.id, { priceOut: cleanNumInput(e.target.value) })} /></label>
                    )}
                    <div className="doc-line__sum"><span>Summa</span><b>{money(lineTotal(l), false)}</b></div>
                  </div>
                  {errors[l.id] && <p className="doc-line__err" role="alert">{errors[l.id]}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="pf-card doc-sum" aria-label="Jami">
          <div className="doc-sum__total"><span>Jami</span><b>{money(total)}</b></div>
          {d.kind === 'in' && admin && (
            <>
              <div className="pf-seg" role="radiogroup" aria-label="To'lov">
                <button type="button" role="radio" aria-checked={d.pay === 'full'} onClick={() => set({ pay: 'full' })}>To'landi</button>
                <button type="button" role="radio" aria-checked={d.pay === 'part'} onClick={() => set({ pay: 'part' })}>Qisman</button>
                <button type="button" role="radio" aria-checked={d.pay === 'debt'} onClick={() => set({ pay: 'debt' })}>Qarzga</button>
              </div>
              {d.pay === 'part' && (
                <Field label="Hozir to'landi" money inputMode="numeric" value={d.paid}
                       onChange={(e) => set({ paid: e.target.value.replace(/\D/g, '') })} />
              )}
              {d.pay !== 'debt' && (
                <div className="pf-seg pf-seg--plain" role="radiogroup" aria-label="To'lov turi">
                  <button type="button" role="radio" aria-checked={d.method === 'naqd'} onClick={() => set({ method: 'naqd' })}>Naqd</button>
                  <button type="button" role="radio" aria-checked={d.method === 'plastik'} onClick={() => set({ method: 'plastik' })}>Plastik</button>
                </div>
              )}
              {d.pay !== 'debt' && d.method === 'naqd' && paidNum > 0 && (
                <CashToggle shift={shift} checked={d.fromCash ?? true} onChange={(v) => set({ fromCash: v })} amount={paidNum} />
              )}
              {debt > 0 && <p className="doc-sum__note is-debt">Qarzga yoziladi: <b>{money(debt)}</b>{sup ? ` (${sup.name})` : ''}</p>}
            </>
          )}
          {d.kind === 'in' && !admin && total > 0 && (
            <CashToggle shift={shift} checked={d.fromCash ?? true} onChange={(v) => set({ fromCash: v })} amount={total} />
          )}
          {d.kind === 'return' && sup && total > retFromDebt && (
            <CashToggle shift={shift} checked={d.fromCash ?? true} onChange={(v) => set({ fromCash: v })}
                        label="Ta'minotchi qaytargan naqd kassaga olindi" />
          )}
          {d.kind === 'return' && total > 0 && (
            <p className="doc-sum__note">
              {sup ? <>Qarzdan ayiriladi: <b>{money(retFromDebt)}</b>
                {total > retFromDebt && <><br />Ta'minotchi naqd qaytaradi: <b>{money(total - retFromDebt)}</b></>}</>
                : "Ta'minotchini tanlang"}
            </p>
          )}
          <Button size="lg" block icon="fa-check" loading={busy} onClick={save} disabled={!d.lines.length}>
            {d.kind === 'in' ? 'Kirimni saqlash' : 'Qaytarishni saqlash'}
          </Button>
          {d.lines.length > 0 && <Button variant="ghost" block onClick={clear}>Tozalash</Button>}
        </aside>
      </div>
      <CameraScanner open={camera} onClose={() => setCamera(false)} onScan={byCode} />
    </Page>
  );
}
