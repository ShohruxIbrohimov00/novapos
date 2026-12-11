import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { getUser, isAdmin } from '@/lib/auth';
import { newClientUid, pendingCount, queueOfflineSale, syncOfflineSales, type SalePayload } from '@/lib/offlineSales';
import { SYNCED_EVENT } from '@/lib/offlineCare';
import { useConfirm, useToast } from '@/components/ui';
import { CameraScanner } from '@/components/CameraScanner';
import { CartPanel, CartTools } from './CartPanel';
import { CheckoutModal, type CheckoutResult } from './CheckoutModal';
import { ProductGrid, QuickChips } from './ProductGrid';
import { ProductSearch, type SearchHandle } from './ProductSearch';
import { beep, type ReceiptData } from './receipt';
import { ReceiptModal } from './ReceiptModal';
import { isWeight, lineDiscounts, type CartItem, type Product } from './types';
import { DiscountModal } from './DiscountModal';
import { HeldModal } from './HeldModal';
import { useCart } from './useCart';
import { useProducts } from '@/lib/useProducts';
import { useScanner } from '@/lib/useScanner';
import { hasKeyboard } from '@/lib/device';
import { findScaleProduct, parseScaleBarcode, scaleQuantity } from '@/lib/scale';
import type { ShiftReport } from '@/lib/shift';
import { ShiftModal } from '@/components/shift/ShiftModal';
import '@/components/shift/shift.css';
import { WeightModal } from './WeightModal';
import './pos.css';

type MobileView = 'cart' | 'products';

export function PosPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const { products, ready, synced, refresh, decreaseStock } = useProducts();
  const cart = useCart();
  const [weightId, setWeightId] = useState<number | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [camera, setCamera] = useState(false);
  const [view, setView] = useState<MobileView>('cart');
  const [pending, setPending] = useState(0);
  const search = useRef<SearchHandle>(null);
  // Chegirma — faqat butun chekka (har tovarga alohida chegirma yo'q)
  const [discOpen, setDiscOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  // Kassir chegirmasi chegarasi (admin uchun — cheklanmagan)
  const [discLimit, setDiscLimit] = useState<number | null>(null);
  useEffect(() => {
    if (isAdmin()) return;
    api<{ max_cashier_discount?: number | null }>('/api/stores/me').then((s) => setDiscLimit(s.max_cashier_discount ?? null)).catch(() => {});
  }, []);

  // ── Kassa smenasi. undefined — hali yuklanmadi (yoki oflayn), null — ochiq smena yo'q
  const [shift, setShift] = useState<ShiftReport | null | undefined>(undefined);
  const [shiftModal, setShiftModal] = useState(false);
  const loadShift = useCallback(async (promptIfClosed = false): Promise<boolean> => {
    try {
      const s = await api<ShiftReport | null>('/api/shifts/current');
      setShift(s);
      if (promptIfClosed && !s) setShiftModal(true);      // kassaga kirganda smena yopiq — ochishni taklif qilish
      return true;
    } catch { return false; /* oflayn — smena keyin yuklanadi */ }
  }, []);
  useEffect(() => { loadShift(true); }, [loadShift]);
  const openShiftModal = async () => {
    if (await loadShift()) setShiftModal(true);
    else toast.show("Smenani ko'rish uchun internet kerak", 'warning');
  };

  // ── Avvalgi versiyadan qolgan qator chegirmalari (endi faqat chekka chegirma) — bir marta tozalash
  useEffect(() => {
    for (const i of cart.items) if (i.discount) cart.setLineDiscount(i.id, 0);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Savatdagi narx/qoldiq — ombor yangilanganda avtomatik
  const syncCart = cart.sync;
  useEffect(() => { if (products.length) syncCart(products); }, [products, syncCart]);

  // ── Oflayn navbat: kirishda va internet qaytganda yuborish
  const flushOffline = useCallback(async () => {
    const sent = await syncOfflineSales();
    if (sent) { toast.show(`${sent} ta oflayn sotuv serverga yuborildi`, 'success'); refresh(); }
    setPending(await pendingCount());
  }, [toast, refresh]);
  useEffect(() => {
    flushOffline();
    window.addEventListener('online', flushOffline);
    // Fonda (lib/offlineCare) yuborilganda — hisoblagich va qoldiqlar yangilanadi
    const onSynced = (e: Event) => {
      const sent = (e as CustomEvent<number>).detail;
      if (sent) { toast.show(`${sent} ta oflayn sotuv serverga yuborildi`, 'success'); refresh(); }
      void pendingCount().then(setPending);
    };
    window.addEventListener(SYNCED_EVENT, onSynced);
    return () => { window.removeEventListener('online', flushOffline); window.removeEventListener(SYNCED_EVENT, onSynced); };
  }, [flushOffline, toast, refresh]);

  // ── Savatdagi soni (kartochkalarda ko'rsatiladi) va "qo'shildi" belgisi
  const inCart = useMemo(() => {
    const m: Record<number, number> = {};
    for (const i of cart.items) m[i.id] = i.qty;
    return m;
  }, [cart.items]);
  const [added, setAdded] = useState<{ name: string; qty: number; key: number } | null>(null);
  useEffect(() => {
    if (!added) return;
    const t = window.setTimeout(() => setAdded(null), 1600);
    return () => window.clearTimeout(t);
  }, [added]);

  // ── Tovar qo'shish
  const pick = useCallback((p: Product): boolean => {
    if (p.quantity <= 0) { beep('err'); toast.show(`${p.name} — omborda qolmagan`, 'error'); return false; }
    setReceipt(null);                        // oldingi chek ochiq bo'lsa — yangi sotuv boshlanadi
    cart.add(p);
    beep('ok');
    try { navigator.vibrate?.(15); } catch { /* yo'q */ }
    if (!isWeight(p.unit_type)) setAdded({ name: p.name, qty: (inCart[p.id] ?? 0) + 1, key: Date.now() });
    if (isWeight(p.unit_type)) setWeightId(p.id);
    return true;
  }, [cart, toast, inCart]);

  const addMeasured = cart.addMeasured;
  /** Kod bo'yicha qo'shish. Qaytaradi: qo'shilgan tovar nomi (kamera panelida ko'rsatiladi) yoki null */
  const byCode = useCallback(async (code: string): Promise<string | null> => {
    const local = products.find((p) => p.barcode === code || p.short_code === code);
    if (local) return pick(local) ? local.name : null;
    // Tarozi yorlig'i (EAN-13, 20–28): ichida PLU kodi va og'irlik/narx
    const sc = parseScaleBarcode(code);
    const sp = sc && findScaleProduct(products, sc.item);
    if (sc && sp) {
      const m = scaleQuantity(sp, sc);
      if (!m) { beep('err'); toast.show(`${sp.name}: tarozi kodida miqdor yo'q`, 'error'); return null; }
      if (sp.quantity <= 0) { beep('err'); toast.show(`${sp.name} — omborda qolmagan`, 'error'); return null; }
      setReceipt(null);
      addMeasured(sp, m.qty, m.fixedTotal);
      beep('ok');
      return sp.name;
    }
    try {
      const p = await api<Product>(`/api/products/scan/${encodeURIComponent(code)}`);
      if (p?.id) return pick(p) ? p.name : null;
    } catch { /* topilmadi yoki oflayn */ }
    beep('err');
    toast.show(`"${code}" kodli tovar topilmadi`, 'error');
    return null;
  }, [products, pick, toast, addMeasured]);

  useScanner(byCode);
  const closeCamera = useCallback(() => setCamera(false), []);

  // ── Tezkor tugmalar: F2 — qidiruv, F4 — to'lov
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); setView('products'); search.current?.focus(); }
      if (e.key === 'F4' && !document.querySelector('.ui-modal')) { e.preventDefault(); openCheckout(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  function openCheckout() {
    if (!cart.items.length) return;
    if (cart.pendingWeight.length) {
      toast.show(`Miqdor kiritilmagan: ${cart.pendingWeight.map((i) => i.name).join(', ')}`, 'warning');
      setWeightId(cart.pendingWeight[0].id);
      return;
    }
    setCheckoutOpen(true);
  }

  // ── Sotuvni yakunlash
  const finish = async (r: CheckoutResult) => {
    const user = getUser();
    const items: CartItem[] = cart.items.map((i) => ({ ...i }));
    const discounts = lineDiscounts(items, cart.discount);      // qator + chek chegirmasi, so'mda
    const payload: SalePayload = {
      store_id: user?.store_id ?? 0,
      customer_id: r.customer?.id ?? null,
      payment_method: r.method,
      paid_amount: r.paid,
      card_amount: r.method === 'aralash' ? r.card : undefined,
      rounding: r.rounding || undefined,
      client_uid: newClientUid(),
      items: items.map((i, k) => ({ product_id: i.id, quantity: i.qty, price_out: i.price, discount_amount: discounts[k] || undefined })),
    };
    const cartDiscount = cart.cartDiscount;
    const done = (data: ReceiptData) => {
      decreaseStock(items.map((i) => ({ id: i.id, qty: i.qty })));
      cart.clear();
      setCheckoutOpen(false);
      setReceipt(data);
      setView('cart');
      beep('ok');
    };
    const base = { items, paid: r.paid, card: r.card, discount: cartDiscount || undefined, rounding: r.rounding || undefined, method: r.method, customer: r.customer?.name ?? null };

    setBusy(true);
    try {
      const res = await api<{ receipt_number: string; receipt_label?: string; created_at: string; total_amount: number }>('/api/sales/checkout', 'POST', payload,
        // Zaif internet: 12 soniyada javob bo'lmasa — navbatga (server client_uid bo'yicha takrorni yozmaydi)
        { timeoutMs: 12000 });
      done({ ...base, number: res.receipt_label ?? res.receipt_number, date: res.created_at, total: res.total_amount });
      if (!shift) loadShift();                // smena yo'q edi — server avtomatik ochdi
    } catch (e) {
      if (e instanceof ApiError && e.offline) {
        // Faqat internet yo'q bo'lsa — navbatga. Server rad etsa (qoldiq yetmaydi va h.k.) — sotuv O'TMAGAN.
        await queueOfflineSale(payload);
        setPending(await pendingCount());
        done({ ...base, number: 'OFFLINE', date: new Date().toISOString(), total: cart.total + (r.rounding || 0), offline: true });
      } else {
        beep('err');
        toast.show((e as Error).message, 'error');
        refresh();                           // narx yoki qoldiq o'zgargan bo'lishi mumkin — savat yangilanadi
      }
    } finally { setBusy(false); }
  };

  const holdCart = () => { if (cart.hold()) toast.show('Chek kechiktirildi — soat tugmasidan qaytarasiz', 'info'); };

  // Savatni tozalash — tasdiq bilan (telefonda tasodifan bosilishi oson)
  const clearCart = async () => {
    if (!cart.items.length) return;
    const ok = await confirm({ title: 'Savatni tozalash', message: `${cart.items.length} xil tovar savatdan olib tashlanadi.`, confirmText: 'Tozalash', danger: true });
    if (ok) cart.clear();
  };

  const weightItem = cart.items.find((i) => i.id === weightId) ?? null;
  // undefined — oyna yopiq, null — chek chegirmasi, CartItem — qator chegirmasi

  return (
    <div className="pos" data-view={view} data-cam={camera ? 'on' : undefined}>
      <CameraScanner inline open={camera} onClose={closeCamera} onScan={byCode} />
      <div className="pos__left">
        <div className="pos__bar">
          <ProductSearch ref={search} products={products} onPick={pick} onCode={byCode} onCamera={() => { setCamera(true); setView('cart'); }} />
          {/* Smena tugmasi darhol ko'rinadi (yuklanayotganda — oddiy rangda), keyin rangi o'zgaradi: joy sakramaydi */}
          <button type="button" className={`sh-chip ${shift === undefined ? '' : shift ? 'is-open' : 'is-closed'}`} onClick={openShiftModal}
                  title={shift === undefined ? 'Kassa smenasi' : shift ? 'Kassa smenasi: hisobot, pul kiritish/olish, yopish' : 'Smena ochilmagan — bosib oching'}>
            <i className="fa-solid fa-cash-register" aria-hidden="true" />
            <span className="sh-chip__label">{shift === undefined ? 'Smena' : shift ? `Smena ${shift.opened_at.slice(11, 16)}` : 'Smena yopiq'}</span>
          </button>
          {pending > 0 && (
            <button type="button" className="pos__pending" onClick={flushOffline} title="Yuborilmagan oflayn sotuvlar — bosib yuborish">
              <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" /> {pending}
            </button>
          )}
        </div>
        <div className="pos__switch">
          <div className="pos__tabs" role="tablist" aria-label="Ko'rinish">
          <button type="button" role="tab" aria-selected={view === 'cart'} onClick={() => setView('cart')}>
            Savat{cart.items.length > 0 && <span className="pos__switch-count">{cart.items.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={view === 'products'} onClick={() => setView('products')}>
            Tovarlar<span className="pos__switch-count">{products.length}</span>
          </button>
          </div>
          {/* Ikkala ko'rinishda ham — qator kengligi o'zgarmaydi */}
          <CartTools heldCount={cart.held.length} onShowHeld={() => setHeldOpen(true)} canEdit={cart.items.length > 0}
                     onHold={holdCart} onClear={clearCart} />
        </div>
        {/* Kodsiz tovarlar (non, ko'kat...) — telefonda "Savat / Tovarlar" ostida, "Tovarlar" ko'rinishida */}
        <QuickChips products={products} onPick={pick} inCart={inCart} />
        <div className="pos__products">
          <ProductGrid products={products} loading={!ready && !synced} onPick={pick} canAdd={isAdmin()} inCart={inCart} />
        </div>
        {added && (
          <div className="pos-added" key={added.key} role="status">
            <i className="fa-solid fa-circle-check" aria-hidden="true" /> <b>{added.name}</b> · savatda {added.qty}
          </div>
        )}
      </div>

      <CartPanel items={cart.items} subtotal={cart.subtotal} cartDiscount={cart.cartDiscount} total={cart.total}
                 onQty={cart.setQty} onWeight={setWeightId} onRemove={cart.remove} onClear={clearCart} onCheckout={openCheckout}
                 onCartDiscount={() => setDiscOpen(true)}
                 heldCount={cart.held.length} onShowHeld={() => setHeldOpen(true)}
                 onHold={holdCart} />
      {discOpen && (
        <DiscountModal open title="Chekka chegirma" base={cart.subtotal} maxPct={discLimit} initial={cart.discount}
                       onClose={() => setDiscOpen(false)} onApply={(d) => cart.setCartDiscount(d)} />
      )}
      <HeldModal open={heldOpen} held={cart.held} cartBusy={cart.items.length > 0} onClose={() => setHeldOpen(false)}
                 onResume={cart.resume} onDrop={cart.dropHeld} />

      <WeightModal item={weightItem} onClose={() => {
        // Miqdor kiritilmagan vaznli tovar savatda qolmasin
        if (weightItem && weightItem.qty <= 0) cart.remove(weightItem.id);
        setWeightId(null);
      }} onApply={(id, mode, v) => { if (mode === 'qty') cart.setQty(id, v); else cart.setTotal(id, v); setWeightId(null); }} />
      <CheckoutModal open={checkoutOpen} total={cart.total} busy={busy} onClose={() => setCheckoutOpen(false)} onSubmit={finish} />
      <ReceiptModal receipt={receipt} onClose={() => { setReceipt(null); if (hasKeyboard()) search.current?.focus(); }} />
      <ShiftModal open={shiftModal} shift={shift ?? null} onClose={() => setShiftModal(false)} onChanged={setShift} />
    </div>
  );
}
