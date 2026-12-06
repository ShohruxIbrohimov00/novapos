// Ilovani bosh ekranga o'rnatish (PWA).
// Android/Chrome: brauzer "beforeinstallprompt" beradi — uni ushlab, o'z tugmamiz bilan chiqaramiz.
// iPhone/iPad: Apple bunday oyna bermaydi — faqat qo'lda (Ulashish → "Ekranga qo'shish").
import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** main.tsx da imkon qadar erta chaqiriladi — hodisa sahifa ochilishi bilan keladi */
export function startInstallCapture(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();               // Chrome'ning o'z kichik paneli o'rniga — bizning tugma
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => { installedNow = true; deferred = null; emit(); });
}

export type InstallPlatform = 'ios' | 'android' | 'other';

export function detectPlatform(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): InstallPlatform {
  // iPadOS 13+ o'zini "Macintosh" deb ko'rsatadi — sensorli ekrani bo'yicha ajratamiz
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

export function isStandalone(): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch { return false; }
}

export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const ev = deferred;
    if (!ev) return 'unavailable';
    deferred = null;                  // bitta hodisa faqat bir marta ishlatiladi
    emit();
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    return outcome;
  };

  return {
    installed: installedNow || isStandalone(),
    canPrompt: !!deferred,
    platform: detectPlatform(),
    install,
  };
}
