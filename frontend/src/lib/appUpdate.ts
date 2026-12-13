import { useSyncExternalStore } from 'react';

/* ═══ Yangi versiya bormi? ═══
   Ilova keshdan ochiladi (internetsiz ham), shuning uchun ekranda eski versiya turgan bo'lishi mumkin. Bu yerda
   SERVERDAGI index.html hozir ISHLAB TURGAN sahifa fayllari bilan solishtiriladi. Service Worker xabariga
   tayanmaymiz: u ilova ochilayotganda bir marta keladi va PIN oynasi turganda eshitilmay qolardi.
   Holat modulda saqlanadi — PIN oynasida topilgan yangilanish kassaga kirilgach ham ko'rinadi. */

export type UpdateState = 'none' | 'ready' | 'loading' | 'error';

const CHECK_EVERY = 30 * 60 * 1000;   // kassa kun bo'yi ochiq turadi
const MIN_GAP = 60 * 1000;            // ilovaga qaytganda — ko'pi bilan daqiqada bir
const CHECK_TIMEOUT = 10_000;
const LOAD_TIMEOUT = 60_000;

let state: UpdateState = 'none';
let lastCheck = 0;
let started = false;
const subs = new Set<() => void>();
const set = (s: UpdateState) => { state = s; subs.forEach((f) => f()); };

async function get(url: string, ms: number): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    // Accept "text/html" emas — Service Worker keshdagisini bermaydi, so'rov to'g'ri serverga boradi
    const r = await fetch(url, { cache: 'no-store', headers: { Accept: '*/*' }, signal: ctl.signal });
    if (!r.ok || r.redirected) throw new Error(String(r.status));
    return new Response(await r.blob(), { headers: r.headers });      // tanasi ham shu muddat ichida yuklansin
  } finally { clearTimeout(t); }
}

/** index.html dagi asosiy skript va uslub fayllari (nomida build belgisi bor) */
function mainFiles(doc: Document): string[] {
  return [...doc.querySelectorAll('script[type="module"][src], link[rel="stylesheet"][href]')]
    .map((e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '')
    .filter((u) => u.startsWith('/static/app/assets/'));
}

async function fetchShell(): Promise<{ html: string; headers: Headers; isNew: boolean }> {
  const r = await get('/app/', CHECK_TIMEOUT);
  const html = await r.text();
  const fresh = mainFiles(new DOMParser().parseFromString(html, 'text/html'));
  const running = new Set(mainFiles(document));
  if (!fresh.some((u) => u.endsWith('.js'))) throw new Error('shell');   // ilova sahifasi emas (masalan Wi-Fi kirish oynasi)
  return { html, headers: r.headers, isNew: fresh.some((u) => !running.has(u)) };
}

async function check(force = false): Promise<void> {
  if (state !== 'none' || !navigator.onLine || document.visibilityState !== 'visible') return;
  if (!force && Date.now() - lastCheck < MIN_GAP) return;
  lastCheck = Date.now();
  try {
    if ((await fetchShell()).isNew && state === 'none') set('ready');
  } catch { lastCheck = 0; /* internet yo'q yoki zaif — keyingi safar */ }
}

/** Yangi versiya avval TO'LIQ yuklab olinadi, keyin almashtiriladi: yarmida internet uzilsa — eskisi ishlayveradi */
export async function applyUpdate(): Promise<void> {
  if (state === 'loading') return;
  set('loading');
  try {
    const { html, headers } = await fetchShell();
    const files = [...new Set(html.match(/\/static\/app\/assets\/[^"'\s>]+/g) ?? [])];
    const names = await caches.keys();
    const statics = await Promise.all(names.filter((n) => n.startsWith('nova-static-')).map((n) => caches.open(n)));
    await Promise.all(files.map(async (u) => {
      if (await caches.match(u)) return;
      const r = await get(u, LOAD_TIMEOUT);
      await Promise.all(statics.map((c) => c.put(u, r.clone())));
    }));
    for (const n of names.filter((x) => x.startsWith('nova-pages-'))) {
      await (await caches.open(n)).put('/app/', new Response(html, { headers }));
    }
    navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
    location.reload();
  } catch { set('error'); }
}

/** Ilova ochilishi bilan (PIN oynasidan oldin) ishga tushadi */
export function startUpdateCheck(): void {
  if (started || !import.meta.env.PROD || !('caches' in window)) return;
  started = true;
  void check(true);
  window.addEventListener('online', () => { if (state === 'error') set('ready'); else void check(true); });
  document.addEventListener('visibilitychange', () => { void check(); });
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'APP_UPDATE_READY') void check(true); });
  window.setInterval(() => { void check(true); }, CHECK_EVERY);
}

export function useAppUpdate(): UpdateState {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
}
