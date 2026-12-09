/* ZXing-C++ (WebAssembly) bilan shtrix-kod o'qish — worker ichida ham, zaxira sifatida sahifada ham ishlatiladi.
   .wasm fayl o'z serverimizdan olinadi (CDN emas) — internet sekin/yo'q bo'lsa ham ishlaydi. */
import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasmUrl : prefix + p) } });

const OPTS: ReaderOptions = {
  formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'ITF', 'QRCode'],
  tryHarder: true,      // xira yoki qiya kadrda ham qidiradi
  tryRotate: true,      // tik turgan kod ham o'qiladi
  tryInvert: false,
  tryDownscale: true,
  maxNumberOfSymbols: 4,
};

/** cx, cy — kod markazi, rasm o'lchamiga nisbatan (0..1) */
export interface ScanHit { text: string; format: string; cx: number; cy: number }

export async function zxingRead(image: ImageData): Promise<ScanHit[]> {
  const res = await readBarcodes(image, OPTS);
  return res.filter((r) => r.isValid && r.text).map((r) => {
    const p = r.position;
    return {
      text: r.text, format: r.format,
      cx: (p.topLeft.x + p.topRight.x + p.bottomLeft.x + p.bottomRight.x) / 4 / image.width,
      cy: (p.topLeft.y + p.topRight.y + p.bottomLeft.y + p.bottomRight.y) / 4 / image.height,
    };
  });
}

/** Modulni oldindan yuklash — birinchi kadr kutib qolmasin */
export async function zxingWarm(): Promise<void> {
  try { await readBarcodes(new ImageData(8, 8), OPTS); } catch { /* bo'sh rasm */ }
}
