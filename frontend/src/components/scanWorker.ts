/* Shtrix-kod o'quvchi — alohida oqimda: kadr tahlil qilinayotganda sahifa va video qotmaydi. */
import { zxingRead, zxingWarm, type ScanHit } from './zxingRead';

export interface ScanRes { id: number; hits: ScanHit[] }

const post = (m: ScanRes) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<{ id: number; image: ImageData } | 'warm'>) => {
  if (e.data === 'warm') { await zxingWarm(); post({ id: -1, hits: [] }); return; }
  const { id, image } = e.data;
  try { post({ id, hits: await zxingRead(image) }); }
  catch { post({ id, hits: [] }); }
};
