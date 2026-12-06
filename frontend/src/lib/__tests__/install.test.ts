import { describe, expect, it } from 'vitest';
import { detectPlatform } from '@/lib/install';

describe('o\'rnatish: platformani aniqlash', () => {
  it('iPhone', () => {
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1', 5)).toBe('ios');
  });
  it("iPhone'dagi Chrome ham iOS", () => {
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 CriOS/131.0 Mobile/15E148 Safari/604.1', 5)).toBe('ios');
  });
  it("iPad o'zini Mac deb ko'rsatsa ham — sensorli ekran bo'yicha iOS", () => {
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 5)).toBe('ios');
  });
  it('oddiy Mac — iOS emas', () => {
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 0)).toBe('other');
  });
  it('Android', () => {
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36', 5)).toBe('android');
  });
  it('Windows kompyuter', () => {
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 0)).toBe('other');
  });
});
