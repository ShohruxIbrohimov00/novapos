import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { PHONE_MQ } from '@/lib/useBreakpoint';
import { createPortal } from 'react-dom';

export interface SelectOption<T> {
  value: T;
  label: string;
  /** Qo'shimcha matn (o'ngda, kulrang) — masalan, qoldiq yoki qarz */
  hint?: string;
  /** Font Awesome ikonka nomi */
  icon?: string;
  disabled?: boolean;
}

export interface SelectProps<T> {
  value: T;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  label?: string;
  /** Tanlanmagan holatdagi matn */
  placeholder?: string;
  /** Qidiruv maydoni. Standart: 8 tadan ko'p variant bo'lsa — yoqiladi */
  searchable?: boolean;
  hint?: string;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  /** Ro'yxat ostidagi qo'shimcha amal (masalan, "Yangi kategoriya") */
  footer?: (close: () => void) => ReactNode;
  /** Faqat trigger — ui-field o'rami va yorliqsiz (jadval ichida) */
  bare?: boolean;
  /** Trigger — faqat ikonka (masalan "fa-filter"); tanlangan qiymat matni ko'rsatilmaydi */
  triggerIcon?: string;
  /** Ikonka-trigger ustida nuqta (filtr faol) */
  triggerDot?: boolean;
}

const MOBILE = PHONE_MQ;

/** O'zbekcha qidiruv: katta-kichik harf va turli apostroflar (o', oʻ, o’) farq qilmasin */
function norm(s: string): string {
  return s.toLocaleLowerCase('uz').replace(/[ʻʼ’‘`´]/g, "'").trim();
}

/**
 * Yagona tanlash maydoni (oddiy <select> o'rniga).
 * Kompyuter/planshet — maydon ostida ochiladigan ro'yxat; telefon — pastdan chiqadigan oyna.
 * Klaviatura: ↑ ↓ Home End — yurish, Enter — tanlash, Esc — yopish, harf yozish — qidiruv.
 */
export function Select<T extends string | number | null>({
  value, onChange, options, label, placeholder = 'Tanlang', searchable, hint, error, required, disabled,
  id, className = '', footer, bare, triggerIcon, triggerDot, ...aria
}: SelectProps<T>) {
  const auto = useId();
  const fid = id ?? auto;
  const listId = `${fid}-list`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE).matches);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null);

  const withSearch = searchable ?? options.length > 8;
  const selected = options.find((o) => o.value === value);
  const shown = useMemo(() => {
    const q = norm(query);
    return q ? options.filter((o) => norm(o.label).includes(q) || (o.hint && norm(o.hint).includes(q))) : options;
  }, [options, query]);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    setQuery('');
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const openList = (initialQuery = '') => {
    if (disabled) return;
    setMobile(window.matchMedia(MOBILE).matches);
    setQuery(initialQuery);
    const i = options.findIndex((o) => o.value === value);
    setActive(i >= 0 && !initialQuery ? i : 0);
    setOpen(true);
  };

  const pick = (o: SelectOption<T> | undefined) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
  };

  // ── Joylashuv (kompyuter): maydon ostida, joy yetmasa — ustida
  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 240 && above > below;
    const width = Math.max(r.width, 220);
    const left = Math.min(r.left, window.innerWidth - width - 8);
    setPos(up
      ? { left, bottom: window.innerHeight - r.top + 6, width, maxHeight: Math.min(360, above) }
      : { left, top: r.bottom + 6, width, maxHeight: Math.min(360, below) });
  }, []);

  useLayoutEffect(() => { if (open && !mobile) place(); }, [open, mobile, place]);

  // Fokus: ro'yxat chizilishi bilan darhol (kechiksa — tez yozilgan harflar yo'qoladi)
  const rendered = open && (mobile || !!pos);
  useLayoutEffect(() => {
    if (rendered) (withSearch ? searchRef.current : listRef.current)?.focus({ preventScroll: true });
  }, [rendered, withSearch]);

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
  }, [open, mobile, withSearch, close, place]);

  // Faol qator ko'rinib tursin
  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);
  useEffect(() => { setActive(0); }, [query]);

  const move = (from: number, step: number) => {
    if (!shown.length) return from;
    let i = from;
    for (let k = 0; k < shown.length; k++) {
      i = (i + step + shown.length) % shown.length;
      if (!shown[i].disabled) return i;
    }
    return from;
  };

  const onListKey = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); setActive((a) => move(a, 1)); break;
      case 'ArrowUp': e.preventDefault(); setActive((a) => move(a, -1)); break;
      case 'Home': if (!withSearch) { e.preventDefault(); setActive(move(-1, 1)); } break;
      case 'End': if (!withSearch) { e.preventDefault(); setActive(move(shown.length, -1)); } break;
      case 'Enter': e.preventDefault(); pick(shown[active]); break;
      case 'Escape': e.preventDefault(); e.stopPropagation(); close(); break;   // ota oyna yopilmasin
      case 'Tab': close(false); break;
      default:
        // Qidiruvsiz ro'yxat: harf bosilsa — shu harfdan boshlanadigan variantga o'tish
        if (!withSearch && e.key.length === 1 && /\S/.test(e.key)) {
          const k = norm(e.key);
          const i = shown.findIndex((o, j) => j > active && norm(o.label).startsWith(k));
          const j = i >= 0 ? i : shown.findIndex((o) => norm(o.label).startsWith(k));
          if (j >= 0) setActive(j);
        }
    }
  };

  const onTriggerKey = (e: KeyboardEvent) => {
    // Ro'yxat ochilayotgan paytda bosilgan harflar ham qidiruvga tushsin
    if (open && withSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); setQuery((q) => q + e.key); return;
    }
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList(); }
    else if (withSearch && e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); openList(e.key);             // yozishni boshlasa — darhol qidiruv
    }
  };

  const activeId = shown[active] ? `${fid}-opt-${active}` : undefined;
  const describedBy = error ? `${fid}-err` : hint ? `${fid}-hint` : undefined;

  const list = (
    <>
      {withSearch && (
        <div className="ui-select__search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onListKey}
                 placeholder="Qidirish…" aria-label="Qidirish" role="combobox" aria-expanded="true"
                 aria-controls={listId} aria-activedescendant={activeId} aria-autocomplete="list" autoComplete="off" />
        </div>
      )}
      <ul ref={listRef} id={listId} role="listbox" className="ui-select__list" tabIndex={withSearch ? -1 : 0}
          aria-label={label ?? aria['aria-label']} aria-activedescendant={withSearch ? undefined : activeId}
          onKeyDown={withSearch ? undefined : onListKey}>
        {shown.map((o, i) => (
          <li key={String(o.value)} id={`${fid}-opt-${i}`} data-i={i} role="option"
              aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
              className={`ui-select__opt${i === active ? ' is-active' : ''}`}
              onMouseMove={() => { if (i !== active && !o.disabled) setActive(i); }}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)}>
            {o.icon && <i className={`fa-solid ${o.icon}`} aria-hidden="true" />}
            <span className="ui-select__label">{o.label}</span>
            {o.hint && <span className="ui-select__hint">{o.hint}</span>}
            {o.value === value && <i className="fa-solid fa-check ui-select__check" aria-hidden="true" />}
          </li>
        ))}
        {!shown.length && <li className="ui-select__empty" role="presentation">Hech narsa topilmadi</li>}
      </ul>
      {footer && <div className="ui-select__foot">{footer(() => close())}</div>}
    </>
  );

  const popup = open && createPortal(
    mobile ? (
      <div className="ui-select-sheet-backdrop" data-scanner-off="" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div ref={popRef} className="ui-select-sheet" role="dialog" aria-modal="true" aria-label={label ?? aria['aria-label'] ?? placeholder}>
          <div className="ui-select-sheet__head">
            <b>{label ?? aria["aria-label"] ?? placeholder}</b>
            <button type="button" className="ui-select-sheet__x" aria-label="Yopish" onClick={() => close()}><i className="fa-solid fa-xmark" aria-hidden="true" /></button>
          </div>
          {list}
        </div>
      </div>
    ) : pos && (
      <div ref={popRef} className="ui-select-pop" data-scanner-off=""
           style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxHeight }}>
        {list}
      </div>
    ),
    document.body,
  );

  const trigger = (
    <button ref={triggerRef} id={fid} type="button" disabled={disabled}
            className={[triggerIcon ? 'ui-select-icon' : 'ui-input ui-select', error && 'ui-input--error', !selected && 'is-empty', className].filter(Boolean).join(' ')}
            role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
            aria-invalid={!!error || undefined} aria-required={required || undefined} aria-describedby={describedBy}
            aria-label={label ? undefined : aria['aria-label']}
            onClick={() => (open ? close() : openList())} onKeyDown={onTriggerKey}>
      {triggerIcon ? (
        <>
          <i className={`fa-solid ${triggerIcon}`} aria-hidden="true" />
          {triggerDot && <span className="ui-select-icon__dot" aria-hidden="true" />}
        </>
      ) : (
        <>
          {selected?.icon && <i className={`fa-solid ${selected.icon}`} aria-hidden="true" />}
          <span className="ui-select__value">{selected ? selected.label : placeholder}</span>
          <i className="fa-solid fa-chevron-down ui-select__chev" aria-hidden="true" />
        </>
      )}
    </button>
  );

  if (bare) return <>{trigger}{popup}</>;
  return (
    <div className="ui-field">
      {label && (
        <label className="ui-field__label" htmlFor={fid}>
          {label}{required && <span className="ui-field__req" aria-hidden="true">*</span>}
        </label>
      )}
      {trigger}
      {error ? <span id={`${fid}-err`} className="ui-field__error">{error}</span>
        : hint ? <span id={`${fid}-hint`} className="ui-field__hint">{hint}</span> : null}
      {popup}
    </div>
  );
}
