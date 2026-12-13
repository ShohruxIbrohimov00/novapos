import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { useAsync } from '@/lib/useAsync';
import { Badge, Button, EmptyState, Field, IconButton, Page, Skeleton, useConfirm, useToast } from '@/components/ui';
import { NumField } from '@/pages/products/fields';
import { ContactLinks } from './ContactLinks';
import './superadmin.css';

interface Month { month: string; sum: number; count: number }
interface Attention { id: number; name: string; phone: string | null; expires_at: string; days_left: number }
interface Stats {
  total_stores: number; active_stores: number; pending_requests: number; total_revenue: number;
  new_stores_month: number; selling_stores: number; catalog_total: number; revenue_months: Month[]; attention: Attention[];
}
interface Tarif { id: number; name: string; months: number; price: number }
interface PaySet { card_number: string; card_owner: string; support_phone: string }

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
const monthName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1] ?? m;

export function SuperDashboard() {
  const stats = useAsync(() => api<Stats>('/api/superadmin/stats'));
  const s = stats.data;
  if (!s && stats.error) return (
    <Page title="Boshqaruv paneli">
      <EmptyState icon="fa-triangle-exclamation" title="Yuklanmadi" text={stats.error.message} action={<Button icon="fa-rotate" onClick={stats.reload}>Qayta urinish</Button>} />
    </Page>
  );
  const [prev, cur] = s ? s.revenue_months.slice(-2) : [];
  return (
    <Page title="Boshqaruv paneli" sub="NovaPOS SuperAdmin"
          actions={<IconButton icon="fa-rotate" label="Yangilash" onClick={stats.reload} disabled={stats.loading} />}>
      {!!s?.pending_requests && (
        <Link to="/superadmin/requests" className="sa-alert">
          <i className="fa-solid fa-hourglass-half" aria-hidden="true" />
          <span><b>{s.pending_requests} ta to'lov tasdiqlashni kutmoqda</b><small>Chekni ko'rib, obunani yoqing</small></span>
          <i className="fa-solid fa-chevron-right" aria-hidden="true" />
        </Link>
      )}
      <div className="sa-kpis">
        {!s ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={104} radius={18} />) : <>
          <div className="sa-kpi"><span>Bu oy tushum</span><b>{money(cur?.sum ?? 0)}</b><small>O'tgan oy: {money(prev?.sum ?? 0)}</small></div>
          <Link to="/superadmin/stores" className="sa-kpi"><span>Obunasi faol</span><b>{s.active_stores}</b><small>Jami {s.total_stores} ta do'kon</small></Link>
          <Link to="/superadmin/stores" className="sa-kpi"><span>Hozir ishlatayotgan</span><b>{s.selling_stores}</b><small>Oxirgi 7 kunda sotuv qilgan</small></Link>
          <Link to="/superadmin/stores" className="sa-kpi"><span>Yangi do'konlar</span><b>{s.new_stores_month}</b><small>Shu oyda qo'shilgan</small></Link>
        </>}
      </div>
      <div className="sa-grid">
        {s ? <Revenue months={s.revenue_months} total={s.total_revenue} /> : <Skeleton height={260} radius={18} />}
        {s ? <NeedsAttention list={s.attention} /> : <Skeleton height={260} radius={18} />}
        <Tarifs />
        <PaymentSettings />
      </div>
    </Page>
  );
}

/** Oylik tushum: bitta qator ustunlar. Ustunga tegilsa/bosilsa — tepada o'sha oyning aniq summasi */
function Revenue({ months, total }: { months: Month[]; total: number }) {
  const [sel, setSel] = useState(months.length - 1);
  const max = Math.max(1, ...months.map((m) => m.sum));
  const m = months[sel];
  return (
    <section className="st-card" aria-labelledby="sa-rev">
      <h2 id="sa-rev" className="st-card__title"><i className="fa-solid fa-chart-column" aria-hidden="true" /> Obuna tushumi</h2>
      <div className="sa-rev__now" aria-live="polite"><b>{money(m.sum)}</b><span>{monthName(m.month)} · {m.count} ta to'lov</span></div>
      <div className="sa-rev" role="group" aria-label="Oylar bo'yicha tushum">
        {months.map((x, i) => (
          <button key={x.month} type="button" className="sa-rev__col" aria-pressed={i === sel} aria-label={`${monthName(x.month)}: ${money(x.sum)}`}
                  onClick={() => setSel(i)} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setSel(i); }}>
            <span className="sa-rev__track"><i style={{ height: x.sum ? `${Math.max(3, (x.sum / max) * 100)}%` : 0 }} /></span>
            <small>{monthName(x.month).slice(0, 3)}</small>
          </button>
        ))}
      </div>
      <p className="st-muted">Jami tushum: {money(total)}</p>
    </section>
  );
}

function NeedsAttention({ list }: { list: Attention[] }) {
  return (
    <section className="st-card" aria-labelledby="sa-att">
      <h2 id="sa-att" className="st-card__title"><i className="fa-solid fa-phone" aria-hidden="true" /> Qo'ng'iroq qilish kerak</h2>
      {!list.length ? <p className="st-muted">Yaqin 7 kunda obunasi tugaydigan do'kon yo'q.</p> : (
        <ul className="sa-list sa-att">
          {list.map((x) => (
            <li key={x.id}>
              <span><b>{x.name}</b><small className={x.days_left < 0 ? 'tone-danger' : undefined}>
                {x.days_left < 0 ? `Obuna ${dateTime(x.expires_at).slice(0, 10)} da tugagan` : x.days_left === 0 ? 'Obuna bugun tugaydi' : `Obuna ${x.days_left} kundan keyin tugaydi`}</small></span>
              <ContactLinks phone={x.phone} name={x.name} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Tarifs() {
  const toast = useToast();
  const confirm = useConfirm();
  const list = useAsync(() => api<Tarif[]>('/api/superadmin/tarifs'));
  const empty = { id: 0, name: '', months: '', price: '' };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const months = Number(f.months), price = Number(f.price);
    if (!f.name.trim() || !(months > 0) || !(price > 0)) { setErr('Nomi, oy soni va narxini yozing'); return; }
    setBusy(true); setErr(null);
    try {
      await api(`/api/superadmin/tarifs${f.id ? `/${f.id}` : ''}`, f.id ? 'PATCH' : 'POST', { name: f.name.trim(), months, price });
      toast.show(f.id ? 'Tarif saqlandi' : `"${f.name.trim()}" tarifi qo'shildi`, 'success');
      setF(empty); list.reload();
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Saqlanmadi'); }
    finally { setBusy(false); }
  };
  const del = async (t: Tarif) => {
    if (!(await confirm({ title: 'Tarifni o\'chirish', message: `"${t.name}" o'chirilsinmi?`, confirmText: "O'chirish", danger: true }))) return;
    try { await api(`/api/superadmin/tarifs/${t.id}`, 'DELETE'); toast.show("O'chirildi", 'success'); if (f.id === t.id) setF(empty); list.reload(); }
    catch (e) { toast.show(e instanceof ApiError ? e.message : "O'chirilmadi", 'error'); }
  };

  // Uzoq muddatli tarif 1 oylikka nisbatan qancha arzon — do'kon egasiga aytish uchun
  const base = list.data?.find((t) => t.months === 1)?.price;
  const saving = (t: Tarif) => (base && t.months > 1 ? Math.round((1 - t.price / t.months / base) * 100) : 0);

  return (
    <section className="st-card" aria-labelledby="sa-tarifs">
      <h2 id="sa-tarifs" className="st-card__title"><i className="fa-solid fa-tags" aria-hidden="true" /> Tariflar</h2>
      {list.loading && !list.data ? <Skeleton height={80} radius={12} /> : !list.data?.length ? <p className="st-muted">Tarif yo'q — do'konlar to'lov qila olmaydi. Birinchisini qo'shing.</p> : (
        <ul className="sa-list">
          {list.data.map((t) => (
            <li key={t.id} className={f.id === t.id ? 'is-edit' : undefined}>
              <span><b>{t.name} {saving(t) > 0 && <Badge tone="green">{saving(t)}% arzon</Badge>}</b><small>{t.months} oy · oyiga {money(t.price / t.months, false)}</small></span>
              <b>{money(t.price)}</b>
              <IconButton icon="fa-pen" label={`${t.name} — tahrirlash`} onClick={() => { setErr(null); setF({ id: t.id, name: t.name, months: String(t.months), price: String(t.price) }); }} />
              <IconButton icon="fa-trash-can" label={`${t.name} — o'chirish`} className="inv-danger-icon" onClick={() => del(t)} />
            </li>
          ))}
        </ul>
      )}
      <form className="sa-tarif-form" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
        <Field label="Nomi" placeholder="Masalan: 3 oy" value={f.name} onChange={(e) => { setF({ ...f, name: e.target.value }); setErr(null); }} maxLength={40} />
        <NumField label="Oy" decimals={false} value={f.months} onValue={(v) => { setF({ ...f, months: v }); setErr(null); }} placeholder="1" maxLength={3} />
        <NumField label="Narx" isMoney decimals={false} value={f.price} onValue={(v) => { setF({ ...f, price: v }); setErr(null); }} placeholder="99000" />
        <Button type="submit" icon={f.id ? 'fa-check' : 'fa-plus'} loading={busy}>{f.id ? 'Saqlash' : "Qo'shish"}</Button>
      </form>
      {!!f.id && <Button variant="ghost" size="sm" onClick={() => { setF(empty); setErr(null); }}>Tahrirni bekor qilish</Button>}
      {err && <div className="au-err" role="alert">{err}</div>}
    </section>
  );
}

function PaymentSettings() {
  const toast = useToast();
  const data = useAsync(() => api<PaySet>('/api/superadmin/settings/payment'));
  const [f, setF] = useState<PaySet>({ card_number: '', card_owner: '', support_phone: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data.data) setF(data.data); }, [data.data]);

  const save = async () => {
    if (f.card_number.replace(/\D/g, '').length < 16) { toast.show('Karta raqami 16 ta raqam', 'error'); return; }
    setBusy(true);
    try { await api('/api/superadmin/settings/payment', 'PATCH', f); toast.show("To'lov ma'lumotlari saqlandi", 'success'); data.reload(); }
    catch (e) { toast.show(e instanceof ApiError ? e.message : 'Saqlanmadi', 'error'); }
    finally { setBusy(false); }
  };
  const fmtCard = (v: string) => v.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');

  return (
    <section className="st-card" aria-labelledby="sa-pay">
      <h2 id="sa-pay" className="st-card__title"><i className="fa-solid fa-credit-card" aria-hidden="true" /> To'lov qabul qilish</h2>
      <p className="st-muted">Do'konlar obuna uchun shu kartaga pul o'tkazadi va chek rasmini yuboradi.</p>
      <form className="pf-form" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
        <Field label="Karta raqami" inputMode="numeric" className="pf-mono" value={f.card_number} onChange={(e) => setF({ ...f, card_number: fmtCard(e.target.value) })} />
        <Field label="Karta egasi" value={f.card_owner} onChange={(e) => setF({ ...f, card_owner: e.target.value.toUpperCase() })} maxLength={60} />
        <Field label="Yordam telefoni" type="tel" value={f.support_phone} onChange={(e) => setF({ ...f, support_phone: e.target.value })} maxLength={20} />
        <Button type="submit" icon="fa-check" loading={busy}>Saqlash</Button>
      </form>
    </section>
  );
}
