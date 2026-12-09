import { useEffect, useState } from 'react';

const CHECK_EVERY = 10 * 60 * 1000;   // kassa kun bo'yi ochiq turadi — 10 daqiqada bir tekshirish
const MIN_GAP = 60 * 1000;            // ilova tez-tez ochilib-yopilsa ham daqiqada bir martadan ko'p emas

/**
 * Yangi versiya chiqqanini bildiradi.
 * Service Worker sahifani keshdan beradi va fonda yangisini yuklaydi; yangi build fayllari kelsa,
 * hammasi keshga tushgach APP_UPDATE_READY yuboradi. Shundan keyin qayta yuklash — darhol yangi versiya.
 */
export function useAppUpdate(): { ready: boolean; apply: () => void } {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const onMsg = (e: MessageEvent) => { if (e.data?.type === 'APP_UPDATE_READY') setReady(true); };
    sw.addEventListener('message', onMsg);
    // Sahifani boshqarayotgan SW almashdi (yangi versiya o'rnatildi) — sahifa hali eski kodda
    const hadController = !!sw.controller;
    const onChange = () => { if (hadController) setReady(true); };
    sw.addEventListener('controllerchange', onChange);

    // Sahifa almashmasa ham tekshirish: HTML so'rovi SW orqali o'tadi va yangisi bilan solishtiriladi;
    // sw.js o'zgargan bo'lsa — yangi SW o'rnatiladi
    let lastCheck = 0;
    const check = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (Date.now() - lastCheck < MIN_GAP) return;
      lastCheck = Date.now();
      fetch('/app/', { headers: { Accept: 'text/html' }, cache: 'no-store' }).catch(() => {});
      sw.getRegistration().then((r) => r?.update()).catch(() => {});
    };
    check();
    // iPhone ilovasi yopilmaydi, fonda "uxlaydi" — qayta ochilganda (ekranga qaytganda) darhol tekshiriladi
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    const t = window.setInterval(check, CHECK_EVERY);
    return () => {
      sw.removeEventListener('message', onMsg);
      sw.removeEventListener('controllerchange', onChange);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      window.clearInterval(t);
    };
  }, []);

  return { ready, apply: () => window.location.reload() };
}
