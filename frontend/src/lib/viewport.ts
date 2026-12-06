/**
 * iOS bosh ekran ilovasi (PWA) uchun ekran balandligini to'g'rilash.
 *
 * iOS 26 da "Bosh ekranga qo'shish" orqali ochilgan ilovada 100dvh / 100vh va
 * `position: fixed; bottom: 0` ekran tagigacha yetmaydi: pastki menyu yuqoriroqda
 * qolib, ostida kulrang bo'shliq chiqadi va menyu yozuvlari kesiladi.
 *
 * Bosh ekran rejimida sahifa butun ekranni egallaydi, shuning uchun ekranning
 * o'zi (screen.height) ishonchli o'lcham. Uni --vvh CSS o'zgaruvchisiga yozamiz;
 * boshqa holatlarda (Safari, Android, kompyuter) CSS'dagi 100dvh qoladi.
 */
export function startViewportFix(): void {
  const nav = navigator as Navigator & { standalone?: boolean };
  const isIOS = /iP(hone|od|ad)/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const standalone = nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  if (!isIOS || !standalone) return;

  const root = document.documentElement;
  const apply = () => {
    // iOS'da screen.width/height burilishga qarab almashmaydi
    const landscape = window.matchMedia('(orientation: landscape)').matches;
    const screenH = landscape ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
    const h = Math.max(window.innerHeight, screenH);
    root.style.setProperty('--vvh', `${h}px`);
  };

  apply();
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 300));
}
