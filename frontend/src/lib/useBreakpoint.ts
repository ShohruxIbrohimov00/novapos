import { useSyncExternalStore } from 'react';

/** Ekran turi — styles/tokens.css dagi chegaralar bilan bir xil */
export type Breakpoint = 'phone' | 'tablet' | 'desktop';

const TABLET = '(min-width: 768px)';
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
