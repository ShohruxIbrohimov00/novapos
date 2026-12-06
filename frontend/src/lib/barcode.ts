/* ═══ Shtrix-kod rasmi (SVG) va yorliq chop etish ═══
   EAN-13 (13 raqam) — chakana tovarlar va do'kon ichki kodlari (29…); boshqa kodlar — Code128.
   Yorliq brauzer orqali chop etiladi — har qanday printer (yorliq printeri, termoprinter, oddiy printer). */

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function ean13Valid(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  const d = [...code].map(Number);
  return (d.slice(0, 12).reduce((s, x, i) => s + x * (i % 2 ? 3 : 1), 0) + d[12]) % 10 === 0;
}

/** EAN-13 → 95 modul ("1" — qora) */
export function ean13Bits(code: string): string {
  const d = [...code].map(Number);
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (PARITY[d[0]][i - 1] === 'L' ? L : G)[d[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[d[i]];
  return bits + '101';
}

// Code128: har belgi — 6 ta chiziq/bo'shliq kengligi (yig'indisi 11); 104 — Start B, 106 — Stop
export const C128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232',
  '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122',
  '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311',
  '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113',
  '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422',
  '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111',
  '241112', '134111', '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121',
  '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112',
];

/** Code128-B (ASCII 32–126) → modullar */
export function code128Bits(text: string): string {
  const vals = [...text].map((ch) => ch.charCodeAt(0) - 32);
  if (vals.some((v) => v < 0 || v > 94)) throw new Error("Shtrix-kodda faqat lotin harf va raqam bo'lsin");
  const check = (104 + vals.reduce((s, v, i) => s + v * (i + 1), 0)) % 103;
  let bits = '';
  for (const v of [104, ...vals, check, 106]) {
    const w = C128[v];
    for (let i = 0; i < w.length; i++) bits += (i % 2 ? '0' : '1').repeat(Number(w[i]));
  }
  return bits;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** SVG: chiziqlar + ostida raqamlar. module — bitta modul kengligi (px yoki mm birligida) */
export function barcodeSvg(code: string, { height = 50, module = 2, text = true } = {}): string {
  const bits = ean13Valid(code) ? ean13Bits(code) : code128Bits(code);
  const quiet = 10 * module, w = bits.length * module + quiet * 2, th = text ? 14 : 0;
  let rects = '';
  for (let i = 0; i < bits.length;) {
    if (bits[i] === '1') {
      let j = i; while (j < bits.length && bits[j] === '1') j++;
      rects += `<rect x="${quiet + i * module}" y="0" width="${(j - i) * module}" height="${height}"/>`;
      i = j;
    } else i++;
  }
  const label = text ? `<text x="${w / 2}" y="${height + 12}" text-anchor="middle" font-family="monospace" font-size="12" letter-spacing="1">${esc(code)}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${height + th}" preserveAspectRatio="none">${rects}${label}</svg>`;
}

export type LabelSize = '58x40' | '40x30' | '58roll';
export const LABEL_SIZES: { value: LabelSize; label: string }[] = [
  { value: '58x40', label: 'Yorliq 58×40 mm' },
  { value: '40x30', label: 'Yorliq 40×30 mm' },
  { value: '58roll', label: 'Chek lentasi 58 mm' },
];

export interface LabelItem {
  name: string; price: string; code: string; unit?: string;
  /** Qo'shimcha qator: "0,750 kg × 120 000 so'm/kg" (kg tovar qadog'i) */
  sub?: string;
}

/** Yorliqlarni chop etish (brauzer oynasi) — har bir nusxa alohida sahifa */
export function printLabels(items: LabelItem[], size: LabelSize): void {
  const [w, h] = size === '40x30' ? [40, 30] : size === '58x40' ? [58, 40] : [58, 38];
  const pages = items.map((it) => `
    <section class="lb">
      <div class="nm">${esc(it.name)}</div>
      ${it.sub ? `<div class="sb">${esc(it.sub)}</div>` : ''}
      <div class="pr">${esc(it.price)}${it.unit ? `<small>/${esc(it.unit)}</small>` : ''}</div>
      <div class="bc">${barcodeSvg(it.code, { height: 40, module: 2 })}</div>
    </section>`).join('');
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>Yorliq</title><style>
    @page { size: ${w}mm ${size === '58roll' ? 'auto' : `${h}mm`}; margin: 0 }
    html, body { margin: 0; background: #fff; color: #000; font-family: Arial, sans-serif }
    .lb { width: ${w}mm; height: ${h}mm; box-sizing: border-box; padding: 1.5mm 2mm; display: flex; flex-direction: column;
          justify-content: space-between; page-break-after: always; break-after: page; overflow: hidden }
    .nm { font-size: ${w < 50 ? 8 : 10}pt; font-weight: 700; line-height: 1.15; max-height: 2.3em; overflow: hidden }
    .sb { font-size: ${w < 50 ? 7 : 8}pt; font-weight: 700 }
    .pr { font-size: ${w < 50 ? 12 : 15}pt; font-weight: 900 }
    .pr small { font-size: 8pt; font-weight: 700 }
    .bc svg { width: 100%; height: ${w < 50 ? 13 : 17}mm; display: block }
    .bc svg rect { fill: #000 }
  </style></head><body>${pages}</body></html>`);
  doc.close();
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1500);
  }, 80);
}
