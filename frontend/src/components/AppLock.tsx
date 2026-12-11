import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { getUser } from '@/lib/auth';
import { hasKeyboard } from '@/lib/device';
import { logout } from '@/lib/session';
import { checkLocal, knownPinLength, markUnlocked, MAX_OFFLINE_FAILS, needsUnlock, offlineFails, rememberPin } from '@/lib/appLock';
import { deviceFor, isStandalone, saveDevice } from '@/lib/trustedDevice';
import '@/pages/auth/auth.css';
import './applock.css';

/**
 * Ilova to'liq yopilib qayta ochilganda — avval PIN. Qulf ochilmaguncha ilova sahifalari
 * (kassa va h.k.) umuman yuklanmaydi.
 */
export function AppLockGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(needsUnlock);
  if (locked) return <LockScreen onOpen={() => setLocked(false)} />;
  return <>{children}</>;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'] as const;

function LockScreen({ onOpen }: { onOpen: () => void }) {
  const user = getUser();
  const len = knownPinLength();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const fail = (msg: string) => {
    setErr(msg); setPin(''); setBusy(false);
    setShake(true); setTimeout(() => setShake(false), 450);
    try { navigator.vibrate?.(80); } catch { /* yo'q */ }
  };

  const open = () => { markUnlocked(); onOpen(); };

  const submit = useCallback(async (p: string) => {
    if (p.length < 4) { setErr('PIN kamida 4 ta raqam'); return; }
    setBusy(true); setErr(null);
    try {
      // Yangilanishdan oldin kirilgan ilova — endi shu qurilma eslab qolinadi (keyin PIN bilan kirish)
      const enroll = !!user && isStandalone() && !deviceFor(user.username);
      const r = await api<{ ok: boolean; device?: { id: string; secret: string } }>('/api/auth/verify-pin', 'POST',
        { pin_code: p, remember_device: enroll });
      if (user && r.device) saveDevice(r.device, user, p.length);
      if (user) await rememberPin(user.username, p);
      open();
    } catch (e) {
      if (e instanceof ApiError && e.offline) {
        // Internet yo'q — shu qurilmada saqlangan PIN bilan
        if (offlineFails() >= MAX_OFFLINE_FAILS) { fail("Juda ko'p xato. Internetga ulanib, qayta urining."); return; }
        const ok = await checkLocal(p);
        if (ok) open();
        // Bu qurilmada PIN hali saqlanmagan (parol bilan kirilgan) — kassa to'xtamasin, internetsiz ochiladi;
        // internet qaytgach keyingi qulfda PIN serverda tekshirilib, saqlanadi
        else if (ok === null) open();
        else fail("PIN noto'g'ri");
        return;
      }
      fail(e instanceof Error ? e.message : "PIN noto'g'ri");
    }
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (k: (typeof KEYS)[number]) => {
    if (busy) return;
    setErr(null);
    if (k === 'del') { setPin((p) => p.slice(0, -1)); return; }
    if (k === 'ok') { void submit(pin); return; }
    if (pin.length >= 8) return;
    const next = pin + k;
    setPin(next);
    if (len && next.length === len) void submit(next);     // PIN uzunligi ma'lum — o'zi tekshiriladi
  };

  // Kompyuter klaviaturasi: raqamlar, Backspace, Enter
  useEffect(() => {
    if (!hasKeyboard()) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key as (typeof KEYS)[number]);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') press('ok');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const other = async () => {
    setLeaving(true);
    const r = await logout();
    if (!r.ok) { setLeaving(false); setErr(`${r.pending} ta oflayn sotuv hali yuborilmagan. Avval PIN bilan kirib, internetga ulaning.`); }
  };

  const name = user?.full_name || user?.username || '';
  return (
    <div className="lock" role="dialog" aria-modal="true" aria-label="Ilova qulflangan">
      <div className="lock__who">
        <img className="lock__logo" src="/static/img/icon-192.png?v=2" alt="" width="44" height="44" />
        <span className="lock__ava" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>
        <b className="lock__name">{name}</b>
        {user?.store_name && <small className="lock__store">{user.store_name}</small>}
        <p className="lock__hint">Davom etish uchun PIN kodni kiriting</p>
        <div className={`ap-dots${shake ? ' is-shake' : ''}`} aria-hidden="true">
          {Array.from({ length: Math.max(len ?? 4, pin.length) }, (_, i) => <span key={i} className={i < pin.length ? 'on' : ''} />)}
        </div>
        <p className={`lock__err${err ? ' is-on' : ''}`} role="alert">{err ?? ' '}</p>
      </div>
      <div className="lock__pad">
        <div className="ap-pad">
          {KEYS.map((k) => (
            <button key={k} type="button" disabled={busy && k !== 'del'}
                    className={`ap-key${k === 'del' ? ' ap-key--fn' : ''}${k === 'ok' ? ' lock__ok' : ''}`}
                    onClick={() => press(k)} aria-label={k === 'del' ? "Oxirgi raqamni o'chirish" : k === 'ok' ? 'Kirish' : k}>
              {k === 'del' ? <i className="fa-solid fa-delete-left" aria-hidden="true" />
                : k === 'ok' ? <i className={`fa-solid ${busy ? 'fa-spinner fa-spin' : 'fa-arrow-right'}`} aria-hidden="true" />
                : k}
            </button>
          ))}
        </div>
        <button type="button" className="ap-link lock__other" onClick={other} disabled={leaving}>
          <i className="fa-solid fa-right-from-bracket" aria-hidden="true" /> Boshqa foydalanuvchi
        </button>
      </div>
    </div>
  );
}
