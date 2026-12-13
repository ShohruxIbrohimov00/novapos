import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { UNIT_SHORT, type Unit } from '@/lib/products';
import { useAsync } from '@/lib/useAsync';
import { Badge, Button, EmptyState, Field, Modal, Page, Skeleton, Tabs, useConfirm, useToast } from '@/components/ui';
import { CameraScanner } from '@/components/CameraScanner';
import { UnitPills } from '@/pages/products/fields';
import './superadmin.css';

type Status = 'pending' | 'verified' | 'hidden';
type F = Status | 'all';
interface Item { id: number; barcode: string; name: string; unit_type: Unit; category_name: string | null; status: Status; locked: boolean; store_count: number; updated_at: string | null }
interface List { total: number; counts: Record<Status, number>; items: Item[] }
interface Contribution { store_id: number; store_name: string; name: string; unit_type: Unit; category_name: string | null }
interface Detail extends Item { contributions: Contribution[] }

const ST: Record<Status, { label: string; tone: 'amber' | 'green' | 'gray' }> = {
  pending: { label: 'Taklif', tone: 'amber' }, verified: { label: 'Tasdiqlangan', tone: 'green' }, hidden: { label: 'Yashirilgan', tone: 'gray' },
};
const PAGE = 50;

export function SuperCatalog() {
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState<F>('pending');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<number | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState(false);

  useEffect(() => { const t = setTimeout(() => { setQuery(q.trim()); setLimit(PAGE); }, 300); return () => clearTimeout(t); }, [q]);
  const list = useAsync(() => api<List>(`/api/superadmin/catalog?status=${f}&q=${encodeURIComponent(query)}&limit=${limit}`), [f, query, limit]);
  const c = list.data?.counts;

  const rebuild = async () => {
    const ok = await confirm({ title: "Do'konlardan yig'ish", message: "Barcha do'konlardagi shtrix-kodli tovarlar umumiy bazaga qo'shiladi (narxlar qo'shilmaydi).", confirmText: "Yig'ish" });
    if (!ok) return;
    setRebuilding(true);
    try {
      const r = await api<{ contributed: number; catalog_total: number }>('/api/superadmin/catalog/rebuild', 'POST');
      toast.show(`${r.contributed} ta tovar ko'rildi, bazada ${r.catalog_total} ta mahsulot`, 'success');
      list.reload();
    } catch (e) { toast.show(e instanceof ApiError ? e.message : 'Xatolik', 'error'); }
    finally { setRebuilding(false); }
  };

  // Ekranda ko'rinib turgan takliflarni birdaniga tasdiqlash (ro'yxat ko'zdan kechirilgach)
  const verifyShown = async () => {
    const ids = (list.data?.items ?? []).filter((x) => x.status === 'pending').map((x) => x.id);
    if (!ids.length) return;
    if (!(await confirm({ title: "Ko'rinayotganlarni tasdiqlash", message: `Ekrandagi ${ids.length} ta mahsulot nomi to'g'ri ekanini tekshirdingizmi? Ular "Tasdiqlangan" bo'ladi.`, confirmText: 'Tasdiqlash' }))) return;
    setBulk(true);
    try {
      const r = await api<{ updated: number }>('/api/superadmin/catalog/bulk', 'POST', { ids, status: 'verified' });
      toast.show(`${r.updated} ta mahsulot tasdiqlandi`, 'success');
      setLimit(PAGE); list.reload();
    } catch (e) { toast.show(e instanceof ApiError ? e.message : 'Xatolik', 'error'); }
    finally { setBulk(false); }
  };

  return (
    <Page title="Mahsulot bazasi" sub="Do'konlar shtrix-kod skanerlaganda nomi shu yerdan olinadi"
          actions={<><Button icon="fa-plus" onClick={() => setAdding(true)}>Qo'shish</Button><Button variant="ghost" icon="fa-rotate" loading={rebuilding} onClick={rebuild}>Do'konlardan yig'ish</Button></>}
          toolbar={<Tabs label="Holat" value={f} onChange={(v) => { setF(v); setLimit(PAGE); }}
                         items={[{ value: 'pending', label: 'Takliflar', count: c?.pending }, { value: 'verified', label: 'Tasdiqlangan', count: c?.verified },
                                 { value: 'hidden', label: 'Yashirilgan', count: c?.hidden }, { value: 'all', label: 'Hammasi' }]} />}>
      <div className="sa-cat-search">
        <Field label="Qidirish" icon="fa-magnifying-glass" placeholder="Nomi yoki shtrix-kodi" value={q} onChange={(e) => setQ(e.target.value)} />
        {f === 'pending' && !!list.data?.items.length && (
          <Button variant="outline" icon="fa-check-double" loading={bulk} onClick={verifyShown}>Ko'rinayotganlarni tasdiqlash ({list.data.items.length})</Button>
        )}
      </div>
      {list.loading && !list.data ? <div className="sa-cat">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={64} radius={14} />)}</div>
        : !list.data?.items.length ? <EmptyState icon="fa-database" title={query ? 'Topilmadi' : "Hozircha bo'sh"}
                                                  text={query ? undefined : "Do'konlar shtrix-kodli tovar qo'shganda shu yerda paydo bo'ladi."} />
        : <>
          <ul className="sa-cat">
            {list.data.items.map((it) => (
              <li key={it.id}>
                <button type="button" className="sa-cat__row" onClick={() => setOpen(it.id)}>
                  <span className="sa-cat__main">
                    <b>{it.name}</b>
                    <small className="pf-mono">{it.barcode} · {UNIT_SHORT[it.unit_type] ?? it.unit_type}{it.category_name ? ` · ${it.category_name}` : ''}</small>
                  </span>
                  <span className="sa-cat__meta">
                    <Badge tone={ST[it.status].tone}>{ST[it.status].label}</Badge>
                    <small>{it.store_count ? `${it.store_count} do'kon` : 'Ochiq baza'}{it.locked ? ' · qo\'lda' : ''}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {list.data.total > list.data.items.length && (
            <Button variant="ghost" block loading={list.loading} onClick={() => setLimit((l) => l + PAGE)}>
              Yana ko'rsatish ({list.data.total - list.data.items.length})
            </Button>
          )}
        </>}
      <AddModal open={adding} onClose={() => setAdding(false)} onSaved={() => list.reload()} />
      <ItemModal id={open} onClose={() => setOpen(null)} onSaved={() => list.reload()} />
    </Page>
  );
}

/** Qo'lda qo'shish: kod kamera bilan ham o'qiladi */
function AddModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const empty = { barcode: '', name: '', cat: '', unit: 'dona' as Unit };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cam, setCam] = useState(false);
  const close = () => { setCam(false); setErr(null); setF(empty); onClose(); };

  const save = async () => {
    if (!f.barcode.trim() || !f.name.trim()) { setErr('Shtrix-kod va nomini yozing'); return; }
    setBusy(true); setErr(null);
    try {
      await api('/api/superadmin/catalog', 'POST', { barcode: f.barcode.trim(), name: f.name.trim(), unit_type: f.unit, category_name: f.cat.trim() || null });
      toast.show(`${f.name.trim()} — qo'shildi`, 'success');
      setF({ ...empty, cat: f.cat });                        // ketma-ket kiritish uchun oyna ochiq, kategoriya qoladi
      onSaved();
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Saqlanmadi'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={close} title="Bazaga mahsulot qo'shish"
           footer={<><Button variant="ghost" onClick={close}>Yopish</Button><Button variant="primary" icon="fa-check" loading={busy} onClick={save}>Qo'shish</Button></>}>
      <form className="sa-cat-form" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
        <div className="sa-cat-code">
          <Field label="Shtrix-kod" inputMode="numeric" className="pf-mono" value={f.barcode} maxLength={14}
                 onChange={(e) => { setF({ ...f, barcode: e.target.value.replace(/\D/g, '') }); setErr(null); }} />
          <Button variant="outline" icon="fa-camera" onClick={() => setCam(true)}>Kamera</Button>
        </div>
        <Field label="Nomi" placeholder="Masalan: Coca-Cola 1,5 l" value={f.name} maxLength={255} onChange={(e) => { setF({ ...f, name: e.target.value }); setErr(null); }} />
        <UnitPills value={f.unit} onChange={(unit) => setF({ ...f, unit })} />
        <Field label="Kategoriya" placeholder="Ixtiyoriy" value={f.cat} maxLength={100} onChange={(e) => setF({ ...f, cat: e.target.value })} />
        {err && <div className="au-err" role="alert">{err}</div>}
        <button type="submit" hidden />
      </form>
      <CameraScanner open={cam} onClose={() => setCam(false)} onScan={(code) => { setF((x) => ({ ...x, barcode: code })); setErr(null); setCam(false); return code; }} />
    </Modal>
  );
}

function ItemModal({ id, onClose, onSaved }: { id: number | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<Detail | null>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<Unit>('dona');
  const [cat, setCat] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setD(null);
    if (id == null) return;
    let alive = true;
    api<Detail>(`/api/superadmin/catalog/${id}`).then((x) => {
      if (!alive) return;
      setD(x); setName(x.name); setUnit(x.unit_type); setCat(x.category_name ?? '');
    }).catch((e) => toast.show(e instanceof ApiError ? e.message : 'Yuklanmadi', 'error'));
    return () => { alive = false; };
  }, [id, toast]);

  const save = async (body: Record<string, unknown>, msg: string, path = '') => {
    if (!d) return;
    setBusy(true);
    try {
      await api(`/api/superadmin/catalog/${d.id}${path}`, path ? 'POST' : 'PATCH', path ? undefined : body);
      toast.show(msg, 'success');
      onSaved(); onClose();
    } catch (e) { toast.show(e instanceof ApiError ? e.message : 'Saqlanmadi', 'error'); }
    finally { setBusy(false); }
  };
  const edited = !!d && (name.trim() !== d.name || unit !== d.unit_type || (cat.trim() || null) !== d.category_name);

  return (
    <Modal open={id != null} onClose={onClose} title={d ? d.barcode : 'Mahsulot'} wide
           footer={d && <>
             {d.status !== 'hidden'
               ? <Button variant="danger-soft" icon="fa-eye-slash" disabled={busy} onClick={() => save({ status: 'hidden' }, 'Yashirildi')}>Yashirish</Button>
               : <Button variant="ghost" icon="fa-eye" disabled={busy} onClick={() => save({ status: 'pending' }, "Qayta ko'rsatiladi")}>Ko'rsatish</Button>}
             {d.locked && <Button variant="ghost" icon="fa-lock-open" disabled={busy} onClick={() => save({}, "Do'konlar takliflariga qaytarildi", '/unlock')}>Qo'lda tahrirni bekor qilish</Button>}
             <Button variant="primary" icon="fa-check" loading={busy}
                     onClick={() => save({ name: name.trim(), unit_type: unit, category_name: cat.trim() || null, status: 'verified' }, 'Tasdiqlandi')}>
               {edited ? 'Saqlash va tasdiqlash' : 'Tasdiqlash'}
             </Button>
           </>}>
      {!d ? <Skeleton height={200} radius={14} /> : (
        <div className="sa-cat-form">
          <div className="sa-cat-form__st"><Badge tone={ST[d.status].tone}>{ST[d.status].label}</Badge>
            <small className="st-muted">{d.locked ? "Qo'lda tahrirlangan — do'konlar nomni o'zgartirmaydi" : "Do'konlar ko'pchiligi yozgan nom"} · {dateTime(d.updated_at)}</small></div>
          <Field label="Nomi" value={name} onChange={(e) => setName(e.target.value)} maxLength={255} />
          <UnitPills value={unit} onChange={setUnit} />
          <Field label="Kategoriya" placeholder="Ixtiyoriy" value={cat} onChange={(e) => setCat(e.target.value)} maxLength={100} />
          <div className="pf-card__head"><span>Do'konlar qanday yozgan ({d.contributions.length})</span></div>
          <ul className="sa-list">
            {d.contributions.map((x) => (
              <li key={x.store_id}>
                <span><b>{x.name}</b><small>{x.store_name} · {UNIT_SHORT[x.unit_type] ?? x.unit_type}{x.category_name ? ` · ${x.category_name}` : ''}</small></span>
                <Button size="sm" variant="ghost" onClick={() => { setName(x.name); setUnit(x.unit_type); setCat(x.category_name ?? ''); }}>Shuni olish</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
