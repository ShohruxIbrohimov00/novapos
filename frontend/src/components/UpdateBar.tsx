import { applyUpdate, useAppUpdate } from '@/lib/appUpdate';
import './updatebar.css';

/** "Yangi versiya tayyor" — PIN oynasi, kirish sahifasi va ilova ichida bir xil */
export function UpdateBar({ card }: { card?: boolean }) {
  const s = useAppUpdate();
  if (s === 'none') return null;
  const loading = s === 'loading';
  return (
    <div className={`update-bar${card ? ' update-bar--card' : ''}`} role="status">
      <span><i className={`fa-solid ${s === 'error' ? 'fa-triangle-exclamation' : 'fa-circle-arrow-up'}`} aria-hidden="true" />{' '}
        {loading ? 'Yangilanmoqda…' : s === 'error' ? "Yangilanmadi. Internetni tekshiring." : 'Yangi versiya tayyor'}</span>
      <button type="button" onClick={() => { void applyUpdate(); }} disabled={loading}>
        {loading ? <i className="fa-solid fa-spinner fa-spin" aria-label="Yuklanmoqda" /> : s === 'error' ? 'Qayta urinish' : 'Yangilash'}
      </button>
    </div>
  );
}
