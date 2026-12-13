import { useEffect, useRef, type ReactNode } from 'react';
import './pinpad.css';

/**
 * PIN raqamlari — telefonning o'z qulfi kabi: barmoq TEGISHI bilan qabul qilinadi.
 *
 * Nega oddiy onClick emas: telefon "click"ni faqat barmoq ko'tarilganda va joyidan siljimagan bo'lsa yuboradi.
 * Ikki barmoq bilan tez terilganda (birinchisi ko'tarilmasdan ikkinchisi tegsa) yoki barmoq ozgina sirg'alsa
 * click umuman kelmaydi — raqam "bosilmay" qolardi. Shuning uchun telefonda touchstart tinglanadi va har bir
 * barmoq (changedTouches) alohida hisoblanadi. preventDefault — keyin keladigan click ikkinchi marta yozmasin
 * va qulf ochilgach ostidagi sahifaning tugmasini bosib yubormasin.
 * Sichqoncha, klaviatura va ekran o'quvchi (VoiceOver/TalkBack) — odatdagi onClick orqali.
 */
export interface PinKey { k: string; label: string; content?: ReactNode; className?: string }

export function PinPad({ keys, onKey, busy }: { keys: PinKey[]; onKey: (k: string) => void; busy?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef(onKey);
  cb.current = onKey;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const held = new Map<number, HTMLElement>();          // barmoq → bosib turilgan tugma

    const start = (e: TouchEvent) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        const key = (t.target as Element).closest?.<HTMLElement>('[data-k]');
        if (!key) continue;
        held.set(t.identifier, key);
        key.classList.add('is-press');
        try { navigator.vibrate?.(8); } catch { /* yo'q */ }
        cb.current(key.dataset.k!);
      }
    };
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        const key = held.get(t.identifier);
        held.delete(t.identifier);
        // Juda tez bosilganda ham yonib o'chgani ko'rinsin
        if (key) setTimeout(() => { if (![...held.values()].includes(key)) key.classList.remove('is-press'); }, 90);
      }
    };
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);

  return (
    <div className="pinpad" ref={box} role="group" aria-label="PIN raqamlari" aria-busy={busy}>
      {keys.map(({ k, label, content, className }) => (
        // disabled qo'yilmaydi: o'chirilgan tugma bosishni "yutib" yuboradi; band paytni onKey o'zi hal qiladi
        <button key={k} type="button" data-k={k} className={`pinpad__key${className ? ' ' + className : ''}`}
                aria-label={label} onClick={() => onKey(k)}>
          {content ?? k}
        </button>
      ))}
    </div>
  );
}
