// Kamera oqimi — bitta joyda: ochish, qayta ishlatish, o'chirish.
//
// Ruxsat iloji boricha KAM so'ralishi uchun: panel yopilganda kamera darhol o'chirilmaydi, 45 soniya "tayyor"
// turadi (kadrlar to'xtatilgan) — shu orada qayta ochilsa, telefon ruxsatni qayta so'ramaydi va kamera darhol
// yonadi (iPhone har yangi so'rovda oyna chiqarishi mumkin). Ilova fonga o'tsa — kamera o'sha zahoti o'chadi.
import { markCameraOk } from './permissions';

const KEEP_MS = 45_000;
let warm: MediaStream | null = null;
let timer = 0;

const live = (s: MediaStream | null) => !!s && s.getVideoTracks()[0]?.readyState === 'live';
const stopAll = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());

export async function openCamera(): Promise<MediaStream> {
  if (live(warm)) {
    const s = warm!;
    warm = null; clearTimeout(timer);
    s.getVideoTracks()[0].enabled = true;
    return s;
  }
  // 4:3 so'raladi: telefon tik turganda kadrning eni 16:9 dagidan ~1/3 kengroq bo'ladi —
  // keng va past panelga shtrix-kod to'liq sig'adi
  const s = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 }, frameRate: { ideal: 30 } },
  });
  markCameraOk(true);
  return s;
}

export function releaseCamera(s: MediaStream | null): void {
  if (!s) return;
  if (document.visibilityState !== 'visible' || !live(s)) { stopAll(s); return; }
  if (warm && warm !== s) stopAll(warm);
  s.getVideoTracks()[0].enabled = false;
  warm = s;
  clearTimeout(timer);
  timer = window.setTimeout(dropWarm, KEEP_MS);
}

function dropWarm() { clearTimeout(timer); stopAll(warm); warm = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') dropWarm(); });
window.addEventListener('pagehide', dropWarm);
