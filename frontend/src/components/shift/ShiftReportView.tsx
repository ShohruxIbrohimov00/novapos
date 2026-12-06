import { dateTime, money } from '@/lib/format';
import type { ShiftReport } from '@/lib/shift';
import { diffLabel, shiftSections, visibleRows, type Row } from './shiftLines';
import './shift.css';

function Lines({ rows }: { rows: Row[] }) {
  return (
    <dl className="sh-lines">
      {visibleRows(rows).map(([l, v, s]) => (
        <div key={l} className={s === '=' ? 'sh-lines__total' : undefined}>
          <dt>{l}</dt>
          <dd>{s && s !== '=' ? `${s} ` : ''}{money(v, false)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Smena hisoboti: X (ochiq) yoki Z (yopilgan). Kassadagi naqd qanday hosil bo'lganini qatorma-qator ko'rsatadi. */
export function ShiftReportView({ r }: { r: ShiftReport }) {
  const diff = r.difference ?? 0;
  return (
    <div className="sh-report">
      <p className="sh-report__meta">
        {r.employee_name} · {dateTime(r.opened_at)} — {r.closed_at ? dateTime(r.closed_at) : 'hozir'}
        {r.is_auto && ' · birinchi sotuvda avtomatik ochilgan'}
      </p>

      {shiftSections(r).map((sec) => (
        <section key={sec.key} aria-labelledby={`sh-${sec.key}-${r.id}`}>
          <h3 id={`sh-${sec.key}-${r.id}`} className="sh-report__h"><i className={`fa-solid ${sec.icon}`} aria-hidden="true" /> {sec.title}</h3>
          <Lines rows={sec.rows} />
          {sec.key === 'cash' && r.counted_cash != null && (
            <div className={`sh-diff ${diff < 0 ? 'is-short' : diff > 0 ? 'is-over' : 'is-ok'}`} role="status">
              <span>Sanalgan: <b>{money(r.counted_cash)}</b></span>
              <b>{diffLabel(diff, money)}</b>
            </div>
          )}
        </section>
      ))}

      {(r.movements.length > 0 || (r.outflows?.length ?? 0) > 0) && (
        <section aria-labelledby={`sh-mv-${r.id}`}>
          <h3 id={`sh-mv-${r.id}`} className="sh-report__h"><i className="fa-solid fa-right-left" aria-hidden="true" /> Kirim-chiqim</h3>
          <ul className="sh-moves">
            {r.movements.map((m) => (
              <li key={`m${m.id}`}>
                <span>{dateTime(m.created_at).slice(11)} · {m.reason || (m.kind === 'in' ? 'Kiritildi' : 'Olindi')}</span>
                <b className={m.kind === 'in' ? 'tone-success' : 'tone-danger'}>{m.kind === 'in' ? '+' : '−'}{money(m.amount, false)}</b>
              </li>
            ))}
            {(r.outflows ?? []).map((o, i) => (
              <li key={`o${i}`}>
                <span>{dateTime(o.created_at).slice(11)} · {o.kind === 'expense' ? 'Chiqim: ' : ''}{o.reason}</span>
                <b className="tone-danger">−{money(o.amount, false)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
      {r.notes && <p className="sh-report__note"><i className="fa-solid fa-note-sticky" aria-hidden="true" /> {r.notes}</p>}
    </div>
  );
}
