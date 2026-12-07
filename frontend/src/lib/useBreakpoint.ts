import { useSyncExternalStore } from 'react';

/** Ekran turi — styles/tokens.css dagi chegaralar bilan bir xil */
export type Breakpoint = 'phone' | 'tablet' | 'desktop';

/** Planshet ko'rinishi: 768+ keng ekran YOKI yotqizilgan telefon (past, lekin 560+ keng) */
export const TABLET_MQ = '(min-width: 768px), (min-width: 560px) and (max-height: 500px)';
/** Telefon (tik holat) — TABLET_MQ ning teskarisi */
export const PHONE_MQ = '(max-width: 559px), (max-width: 767px) and (min-height: 501px)';
/** Yotqizilgan telefon: past ekran — hamma narsa ixchamroq */
export const PHONE_LANDSCAPE_MQ = '(orientation: landscape) and (max-height: 500px)';
const TABLET = TABLET_MQ;
const DESKTOP = '(min-width: 1200px)';

function current(): Breakpoint {
  if (typeof window === 'undefined') return 'desktop';
  if (window.matchMedia(DESKTOP).matches) return 'desktop';
  if (window.matchMedia(TABLET).matches) return 'tablet';
  return 'phone';
}

function subscribe(cb: () => void) {
  const a = window.matchMedia(TABLET), b = window.matchMedia(DESKTOP);
  a.addEventListener('change', cb); b.addEventListener('change', cb);
  return () => { a.removeEventListener('change', cb); b.removeEventListener('change', cb); };
}

/**
 * Qaysi ekranda ekanimiz. Ko'rinish CSS bilan yetmagan joyda (masalan, kompyuterda jadval,
 * telefonda kartochka; kompyuterda yon panel, planshetda oyna) — alohida komponent tanlash uchun.
 */
export function useBreakpoint(): Breakpoint {
  return useSyncExternalStore(subscribe, current, () => 'desktop');
}

function subscribeQuery(q: string) {
  return (cb: () => void) => {
    const m = window.matchMedia(q);
    m.addEventListener('change', cb);
    return () => m.removeEventListener('change', cb);
  };
}
const subLandscape = subscribeQuery(PHONE_LANDSCAPE_MQ);

/** Telefon yotqizilganmi (past ekran) — masalan, ro'yxat va tafsilot yonma-yon ko'rsatish uchun */
export function usePhoneLandscape(): boolean {
  return useSyncExternalStore(subLandscape, () => window.matchMedia(PHONE_LANDSCAPE_MQ).matches, () => false);
}
