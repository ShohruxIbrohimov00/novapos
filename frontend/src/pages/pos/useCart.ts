import { useCallback, useEffect, useMemo, useState } from 'react';
import { cartDiscountAmount, isWeight, lineTotal, type CartDiscount, type CartItem, type Product } from './types';

const KEY = 'pos_cart_v2';
const DISC_KEY = 'pos_cart_disc_v1';
const HELD_KEY = 'pos_held_v1';
const MAX_HELD = 10;

/** Kechiktirilgan chek (shu qurilmada saqlanadi) */
export interface HeldCart { id: string; at: string; label: string; items: CartItem[]; discount: CartDiscount | null }

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
}
function save(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* yopiq */ }
}

/** Savat — sahifa yangilansa ham saqlanadi */
export function useCart() {
  const [items, setItems] = useState<CartItem[]>(() => load(KEY, []));
  const [discount, setCartDiscount] = useState<CartDiscount | null>(() => load(DISC_KEY, null));
  const [held, setHeld] = useState<HeldCart[]>(() => load(HELD_KEY, []));

  useEffect(() => { save(KEY, items); }, [items]);
  useEffect(() => { save(DISC_KEY, discount); }, [discount]);
  useEffect(() => { save(HELD_KEY, held); }, [held]);
  // Savat bo'shasa — chek chegirmasi ham tushadi
  useEffect(() => { if (!items.length && discount) setCartDiscount(null); }, [items.length, discount]);

  /** Qo'shadi. Vaznli tovar 0 miqdor bilan qo'shiladi (miqdor oynasi ochiladi). */
  const add = useCallback((p: Product) => {
    setItems((list) => {
      const ex = list.find((i) => i.id === p.id);
      if (ex) {
        if (isWeight(ex.unit)) return list;                      // vazn — oynada o'zgartiriladi
        return list.map((i) => (i.id === p.id ? { ...i, qty: i.qty + 1, stock: p.quantity } : i));
      }
      return [...list, { id: p.id, name: p.name, unit: p.unit_type, price: p.price_out, qty: isWeight(p.unit_type) ? 0 : 1, stock: p.quantity }];
    });
  }, []);

  /** Tarozi shtrix-kodi: aniq miqdor (yoki summa) bilan. Shu tovar savatda bo'lsa — qo'shiladi (ikkinchi paket). */
  const addMeasured = useCallback((p: Product, qty: number, fixedTotal?: number) => {
    setItems((list) => {
      const ex = list.find((i) => i.id === p.id);
      if (ex) {
        const q = Math.round((ex.qty + qty) * 1000) / 1000;
        const ft = fixedTotal != null || ex.fixedTotal != null
          ? Math.round((ex.fixedTotal ?? ex.qty * ex.price) + (fixedTotal ?? qty * p.price_out)) : undefined;
        return list.map((i) => (i.id === p.id ? { ...i, qty: q, fixedTotal: ft, stock: p.quantity } : i));
      }
      return [...list, { id: p.id, name: p.name, unit: p.unit_type, price: p.price_out, qty: Math.round(qty * 1000) / 1000, fixedTotal, stock: p.quantity }];
    });
  }, []);

  const setQty = useCallback((id: number, qty: number) => {
    setItems((list) => list
      .map((i) => (i.id === id ? { ...i, qty: Math.max(0, Math.round(qty * 1000) / 1000), fixedTotal: undefined } : i))
      .filter((i) => i.qty > 0 || isWeight(i.unit)));
  }, []);

  /** Vaznli tovar: summa bo'yicha (masalan "10 000 so'mlik go'sht") */
  const setTotal = useCallback((id: number, total: number) => {
    setItems((list) => list.map((i) => (i.id === id && i.price > 0
      ? { ...i, qty: Math.round((total / i.price) * 1000) / 1000, fixedTotal: Math.round(total) } : i)));
  }, []);

  /** Qator chegirmasi, so'mda (0 — olib tashlash) */
  const setLineDiscount = useCallback((id: number, amount: number) => {
    setItems((list) => list.map((i) => (i.id === id ? { ...i, discount: amount > 0 ? Math.round(amount) : undefined } : i)));
  }, []);

  /** Narx, nom va qoldiqni ombordagi eng so'nggi ma'lumot bilan yangilash
   *  (savat localStorage'da saqlanadi — admin narxni o'zgartirgan bo'lsa eski narx qolmasin) */
  const sync = useCallback((products: Product[]) => {
    const byId = new Map(products.map((p) => [p.id, p]));
    setItems((list) => {
      let changed = false;
      const next = list.map((i) => {
        const p = byId.get(i.id);
        if (!p || (p.price_out === i.price && p.quantity === i.stock && p.name === i.name)) return i;
        changed = true;
        // "10 000 so'mlik" vaznli tovar — summa saqlanadi, miqdor yangi narxdan qayta hisoblanadi
        const qty = i.fixedTotal && p.price_out > 0 ? Math.round((i.fixedTotal / p.price_out) * 1000) / 1000 : i.qty;
        return { ...i, name: p.name, price: p.price_out, stock: p.quantity, qty };
      });
      return changed ? next : list;
    });
  }, []);

  const remove = useCallback((id: number) => setItems((l) => l.filter((i) => i.id !== id)), []);
  const clear = useCallback(() => { setItems([]); setCartDiscount(null); }, []);

  // ── Chekni kechiktirish: mijoz pul olib kelguncha keyingisiga sotish
  const hold = useCallback((label?: string) => {
    if (!items.length) return false;
    const h: HeldCart = { id: `${Date.now()}`, at: new Date().toISOString(), label: label?.trim() || '', items, discount };
    setHeld((l) => [h, ...l].slice(0, MAX_HELD));
    setItems([]); setCartDiscount(null);
    return true;
  }, [items, discount]);

  /** Kechiktirilgan chekni qaytarish. Joriy savat bo'sh bo'lmasa — u o'rniga kechiktiriladi. */
  const resume = useCallback((id: string) => {
    const h = held.find((x) => x.id === id);
    if (!h) return;
    setHeld((l) => {
      const rest = l.filter((x) => x.id !== id);
      return items.length
        ? [{ id: `${Date.now()}`, at: new Date().toISOString(), label: '', items, discount }, ...rest].slice(0, MAX_HELD)
        : rest;
    });
    setItems(h.items); setCartDiscount(h.discount);
  }, [held, items, discount]);

  const dropHeld = useCallback((id: string) => setHeld((l) => l.filter((x) => x.id !== id)), []);

  const subtotal = useMemo(() => items.reduce((s, i) => s + lineTotal(i), 0), [items]);
  const cartDiscount = cartDiscountAmount(subtotal, discount);
  const total = subtotal - cartDiscount;
  const pendingWeight = useMemo(() => items.filter((i) => isWeight(i.unit) && i.qty <= 0), [items]);

  return {
    items, add, addMeasured, setQty, setTotal, setLineDiscount, remove, clear, sync,
    discount, setCartDiscount, subtotal, cartDiscount, total, pendingWeight,
    held, hold, resume, dropHeld,
  };
}
