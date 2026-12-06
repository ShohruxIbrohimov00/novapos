import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { getAll, replaceAll } from '@/lib/db';
import { useLive, type ProductEdited, type StockItem } from '@/lib/live';
import type { Product } from './products';

/**
 * Mahsulotlar: avval qurilma keshidan (darhol, oflayn ham), keyin serverdan.
 * Server ro'yxati faqat o'zgargan bo'lsa qayta chiziladi — lip-lip qilmaydi.
 */
export function useProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [ready, setReady] = useState(false);       // keshdan yoki serverdan nimadir keldi
  const [synced, setSynced] = useState(false);     // serverdan yangi ro'yxat olindi
  const sigRef = useRef('');

  const apply = useCallback((list: Product[]) => {
    const alive = list.filter((p) => !p.is_deleted);
    const sig = alive.map((p) => `${p.id}|${p.name}|${p.quantity}|${p.price_in}|${p.price_out}|${p.barcode}|${p.short_code}|${p.min_stock_limit}|${p.category_id}|${p.category_name}|${p.unit_type}`).join(';');
    if (sig !== sigRef.current) { sigRef.current = sig; setProducts(alive); }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = await api<Product[]>('/api/products/');
      if (Array.isArray(list)) {
        apply(list);
        setSynced(true); setReady(true);
        replaceAll('products_cache', list).catch(() => {});
      }
    } catch { /* oflayn — keshdagi ro'yxat qoladi */ }
  }, [apply]);

  useEffect(() => {
    let cancelled = false;
    getAll<Product>('products_cache').then((cached) => {
      if (cancelled) return;
      if (cached.length) { apply(cached); setReady(true); }
    });
    refresh();
    // Boshqa kassada sotuv bo'lsa ham qoldiq yangilanib tursin
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => { cancelled = true; window.removeEventListener('focus', onFocus); window.removeEventListener('online', onFocus); };
  }, [apply, refresh]);

  /** Sotuvdan keyin qoldiqni darhol kamaytirish (ekranda ham, keshda ham) */
  const decreaseStock = useCallback((sold: { id: number; qty: number }[]) => {
    setProducts((list) => {
      const next = list.map((p) => {
        const s = sold.find((x) => x.id === p.id);
        return s ? { ...p, quantity: Math.max(0, Math.round((p.quantity - s.qty) * 1000) / 1000) } : p;
      });
      replaceAll('products_cache', next).catch(() => {});
      return next;
    });
  }, []);

  // ── Real vaqt: boshqa kassa sotsa, admin narxni o'zgartirsa, kirim bo'lsa — ekran darhol yangilanadi
  const patch = useCallback((fn: (p: Product) => Product | null) => {
    setProducts((list) => {
      let changed = false;
      const next: Product[] = [];
      for (const p of list) {
        const q = fn(p);
        if (q !== p) changed = true;
        if (q) next.push(q);
      }
      if (!changed) return list;
      replaceAll('products_cache', next).catch(() => {});
      return next;
    });
  }, []);
  const refreshSoon = useRef<ReturnType<typeof setTimeout>>();
  useLive(['connected', 'stock_updated', 'product_edited', 'product_added', 'product_deleted'], (ev, data) => {
    if (ev === 'stock_updated') {
      const items = new Map(((data.items as StockItem[]) ?? []).map((i) => [i.product_id, i.new_qty]));
      patch((p) => (items.has(p.id) && items.get(p.id) !== p.quantity ? { ...p, quantity: items.get(p.id)! } : p));
    } else if (ev === 'product_edited') {
      const e = data as unknown as ProductEdited;
      patch((p) => (p.id !== e.product_id ? p
        : { ...p, name: e.name, quantity: e.quantity, price_out: e.price_out, barcode: e.barcode, short_code: e.short_code }));
    } else if (ev === 'product_deleted') {
      const id = Number(data.product_id);
      patch((p) => (p.id === id ? null : p));
    } else {
      // Yangi tovar (to'liq ma'lumot kerak) yoki qayta ulanish (o'tkazib yuborilgan o'zgarishlar) — ro'yxatni qayta olish
      clearTimeout(refreshSoon.current);
      refreshSoon.current = setTimeout(refresh, 300);
    }
  });

  return { products, ready, synced, refresh, decreaseStock };
}
