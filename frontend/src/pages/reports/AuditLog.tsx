import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useAsync } from '@/lib/useAsync';
import { Button, EmptyState, Field, Select, Skeleton } from '@/components/ui';

interface Row {
  id: number;
  action: string;
  action_label: string;
  entity: string | null;
  entity_id: number | null;
  summary: string;
  details: Record<string, unknown> | null;
  employee_id: number | null;
  employee_name: string;
  created_at: string;
}
interface Emp { id: number; full_name: string }

// Amal guruhlari (filtr) — backenddagi "product", "sale" ... prefikslari
const GROUPS: { value: string; label: string; icon: string }[] = [
  { value: '', label: 'Hammasi', icon: 'fa-list' },
  { value: 'product', label: 'Tovar va narx', icon: 'fa-tag' },
  { value: 'stock', label: 'Qoldiq tuzatish', icon: 'fa-boxes-stacked' },
  { value: 'inventory', label: 'Inventarizatsiya', icon: 'fa-clipboard-check' },
  { value: 'supply', label: 'Kirim / qaytarish', icon: 'fa-truck-ramp-box' },
  { value: 'sale', label: 'Sotuv: chegirma, bekor, qaytarish', icon: 'fa-receipt' },
  { value: 'shift', label: 'Smena va kassa', icon: 'fa-cash-register' },
  { value: 'expense', label: 'Chiqimlar', icon: 'fa-money-bill-wave' },
  { value: 'supplier', label: "Ta'minotchi", icon: 'fa-truck' },
  { value: 'customer', label: 'Mijozlar', icon: 'fa-users' },
  { value: 'employee', label: 'Xodimlar', icon: 'fa-user-gear' },
  { value: 'auth', label: 'Kirish va parollar', icon: 'fa-key' },
  { value: 'store', label: 'Sozlamalar', icon: 'fa-sliders' },
];
const ICON = Object.fromEntries(GROUPS.map((g) => [g.value, g.icon]));
// Diqqat talab qiladigan amallar — qizil
const ALERT = new Set(['sale.cancel', 'sale.below_cost', 'product.delete', 'expense.delete', 'auth.locked', 'employee.delete']);

/** Jurnal: kim, qachon, nima qildi (faqat admin) */
export function AuditLog({ qs }: { qs: string }) {
  const [group, setGroup] = useState('');
  const [emp, setEmp] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const emps = useAsync(() => api<Emp[]>('/api/employees/'), []);
  const url = `/api/audit/?${qs}&limit=500${group ? `&action=${group}` : ''}${emp ? `&employee_id=${emp}` : ''}`;
  const list = useAsync(() => api<Row[]>(url), [url]);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (list.data ?? []).filter((r) => !t || r.summary.toLowerCase().includes(t) || r.employee_name.toLowerCase().includes(t));
  }, [list.data, q]);

  return (
    <div className="rp-section">
      <div className="au-filters">
        <Select<string> aria-label="Amal turi" bare value={group} onChange={setGroup}
                options={GROUPS.map((g) => ({ value: g.value, label: g.label, icon: g.icon }))} />
        <Select<number | null> aria-label="Xodim" bare value={emp} onChange={setEmp}
                options={[{ value: null, label: 'Hamma xodimlar' }, ...(emps.data ?? []).map((e) => ({ value: e.id, label: e.full_name }))]} />
        <Field icon="fa-magnifying-glass" type="search" aria-label="Jurnaldan qidirish" placeholder="Tovar, chek, xodim…"
               value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.error && !list.data ? (
        <EmptyState icon="fa-triangle-exclamation" title="Yuklanmadi" text={list.error.message}
                    action={<Button variant="ghost" onClick={list.reload}>Qayta urinish</Button>} />
      ) : list.loading && !list.data ? <Skeleton height={200} radius={14} /> : !rows.length ? (
        <EmptyState icon="fa-clock-rotate-left" title="Yozuv yo'q" text="Narx o'zgarishi, chek bekor qilish, qoldiq tuzatish va boshqa muhim amallar shu yerda ko'rinadi" />
      ) : (
        <ul className="au-list">
          {rows.map((r) => {
            const g = r.action.split('.')[0];
            const hasDetails = !!r.details && Object.keys(r.details).length > 0;
            return (
              <li key={r.id} className={ALERT.has(r.action) ? 'is-alert' : undefined}>
                <button type="button" className="au-row" aria-expanded={hasDetails ? open === r.id : undefined}
                        onClick={() => hasDetails && setOpen(open === r.id ? null : r.id)} disabled={!hasDetails}>
                  <span className="au-row__ico" aria-hidden="true"><i className={`fa-solid ${ICON[g] ?? 'fa-circle-info'}`} /></span>
                  <span className="au-row__main">
                    <b translate="no">{r.summary}</b>{/* yozuv matni — saqlangan tarix, asl holida */}
                    <small>{dateTime(r.created_at)} · {r.employee_name} · {r.action_label}</small>
                  </span>
                  {hasDetails && <i className={`fa-solid fa-chevron-${open === r.id ? 'up' : 'down'} au-row__chev`} aria-hidden="true" />}
                </button>
                {open === r.id && r.details && (
                  <dl className="au-details" translate="no">
                    {Object.entries(r.details).map(([k, v]) => (
                      <div key={k}><dt>{k}</dt><dd>{Array.isArray(v) && v.length === 2 ? `${fmt(v[0])} → ${fmt(v[1])}` : fmt(v)}</dd></div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const fmt = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('uz-UZ').replace(/,/g, ' ') : String(v));
