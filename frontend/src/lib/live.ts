// Real vaqt kanali — server: /ws/{store_id}?token=... (app/main.py, app/websocket_manager.py)
// Bitta ulanish butun ilova uchun: kimdir tinglayotgan bo'lsa ochiq turadi, hech kim qolmasa — yopiladi.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getToken, getUser } from './auth';

export type LiveEvent =
  | 'connected' | 'sale_created' | 'sale_changed' | 'stock_updated' | 'product_added' | 'product_edited'
  | 'product_deleted' | 'expense_added' | 'employee_activity';

export interface StockItem { product_id: number; name: string; new_qty: number; barcode?: string | null; short_code?: string | null }
export interface ProductEdited { product_id: number; name: string; quantity: number; price_out: number; barcode: string | null; short_code: string | null }

type Handler = (event: LiveEvent, data: Record<string, unknown>) => void;
export type LiveStatus = 'off' | 'connecting' | 'open';

const PING_MS = 25_000;           // server 60 s jimlikdan keyin uzadi
const MAX_BACKOFF_MS = 30_000;

const handlers = new Set<Handler>();
const statusListeners = new Set<() => void>();
let ws: WebSocket | null = null;
let status: LiveStatus = 'off';
let ping: ReturnType<typeof setInterval> | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let backoff = 1000;
let authFailed = false;

function setStatus(s: LiveStatus) {
  if (s === status) return;
  status = s;
  statusListeners.forEach((l) => l());
}

function connect() {
  clearTimeout(retry);
  if (ws || !handlers.size || authFailed || !navigator.onLine) return;
  const token = getToken();
  const storeId = getUser()?.store_id;
  if (!token || !storeId) return;                       // superadmin (do'konsiz) — kanal yo'q

  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = new WebSocket(`${proto}://${location.host}/ws/${storeId}?token=${encodeURIComponent(token)}`);
  ws = sock;
  setStatus('connecting');

  sock.onopen = () => {
    backoff = 1000;
    setStatus('open');
    ping = setInterval(() => { if (sock.readyState === WebSocket.OPEN) sock.send('ping'); }, PING_MS);
  };
  sock.onmessage = (e) => {
    if (e.data === 'pong') return;
    try {
      const msg = JSON.parse(e.data) as { event: LiveEvent; data: Record<string, unknown> };
      handlers.forEach((h) => { try { h(msg.event, msg.data ?? {}); } catch { /* bitta tinglovchi xatosi boshqalarga ta'sir qilmasin */ } });
    } catch { /* JSON emas */ }
  };
  sock.onclose = (e) => {
    clearInterval(ping);
    if (ws === sock) ws = null;
    setStatus('off');
    if (e.code === 4001 || e.code === 4003) { authFailed = true; return; }   // token noto'g'ri — qayta urinish befoyda
    if (handlers.size) {
      retry = setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    }
  };
}

function disconnect() {
  clearTimeout(retry);
  clearInterval(ping);
  const s = ws;
  ws = null;
  s?.close(1000);
  setStatus('off');
}

if (typeof window !== 'undefined') {
  // Internet qaytsa yoki ilova oldinga chiqsa — kutmasdan qayta ulanish
  const kick = () => { backoff = 1000; if (!ws) connect(); };
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
  window.addEventListener('offline', () => { ws?.close(); });
}

/** Kanalni tinglash. Qaytgan funksiya — tinglashni to'xtatadi. */
export function subscribeLive(h: Handler): () => void {
  authFailed = false;
  handlers.add(h);
  connect();
  return () => {
    handlers.delete(h);
    if (!handlers.size) disconnect();
  };
}

/**
 * Komponentda tinglash. `handler` har chizishda yangi bo'lishi mumkin — ulanish qayta ochilmaydi.
 * `events` berilsa — faqat shu hodisalar keladi.
 */
export function useLive(events: LiveEvent[] | null, handler: (event: LiveEvent, data: Record<string, unknown>) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  const key = events?.join(',') ?? '*';
  useEffect(() => {
    const only = key === '*' ? null : new Set(key.split(','));
    return subscribeLive((ev, data) => { if (!only || only.has(ev)) ref.current(ev, data); });
  }, [key]);
}

/** Ulanish holati (indikator uchun) */
export function useLiveStatus(): LiveStatus {
  return useSyncExternalStore(
    (cb) => { statusListeners.add(cb); return () => statusListeners.delete(cb); },
    () => status,
    () => 'off',
  );
}
