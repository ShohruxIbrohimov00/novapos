import { describe, expect, it } from 'vitest';
import { makeScaleBarcode, parseScaleBarcode, SCALE_DEFAULTS, type ScaleSettings } from '../scale';

const S: ScaleSettings = { ...SCALE_DEFAULTS };

describe("kg tovar yorlig'i (tarozi formatidagi shtrix-kod)", () => {
  it("og'irlik rejimi: yasalgan kodni kassa o'sha PLU va grammga qaytaradi", () => {
    const code = makeScaleBarcode('7', 750, 90000, S);
    expect(code).toHaveLength(13);
    expect(code.startsWith('20')).toBe(true);
    expect(parseScaleBarcode(code, S)).toEqual({ item: '00007', value: 750, mode: 'weight' });
  });
  it("narx rejimi: kod ichida jami summa", () => {
    const s = { ...S, mode: 'price' as const };
    expect(parseScaleBarcode(makeScaleBarcode('12', 750, 45000, s), s)?.value).toBe(45000);
    expect(() => makeScaleBarcode('12', 2000, 240000, s)).toThrow(/99/);
  });
  it("noto'g'ri holatlar — tushunarli xato", () => {
    expect(() => makeScaleBarcode('7', 0, 0, S)).toThrow(/Og'irlik/);
    expect(() => makeScaleBarcode('123456', 500, 1, S)).toThrow(/PLU/);
    expect(() => makeScaleBarcode('7', 500, 1, { ...S, enabled: false })).toThrow(/o'chirilgan/);
    expect(() => makeScaleBarcode('7', 100000, 1, S)).toThrow(/99.999 kg/);
  });
});

describe("ichki kodlar (29…) va tarozi yorliqlari to'qnashmaydi", () => {
  it("29 bilan boshlangan kod tarozi kodi deb o'qilmaydi, eski 20-29 sozlamasida ham", () => {
    expect(parseScaleBarcode('2900070000013', { ...S, prefixes: '20-29' })).toBeNull();
  });
  it("yorliq 29 ni ishlatmaydi", () => {
    expect(makeScaleBarcode('7', 500, 1, { ...S, prefixes: '29,21' }).startsWith('21')).toBe(true);
    expect(() => makeScaleBarcode('7', 500, 1, { ...S, prefixes: '29' })).toThrow(/29/);
  });
});
