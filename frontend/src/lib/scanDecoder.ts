// Kadrdan shtrix-kod o'qish. Kadrning FAQAT ekrandagi ramka ichidagi qismi qirqib olinadi va o'qiladi:
// yondagi tovarning kodi tasodifan olinmaydi, kichik rasm — tezroq o'qiladi.
//   • Android Chrome / Edge — brauzerning o'z o'quvchisi (BarcodeDetector)
//   • iPhone va boshqalar   — ZXing (WebAssembly), o'z serverimizdan, internetsiz ham ishlaydi

interface BarcodeDetectorLike { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }
interface BarcodeDetectorCtor {
  new (o?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}
declare global { interface Window { BarcodeDetector?: BarcodeDetectorCtor } }

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
const MAX_W = 1280;

/** Ramka — panelga nisbatan ulush (CSS .cam__frame bilan bir xil) */
export interface Roi { x: number; y: number; w: number; h: number }
export type ReadFn = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => Promise<string | null>;

/** UPC-A: ZXing 13 raqam (oldida 0), Android va USB skanerlar 12 raqam beradi — hamma qurilmada bir xil: 12 raqam */
const norm = (code?: string) => { const c = code?.trim(); return c ? (/^0\d{12}$/.test(c) ? c.slice(1) : c) : null; };

let loading: Promise<ReadFn> | null = null;

/** O'quvchi bir marta tayyorlanadi; yuklanmasa — keyingi safar qayta uriniladi */
export function loadReader(): Promise<ReadFn> {
  loading ??= make().catch((e) => { loading = null; throw e; });
  return loading;
}

async function make(): Promise<ReadFn> {
  const BD = window.BarcodeDetector;
  if (BD) {
    try {
      const supported = (await BD.getSupportedFormats?.()) ?? FORMATS;
      const formats = FORMATS.filter((f) => supported.includes(f));
      if (formats.includes('ean_13')) {
        const d = new BD({ formats });
        return async (canvas) => norm((await d.detect(canvas))[0]?.rawValue);
      }
    } catch { /* ZXing bilan davom etamiz */ }
  }
  const [{ prepareZXingModule, readBarcodes }, wasm] = await Promise.all([
    import('zxing-wasm/reader'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  await prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasm.default : prefix + p) }, fireImmediately: true });
  return async (canvas, ctx) => {
    const r = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
      formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'ITF', 'QRCode'],
      tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 1,
    });
    return norm(r.find((x) => x.isValid)?.text);
  };
}

/** Videoning ramka ichidagi qismini canvas'ga chizadi. Video "object-fit: cover" — chetlari kesilgan. false — kadr tayyor emas */
export function drawRoi(video: HTMLVideoElement, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, roi: Roi): boolean {
  const W = video.videoWidth, H = video.videoHeight, ew = video.clientWidth, eh = video.clientHeight;
  if (!W || !H || !ew || !eh || video.readyState < 2) return false;
  const k = Math.max(ew / W, eh / H);
  const vw = ew / k, vh = eh / k;                                       // ekranda ko'rinib turgan qism (video pikselida)
  const sx = (W - vw) / 2 + vw * roi.x, sy = (H - vh) / 2 + vh * roi.y, sw = vw * roi.w, sh = vh * roi.h;
  const s = Math.min(1, MAX_W / sw);
  const cw = Math.round(sw * s), ch = Math.round(sh * s);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
  return true;
}

/** Nazorat raqami to'g'ri EAN-8 / UPC-A / EAN-13 / ITF-14 — bir o'qishda ishonchli; boshqasi ikki marta bir xil o'qilishi kerak */
export function selfChecked(code: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const d = [...code].map(Number), c = d.pop()!;
  const s = d.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0);
  return (10 - (s % 10)) % 10 === c;
}
