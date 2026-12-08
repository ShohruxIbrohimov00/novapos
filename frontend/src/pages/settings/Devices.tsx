import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { Button, Field, Modal, Spinner, useToast } from '@/components/ui';

export interface DeviceSession {
  id: string;
  device: string;
  label: string | null;
  ip: string | null;
  created_at: string | null;
  last_seen_at: string | null;
  current: boolean;
  /** Eslab qolingan qurilma — PIN bilan kiradi (chiqarilsa PIN ham bekor bo'ladi) */
  remembered?: boolean;
}

function deviceIcon(d: string): string {
  if (/iPhone|Android/.test(d)) return 'fa-mobile-screen';
  if (/iPad/.test(d)) return 'fa-tablet-screen-button';
  if (/Windows|Mac|Linux/.test(d)) return 'fa-laptop';
  return 'fa-circle-question';
}

/** "Boshqa qurilmalardan chiqish": faol qurilmalar ro'yxati, tanlab chiqarish, login paroli bilan tasdiq */
export function DevicesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [list, setList] = useState<DeviceSession[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setList(null); setLoadErr(null);
    try {
      const r = await api<{ sessions: DeviceSession[] }>('/api/auth/sessions');
      setList(r.sessions);
    } catch (e) { setLoadErr(e instanceof ApiError ? e.message : "Ro'yxat yuklanmadi"); }
  };
  useEffect(() => { if (open) { setSel(new Set()); setPw(''); setErr(null); load(); } }, [open]);

  const others = (list ?? []).filter((s) => !s.current);
  const allSel = others.length > 0 && others.every((s) => sel.has(s.id));
  const toggle = (id: string) => setSel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSel(allSel ? new Set() : new Set(others.map((s) => s.id)));

  const submit = async () => {
    if (!sel.size) { setErr('Chiqariladigan qurilmani tanlang'); return; }
    if (!pw) { setErr('Tasdiqlash uchun login parolingizni yozing'); return; }
    setBusy(true);
    try {
      const r = await api<{ message: string; revoked: number }>('/api/auth/sessions/revoke', 'POST', { password: pw, session_ids: [...sel] });
      toast.show(r.message, 'success');
      setSel(new Set()); setPw(''); setErr(null);
      await load();
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Bajarilmadi'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Faol qurilmalar"
           footer={<><Button variant="ghost" onClick={onClose}>Yopish</Button>
             <Button variant="danger" icon="fa-right-from-bracket" loading={busy} disabled={!sel.size} onClick={submit}>
               {sel.size ? `Chiqarish (${sel.size})` : 'Chiqarish'}
             </Button></>}>
      <div className="dv">
        <p className="dv__lead">Hisobingizga kirilgan qurilmalar. Tanlanganlaridan chiqariladi — ular qaytadan login qilishi kerak bo'ladi.</p>
        {loadErr ? (
          <div className="dv__err">{loadErr} <Button size="sm" variant="ghost" icon="fa-rotate" onClick={load}>Qayta</Button></div>
        ) : !list ? (
          <div className="dv__loading"><Spinner /></div>
        ) : (
          <>
            {others.length > 1 && (
              <label className="dv__all">
                <input type="checkbox" checked={allSel} onChange={toggleAll} /> Hammasini tanlash ({others.length})
              </label>
            )}
            <ul className="dv__list">
              {list.map((s) => (
                <li key={s.id}>
                  <label className={`dv__item${s.current ? ' is-current' : ''}${sel.has(s.id) ? ' is-sel' : ''}`}>
                    {s.current
                      ? <span className="dv__check" aria-hidden="true" />
                      : <input type="checkbox" className="dv__check" checked={sel.has(s.id)} onChange={() => toggle(s.id)} aria-label={s.device} />}
                    <i className={`fa-solid ${deviceIcon(s.device)} dv__ico`} aria-hidden="true" />
                    <span className="dv__main">
                      <b>{s.label || s.device}{s.current && <span className="dv__tag">Shu qurilma</span>}{s.remembered && <span className="dv__tag dv__tag--pin" title="Bu qurilmada PIN kod bilan kiriladi">PIN</span>}</b>
                      <small>{s.label ? `${s.device} · ` : ''}{s.current ? 'Hozir faol' : `Oxirgi faollik: ${dateTime(s.last_seen_at)}`}{s.ip ? ` · ${s.ip}` : ''}</small>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {!others.length && <p className="dv__empty">Boshqa qurilmalar yo'q — faqat shu qurilmada kirilgan.</p>}
            {others.length > 0 && (
              <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
                <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true" />
                <Field label="Login parolingiz (tasdiqlash)" type="password" autoComplete="current-password"
                       value={pw} error={err} onChange={(e) => { setPw(e.target.value); setErr(null); }} />
              </form>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
