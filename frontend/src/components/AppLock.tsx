import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { getUser } from '@/lib/auth';
import { hasKeyboard } from '@/lib/device';
import { logout } from '@/lib/session';
import { checkLocal, forgetPin, knownPinLength, markUnlocked, MAX_OFFLINE_FAILS, needsUnlock, offlineFails, rememberPin } from '@/lib/appLock';
import { deviceFor, isStandalone, saveDevice } from '@/lib/trustedDevice';
import { PinPad, type PinKey } from './PinPad';
import { UpdateBar } from './UpdateBar';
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

const digits = (a: string[]): PinKey[] => a.map((k) => ({ k, label: k }));

function LockScreen({ onOpen }: { onOpen: () => void }) {
  const user = getUser();
  const len = knownPinLength();
  // Terilgan PIN'ning asli — ref'da: raqamlar ekran qayta chizilishidan tezroq kelsa ham bittasi yo'qolmaydi
  const buf = useRef('');
  const busyRef = useRef(false);
  const [count, setCount] = useState(0);
  const [busy, setBusyState] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const put = (v: string) => { buf.current = v; setCount(v.length); };
  const setBusy = (v: boolean) => { busyRef.current = v; setBusyState(v); };

  const fail = (msg: string) => {
    setErr(msg); put(''); setBusy(false);
    setShake(true); setTimeout(() => setShake(false), 450);
    try { navigator.vibrate?.(80); } catch { /* yo'q */ }
  };

  const open = () => { markUnlocked(); onOpen(); };

  const askServer = async (p: string) => {
    // Yangilanishdan oldin kirilgan ilova — endi shu qurilma eslab qolinadi (keyin PIN bilan kirish)
    const enroll = !!user && isStandalone() && !deviceFor(user.username);
    const r = await api<{ ok: boolean; device?: { id: string; secret: string } }>('/api/auth/verify-pin', 'POST',
      { pin_code: p, remember_device: enroll });
    if (user && r.device) saveDevice(r.device, user, p.length);
  };

  const submit = async (p: string) => {
    if (busyRef.current) return;
    if (p.length < 4) { setErr('PIN kamida 4 ta raqam'); return; }
    setBusy(true); setErr(null);

    // Avval shu qurilmadagi (tuzlangan xesh) PIN bilan — internet sekin bo'lsa ham darhol ochiladi.
    // Huquqlarni server baribir har so'rovda tekshiradi; PIN boshqa joyda almashgan bo'lsa — mahalliy nusxa
    // o'chiriladi va keyingi safar faqat server tasdiqlaydi.
    const blocked = offlineFails() >= MAX_OFFLINE_FAILS;
    const local = blocked ? false : await checkLocal(p);
    if (local) {
      open();
      askServer(p).catch((e) => { if (e instanceof ApiError && !e.offline && e.status === 400) forgetPin(); });
      return;
    }
    try {
      await askServer(p);
      if (user) await rememberPin(user.username, p);
      open();
    } catch (e) {
      if (e instanceof ApiError && e.offline) {
        if (blocked) fail("Juda ko'p xato. Internetga ulanib, qayta urining.");
        // Bu qurilmada PIN hali saqlanmagan (parol bilan kirilgan) — kassa to'xtamasin, internetsiz ochiladi;
        // internet qaytgach keyingi qulfda PIN serverda tekshirilib, saqlanadi
        else if (local === null) open();
        else fail("PIN noto'g'ri");
        return;
      }
      fail(e instanceof Error ? e.message : "PIN noto'g'ri");
    }
  };

  const press = (k: string) => {
    if (busyRef.current) return;
    setErr(null);
    if (k === 'del') { put(buf.current.slice(0, -1)); return; }
    if (k === 'ok') { void submit(buf.current); return; }
    if (buf.current.length >= 8) return;
    put(buf.current + k);
    if (len && buf.current.length === len) void submit(buf.current);     // PIN uzunligi ma'lum — o'zi tekshiriladi
  };

  // Kompyuter klaviaturasi: raqamlar, Backspace, Enter
  useEffect(() => {
    if (!hasKeyboard()) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') press('ok');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const other = async () => {
    setLeaving(true);
    const r = await logout({ otherUser: true });
    if (!r.ok) { setLeaving(false); setErr(`${r.pending} ta oflayn sotuv hali yuborilmagan. Avval PIN bilan kirib, internetga ulaning.`); }
  };

  const name = user?.full_name || user?.username || '';
  return (
    <div className="lock" role="dialog" aria-modal="true" aria-label="Ilova qulflangan">
      <div className="lock__who">
        <UpdateBar card />
        <img className="lock__logo" src="/static/img/icon-192.png?v=2" alt="" width="44" height="44" />
        <span className="lock__ava" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>
        <b className="lock__name">{name}</b>
        {user?.store_name && <small className="lock__store">{user.store_name}</small>}
        <p className="lock__hint">Davom etish uchun PIN kodni kiriting</p>
        <div className={`ap-dots${shake ? ' is-shake' : ''}`} aria-hidden="true">
          {Array.from({ length: Math.max(len ?? 4, count) }, (_, i) => <span key={i} className={i < count ? 'on' : ''} />)}
        </div>
        <p className={`lock__err${err ? ' is-on' : ''}`} role="alert">{err ?? ' '}</p>
      </div>
      <div className="lock__pad">
        <PinPad busy={busy} onKey={press} keys={[
          ...digits(['1', '2', '3', '4', '5', '6', '7', '8', '9']),
          { k: 'del', label: "Oxirgi raqamni o'chirish", className: 'pinpad__key--fn', content: <i className="fa-solid fa-delete-left" aria-hidden="true" /> },
          ...digits(['0']),
          { k: 'ok', label: 'Kirish', className: 'pinpad__key--ok', content: <i className={`fa-solid ${busy ? 'fa-spinner fa-spin' : 'fa-arrow-right'}`} aria-hidden="true" /> },
        ]} />
        <button type="button" className="ap-link lock__other" onClick={other} disabled={leaving}>
          <i className={`fa-solid ${leaving ? 'fa-spinner fa-spin' : 'fa-right-from-bracket'}`} aria-hidden="true" /> Boshqa foydalanuvchi
        </button>
      </div>
    </div>
  );
}
