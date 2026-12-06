import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { dateTime, money, qty as fmtQty } from '@/lib/format';
import { UNIT_SHORT } from '@/lib/products';
import { useAsync } from '@/lib/useAsync';
import { Badge, Button, EmptyState, Skeleton } from '@/components/ui';
import type { SupplyDoc } from './docTypes';
import './docs.css';

/** Kirim hujjatlari va ta'minotchiga qaytarishlar (davr bo'yicha) */
export function SupplyDocsList({ start, end, q }: { start: string; end: string; q: string }) {
  const list = useAsync(() => api<SupplyDoc[]>(`/api/stock/supplies?start_date=${start}&end_date=${end}&limit=500`), [start, end]);
  const [open, setOpen] = useState<number | null>(null);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (list.data ?? []).filter((d) => !t || (d.supplier_name ?? '').toLowerCase().includes(t)
      || (d.doc_number ?? '').toLowerCase().includes(t) || (d.items ?? []).some((i) => i.product_name.toLowerCase().includes(t)));
  }, [list.data, q]);

  const incoming = rows.filter((d) => d.kind === 'in');
  const totalIn = incoming.reduce((s, d) => s + d.total_amount, 0);
  const debt = incoming.reduce((s, d) => s + d.debt_amount, 0);
  const returned = rows.filter((d) => d.kind === 'return').reduce((s, d) => s + d.total_amount, 0);

  if (list.error && !list.data) {
    return <EmptyState icon="fa-triangle-exclamation" title="Yuklanmadi" text={list.error.message}
                       action={<Button variant="ghost" onClick={list.reload}>Qayta urinish</Button>} />;
  }
  return (
    <>
      <div className="sl-sum">
        <div className="sl-sum__main"><b>{money(totalIn)}</b><span>{incoming.length} ta kirim</span></div>
        {(debt > 0 || returned > 0) && (
          <div className="sl-sum__by">
            {debt > 0 && <span className="tone-danger"><i className="fa-solid fa-hand-holding-dollar" aria-hidden="true" /> qarzga {money(debt, false)}</span>}
            {returned > 0 && <span><i className="fa-solid fa-rotate-left" aria-hidden="true" /> qaytarilgan {money(returned, false)}</span>}
          </div>
        )}
      </div>
      {list.loading && !list.data ? <Skeleton height={160} radius={14} /> : !rows.length ? (
        <EmptyState icon="fa-file-invoice" title="Bu davrda hujjat yo'q" text="«Yangi kirim» tugmasi bilan nakladnoyni kiriting" />
      ) : (
        <ul className="doc-cards">
          {rows.map((d) => (
            <li key={d.id}>
              <button type="button" className="doc-card" aria-expanded={open === d.id} onClick={() => setOpen(open === d.id ? null : d.id)}>
                <div className="doc-card__main">
                  <b>{d.kind === 'in' ? 'Kirim' : 'Qaytarish'} #{d.id}{d.doc_number ? ` · nakladnoy ${d.doc_number}` : ''}</b>
                  <small>{dateTime(d.created_at)} · {d.supplier_name ?? "Ta'minotchisiz"} · {d.items_count} xil tovar · {d.created_by_name}</small>
                </div>
                <div className="doc-card__side">
                  <b className={d.kind === 'return' ? 'tone-danger' : undefined}>{d.kind === 'return' ? '−' : ''}{money(d.total_amount, false)}</b>
                  {d.kind === 'in' && d.debt_amount > 0 && <Badge tone="red">qarz {money(d.debt_amount, false)}</Badge>}
                  {d.kind === 'return' && <Badge tone="gray">Qaytarish</Badge>}
                </div>
              </button>
              {open === d.id && d.items && (
                <div className="doc-detail">
                  <table>
                    <thead><tr><th>Tovar</th><th>Miqdor</th><th>Narx</th><th>Summa</th></tr></thead>
                    <tbody>
                      {d.items.map((i) => (
                        <tr key={`${i.product_id}-${i.product_name}`}>
                          <td>{i.product_name}{i.price_out ? <small> · sotuv {money(i.price_out, false)}</small> : null}</td>
                          <td>{fmtQty(i.quantity)} {UNIT_SHORT[i.unit_type] ?? i.unit_type}</td>
                          <td>{money(i.price, false)}</td>
                          <td>{money(i.total, false)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="doc-detail__foot">
                    {d.kind === 'in'
                      ? <><span>To'landi: <b>{money(d.paid_amount)}</b>{d.paid_amount > 0 ? ` (${d.payment_method})` : ''}</span><span>Qarzga: <b>{money(d.debt_amount)}</b></span></>
                      : <><span>Qarzdan ayirildi: <b>{money(d.debt_amount)}</b></span><span>Naqd qaytarildi: <b>{money(d.paid_amount)}</b></span></>}
                    {d.notes && <span>{d.notes}</span>}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
