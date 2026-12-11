// Internetsiz ishlashga tayyorgarlik — ilova ochiq turganda fonda:
//  1) Asosiy ma'lumotlar oldindan keshlanadi (tovarlar, mijozlar, smena, do'kon) — sahifa hech ochilmagan
//     bo'lsa ham internet uzilganda ishlaydi. Har 15 daqiqada va internet qaytganda yangilanadi.
//  2) Internetsiz sotuvlar navbati: internet qaytganda, ilovaga qaytilganda va har daqiqada yuboriladi
//     ("online" hodisasi har doim ham kelmaydi — Wi-Fi ulangan, lekin internet yo'q holatlari).
import { api } from './api';
import { getUser, isAdmin } from './auth';
import { replaceAll } from './db';
import { pendingCount, syncOfflineSales } from './offlineSales';

const WARM_EVERY = 15 * 60_000;
const SYNC_EVERY = 60_000;
export const SYNCED_EVENT = 'nova-sales-synced';

let started = false;
let lastWarm = 0;

async function warm(force = false): Promise<void> {
  const u = getUser();
  if (!u || u.role === 'super_admin' || !navigator.onLine) return;
  if (!force && Date.now() - lastWarm < WARM_EVERY) return;
  lastWarm = Date.now();
  const urls = ['/api/stores/me', '/api/shifts/current', '/api/customers/', '/api/products/categories'];
  if (isAdmin(u)) urls.push('/api/employees/', '/api/suppliers/');
  try {
    const list = await api<unknown[]>('/api/products/', 'GET', undefined, { timeoutMs: 30000 });
    if (Array.isArray(list)) await replaceAll('products_cache', list as { id: number }[]);
  } catch { /* keyingi safar */ }
  for (const url of urls) {
    try { await api(url, 'GET', undefined, { timeoutMs: 20000 }); } catch { /* keyingi safar */ }
  }
}

async function flush(): Promise<void> {
  try {
    if (!(await pendingCount())) return;
    const sent = await syncOfflineSales();
    window.dispatchEvent(new CustomEvent(SYNCED_EVENT, { detail: sent }));
  } catch { /* IDB yo'q */ }
}

export function startOfflineCare(): void {
  if (started) return;
  started = true;
  const kick = () => { void flush(); void warm(); };
  setTimeout(() => { void flush(); void warm(true); }, 2500);     // ochilish sekinlashmasin
  window.addEventListener('online', () => { void flush(); void warm(true); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
  setInterval(() => { void flush(); }, SYNC_EVERY);
  setInterval(() => { void warm(); }, WARM_EVERY);
}
