import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { hasKeyboard } from '@/lib/device';
import { forgetPin, markUnlocked, rememberPin } from '@/lib/appLock';
import { UpdateBar } from '@/components/UpdateBar';
import { PinPad } from '@/components/PinPad';
import { passwordProblem, pinProblem } from '@/lib/passwordRules';
import { isStandalone, listDevices, removeDevice, saveDevice, type DeviceCred } from '@/lib/trustedDevice';
import { useTheme } from '@/lib/theme';
import { Button, Field } from '@/components/ui';
import { formatPhone, phoneComplete, suggestUsername, TEXT, translateMessage, useLang, type Dict, type Lang } from './text';
import './auth.css';

interface TokenResp {
  access_token: string;
  user_info: { username: string; role: string } & Record<string, unknown>;
  /** Faqat o'rnatilgan ilovadan (remember_device) — shu qurilmada keyin PIN bilan kirish uchun */
  device?: { id: string; secret: string };
}

async function saveAndGo(r: TokenResp, pin?: string) {
  // Yangi kirish — shu ilova jarayonida qulf so'ralmaydi; PIN bilan kirilgan bo'lsa — internetsiz ochish uchun eslab qolinadi
  markUnlocked();
  if (pin) await rememberPin(r.user_info.username, pin);
  else if (r.user_info.username !== savedUser()) forgetPin();
  try {
    localStorage.setItem('access_token', r.access_token);
    localStorage.setItem('user_info', JSON.stringify(r.user_info));
    localStorage.setItem('saved_username', r.user_info.username);
  } catch { /* xotira yopiq */ }
  location.replace(r.user_info.role === 'super_admin' ? '/app/superadmin' : '/app/pos');
}

const savedUser = () => { try { return localStorage.getItem('saved_username') || ''; } catch { return ''; } };
const forgetUser = () => { try { localStorage.removeItem('saved_username'); } catch { /* yopiq */ } };

function tokenRole(): string | null {
  try {
    const t = localStorage.getItem('access_token');
    if (!t) return null;
    const pl = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (Date.now() >= pl.exp * 1000 - 30000) return null;
    return JSON.parse(localStorage.getItem('user_info') || '{}').role ?? 'admin';
  } catch { return null; }
}

/** Server xatosi → foydalanuvchi tilidagi xabar */
function errorText(e: unknown, t: Dict, lang: Lang, fallback: string): string {
  if (e instanceof ApiError) {
    if (e.status === 0 || e.status === 503) return t.errNetwork;
    return translateMessage(e.message, lang);
  }
  if (e instanceof TypeError) return t.errNetwork;    // fetch: tarmoq yo'q
  return fallback;
}

export function AuthPage() {
  const loc = useLocation();
  const register = loc.pathname.startsWith('/register');
  const [theme, toggleTheme] = useTheme();
  const [lang, setLang] = useLang();
  const t = TEXT[lang];

  // Allaqachon kirgan bo'lsa — to'g'ri kassaga
  useEffect(() => {
    const role = tokenRole();
    if (role) location.replace(role === 'super_admin' ? '/app/superadmin' : '/app/pos');
  }, []);

  useEffect(() => { document.title = `${register ? t.regTitle : t.loginTitle} — NovaPOS`; }, [register, t]);

  return (
    <div className="ap">
      <aside className="ap-side" aria-hidden="true">
        <a className="ap-brand ap-brand--light" href="/" tabIndex={-1}><img src="/static/img/icon-192.png?v=2" alt="" width="34" height="34" />NovaPOS</a>
        <div className="ap-side__body">
          <h2>{t.sideTitle}</h2>
          <ul>
            <li><i className="fa-solid fa-barcode" />{t.side1}</li>
            <li><i className="fa-solid fa-wifi" />{t.side2}</li>
            <li><i className="fa-solid fa-book" />{t.side3}</li>
          </ul>
        </div>
        <div className="ap-slip">
          <div className="ap-slip__row"><span>{t.slipItem}</span><span>{t.slipPrice}</span></div>
          <div className="ap-slip__row ap-slip__row--b"><span>{t.sideFoot}</span></div>
        </div>
      </aside>

      <div className="ap-main">
        <header className="ap-top">
          <a className="ap-brand ap-brand--mob" href="/"><img src="/static/img/icon-192.png?v=2" alt="" width="32" height="32" />NovaPOS</a>
          <a className="ap-home" href="/"><i className="fa-solid fa-arrow-left" aria-hidden="true" />{t.home}</a>
          <div className="ap-tools">
            <div className="ap-seg" role="group" aria-label={t.langLabel}>
              {(['uz', 'ru'] as const).map((l) => (
                <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>
              ))}
            </div>
            <button type="button" className="ap-icon" onClick={toggleTheme} aria-label={theme === 'dark' ? t.themeLight : t.themeDark}>
              <i className={`fa-solid ${theme === 'dark' ? 'fa-sun' : 'fa-moon'}`} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="ap-body">
          <div className={`ap-panel${register ? ' ap-panel--reg' : ''}`}>
            <UpdateBar card />
            {register ? <RegisterForm t={t} lang={lang} /> : <LoginForm t={t} lang={lang} />}
          </div>
        </main>
      </div>
    </div>
  );
}

/* ═══════════════════════ KIRISH ═══════════════════════ */

function LoginForm({ t, lang }: { t: Dict; lang: Lang }) {
  // O'rnatilgan ilova: shu qurilmada eslab qolingan xodimlar — PIN bilan. Brauzer: faqat login + parol.
  const app = useMemo(isStandalone, []);
  // Qulf ekranidagi "Boshqa foydalanuvchi" — darhol bo'sh login va parol (PIN oynasi emas)
  const [other] = useState(() => new URLSearchParams(location.search).has('other'));
  const [devs, setDevs] = useState<DeviceCred[]>(listDevices);
  const [who, setWho] = useState<DeviceCred | null>(() => devs[0] ?? null);
  const [mode, setMode] = useState<'pwd' | 'pin'>(devs.length && !other ? 'pin' : 'pwd');
  const remembered = useMemo(savedUser, []);
  const [user, setUser] = useState(devs.length || other ? '' : remembered);
  const [editUser, setEditUser] = useState(devs.length || other ? true : !remembered);   // eslab qolingan login — chip ko'rinishida
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [pin, setPinState] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const userRef = useRef<HTMLInputElement>(null);
  const pwdRef = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  // PIN'ning asli — ref'da: tez terilganda (ekran qayta chizilib ulgurmasdan) raqam yo'qolmaydi
  const buf = useRef('');
  const pinBusy = useRef(false);

  const setPin = (v: string) => { buf.current = v; setPinState(v); };

  // Fokus: login yo'q bo'lsa — loginga, aks holda parol/PIN'ga (telefonda klaviatura o'zi chiqmasin — faqat PIN tugmalari)
  useEffect(() => {
    if (!hasKeyboard()) return;
    if (mode === 'pin') pinRef.current?.focus();
    else if (!user) userRef.current?.focus();
    else pwdRef.current?.focus();
  }, [mode, editUser, who]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (msg: string) => {
    setErr(msg); setBusy(false); pinBusy.current = false;
    if (mode === 'pin') { setPin(''); setShake(true); setTimeout(() => setShake(false), 450); if (hasKeyboard()) pinRef.current?.focus(); }
  };

  const toPassword = (username = '') => {
    setMode('pwd'); setPin(''); setPwd('');
    setUser(username); setEditUser(!username);
  };

  const submitPin = async (p: string) => {
    if (!who || pinBusy.current) return;
    if (p.length < 4) { setErr(t.errPin); return; }
    pinBusy.current = true; setBusy(true); setErr(null);
    try {
      const r = await api<TokenResp>('/api/auth/device-login', 'POST', { device_id: who.id, device_secret: who.secret, pin_code: p });
      saveDevice(who, { ...r.user_info, full_name: String(r.user_info.full_name ?? who.full_name), store_name: String(r.user_info.store_name ?? who.store_name ?? '') }, p.length);
      await saveAndGo(r, p);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DEVICE_UNKNOWN') {
        // Qurilma bekor qilingan (parol/PIN almashgan, 5 marta xato, yoki "qurilmalardan chiqarish") — parol bilan
        removeDevice(who.username, false);
        const rest = listDevices();
        setDevs(rest); setWho(rest[0] ?? null);
        toPassword(who.username);
        setBusy(false); pinBusy.current = false;
        setErr(errorText(e, t, lang, t.errGeneric));
        return;
      }
      fail(errorText(e, t, lang, t.errGeneric));
    }
  };

  const submitPwd = async () => {
    const u = user.trim().toLowerCase();
    if (!u) { setEditUser(true); setErr(t.errUser); userRef.current?.focus(); return; }
    if (!pwd) { setErr(t.errPwd); pwdRef.current?.focus(); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api<TokenResp>('/api/auth/login', 'POST', { username: u, password: pwd, remember_device: app });
      if (r.device) saveDevice(r.device, { ...r.user_info, full_name: String(r.user_info.full_name ?? ''), store_name: String(r.user_info.store_name ?? '') });
      await saveAndGo(r);
    } catch (e) {
      fail(errorText(e, t, lang, t.errGeneric));
    }
  };

  const press = (k: string) => {
    if (pinBusy.current) return;
    setErr(null);
    if (k === 'del') { setPin(buf.current.slice(0, -1)); return; }
    if (k === 'clr') { setPin(''); return; }
    if (buf.current.length >= 8) return;
    setPin(buf.current + k);
    if (who?.pin_len && buf.current.length === who.pin_len) void submitPin(buf.current);   // PIN uzunligi ma'lum — o'zi tekshiriladi
  };

  const pick = (d: DeviceCred) => { setWho(d); setPin(''); setErr(null); };

  const forgetHere = () => {
    if (!who || !window.confirm(t.forgetAsk)) return;
    removeDevice(who.username);
    const rest = listDevices();
    setDevs(rest); setWho(rest[0] ?? null); setPin(''); setErr(null);
    if (!rest.length) toPassword();
  };

  const onPwdKey = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.('CapsLock') ?? false);

  if (mode === 'pin' && who) {
    return (
      <>
        <div className="ap-head">
          <h1>{devs.length > 1 ? t.chooseUser : t.loginTitle}</h1>
          <p>{t.pinLead}</p>
        </div>

        <form className="ap-form" onSubmit={(e) => { e.preventDefault(); void submitPin(pin); }} noValidate>
          {devs.length > 1 ? (
            <div className="ap-users" role="radiogroup" aria-label={t.chooseUser}>
              {devs.map((d) => (
                <button key={d.username} type="button" role="radio" aria-checked={d.username === who.username}
                        className="ap-users__item" onClick={() => pick(d)}>
                  <span className="ap-who__av" aria-hidden="true">{(d.full_name || d.username).trim().charAt(0).toUpperCase()}</span>
                  <span className="ap-users__name">{d.full_name || d.username}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="ap-who">
              <span className="ap-who__av" aria-hidden="true">{(who.full_name || who.username).trim().charAt(0).toUpperCase()}</span>
              <span className="ap-who__name">
                {who.full_name || who.username}
                {who.store_name && <small className="ap-who__store">{who.store_name}</small>}
              </span>
            </div>
          )}

          <div className="ap-pin">
            <label htmlFor="ap-pin-input" className="ui-field__label">{t.pin}</label>
            <div className={`ap-dots${shake ? ' is-shake' : ''}`} onClick={() => hasKeyboard() && pinRef.current?.focus()} aria-hidden="true">
              {Array.from({ length: Math.max(who.pin_len ?? 4, pin.length) }, (_, i) => <span key={i} className={i < pin.length ? 'on' : ''} />)}
            </div>
            {/* Telefonda xato tugmalar ostida ko'rinmay qolmasin — nuqtalar yonida */}
            {err && <div className="ap-err ap-err--pin" role="alert"><i className="fa-solid fa-circle-exclamation" aria-hidden="true" />{err}</div>}
            {/* Klaviaturadan yozish uchun (kompyuter); telefonda tugmalar */}
            <input id="ap-pin-input" ref={pinRef} className="ap-pin__input" type="password" inputMode="numeric" autoComplete="off"
                   value={pin} maxLength={8} readOnly={!hasKeyboard()}
                   onChange={(e) => {
                     const v = e.target.value.replace(/\D/g, '').slice(0, 8);
                     setPin(v); setErr(null);
                     if (who.pin_len && v.length === who.pin_len) void submitPin(v);
                   }} />
            <PinPad busy={busy} onKey={press} keys={['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clr', '0', 'del'].map((k) => (
              k === 'del' ? { k, label: t.pinDel, className: 'pinpad__key--fn', content: <i className="fa-solid fa-delete-left" aria-hidden="true" /> }
                : k === 'clr' ? { k, label: t.pinClear, className: 'pinpad__key--fn', content: 'C' }
                : { k, label: k }))} />
          </div>

          <Button type="submit" size="lg" block loading={busy}>{t.signIn}</Button>

          <div className="ap-links">
            <button type="button" className="ap-link" onClick={() => { toPassword(); setErr(null); }}>
              <i className="fa-solid fa-key" aria-hidden="true" /> {t.usePassword}
            </button>
            <button type="button" className="ap-link ap-link--muted" onClick={forgetHere}>{t.forgetHere}</button>
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <div className="ap-head">
        <h1>{t.loginTitle}</h1>
        <p>{t.loginLead}</p>
      </div>

      <form className="ap-form" onSubmit={(e) => { e.preventDefault(); void submitPwd(); }} noValidate>
        {editUser ? (
          <Field ref={userRef} label={t.username} icon="fa-user" placeholder={t.usernamePh} autoComplete="username"
                 autoCapitalize="none" autoCorrect="off" spellCheck={false} value={user} enterKeyHint="next"
                 onChange={(e) => { setUser(e.target.value.replace(/\s/g, '').toLowerCase()); setErr(null); }} />
        ) : (
          <div className="ap-who">
            <span className="ap-who__av" aria-hidden="true">{user.slice(0, 1).toUpperCase()}</span>
            <span className="ap-who__name">{user}</span>
            <button type="button" className="ap-link" onClick={() => { forgetUser(); setUser(''); setEditUser(true); setErr(null); }}>
              {t.otherUser}
            </button>
            {/* Parol menejeri loginni bilsin */}
            <input type="text" name="username" autoComplete="username" value={user} readOnly hidden />
          </div>
        )}

        <Field ref={pwdRef} label={t.password} icon="fa-lock" type={show ? 'text' : 'password'} autoComplete="current-password"
               value={pwd} enterKeyHint="go" hint={caps ? t.capsLock : undefined}
               onKeyUp={onPwdKey} onKeyDown={onPwdKey}
               onChange={(e) => { setPwd(e.target.value); setErr(null); }}
               trailing={
                 <button type="button" className="ap-eye" onClick={() => setShow((v) => !v)} aria-label={show ? t.hidePwd : t.showPwd} aria-pressed={show}>
                   <i className={`fa-solid ${show ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true" />
                 </button>
               } />

        {err && <div className="ap-err" role="alert"><i className="fa-solid fa-circle-exclamation" aria-hidden="true" />{err}</div>}

        <Button type="submit" size="lg" block loading={busy}>{t.signIn}</Button>

        {devs.length > 0 ? (
          <div className="ap-links">
            <button type="button" className="ap-link" onClick={() => { setMode('pin'); setWho((w) => w ?? devs[0]); setErr(null); }}>
              <i className="fa-solid fa-table-cells" aria-hidden="true" /> {t.usePin}
            </button>
          </div>
        ) : app && <p className="ap-note">{t.appNote}</p>}

        <details className="ap-forgot">
          <summary>{t.forgot}</summary>
          <p>{t.forgotText}</p>
        </details>
      </form>

      <p className="ap-alt">{t.noStore} <Link to="/register" replace>{t.openStore}</Link></p>
    </>
  );
}

/* ═══════════════════ RO'YXATDAN O'TISH ═══════════════════ */

type Avail = 'idle' | 'checking' | 'free' | 'taken' | 'format';

function RegisterForm({ t, lang }: { t: Dict; lang: Lang }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [f, setF] = useState({ store: '', name: '', phone: '', user: '', pwd: '', pin: '', pin2: '' });
  const [userTouched, setUserTouched] = useState(false);   // login qo'lda yozilmaguncha — do'kon nomidan taklif
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [avail, setAvail] = useState<Avail>('idle');
  const storeRef = useRef<HTMLInputElement>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErrs((e) => ({ ...e, [k]: '', form: '' })); };

  useEffect(() => { if (hasKeyboard()) (step === 1 ? storeRef : userRef).current?.focus(); }, [step]);

  // Login bandligi — yozish to'xtagach (0,4 s) tekshiriladi
  useEffect(() => {
    const u = f.user;
    if (!u) { setAvail('idle'); return; }
    if (!/^[a-z0-9_.]{3,30}$/.test(u)) { setAvail('format'); return; }
    setAvail('checking');
    const ctl = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/auth/username-available?u=${encodeURIComponent(u)}`, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { available: boolean; reason: string | null } | null) => {
          if (!d) { setAvail('idle'); return; }
          setAvail(d.available ? 'free' : d.reason === 'format' ? 'format' : 'taken');
        })
        .catch(() => { if (!ctl.signal.aborted) setAvail('idle'); });
    }, 400);
    return () => { window.clearTimeout(timer); ctl.abort(); };
  }, [f.user]);

  const rules = [
    { ok: f.pwd.length >= 8, label: t.rLen },
    { ok: /[A-Za-zА-Яа-яЎўҚқҒғҲҳ]/.test(f.pwd), label: t.rLetter },
    { ok: /\d/.test(f.pwd), label: t.rDigit },
  ];

  const next = () => {
    const e: Record<string, string> = {};
    if (f.store.trim().length < 2) e.store = t.errStore;
    if (f.name.trim().length < 2) e.name = t.errName;
    if (!phoneComplete(f.phone)) e.phone = t.errPhone;
    setErrs(e);
    if (Object.keys(e).length) return;
    if (!userTouched && !f.user) {
      const s = suggestUsername(f.store);
      if (s) setF((x) => ({ ...x, user: s }));
    }
    setStep(2);
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!/^[a-z0-9_.]{3,30}$/.test(f.user)) e.user = t.badFormat;
    else if (avail === 'taken') e.user = t.taken;
    const pw = passwordProblem(f.pwd, f.user); if (pw) e.pwd = translateMessage(pw, lang);
    const pn = pinProblem(f.pin); if (pn) e.pin = translateMessage(pn, lang);
    else if (f.pin !== f.pin2) e.pin2 = t.pinMismatch;
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await api<TokenResp>('/api/auth/register-store', 'POST', {
        store_name: f.store.trim(), full_name: f.name.trim(), phone: f.phone.replace(/\s/g, '') || null,
        username: f.user, password: f.pwd, pin_code: f.pin, remember_device: isStandalone(),
      });
      if (r.device) saveDevice(r.device, { ...r.user_info, full_name: String(r.user_info.full_name ?? ''), store_name: String(r.user_info.store_name ?? '') }, f.pin.length);
      await saveAndGo(r, f.pin);
    } catch (x) {
      const m = errorText(x, t, lang, t.errSave);
      const raw = x instanceof ApiError ? x.message : '';
      if (/login/i.test(raw)) { setErrs({ user: m }); if (/band/.test(raw)) setAvail('taken'); }
      else if (/^Parol|parol/i.test(raw)) setErrs({ pwd: m });
      else if (/^PIN/.test(raw)) setErrs({ pin: m });
      else setErrs({ form: m });
      setBusy(false);
    }
  };

  const userStatus =
    avail === 'checking' ? <span className="ap-st ap-st--wait"><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />{t.checking}</span>
    : avail === 'free' ? <span className="ap-st ap-st--ok"><i className="fa-solid fa-circle-check" aria-hidden="true" />{t.free}</span>
    : avail === 'taken' ? <span className="ap-st ap-st--bad"><i className="fa-solid fa-circle-xmark" aria-hidden="true" />{t.taken}</span>
    : null;

  return (
    <>
      <div className="ap-head">
        <h1>{t.regTitle}</h1>
        <p>{t.regLead}</p>
      </div>

      <ol className="ap-steps" aria-label={`${t.step} ${step} / 2`}>
        <li className={step === 1 ? 'is-on' : 'is-done'} aria-current={step === 1 ? 'step' : undefined}>
          <span>{step > 1 ? <i className="fa-solid fa-check" aria-hidden="true" /> : 1}</span>{t.step1}
        </li>
        <li className={step === 2 ? 'is-on' : undefined} aria-current={step === 2 ? 'step' : undefined}><span>2</span>{t.step2}</li>
      </ol>

      {step === 1 ? (
        <form className="ap-form" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
          <Field ref={storeRef} label={t.storeName} required icon="fa-store" placeholder={t.storeNamePh} value={f.store} error={errs.store}
                 maxLength={100} enterKeyHint="next" autoComplete="organization" onChange={(e) => set('store', e.target.value)} />
          <Field label={t.yourName} required icon="fa-user" placeholder={t.yourNamePh} value={f.name} error={errs.name}
                 maxLength={80} enterKeyHint="next" autoComplete="name" onChange={(e) => set('name', e.target.value)} />
          <Field label={`${t.phone} (${t.optional})`} icon="fa-phone" type="tel" inputMode="tel" placeholder="+998 90 123 45 67"
                 value={f.phone} error={errs.phone} maxLength={20} enterKeyHint="next" autoComplete="tel"
                 onChange={(e) => set('phone', formatPhone(e.target.value))} />
          <Button type="submit" size="lg" block>{t.next}</Button>
        </form>
      ) : (
        <form className="ap-form" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
          <Field ref={userRef} label={t.username} required icon="fa-at" placeholder={t.usernamePh} autoComplete="username"
                 autoCapitalize="none" autoCorrect="off" spellCheck={false} value={f.user} maxLength={30} enterKeyHint="next"
                 error={errs.user || (avail === 'format' && f.user ? t.badFormat : undefined)} hint={t.usernameHint}
                 onChange={(e) => { setUserTouched(true); set('user', e.target.value.toLowerCase().replace(/\s/g, '')); }}
                 trailing={userStatus} />

          <div className="ap-pwdbox">
            <Field label={t.password} required icon="fa-lock" type={show ? 'text' : 'password'} autoComplete="new-password"
                   value={f.pwd} error={errs.pwd} enterKeyHint="next"
                   onChange={(e) => set('pwd', e.target.value)}
                   trailing={
                     <button type="button" className="ap-eye" onClick={() => setShow((v) => !v)} aria-label={show ? t.hidePwd : t.showPwd} aria-pressed={show}>
                       <i className={`fa-solid ${show ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true" />
                     </button>
                   } />
            <ul id="ap-rules" className="ap-rules" aria-label={t.pwdRules}>
              {rules.map((r) => (
                <li key={r.label} className={r.ok ? 'ok' : undefined}>
                  <i className={`fa-solid ${r.ok ? 'fa-circle-check' : 'fa-circle'}`} aria-hidden="true" />{r.label}
                </li>
              ))}
            </ul>
          </div>

          <div className="ap-grid2">
            <Field label={t.pinNew} required icon="fa-table-cells" type="password" inputMode="numeric" autoComplete="off"
                   value={f.pin} error={errs.pin} maxLength={8} enterKeyHint="next"
                   onChange={(e) => set('pin', e.target.value.replace(/\D/g, '').slice(0, 8))} />
            <Field label={t.pinRepeat} required icon="fa-table-cells" type="password" inputMode="numeric" autoComplete="off"
                   value={f.pin2} maxLength={8} enterKeyHint="done"
                   error={errs.pin2 || (f.pin2.length >= f.pin.length && f.pin2 && f.pin2 !== f.pin ? t.pinMismatch : undefined)}
                   onChange={(e) => set('pin2', e.target.value.replace(/\D/g, '').slice(0, 8))}
                   trailing={f.pin2 && f.pin2 === f.pin && f.pin.length >= 4
                     ? <span className="ap-st ap-st--ok" title={t.pinMatch}><i className="fa-solid fa-circle-check" aria-hidden="true" /><span className="sr-only">{t.pinMatch}</span></span>
                     : null} />
          </div>
          <p className="ap-note">{t.pinNewHint}</p>

          {errs.form && <div className="ap-err" role="alert"><i className="fa-solid fa-circle-exclamation" aria-hidden="true" />{errs.form}</div>}

          <div className="ap-row">
            <Button type="button" variant="ghost" size="lg" icon="fa-arrow-left" onClick={() => setStep(1)} disabled={busy}>{t.back}</Button>
            <Button type="submit" size="lg" loading={busy} className="ap-grow">{t.create}</Button>
          </div>
        </form>
      )}

      <p className="ap-alt">{t.haveAccount} <Link to="/login" replace>{t.signIn}</Link></p>
    </>
  );
}
