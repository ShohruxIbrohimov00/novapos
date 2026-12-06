import { describe, expect, it } from 'vitest';
import { buildEscPos, toPrinterText } from '@/lib/printer';
import { ean13Valid, findScaleProduct, parsePrefixes, parseScaleBarcode, SCALE_DEFAULTS, scaleQuantity } from '@/lib/scale';
import type { Product } from '@/lib/products';
import { cartDiscountAmount, lineDiscounts, lineTotal, type CartItem } from '@/pages/pos/types';

const product = (p: Partial<Product>): Product => ({
  id: 1, name: 'Olma', barcode: null, short_code: '123', unit_type: 'kg', price_in: 8000, price_out: 12000,
  quantity: 10, category_id: null, ...p,
});
const item = (i: Partial<CartItem>): CartItem => ({ id: 1, name: 'Non', unit: 'dona', price: 4000, qty: 1, stock: 99, ...i });

/** 12 raqamga nazorat raqamini qo'shadi */
function ean(body: string): string {
  let s = 0;
  for (let i = 0; i < 12; i++) s += Number(body[i]) * (i % 2 ? 3 : 1);
  return body + ((10 - (s % 10)) % 10);
}

describe('tarozi shtrix-kodi', () => {
  it('nazorat raqami', () => {
    const c = ean('220012301500');
    expect(ean13Valid(c)).toBe(true);
    expect(ean13Valid(c.slice(0, 12) + ((Number(c[12]) + 1) % 10))).toBe(false);
  });

  it('prefikslar', () => {
    expect(parsePrefixes('20-29').size).toBe(10);
    expect([...parsePrefixes('21, 22 99')]).toEqual(['21', '22', '99']);
  });

  it("og'irlik: 1500 g → 1.5 kg, PLU bosh nollarsiz topiladi", () => {
    const c = parseScaleBarcode(ean('220012301500'), SCALE_DEFAULTS)!;
    expect(c).toMatchObject({ item: '00123', value: 1500 });
    const p = findScaleProduct([product({ id: 7 })], c.item)!;
    expect(p.id).toBe(7);
    expect(scaleQuantity(p, c)).toEqual({ qty: 1.5 });
  });

  it('narx rejimi: summa saqlanadi', () => {
    const c = parseScaleBarcode(ean('220012318000'), { ...SCALE_DEFAULTS, mode: 'price' })!;
    expect(scaleQuantity(product({}), c)).toEqual({ qty: 1.5, fixedTotal: 18000 });
  });

  it('oddiy EAN va o\'chirilgan sozlama — tarozi kodi emas', () => {
    expect(parseScaleBarcode('4780000000011', SCALE_DEFAULTS)).toBeNull();
    expect(parseScaleBarcode(ean('220012301500'), { ...SCALE_DEFAULTS, enabled: false })).toBeNull();
  });
});

describe('chegirma', () => {
  it('qator chegirmasi', () => {
    expect(lineTotal(item({ qty: 3, discount: 1000 }))).toBe(11000);
    expect(lineTotal(item({ qty: 1, discount: 99999 }))).toBe(0);
  });

  it('chek chegirmasi: foiz va summa, jamidan oshmaydi', () => {
    expect(cartDiscountAmount(22333, { kind: 'pct', value: 10 })).toBe(2233);
    expect(cartDiscountAmount(1000, { kind: 'sum', value: 5000 })).toBe(1000);
    expect(cartDiscountAmount(1000, null)).toBe(0);
  });

  it('chek chegirmasi qatorlarga taqsimlanadi, yig\'indisi aniq', () => {
    const items = [item({ id: 1, qty: 3 }), item({ id: 2, price: 12000, discount: 2000 }), item({ id: 3, price: 333 })];
    const d = lineDiscounts(items, { kind: 'pct', value: 10 });
    expect(d).toEqual([1200, 3000, 33]);
    expect(d.reduce((a, b) => a + b, 0)).toBe(2233 + 2000);
  });
});

describe('printer matni', () => {
  it("kirill → lotin, apostroflar, maxsus belgilar — faqat ASCII", () => {
    expect(toPrinterText('Ўзбекистон')).toBe("O'zbekiston");
    expect(toPrinterText('Қовун ғалла ҳаво')).toBe("Qovun g'alla havo");
    expect(toPrinterText('Oʻzbek gʻalla')).toBe("O'zbek g'alla");
    expect(toPrinterText('Coca‑Cola «Zero» — 1 л')).toBe('Coca-Cola "Zero" - 1 l');
    expect(toPrinterText('12 000 so’m')).toBe("12 000 so'm");
  });

  it('ESC/POS: boshlanish, kesish, 7-bitli baytlar', () => {
    const b = buildEscPos("DO'KON\nNon\nJAMI: 4 000 so'm\nРахмат");
    expect([...b.slice(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...b.slice(-4)]).toEqual([0x1d, 0x56, 0x42, 0]);
    expect([...b].every((x) => x < 0x80)).toBe(true);
  });
});

describe('raqam paneli', () => {
  it("'000' — summani tez yozish (bo'sh yoki 0 da qo'shilmaydi)", async () => {
    const { applyKey } = await import('@/pages/pos/Numpad');
    expect(applyKey('15', '000', 0)).toBe('15000');
    expect(applyKey('', '000', 0)).toBe('');
    expect(applyKey('0', '000', 0)).toBe('0');
  });
});
