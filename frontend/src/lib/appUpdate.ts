import { useEffect, useState } from 'react';

const CHECK_EVERY = 30 * 60 * 1000;   // kassa kun bo'yi ochiq turadi — yarim soatda bir tekshirish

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

    // Sahifa almashmasa ham tekshirish: HTML so'rovi SW orqali o'tadi va yangisi bilan solishtiriladi
    const check = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      fetch('/app/', { headers: { Accept: 'text/html' }, cache: 'no-store' }).catch(() => {});
      sw.getRegistration().then((r) => r?.update()).catch(() => {});
    };
    const t = window.setInterval(check, CHECK_EVERY);
    return () => { sw.removeEventListener('message', onMsg); window.clearInterval(t); };
  }, []);

  return { ready, apply: () => window.location.reload() };
}
