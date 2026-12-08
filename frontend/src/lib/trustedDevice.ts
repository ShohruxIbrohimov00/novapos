// Eslab qolingan qurilma — o'rnatilgan ilovada (bosh ekrandan) PIN bilan kirish.
//
// Birinchi kirish login + parol bilan; server shu qurilmaga {id, secret} beradi. Keyingi kirishlar —
// qurilma kaliti + PIN (/api/auth/device-login). Kalitsiz PIN hech narsa bermaydi.
// Bitta qurilmada bir nechta xodim bo'lishi mumkin (do'kondagi umumiy planshet) — har biri alohida.
// Oddiy brauzerda (o'rnatilmagan) — faqat login + parol, hech narsa eslab qolinmaydi.

const KEY = 'nova_devices_v1';
const LAST = 'nova_device_last';

export interface DeviceCred {
  id: string;
  secret: string;
  username: string;
  full_name: string;
  store_name?: string;
  /** PIN uzunligi — shuncha raqam terilganda o'zi tekshiriladi */
  pin_len?: number;
  saved_at: number;
}

/** Bosh ekranga o'rnatilgan ilova sifatida ochilganmi */
export function isStandalone(): boolean {
  try {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true
      || window.matchMedia('(display-mode: standalone)').matches
      || window.matchMedia('(display-mode: fullscreen)').matches;
  } catch { return false; }
}

function readAll(): DeviceCred[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((d) => d && d.id && d.secret && d.username) : [];
  } catch { return []; }
}

function writeAll(list: DeviceCred[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* xotira yopiq */ }
}

/** Shu qurilmada PIN bilan kira oladigan xodimlar (oxirgi kirgan birinchi) */
export function listDevices(): DeviceCred[] {
  if (!isStandalone()) return [];
  let last = '';
  try { last = localStorage.getItem(LAST) || ''; } catch { /* yopiq */ }
  return readAll().sort((a, b) => (a.username === last ? -1 : b.username === last ? 1 : b.saved_at - a.saved_at));
}

export function deviceFor(username: string): DeviceCred | null {
  return readAll().find((d) => d.username === username) ?? null;
}

export function saveDevice(dev: { id: string; secret: string }, user: { username: string; full_name?: string; store_name?: string },
                           pinLen?: number): void {
  const prev = deviceFor(user.username);
  const list = readAll().filter((d) => d.username !== user.username);
  list.push({ id: dev.id, secret: dev.secret, username: user.username, full_name: user.full_name || user.username,
              store_name: user.store_name || undefined,
              pin_len: pinLen ?? (prev && prev.id === dev.id ? prev.pin_len : undefined), saved_at: Date.now() });
  writeAll(list.slice(-10));
  markLast(user.username);
}

export function markLast(username: string): void {
  try { localStorage.setItem(LAST, username); } catch { /* yopiq */ }
}

/** Shu qurilmadan o'chirish (server ham unutadi — internet bo'lsa) */
export function removeDevice(username: string, notifyServer = true): void {
  const d = deviceFor(username);
  writeAll(readAll().filter((x) => x.username !== username));
  if (d && notifyServer && navigator.onLine) {
    fetch('/api/auth/device/forget', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: d.id, device_secret: d.secret }),
    }).catch(() => { /* tarmoq xatosi — server baribir 5 xato PIN'dan keyin unutadi */ });
  }
}
