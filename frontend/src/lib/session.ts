// Tizimdan chiqish — eski sahifalardagi doLogout() bilan bir xil qoidalar.
import { clearSession } from './auth';
import { openDb } from './db';
import { pendingCount, syncOfflineSales } from './offlineSales';

export type LogoutResult = { ok: true } | { ok: false; pending: number };

/** Serverga "shu qurilmadan chiqdim" — "Faol qurilmalar" ro'yxatidan o'chadi. Internet bo'lmasa kutilmaydi. */
async function endServerSession(): Promise<void> {
  let token: string | null = null;
  try { token = localStorage.getItem('access_token'); } catch { /* xotira yopiq */ }
  if (!token || !navigator.onLine) return;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 2500);
  try {
    await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: ctl.signal });
  } catch { /* tarmoq xatosi — token baribir qurilmadan o'chiriladi */ }
  finally { clearTimeout(t); }
}

/**
 * Yuborilmagan oflayn sotuvlar bo'lsa — chiqilmaydi (ular boshqa foydalanuvchi
 * nomidan yuborilib qolmasin). Aks holda: API keshi, token va savat tozalanadi.
 * otherUser — "Boshqa foydalanuvchi": eslab qolingan xodimning PIN oynasi emas, bo'sh login va parol ochiladi.
 */
export async function logout({ otherUser = false } = {}): Promise<LogoutResult> {
  let n = 0;
  try { n = await pendingCount(); } catch { /* IDB yo'q */ }
  if (n > 0) {
    if (navigator.onLine) syncOfflineSales().catch(() => {});
    return { ok: false, pending: n };
  }

  await endServerSession();

  // Superadmin do'konga "kirgan" bo'lsa — o'z hisobiga qaytadi
  try {
    const sup = localStorage.getItem('super_token');
    if (sup) {
      localStorage.setItem('access_token', sup);
      const su = localStorage.getItem('super_user_info');
      if (su) localStorage.setItem('user_info', su);
      ['super_token', 'super_user_info', 'pos_cart_v2'].forEach((k) => localStorage.removeItem(k));
      try { navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_API_CACHE' }); } catch { /* SW yo'q */ }
      location.href = '/app/superadmin/stores';
      return { ok: true };
    }
  } catch { /* xotira yopiq */ }

  try { navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_API_CACHE' }); } catch { /* SW yo'q */ }
  try {
    const db = await openDb();
    if (db.objectStoreNames.contains('auth')) {
      await new Promise<void>((res) => { const tx = db.transaction('auth', 'readwrite'); tx.objectStore('auth').clear(); tx.oncomplete = () => res(); tx.onerror = () => res(); });
    }
  } catch { /* IDB yo'q */ }
  clearSession();
  try { ['pos_cart_v2', 'nova_pin_lock_v1', 'nova_pin_lock_fails'].forEach((k) => localStorage.removeItem(k)); } catch { /* xotira yopiq */ }
  try { sessionStorage.removeItem('nova_unlocked'); } catch { /* yopiq */ }
  location.href = otherUser ? '/app/login?other=1' : '/app/login';
  return { ok: true };
}

/** Superadmin do'kon nomidan kiradi (yordam berish uchun). Chiqishda o'z hisobiga qaytadi. */
export function impersonate(token: string, userInfo: unknown): void {
  try {
    if (!localStorage.getItem('super_token')) {
      localStorage.setItem('super_token', localStorage.getItem('access_token') || '');
      localStorage.setItem('super_user_info', localStorage.getItem('user_info') || '');
    }
    localStorage.setItem('access_token', token);
    localStorage.setItem('user_info', JSON.stringify(userInfo));
    localStorage.removeItem('pos_cart_v2');
  } catch { /* xotira yopiq */ }
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_API_CACHE' }); } catch { /* SW yo'q */ }
  location.href = '/app/pos';
}

export function isImpersonating(): boolean {
  try { return !!localStorage.getItem('super_token'); } catch { return false; }
}
