// Ilova qulfi: o'rnatilgan ilova (bosh ekrandan) TO'LIQ yopilib qayta ochilganda — faqat PIN bilan kirish.
//
// "To'liq yopildi" belgisi — sessionStorage: u ilova jarayoni bilan birga o'chadi (ochiq ilovalar
// ro'yxatidan surib tashlanganda), lekin ilova ichida sahifa almashganda, yangilanganda saqlanadi.
//
// Internetsiz ham ochilishi kerak (kassa): PIN serverda tasdiqlangach, shu qurilmada uning
// tuzlangan xeshi (PBKDF2) saqlanadi va internet bo'lmaganda shu bilan tekshiriladi.
import { getToken, getUser } from './auth';
import { isImpersonating } from './session';
import { isStandalone as standalone } from './trustedDevice';

const UNLOCKED = 'nova_unlocked';          // sessionStorage
const LOCAL = 'nova_pin_lock_v1';          // localStorage: { user, salt, hash, len }
const FAILS = 'nova_pin_lock_fails';       // localStorage: internetsiz ketma-ket xatolar
export const MAX_OFFLINE_FAILS = 5;

interface LocalPin { user: string; salt: string; hash: string; len: number }

function tokenValid(): boolean {
  const t = getToken();
  if (!t) return false;
  try {
    const pl = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return Date.now() < pl.exp * 1000 - 30000;
  } catch { return false; }
}

/** Shu ishga tushishda ilova qulflangan bo'lishi kerakmi */
export function needsUnlock(): boolean {
  if (!standalone() || !tokenValid()) return false;
  const u = getUser();
  if (!u || u.role === 'super_admin' || isImpersonating()) return false;   // superadmin'da PIN yo'q
  try { if (sessionStorage.getItem(UNLOCKED) === '1') return false; } catch { return false; }
  // Internet yo'q va PIN bu qurilmada hali hech qachon tasdiqlanmagan — tekshirib bo'lmaydi, kassa to'xtamasin
  if (!navigator.onLine && !readLocal()) return false;
  return true;
}

/** Kirish/ochilish muvaffaqiyatli — shu ilova jarayoni davomida qayta so'ralmaydi */
export function markUnlocked(): void {
  try { sessionStorage.setItem(UNLOCKED, '1'); } catch { /* yopiq */ }
  try { localStorage.removeItem(FAILS); } catch { /* yopiq */ }
}

function readLocal(): LocalPin | null {
  try {
    const v = JSON.parse(localStorage.getItem(LOCAL) || 'null') as LocalPin | null;
    const u = getUser();
    return v && u && v.user === u.username ? v : null;
  } catch { return null; }
}

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pin: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 150_000, hash: 'SHA-256' }, key, 256);
  return b64(bits);
}

/** PIN serverda tasdiqlandi (kirish yoki qulfni ochish) — internetsiz ochish uchun eslab qolinadi */
export async function rememberPin(username: string, pin: string): Promise<void> {
  try {
    if (!crypto?.subtle) return;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derive(pin, salt);
    localStorage.setItem(LOCAL, JSON.stringify({ user: username, salt: b64(salt), hash, len: pin.length } satisfies LocalPin));
  } catch { /* xotira yoki WebCrypto yo'q */ }
}

export function forgetPin(): void {
  try { localStorage.removeItem(LOCAL); localStorage.removeItem(FAILS); } catch { /* yopiq */ }
}

/** PIN uzunligi ma'lum bo'lsa — shuncha raqam terilganda avtomatik tekshiriladi */
export function knownPinLength(): number | null {
  return readLocal()?.len ?? null;
}

export function offlineFails(): number {
  try { return Number(localStorage.getItem(FAILS) || 0); } catch { return 0; }
}

/** Internetsiz tekshiruv. null — bu qurilmada saqlangan PIN yo'q */
export async function checkLocal(pin: string): Promise<boolean | null> {
  const v = readLocal();
  if (!v || !crypto?.subtle) return null;
  const ok = (await derive(pin, unb64(v.salt))) === v.hash;
  if (!ok) { try { localStorage.setItem(FAILS, String(offlineFails() + 1)); } catch { /* yopiq */ } }
  return ok;
}

/**
 * O'rnatilgan ilovada "Chiqish" — sessiya o'chirilmaydi, ilova qulflanadi: keyingi safar PIN bilan
 * (internetsiz ham) ochiladi. To'liq chiqish — qulf ekranidagi "Boshqa foydalanuvchi".
 */
export function canLock(): boolean {
  if (!standalone() || !tokenValid()) return false;
  const u = getUser();
  return !!u && u.role !== 'super_admin' && !isImpersonating();
}

export function lockNow(): void {
  try { sessionStorage.removeItem(UNLOCKED); } catch { /* yopiq */ }
  location.replace('/app/pos');
}
