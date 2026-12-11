// Qurilma ruxsatlari: kamera va doimiy xotira.
//
// Veb-ilova telefondan "abadiy" ruxsatni majburan ololmaydi — buni faqat foydalanuvchi va telefon sozlamalari
// hal qiladi. Shuning uchun: (1) ruxsat oldindan, tushuntirib so'raladi; (2) rad etilgan yoki tushib qolgan
// bo'lsa — aynan shu telefon uchun qadam-baqadam yo'riqnoma ko'rsatiladi.
//
// Android'da ruxsat "yo'qolishi"ning odatiy sabablari:
//  • ruxsat oynasida "Faqat shu safar" tanlangan — ilova yopilishi bilan ruxsat tushadi;
//  • Chrome/Android ishlatilmagan ilova va saytlarning ruxsatlarini o'zi olib tashlaydi.

export type CamState = 'granted' | 'prompt' | 'denied' | 'unknown';
export type Platform = 'ios' | 'android' | 'other';

const CAM_OK = 'nova_cam_ok';         // permissions.query yo'q brauzerlar uchun: oxirgi marta ruxsat bor edi
const SETUP = 'nova_setup_v1';        // boshlang'ich sozlash ekrani ko'rsatildi

export function platform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

export async function cameraState(): Promise<CamState> {
  if (!navigator.mediaDevices?.getUserMedia) return 'denied';
  try {
    const st = await navigator.permissions.query({ name: 'camera' as PermissionName });
    return st.state as CamState;
  } catch {
    try { return localStorage.getItem(CAM_OK) === '1' ? 'granted' : 'unknown'; } catch { return 'unknown'; }
  }
}

/** Ruxsat holati o'zgarsa (sozlamalarda yoqildi/o'chirildi) — darhol xabar */
export function onCameraChange(cb: (s: CamState) => void): () => void {
  let st: PermissionStatus | null = null;
  let off = false;
  const fire = () => { if (st) cb(st.state as CamState); };
  navigator.permissions?.query({ name: 'camera' as PermissionName })
    .then((s) => { if (off) return; st = s; s.addEventListener('change', fire); })
    .catch(() => { /* qo'llanmaydi */ });
  return () => { off = true; st?.removeEventListener('change', fire); };
}

/** Kameraga ruxsat so'raydi (tugma bosilganda chaqiriladi). Kamera darhol o'chiriladi. */
export async function requestCamera(): Promise<CamState> {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    s.getTracks().forEach((t) => t.stop());
    markCameraOk(true);
    return 'granted';
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') { markCameraOk(false); return 'denied'; }
    // Kamera band yoki topilmadi — ruxsat masalasi emas
    return (await cameraState()) === 'denied' ? 'denied' : 'unknown';
  }
}

export function markCameraOk(ok: boolean): void {
  try { if (ok) localStorage.setItem(CAM_OK, '1'); else localStorage.removeItem(CAM_OK); } catch { /* yopiq */ }
}

/**
 * Doimiy xotira: brauzer joy tugaganda ilova ma'lumotlarini (tovarlar keshi, internetsiz sotuvlar)
 * o'zi o'chirib yubormasin. O'rnatilgan ilovada odatda so'ramasdan beriladi.
 */
export async function persistStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return false; }
}

export function setupDone(): boolean {
  try { return localStorage.getItem(SETUP) === '1'; } catch { return true; }
}
export function markSetupDone(): void {
  try { localStorage.setItem(SETUP, '1'); } catch { /* yopiq */ }
}

/** Kamera rad etilgan/tushib qolgan bo'lsa — shu telefon uchun qayta yoqish yo'li */
export function cameraHelpSteps(p: Platform = platform()): string[] {
  if (p === 'ios') return [
    'iPhone "Sozlamalar" (Settings) ilovasini oching',
    'Pastga tushib "Safari" ni bosing',
    '"Kamera" (Camera) → "Ruxsat berish" (Allow) ni tanlang',
    'NovaPOS ni to\'liq yopib, qayta oching',
  ];
  if (p === 'android') return [
    'Telefon bosh ekranida NovaPOS belgisini bosib turing → "Ilova haqida" (App info)',
    '"Ruxsatlar" → "Kamera" → "Ilovadan foydalanilganda ruxsat" ni tanlang ("Faqat shu safar" EMAS)',
    'Shu sahifada "Ishlatilmasa, ruxsatlarni olib tashlash" ni o\'chiring',
    'Bo\'lmasa: Chrome → ⋮ → Sozlamalar → Sayt sozlamalari → Kamera → novapos.uz → Ruxsat berish',
  ];
  return [
    'Manzil qatoridagi qulf belgisini bosing',
    '"Kamera" → "Ruxsat berish" ni tanlang va sahifani yangilang',
  ];
}
