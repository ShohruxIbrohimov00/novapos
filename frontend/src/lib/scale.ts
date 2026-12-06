// Tarozi shtrix-kodi (EAN-13, prefiks 20–28).
// 29 — NovaPOS ichki shtrix-kodlari (kodsiz tovarga yaratiladigan) uchun band: tarozi kodi deb o'qilmaydi.
// Tarozi yorliq chop etadi:  PP CCCCC VVVVV K
//   PP    — prefiks (tarozida sozlanadi, odatda 20–28)
//   CCCCC — tovar kodi (NovaPOS'dagi PLU kodi)
//   VVVVV — og'irlik grammda (yoki narx so'mda — tarozi sozlamasiga qarab)
//   K     — nazorat raqami
import { isWeight, type Product } from './products';

export interface ScaleSettings {
  enabled: boolean;
  /** Vergul bilan yoki oraliq: "20-29", "21,22" */
  prefixes: string;
  /** Kodning qiymat qismi: og'irlik (gramm) yoki narx (so'm) */
  mode: 'weight' | 'price';
  /** Tovar kodi uzunligi (odatda 5) */
  codeLen: 4 | 5 | 6;
}

const KEY = 'scale_settings';
/** NovaPOS ichki kodlari prefiksi — tarozi kodi emas */
export const INTERNAL_PREFIX = '29';

export const SCALE_DEFAULTS: ScaleSettings = { enabled: true, prefixes: '20-28', mode: 'weight', codeLen: 5 };

export function getScaleSettings(): ScaleSettings {
  try { return { ...SCALE_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return SCALE_DEFAULTS; }
}
export function saveScaleSettings(s: ScaleSettings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* yopiq */ }
}

/** "20-29, 99" → {"20",...,"29","99"} */
export function parsePrefixes(s: string): Set<string> {
  const out = new Set<string>();
  for (const part of s.split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d{2})-(\d{2})$/);
    if (m) { for (let i = Number(m[1]); i <= Number(m[2]); i++) out.add(String(i).padStart(2, '0')); }
    else if (/^\d{2}$/.test(part)) out.add(part);
  }
  return out;
}

export function ean13Valid(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

export interface ScaleCode { item: string; value: number; mode: ScaleSettings['mode'] }

/** Tarozi kodi bo'lsa — tovar kodi va qiymat, aks holda null */
export function parseScaleBarcode(code: string, s: ScaleSettings = getScaleSettings()): ScaleCode | null {
  if (!s.enabled || !ean13Valid(code) || code.startsWith(INTERNAL_PREFIX) || !parsePrefixes(s.prefixes).has(code.slice(0, 2))) return null;
  const item = code.slice(2, 2 + s.codeLen);
  const value = Number(code.slice(2 + s.codeLen, 12));
  return { item, value, mode: s.mode };
}

/** Tovarni PLU kodi bo'yicha topish (bosh nollar hisobga olinmaydi: 00123 = 123) */
export function findScaleProduct(products: Product[], item: string): Product | undefined {
  const n = Number(item);
  return products.find((p) => !!p.short_code && /^\d+$/.test(p.short_code) && Number(p.short_code) === n)
    ?? products.find((p) => p.barcode === item);
}

/** Savatga qo'shiladigan miqdor (va narx rejimida — aniq summa) */
export function scaleQuantity(p: Product, c: ScaleCode): { qty: number; fixedTotal?: number } | null {
  if (c.value <= 0) return null;
  if (c.mode === 'price') {
    if (!(p.price_out > 0)) return null;
    return { qty: Math.round((c.value / p.price_out) * 1000) / 1000, fixedTotal: c.value };
  }
  // Og'irlik: kg/litr tovar — gramm → kg; dona tovar — dona soni
  return { qty: isWeight(p.unit_type) ? Math.round(c.value) / 1000 : Math.round(c.value) };
}

/**
 * Kg tovar yorlig'i uchun tarozi formatidagi EAN-13: prefiks + PLU + qiymat (gramm yoki so'm) + nazorat.
 * Kassa uni parseScaleBarcode bilan o'qiydi — aynan shu vazn/narx savatga tushadi.
 * Xato bo'lsa — tushunarli matnli Error.
 */
export function makeScaleBarcode(plu: string, grams: number, total: number, s: ScaleSettings = getScaleSettings()): string {
  if (!s.enabled) throw new Error("Sozlamalar → Tarozi shtrix-kodi o'chirilgan — kassa bu yorliqni o'qimaydi. Avval yoqing.");
  const prefix = [...parsePrefixes(s.prefixes)].filter((x) => x !== INTERNAL_PREFIX).sort()[0];
  if (!prefix) throw new Error("Sozlamalar → Tarozi shtrix-kodida prefiks ko'rsatilmagan (29 — ichki kodlar uchun band)");
  if (!/^\d+$/.test(plu) || plu.length > s.codeLen) throw new Error(`PLU kodi ${s.codeLen} xonali raqamdan oshmasin (hozir: ${plu})`);
  const digits = 10 - s.codeLen;
  const value = Math.round(s.mode === 'price' ? total : grams);
  if (value <= 0) throw new Error("Og'irlikni kiriting");
  if (value >= 10 ** digits) {
    throw new Error(s.mode === 'price'
      ? `Tarozi kodi narx rejimida: ${(10 ** digits - 1).toLocaleString('ru')} so'mdan oshmasin. Kamroq vazn kiriting yoki Sozlamalarda "og'irlik" rejimini tanlang.`
      : `Og'irlik ${(10 ** digits - 1) / 1000} kg dan oshmasin`);
  }
  const body = prefix + plu.padStart(s.codeLen, '0') + String(value).padStart(digits, '0');
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 ? 3 : 1);
  return body + ((10 - (sum % 10)) % 10);
}
