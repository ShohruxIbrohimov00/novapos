/* ═══ Interfeys tili: o'zbekcha (asl) / ruscha ═══

   Ilova matni o'zbekcha yozilgan. Ruscha tanlansa, ekrandagi matnlar lug'at (i18n-ru.ts) bo'yicha almashtiriladi:
     • aniq matn:        "Saqlash"                    → "Сохранить"
     • shablon:          "{0} ta tovar topildi"       → "Найдено товаров: {0}"
     • ko'plik:          "{0:смена|смены|смен}"       → "3 смены" (raqam + so'z)
     • qism (JSX):       "12" + " ta smena"           → "{^:смена|смены|смен}" — oldingi qismdagi raqam bo'yicha
   Foydalanuvchi ma'lumotlari (tovar, mijoz nomi, kiritilgan qiymatlar) o'zgarmaydi: input/textarea,
   [translate="no"] ichi tarjima qilinmaydi, lug'atda yo'q matn esa asl holida qoladi.
   Til almashtirish sahifani qayta yuklamaydi — asl matnlar eslab qolinadi va qaytariladi. */

import { useSyncExternalStore } from 'react';
import { RU, RU_MONTHS } from './i18n-ru';

export type Lang = 'uz' | 'ru';
const KEY = 'novapos_lang';                         // tanishtiruv va kirish sahifalari bilan umumiy

let lang: Lang = (() => {
  try { const v = localStorage.getItem(KEY); if (v === 'uz' || v === 'ru') return v; } catch { /* yopiq */ }
  return /^ru\b/i.test(navigator.language || '') ? 'ru' : 'uz';
})();
const subs = new Set<() => void>();

export const getLang = (): Lang => lang;

export function setLang(l: Lang): void {
  if (l === lang) return;
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* yopiq */ }
  document.documentElement.lang = l;
  applyAll();
  subs.forEach((f) => f());
}

export function useLang(): [Lang, (l: Lang) => void] {
  const l = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, getLang, getLang);
  return [l, setLang];
}

/* ─── Tarjima ─── */

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const DICT = new Map<string, string>(Object.entries(RU).map(([k, v]) => [norm(k), v]));

interface Tpl { re: RegExp; out: string; weight: number }
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TPLS: Tpl[] = [...DICT.entries()]
  .filter(([k]) => /\{\d+\}/.test(k) && /[A-Za-z]{2}/.test(k.replace(/\{\d+\}/g, '')))
  .map(([k, out]) => {
    const parts = k.split(/\{(\d+)\}/);
    let src = '^';
    const order: number[] = [];
    parts.forEach((p, i) => { if (i % 2) { order.push(Number(p)); src += '(.+?)'; } else src += esc(p); });
    // Guruhlar kalitdagi tartibda keladi — {0},{1}… raqamlariga moslab qo'yish uchun tartibni saqlaymiz
    return { re: new RegExp(src + '$', 's'), out: out.replace(/\{(\d+)(:[^}]*)?\}/g, (_, n, pl) => `{#${order.indexOf(Number(n))}${pl ?? ''}}`), weight: k.replace(/\{\d+\}/g, '').length };
  })
  .sort((a, b) => b.weight - a.weight);

/** Ruscha ko'plik: 1 смена, 2 смены, 5 смен */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(Math.trunc(n)), d = a % 10, h = a % 100;
  if (!Number.isInteger(n)) return few;
  if (d === 1 && h !== 11) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}
const numOf = (s: string): number | null => {
  const m = s.replace(/[\s\u00a0]/g, '').match(/-?\d+(?:[.,]\d+)?(?!.*\d)/);
  return m ? Number(m[0].replace(',', '.')) : null;
};
const fillPlural = (out: string, prev: string | null) =>
  out.replace(/\{\^:([^|}]*)\|([^|}]*)\|([^}]*)\}/g, (_, a, b, c) => plural(prev != null ? numOf(prev) ?? 5 : 5, a, b, c));

const MONTH_RE = new RegExp(`\\b(${Object.keys(RU_MONTHS).join('|')})\\b`, 'gi');
const months = (s: string) => s.replace(MONTH_RE, (w) => {
  const r = RU_MONTHS[w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()];
  return w.charAt(0) === w.charAt(0).toLowerCase() ? r.toLowerCase() : r;
});

let nested = false;
/** Qism (shablon argumenti): faqat aniq lug'at, oy nomi, pul va "raqam + so'z" ("48 daq") — tovar/mijoz nomlari o'zgarmaydi */
function small(s: string): string {
  if (!nested && /^\s*[\d.,]+\s+[a-z']+\s*$/i.test(s)) {
    nested = true;
    try { const r = translate(s); if (r !== s) return r; } finally { nested = false; }
  }
  const k = norm(s);
  const d = DICT.get(k);
  if (d !== undefined && !/\{/.test(d)) return d;
  if (/^[−\-+]?[\d\s\u00a0.,]+ so'm$/.test(k)) return k.replace(/so'm$/, 'сум');
  if (/^[\d\s\u00a0.,]+ ta$/.test(k)) return k.replace(/ ta$/, ' шт.');                 // "5 ta" (tovar nomi ichidagi emas — butun matn)
  if (/^(Yanvar|Fevral|Mart|Aprel|May|Iyun|Iyul|Avgust|Sentabr|Oktabr|Noyabr|Dekabr)\s+\d{4}$/i.test(k)) return months(k);
  return s;
}

const cache = new Map<string, string>();

/** Bitta matn (atrof bo'sh joylari saqlanadi). prev — oldingi matn qismi (ko'plik uchun) */
export function translate(text: string, prev: string | null = null): string {
  if (lang === 'uz' || !/[A-Za-z]/.test(text)) return text;
  const k = norm(text);
  if (!k) return text;
  const ck = prev != null && /\{\^:/.test(DICT.get(k) ?? '') ? `${k}\u0000${numOf(prev)}` : k;
  let r = cache.get(ck);
  if (r === undefined) {
    r = k;
    const d = DICT.get(k);
    if (d !== undefined) r = fillPlural(d, prev);
    else {
      const sm = small(k);
      if (sm !== k) r = sm;
      else {
        for (const t of TPLS) {
          const m = k.match(t.re);
          if (!m) continue;
          const args = m.slice(1);
          r = t.out.replace(/\{#(\d+)(?::([^|}]*)\|([^|}]*)\|([^}]*))?\}/g, (_, i, a, b, c) => {
            const v = args[Number(i)] ?? '';
            return a !== undefined ? `${v} ${plural(numOf(v) ?? 5, a, b, c)}` : small(v);   // "{0:чек|чека|чеков}" → "3 чека"
          });
          r = fillPlural(r, prev);
          break;
        }
      }
    }
    if (cache.size > 5000) cache.clear();
    cache.set(ck, r);
  }
  if (r === k) return text;
  const lead = text.match(/^\s*/)![0], trail = text.match(/\s*$/)![0];
  return lead + r + trail;
}

/** Dastur ichidagi matnlar uchun (masalan, chop etiladigan hujjat sarlavhasi) */
export const t = (s: string) => translate(s);

/* ─── Ekrandagi matnni almashtirish ─── */

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const textOrig = new WeakMap<Text, { o: string; t: string }>();
const attrOrig = new WeakMap<Element, Record<string, { o: string; t: string }>>();
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'CODE', 'svg']);

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.getAttribute('translate') === 'no' || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

function prevText(n: Text): string | null {
  const p = n.previousSibling;
  return p && p.nodeType === Node.TEXT_NODE ? (p as Text).nodeValue : p?.textContent ?? null;
}

function doText(n: Text): void {
  const cur = n.nodeValue ?? '';
  const rec = textOrig.get(n);
  const orig = rec && cur === rec.t ? rec.o : cur;
  if (lang === 'uz') {
    if (rec && cur === rec.t) n.nodeValue = rec.o;
    textOrig.delete(n);
    return;
  }
  const tr = translate(orig, prevText(n));
  if (tr !== orig) {
    textOrig.set(n, { o: orig, t: tr });
    if (cur !== tr) n.nodeValue = tr;
  } else {
    if (rec && cur === rec.t) n.nodeValue = orig;
    textOrig.delete(n);
  }
}

function doAttrs(el: Element): void {
  for (const a of ATTRS) {
    const cur = el.getAttribute(a);
    if (cur == null) continue;
    const recs = attrOrig.get(el) ?? {};
    const rec = recs[a];
    const orig = rec && cur === rec.t ? rec.o : cur;
    const tr = lang === 'uz' ? orig : translate(orig);
    if (tr !== orig) { recs[a] = { o: orig, t: tr }; attrOrig.set(el, recs); }
    else delete recs[a];
    if (cur !== tr) el.setAttribute(a, tr);
  }
}

function walk(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!skipped((root as Text).parentElement)) doText(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  const start = root.nodeType === Node.DOCUMENT_NODE ? (root as Document).body : (root as Element);
  if (!start || skipped(start)) return;
  const tw = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === Node.ELEMENT_NODE && (SKIP.has((n as Element).tagName) || (n as Element).getAttribute('translate') === 'no'))
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  for (let n: Node | null = tw.currentNode; n; n = tw.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
    else doAttrs(n as Element);
  }
}

let titleOrig: string | null = null;
function doTitle(): void {
  const cur = document.title;
  if (titleOrig == null || (cur !== translate(titleOrig) && cur !== titleOrig)) titleOrig = cur;
  const want = lang === 'uz' ? titleOrig : translate(titleOrig);
  if (cur !== want) document.title = want;
}

function applyAll(): void {
  walk(document);
  doTitle();
}

let started = false;
/** main.tsx'da bir marta: tanlangan til darhol qo'llanadi, keyingi o'zgarishlar kuzatiladi */
export function startI18n(): void {
  if (started) return;
  started = true;
  document.documentElement.lang = lang;
  const obs = new MutationObserver((list) => {
    if (lang === 'uz') return;                       // asl matn — hech narsa qilish kerak emas
    for (const m of list) {
      if (m.type === 'characterData') { const n = m.target as Text; if (!skipped(n.parentElement)) doText(n); }
      else if (m.type === 'attributes') { const el = m.target as Element; if (!skipped(el)) doAttrs(el); }
      else m.addedNodes.forEach(walk);
    }
  });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  const titleEl = document.querySelector('title');
  if (titleEl) new MutationObserver(() => { if (lang === 'ru') doTitle(); }).observe(titleEl, { childList: true, characterData: true, subtree: true });
  if (lang === 'ru') applyAll();
}
