import { describe, expect, it } from 'vitest';
import { barcodeSvg, C128, code128Bits, ean13Bits, ean13Valid } from '@/lib/barcode';

describe('shtrix-kod rasmi', () => {
  it('EAN-13: nazorat raqami va 95 modul', () => {
    expect(ean13Valid('4780000010433')).toBe(true);
    expect(ean13Valid('4780000010434')).toBe(false);
    const b = ean13Bits('4780000010433');
    expect(b).toHaveLength(95);
    expect(b.startsWith('101') && b.endsWith('101') && b.slice(45, 50) === '01010').toBe(true);
  });
  it("Code128: jadval to'g'ri (har belgi 11 modul, stop 13), uzunlik", () => {
    expect(C128).toHaveLength(107);
    C128.slice(0, 106).forEach((w) => expect([...w].reduce((s, x) => s + Number(x), 0)).toBe(11));
    expect([...C128[106]].reduce((s, x) => s + Number(x), 0)).toBe(13);
    // start + 3 belgi + nazorat = 5×11, stop = 13
    expect(code128Bits('A1b')).toHaveLength(5 * 11 + 13);
    expect(() => code128Bits("o'zbek ü")).toThrow();
  });
  it('SVG', () => {
    const s = barcodeSvg('2000010000016');
    expect(s.startsWith('<svg') && s.includes('<rect') && s.includes('2000010000016')).toBe(true);
  });
});
