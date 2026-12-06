import { describe, expect, it } from 'vitest';
import { formatPhone, phoneComplete, suggestUsername, translateMessage } from '@/pages/auth/text';

describe('telefon formatlash', () => {
  it('kodsiz va kodli raqam', () => {
    expect(formatPhone('901234567')).toBe('+998 90 123 45 67');
    expect(formatPhone('+998901234567')).toBe('+998 90 123 45 67');
    expect(formatPhone('998 90 123 45 67')).toBe('+998 90 123 45 67');
  });
  it("yozish jarayonida '+' bilan boshlansa kod qo'shilmaydi", () => {
    expect(formatPhone('+9')).toBe('+9');
    expect(formatPhone('+99')).toBe('+99');
    expect(formatPhone('+998')).toBe('+998');
    expect(formatPhone('9')).toBe('+998 9');
  });
  it("to'liqlik", () => {
    expect(phoneComplete('')).toBe(true);
    expect(phoneComplete('+998 90 123 45 67')).toBe(true);
    expect(phoneComplete('+998 90 123')).toBe(false);
  });
});

describe("do'kon nomidan login", () => {
  it('lotin, kirill, apostrof', () => {
    expect(suggestUsername("O'tkir Market")).toBe('otkirmarket');
    expect(suggestUsername('Барака Шоп')).toBe('barakashop');
    expect(suggestUsername('Ab')).toBe('');
  });
});

describe('xabar tarjimasi', () => {
  it('rus tilida', () => {
    expect(translateMessage("Login yoki parol noto'g'ri", 'ru')).toBe('Неверный логин или пароль');
    expect(translateMessage("Juda ko'p noto'g'ri urinish. 5 daqiqadan keyin qayta urinib ko'ring.", 'ru')).toContain('5 мин');
    expect(translateMessage('Nomalum xabar', 'ru')).toBe('Nomalum xabar');
    expect(translateMessage("Login yoki parol noto'g'ri", 'uz')).toBe("Login yoki parol noto'g'ri");
  });
});
