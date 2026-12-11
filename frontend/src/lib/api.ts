// Barcha server so'rovlari shu yerdan o'tadi.
// - Token qo'shiladi (eski sahifalar bilan bir xil localStorage kaliti)
// - 401 → /login, 402 → Sozlamalar → Obuna
// - Internet yo'qligi alohida xato turi (ApiError.offline)
import { clearSession, getToken, setToken } from './auth';
import { setAuthToken } from './db';

export class ApiError extends Error {
  status: number;
  offline: boolean;
  /** Server xato kodi (masalan DEVICE_UNKNOWN, PIN_WRONG) */
  code?: string;
  constructor(message: string, status = 0, offline = false, code?: string) {
    super(message);
    this.status = status;
    this.offline = offline;
    this.code = code;
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

function detailToMessage(detail: unknown): string {
  if (!detail) return 'Xatolik yuz berdi';
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((e) => e?.msg ?? String(e)).join(', ');
  if (typeof detail === 'object') {
    const d = detail as Record<string, unknown>;
    return String(d.message ?? d.detail ?? d.msg ?? JSON.stringify(d));
  }
  return String(detail);
}

const AUTH_CALL = /^\/api\/auth\/(login|login-pin|register-store|device-login|device\/forget)/;

/** timeoutMs — shuncha kutib javob bo'lmasa "internet yo'q" deb hisoblanadi (zaif tarmoqda osilib qolmaslik uchun) */
export async function api<T = unknown>(path: string, method: Method = 'GET', body?: unknown, opts?: { timeoutMs?: number }): Promise<T> {
  const url = path.startsWith('/api') ? path : `/api${path}`;
  // O'zgartirish so'rovlari internetsiz darhol rad etiladi.
  // O'qish (GET) esa baribir yuboriladi — Service Worker javobni keshdan beradi.
  if (method !== 'GET' && !navigator.onLine) throw new ApiError("Internet aloqasi yo'q", 0, true);

  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';

  let res: Response;
  const ctl = opts?.timeoutMs ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), opts!.timeoutMs) : undefined;
  try {
    res = await fetch(url, {
      method,
      headers,
      cache: 'no-store',
      signal: ctl?.signal,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Internet aloqasi yo'q", 0, true);
  } finally {
    clearTimeout(timer);
  }
  // Service Worker: tarmoq yo'q va keshda ham yo'q
  if (res.headers.get('X-SW-Offline')) throw new ApiError("Internet aloqasi yo'q", 0, true);

  // Server sessiyani uzaytirdi — yangi token (SW fondagi yuborish uchun IDB'ga ham)
  const fresh = res.headers.get('X-New-Token');
  if (fresh && res.ok && getToken() === token) { setToken(fresh); void setAuthToken(fresh); }

  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;

  if (res.status === 401 && !AUTH_CALL.test(url)) {
    clearSession();
    if (!location.pathname.startsWith('/app/login')) location.replace('/app/login');
    throw new ApiError('Sessiya tugagan', 401);
  }
  if (res.status === 402) {
    // Sozlamalarda (to'lov qilinadigan joy) qayta yo'naltirilmaydi — aks holda cheksiz aylanadi
    if (!/^\/(app\/)?settings/.test(location.pathname)) location.href = '/app/settings#obuna';
    throw new ApiError("Obuna muddati tugagan. To'lov qiling.", 402);
  }
  if (!res.ok) throw new ApiError(detailToMessage(data?.detail ?? data), res.status, false, typeof data?.code === 'string' ? data.code : undefined);
  return data as T;
}

/** Faylni yuklab olish (masalan, Excel hisobot): token bilan so'raladi, brauzer faylni saqlaydi */
export async function download(path: string, fallbackName: string): Promise<void> {
  if (!navigator.onLine) throw new ApiError("Internet aloqasi yo'q", 0, true);
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' });
  } catch {
    throw new ApiError("Internet aloqasi yo'q", 0, true);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(detailToMessage(data?.detail ?? data), res.status);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
