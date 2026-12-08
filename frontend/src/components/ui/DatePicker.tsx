import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { PHONE_MQ } from '@/lib/useBreakpoint';
import { createPortal } from 'react-dom';

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
const MONTHS_GEN = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const WEEK = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
const MOBILE = PHONE_MQ;

const pad = (n: number) => String(n).padStart(2, '0');
/** Date → "YYYY-MM-DD" (mahalliy vaqt) */
export const toISODate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string | undefined | null): Date | null => {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Bugun 00:00 — sanalar soatsiz solishtiriladi (aks holda "Bugun" max dan keyin deb o'chib qoladi) */
const todayStart = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
/** "21-noyabr, 2026" */
export const humanDate = (s: string) => { const d = parse(s); return d ? `${d.getDate()}-${MONTHS_GEN[d.getMonth()]}, ${d.getFullYear()}` : ''; };

export interface DatePickerProps {
  /** "YYYY-MM-DD" yoki "" */
  value: string;
  onChange: (value: string) => void;
  label?: string;
  min?: string;
  max?: string;
  placeholder?: string;
  id?: string;
  hint?: string;
  error?: string | null;
  disabled?: boolean;
  'aria-label'?: string;
}

/**
 * Sana tanlash (oddiy <input type="date"> o'rniga): o'zbekcha oylar, dushanbadan boshlanadigan hafta,
 * "Bugun"/"Kecha", klaviatura: ← → ↑ ↓ — kun, PageUp/PageDown — oy, Enter — tanlash, Esc — yopish.
 * Kompyuter/planshet — maydon ostida, telefon — pastdan chiqadigan varaq.
 */
export function DatePicker({ value, onChange, label, min, max, placeholder = 'Sanani tanlang', id, hint, error, disabled, ...aria }: DatePickerProps) {
  const auto = useId();
  const fid = id ?? auto;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const selected = parse(value);
  const minD = parse(min), maxD = parse(max);
  const [focus, setFocus] = useState<Date>(() => selected ?? todayStart());
  const view = new Date(focus.getFullYear(), focus.getMonth(), 1);

  const isDisabled = useCallback((d: Date) => (!!minD && d < minD) || (!!maxD && d > maxD), [minD, maxD]);

  const days = useMemo(() => {
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const shift = (first.getDay() + 6) % 7;                         // dushanba = 0
    return Array.from({ length: 42 }, (_, i) => addDays(first, i - shift));
  }, [view.getFullYear(), view.getMonth()]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = useCallback((refocus = true) => { setOpen(false); if (refocus) triggerRef.current?.focus({ preventScroll: true }); }, []);
  const openCal = () => {
    if (disabled) return;
    setMobile(window.matchMedia(MOBILE).matches);
    setFocus(selected ?? (maxD && todayStart() > maxD ? maxD : todayStart()));
    setOpen(true);
  };
  const pick = (d: Date) => { if (isDisabled(d)) return; onChange(toISODate(d)); close(); };

  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const W = 312, H = 380;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8));
    const vh = window.innerHeight;
    if (vh - r.bottom >= H) setPos({ left, top: r.bottom + 6 });
    else if (r.top > H) setPos({ left, bottom: vh - r.top + 6 });
    // Past ekran (yotqizilgan telefon): tepada ham, pastda ham sig'maydi — ekranga siqib qo'yiladi
    else setPos({ left, top: Math.max(8, vh - H - 8) });
  }, []);
  useLayoutEffect(() => { if (open && !mobile) place(); }, [open, mobile, place]);

  // Fokus — tanlangan (yoki bugungi) kunga
  useEffect(() => {
    if (open) gridRef.current?.querySelector<HTMLElement>('[data-focus="1"]')?.focus({ preventScroll: true });
  }, [open, focus, pos, mobile]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const n = e.target as Node;
      if (!popRef.current?.contains(n) && !triggerRef.current?.contains(n)) close(false);
    };
    const onMove = () => { if (!mobile) place(); };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('touchstart', onDown, true);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('touchstart', onDown, true);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, mobile, close, place]);

  const onGridKey = (e: KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in step) { e.preventDefault(); setFocus((f) => addDays(f, step[e.key])); }
    else if (e.key === 'PageUp') { e.preventDefault(); setFocus((f) => new Date(f.getFullYear(), f.getMonth() - 1, Math.min(f.getDate(), 28))); }
    else if (e.key === 'PageDown') { e.preventDefault(); setFocus((f) => new Date(f.getFullYear(), f.getMonth() + 1, Math.min(f.getDate(), 28))); }
    else if (e.key === 'Home') { e.preventDefault(); setFocus((f) => addDays(f, -((f.getDay() + 6) % 7))); }
    else if (e.key === 'End') { e.preventDefault(); setFocus((f) => addDays(f, 6 - ((f.getDay() + 6) % 7))); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(focus); }
  };
  const onPopKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };

  const today = todayStart();
  const todayISO = toISODate(today);
  const month = (n: number) => setFocus(new Date(view.getFullYear(), view.getMonth() + n, 1));

  const cal = (
    <div className="ui-cal" onKeyDown={onPopKey}>
      <div className="ui-cal__head">
        <button type="button" className="ui-cal__nav" onClick={() => month(-1)} aria-label="Oldingi oy"><i className="fa-solid fa-chevron-left" aria-hidden="true" /></button>
        <b aria-live="polite">{MONTHS[view.getMonth()]} {view.getFullYear()}</b>
        <button type="button" className="ui-cal__nav" onClick={() => month(1)} aria-label="Keyingi oy"><i className="fa-solid fa-chevron-right" aria-hidden="true" /></button>
      </div>
      <div className="ui-cal__week" aria-hidden="true">{WEEK.map((w) => <span key={w}>{w}</span>)}</div>
      <div ref={gridRef} className="ui-cal__grid" role="grid" aria-label={`${MONTHS[view.getMonth()]} ${view.getFullYear()}`} onKeyDown={onGridKey}>
        {days.map((d) => {
          const iso = toISODate(d);
          const off = d.getMonth() !== view.getMonth();
          const isFocus = iso === toISODate(focus);
          return (
            <button key={iso} type="button" role="gridcell" tabIndex={isFocus ? 0 : -1} data-focus={isFocus ? '1' : undefined}
                    disabled={isDisabled(d)} aria-selected={iso === value} aria-current={iso === todayISO ? 'date' : undefined}
                    aria-label={humanDate(iso)}
                    className={`ui-cal__day${off ? ' is-off' : ''}${iso === value ? ' is-sel' : ''}${iso === todayISO ? ' is-today' : ''}`}
                    onClick={() => pick(d)}>
              {d.getDate()}
            </button>
          );
        })}
      </div>
      <div className="ui-cal__foot">
        <button type="button" disabled={isDisabled(today)} onClick={() => pick(today)}>Bugun</button>
        <button type="button" disabled={isDisabled(addDays(today, -1))} onClick={() => pick(addDays(today, -1))}>Kecha</button>
      </div>
    </div>
  );

  const popup = open && createPortal(
    mobile ? (
      <div className="ui-select-sheet-backdrop" data-scanner-off="" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div ref={popRef} className="ui-select-sheet ui-cal-sheet" role="dialog" aria-modal="true" aria-label={label ?? aria['aria-label'] ?? placeholder}>
          <div className="ui-select-sheet__head">
            <b>{label ?? aria['aria-label'] ?? 'Sana'}</b>
            <button type="button" className="ui-select-sheet__x" aria-label="Yopish" onClick={() => close()}><i className="fa-solid fa-xmark" aria-hidden="true" /></button>
          </div>
          {cal}
        </div>
      </div>
    ) : pos && (
      <div ref={popRef} className="ui-cal-pop" role="dialog" aria-label={label ?? aria['aria-label'] ?? placeholder} data-scanner-off=""
           style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}>
        {cal}
      </div>
    ),
    document.body,
  );

  const describedBy = error ? `${fid}-err` : hint ? `${fid}-hint` : undefined;
  return (
    <div className="ui-field">
      {label && <label className="ui-field__label" htmlFor={fid}>{label}</label>}
      <button ref={triggerRef} id={fid} type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
              aria-describedby={describedBy} aria-label={label ? undefined : aria['aria-label']}
              className={`ui-input ui-select ui-date${value ? '' : ' is-empty'}${error ? ' ui-input--error' : ''}`}
              onClick={() => (open ? close() : openCal())}
              onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); openCal(); } }}>
        <i className="fa-regular fa-calendar ui-date__icon" aria-hidden="true" />
        <span className="ui-select__value">{value ? humanDate(value) : placeholder}</span>
      </button>
      {error ? <span id={`${fid}-err`} className="ui-field__error">{error}</span>
        : hint ? <span id={`${fid}-hint`} className="ui-field__hint">{hint}</span> : null}
      {popup}
    </div>
  );
}
