import { useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import type { ShiftListItem, ShiftReport } from '@/lib/shift';
import { useAsync } from '@/lib/useAsync';
import { EmptyState, Modal, Skeleton, Button, useToast } from '@/components/ui';
import { ShiftModal } from '@/components/shift/ShiftModal';
import { ShiftReportView } from '@/components/shift/ShiftReportView';
import { ShiftPrintButton } from '@/components/shift/ShiftPrintButton';
import '@/components/shift/shift.css';

const pad = (n: number) => String(n).padStart(2, '0');
const hm = (iso: string) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const day = (iso: string) => dateTime(iso).slice(0, 5);

/** Davomiyligi: "8 soat 25 daq" */
function duration(from: string, to: string | null): string {
  const mins = Math.max(0, Math.round(((to ? new Date(to) : new Date()).getTime() - new Date(from).getTime()) / 60000));
  const h = Math.floor(mins / 60), m = mins % 60;
  return h ? `${h} soat${m ? ` ${m} daq` : ''}` : `${m} daq`;
}

/**
 * Smenalar: kim, qachon ochdi/yopdi, qancha davom etdi, qancha sotdi, kassada farq bormi.
 * Sukut — shu oy (ReportsPage). Qator bosilsa — to'liq hisobot (kassadagi naqd qanday hosil bo'lgani).
 */
export function Shifts({ qs }: { qs: string }) {
  const toast = useToast();
  const list = useAsync(() => api<ShiftListItem[]>(`/api/shifts/?${qs}&limit=500`), [qs]);
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [closing, setClosing] = useState<ShiftReport | null>(null);
  const rows = useMemo(() => list.data ?? [], [list.data]);

  const open = async (id: number) => {
    try { setReport(await api<ShiftReport>(`/api/shifts/${id}`)); }
    catch (e) { toast.show(e instanceof ApiError ? e.message : 'Yuklanmadi', 'error'); }
  };

  const t = useMemo(() => rows.reduce((s, r) => {
    const d = r.difference ?? 0;
    s.sales += r.net_sales ?? 0;
    if (d < 0) { s.short += -d; s.shortN++; } else if (d > 0) s.over += d;
    if (r.is_open) s.open++;
    return s;
  }, { sales: 0, short: 0, shortN: 0, over: 0, open: 0 }), [rows]);

  return (
    <div className="rp-section">
      <div className="sl-sum">
        <div className="sl-sum__main"><b>{money(t.sales)}</b><span>{rows.length} ta smena{t.open ? ` · ${t.open} ta ochiq` : ''}</span></div>
        {(t.short > 0 || t.over > 0) && (
          <div className="sl-sum__by">
            {t.short > 0 && <span className="tone-danger"><i className="fa-solid fa-circle-minus" aria-hidden="true" /> kamomad {money(t.short, false)} ({t.shortN} smena)</span>}
            {t.over > 0 && <span className="tone-warning"><i className="fa-solid fa-circle-plus" aria-hidden="true" /> ortiqcha {money(t.over, false)}</span>}
          </div>
        )}
      </div>

      {list.error && !list.data ? (
        <EmptyState icon="fa-triangle-exclamation" title="Yuklanmadi" text={list.error.message}
                    action={<Button variant="ghost" onClick={list.reload}>Qayta urinish</Button>} />
      ) : list.loading && !list.data ? <Skeleton height={180} radius={12} /> : !rows.length ? (
        <EmptyState icon="fa-cash-register" title="Bu davrda smena yo'q" text="Sotuvchi kassada smena ochganda shu yerda ko'rinadi" />
      ) : (
        <ul className="sf-list">
          {rows.map((r) => {
            const d = r.difference ?? 0;
            return (
              <li key={r.id}>
                <button type="button" className={`sf-row${r.is_open ? ' is-open' : ''}`} onClick={() => open(r.id)}>
                  <span className="sf-ava" aria-hidden="true">{(r.employee_name ?? '?').charAt(0).toUpperCase()}</span>
                  <span className="sf-main">
                    <span className="sf-top">
                      <b>{r.employee_name ?? '—'}</b>
                      <span className={`sf-badge ${r.is_open ? 'is-open' : 'is-closed'}`}>{r.is_open ? 'Ochiq' : 'Yopildi'}</span>
                    </span>
                    <span className="sf-time">
                      {day(r.opened_at)} · {hm(r.opened_at)} → {r.closed_at ? `${day(r.closed_at) !== day(r.opened_at) ? `${day(r.closed_at)} ` : ''}${hm(r.closed_at)}` : 'hozir'}
                      <span className="sf-dur"> · {duration(r.opened_at, r.closed_at)}</span>
                    </span>
                    <span className="sf-meta">{r.sales_count} ta chek · naqd {money(r.cash_in ?? 0, false)} · karta {money(r.card_in ?? 0, false)}</span>
                  </span>
                  <span className="sf-r">
                    <b>{money(r.net_sales, false)}</b>
                    {r.is_open
                      ? <small className="sf-diff">kassada {money(r.expected_cash, false)}</small>
                      : <small className={`sf-diff ${d < 0 ? 'is-short' : d > 0 ? 'is-over' : 'is-ok'}`}>
                          {d === 0 ? "farq yo'q" : d < 0 ? `kamomad ${money(-d, false)}` : `ortiqcha ${money(d, false)}`}
                        </small>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={!!report} onClose={() => setReport(null)} wide
             title={report ? `${report.employee_name ?? 'Smena'} · ${report.is_open ? 'joriy smena' : 'yopilgan smena'}` : ''}
             footer={<>
               {report && <ShiftPrintButton r={report} />}
               {report?.is_open && <Button variant="danger" icon="fa-lock" onClick={() => { setClosing(report); setReport(null); }}>Smenani yopish</Button>}
               <Button variant="ghost" onClick={() => setReport(null)}>Yopish</Button>
             </>}>
        {report && <ShiftReportView r={report} />}
      </Modal>
      {/* Do'kon egasi sotuvchi yopmay ketgan smenani yopadi */}
      <ShiftModal open={!!closing} shift={closing} onClose={() => { setClosing(null); list.reload(); }}
                  onChanged={(s) => { if (s) setClosing(s); }} />
    </div>
  );
}
