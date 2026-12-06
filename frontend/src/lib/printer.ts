// Chek printer — RawBT (Android), Web Bluetooth, QZ Tray (kompyuter + USB), brauzer, ulashish.
// Eski /static/js/printer.js o'rniga. Sozlamalar o'sha localStorage kalitida ('printer_settings').

export type PrintMethod = 'auto' | 'rawbt' | 'bluetooth' | 'qztray' | 'browser' | 'share';

export interface PrinterSettings {
  method?: PrintMethod | string;
  /** 32 belgi = 58mm, 48 belgi = 80mm */
  paper_width?: number;
  bt_device_name?: string | null;
  qz_printer_name?: string | null;
}

const KEY = 'printer_settings';

export function getPrinterSettings(): PrinterSettings {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}

export function savePrinterSettings(patch: Partial<PrinterSettings>): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...getPrinterSettings(), ...patch })); } catch { /* xotira yopiq */ }
}

/** Qatordagi belgilar soni: 58mm — 32, 80mm — 48 */
export function paperWidth(): number {
  return getPrinterSettings().paper_width === 48 ? 48 : 32;
}

// ============================================================
// Matn: termik printer tushunadigan ko'rinishga
// ============================================================

// Ko'pchilik termik printer UTF-8 ni tushunmaydi — kirill lotinga, maxsus belgilar ASCII ga o'giriladi.
const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'sh', ъ: "'", ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: "o'", қ: 'q', ғ: "g'", ҳ: 'h', і: 'i', ї: 'yi', є: 'ye',
};
const SYM: Record<string, string> = {
  'ʻ': "'", 'ʼ': "'", '’': "'", '‘': "'", '`': "'", '´': "'", '“': '"', '”': '"', '«': '"', '»': '"', '„': '"',
  '—': '-', '–': '-', '−': '-', '\u2010': '-', '\u2011': '-', '\u2012': '-', '…': '...', '№': 'N', '×': 'x', '·': '-', '•': '*', ' ': ' ', ' ': ' ', ' ': ' ',
};

/** Printer uchun xavfsiz matn (faqat ASCII). Uzunlik o'zgarishi mumkin — tekislashdan OLDIN chaqiring. */
export function toPrinterText(s: string): string {
  let out = '';
  for (const ch of s.normalize('NFC')) {
    if (ch === '\n' || (ch >= ' ' && ch <= '~')) { out += ch; continue; }
    const low = ch.toLowerCase();
    if (low in CYR) {
      const t = CYR[low];
      out += ch !== low && t ? t[0].toUpperCase() + t.slice(1) : t;
    } else if (ch in SYM) out += SYM[ch];
    else {
      // Lotin harflari diakritika bilan (é, ü, ş...) — asosiy harf
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      out += /^[ -~]+$/.test(base) ? base : '?';
    }
  }
  return out;
}

// ============================================================
// ESC/POS
// ============================================================

const ESC = 0x1b, GS = 0x1d;
const CMD = {
  init: [ESC, 0x40],
  left: [ESC, 0x61, 0], center: [ESC, 0x61, 1],
  boldOn: [ESC, 0x45, 1], boldOff: [ESC, 0x45, 0],
  big: [ESC, 0x21, 0x10], normal: [ESC, 0x21, 0],
  feed: (n: number) => [ESC, 0x64, n],
  cut: [GS, 0x56, 0x42, 0],
};

/** Chek matni → ESC/POS baytlar (sarlavha qalin, oxirida qog'oz kesiladi) */
export function buildEscPos(text: string): Uint8Array {
  const b: number[] = [...CMD.init];
  const lines = toPrinterText(text).split('\n');
  lines.forEach((raw, i) => {
    const line = raw.replace(/\s+$/, '');
    const t = line.trim();
    const header = i === 0 && t.length > 0;                                   // do'kon nomi
    const strong = /^(JAMI|ITOGO|TOTAL)\b/i.test(t) || /^[=]{3,}/.test(t);
    if (header) b.push(...CMD.center, ...CMD.boldOn, ...CMD.big);
    else if (strong) b.push(...CMD.boldOn);
    for (let k = 0; k < line.length; k++) b.push(line.charCodeAt(k) & 0x7f);
    if (header) b.push(...CMD.normal, ...CMD.boldOff, ...CMD.left);
    else if (strong) b.push(...CMD.boldOff);
    b.push(0x0a);
  });
  b.push(...CMD.feed(4), ...CMD.cut);
  return new Uint8Array(b);
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ============================================================
// Usullar
// ============================================================

/** Android: RawBT ilovasi (USB yoki Bluetooth printer). Play Market: "RawBT Print Service" */
function printRawBT(text: string): string {
  const a = document.createElement('a');
  a.href = `rawbt:base64,${toBase64(buildEscPos(text))}`;
  a.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1000);
  return 'RawBT ilovasiga yuborildi';
}

// ── Web Bluetooth (Android/Kompyuter Chrome) ──
// Mashhur termik printerlar servislari (Xprinter, Rongta, GoojPrt, PeriPage, Star, Sewoo...)
const BT_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];
const BT_CHUNK = 100;   // ko'p arzon printerlar katta paketni qabul qilmaydi

/* Web Bluetooth turlari TypeScript standart kutubxonasida yo'q — kerakli qismi */
interface BTChar {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithResponse(d: BufferSource): Promise<void>;
  writeValueWithoutResponse(d: BufferSource): Promise<void>;
}
interface BTService { getCharacteristics(): Promise<BTChar[]> }
interface BTServer { connected: boolean; connect(): Promise<BTServer>; getPrimaryServices(): Promise<BTService[]> }
interface BTDevice extends EventTarget { name?: string; gatt?: BTServer }
interface BTNavigator { bluetooth?: { requestDevice(o: unknown): Promise<BTDevice> } }

let btDevice: BTDevice | null = null;
let btChar: BTChar | null = null;

async function findWritable(server: BTServer): Promise<BTChar> {
  for (const svc of await server.getPrimaryServices()) {
    for (const ch of await svc.getCharacteristics().catch(() => [] as BTChar[])) {
      if (ch.properties.writeWithoutResponse || ch.properties.write) return ch;
    }
  }
  throw new Error('Printerga yozib bo\'lmadi. Qurilma termik printer emasmi?');
}

async function printBluetooth(text: string): Promise<string> {
  const bt = (navigator as Navigator & BTNavigator).bluetooth;
  if (!bt) throw new Error("Bu brauzer Bluetooth'ni qo'llamaydi (Android yoki kompyuterda Chrome kerak)");
  try {
    if (!btChar || !btDevice?.gatt?.connected) {
      if (!btDevice?.gatt) {
        btDevice = await bt.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
        btDevice.addEventListener('gattserverdisconnected', () => { btChar = null; });
        savePrinterSettings({ bt_device_name: btDevice.name ?? null });
      }
      const server = await btDevice.gatt!.connect();
      btChar = await findWritable(server);
    }
    const data = buildEscPos(text);
    const fast = btChar.properties.writeWithoutResponse;
    for (let i = 0; i < data.length; i += BT_CHUNK) {
      const part = data.slice(i, i + BT_CHUNK);
      if (fast) await btChar.writeValueWithoutResponse(part); else await btChar.writeValueWithResponse(part);
      await new Promise((r) => setTimeout(r, 15));          // printer buferi to'lib ketmasin
    }
    return `Chop etildi: ${btDevice.name ?? 'Bluetooth printer'}`;
  } catch (e) {
    btChar = null;
    const name = (e as Error).name;
    if (name === 'NotFoundError') throw new Error('Printer tanlanmadi');
    if (name === 'NetworkError') { btDevice = null; throw new Error("Printer bilan aloqa uzildi. Printer yoqilganini tekshiring"); }
    throw e instanceof Error ? e : new Error(String(e));
  }
}

/** Saqlangan Bluetooth printerni unutish (boshqa printer tanlash uchun) */
export function forgetBluetoothPrinter(): void {
  btDevice = null; btChar = null;
  savePrinterSettings({ bt_device_name: null });
}

// ── QZ Tray (kompyuter: USB / tarmoq printer). https://qz.io/download ──
type QZ = typeof import('qz-tray').default;
let qzLib: Promise<QZ> | null = null;

async function qzConnect(): Promise<QZ> {
  qzLib ??= import('qz-tray').then((m) => {
    const qz = ((m as unknown as { default?: QZ }).default ?? m) as QZ;
    // Imzosiz rejim: QZ Tray birinchi marta "ruxsat berasizmi?" deb so'raydi
    qz.security.setCertificatePromise((resolve: (v?: string) => void) => resolve());
    qz.security.setSignaturePromise(() => (resolve: (v?: string) => void) => resolve());
    return qz;
  }).catch((e) => { qzLib = null; throw e; });
  const qz = await qzLib;
  if (!qz.websocket.isActive()) {
    try { await qz.websocket.connect({ retries: 0, delay: 0 }); }
    catch { throw new Error("QZ Tray topilmadi. Kompyuterga o'rnating va ishga tushiring: qz.io/download"); }
  }
  return qz;
}

async function printQZ(text: string): Promise<string> {
  const qz = await qzConnect();
  let name = getPrinterSettings().qz_printer_name || '';
  if (!name) name = (await qz.printers.getDefault()) as string;
  if (!name) throw new Error("Kompyuterda asosiy printer tanlanmagan");
  const cfg = qz.configs.create(name);
  await qz.print(cfg, [{ type: 'raw', format: 'base64', data: toBase64(buildEscPos(text)) }]);
  return `Chop etildi: ${name}`;
}

/** QZ Tray orqali ko'rinadigan printerlar (sozlamalarda tanlash uchun) */
export async function listQZPrinters(): Promise<string[]> {
  const qz = await qzConnect();
  const list = await qz.printers.find();
  return Array.isArray(list) ? list as string[] : [String(list)];
}

// "Avtomatik" rejim: QZ Tray yo'q bo'lsa — har chekda qayta qidirib kutmaslik uchun 1 daqiqa eslab qolinadi
let qzMissingUntil = 0;
async function qzAvailable(): Promise<boolean> {
  if (Date.now() < qzMissingUntil) return false;
  try { await qzConnect(); return true; } catch { qzMissingUntil = Date.now() + 60_000; return false; }
}

// ── Brauzer: oddiy chop etish oynasi (har qanday printer) ──
function printBrowser(text: string): string {
  const mm = paperWidth() === 48 ? '80mm' : '58mm';
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  doc.open();
  doc.write(`<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>Chek</title><style>
    @page { size: ${mm} auto; margin: 0 }
    html, body { margin: 0; background: #fff; color: #000 }
    pre { margin: 0; padding: 2mm 3mm; width: ${mm}; box-sizing: border-box; font: 11px/1.4 'Courier New', monospace; white-space: pre-wrap }
  </style></head><body><pre>${esc}</pre></body></html>`);
  doc.close();
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  }, 50);
  return "Chop etish oynasi ochildi";
}

async function share(text: string): Promise<string> {
  if ('share' in navigator) {
    try { await navigator.share({ title: 'Sotuv cheki', text }); return 'Ulashildi'; }
    catch (e) { if ((e as Error).name === 'AbortError') throw new Error('Bekor qilindi'); }
  }
  await navigator.clipboard.writeText(text);
  return 'Chek matnidan nusxa olindi';
}

function device() {
  const ua = navigator.userAgent.toLowerCase();
  const android = ua.includes('android');
  const ios = /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && navigator.maxTouchPoints > 1);
  return { android, ios, desktop: !android && !ios };
}

/**
 * Chekni chop etish. Muvaffaqiyatda — foydalanuvchiga ko'rsatiladigan xabar,
 * xatoda — tushunarli o'zbekcha xabarli Error.
 */
export async function printText(text: string, method?: PrintMethod): Promise<string> {
  const m = (method ?? getPrinterSettings().method ?? 'auto') as PrintMethod;
  switch (m) {
    case 'rawbt': return printRawBT(text);
    case 'bluetooth': return printBluetooth(text);
    case 'qztray': return printQZ(text);
    case 'share': return share(text);
    case 'browser': return printBrowser(text);
    default: {
      const d = device();
      if (d.desktop && await qzAvailable()) return printQZ(text);
      if (d.android) return printRawBT(text);
      if (d.ios && 'share' in navigator) return share(text);
      return printBrowser(text);
    }
  }
}
