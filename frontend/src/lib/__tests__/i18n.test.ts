import { beforeAll, describe, expect, it } from 'vitest';

// DOM'siz muhit: tarjima funksiyasining o'zini tekshiramiz
let m: typeof import('../i18n');
beforeAll(async () => {
  Object.assign(globalThis, {
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_NODE: 9 },
    document: { documentElement: {}, body: null, title: '', querySelector: () => null },
  });
  m = await import('../i18n');
  m.setLang('ru');
});

describe('ruscha interfeys', () => {
  it('aniq matn, atrof bo\'sh joylari saqlanadi', () => {
    expect(m.translate('Saqlash')).toBe('Сохранить');
    expect(m.translate('  Savat ')).toBe('  Корзина ');
  });
  it('shablon: qiymatlar o\'z joyida, ko\'plik raqamga qarab', () => {
    expect(m.translate('12 ta tovar topildi')).toBe('Найдено товаров: 12');
    expect(m.translate('1 ta chek')).toBe('1 чек');
    expect(m.translate('3 ta chek')).toBe('3 чека');
    expect(m.translate('11 ta chek')).toBe('11 чеков');
    expect(m.translate('Faol — 21 kun qoldi')).toBe('Активна — осталось 21 день');
  });
  it('JSX qismi: oldingi raqam bo\'yicha ko\'plik', () => {
    expect(m.translate(' ta smena', '2')).toBe(' смены');
    expect(m.translate(' ta smena', '25')).toBe(' смен');
  });
  it('pul, oy nomi, shablon ichidagi lug\'at so\'zi', () => {
    expect(m.translate("12 500 so'm")).toBe('12 500 сум');
    expect(m.translate('Noyabr 2026')).toBe('Ноябрь 2026');
    expect(m.translate('Omborda 5 dona')).toBe('На складе 5 шт');
  });
  it('foydalanuvchi ma\'lumoti o\'zgarmaydi', () => {
    expect(m.translate('Coca-Cola 1.5L')).toBe('Coca-Cola 1.5L');
    expect(m.translate('Hojatxona qog\'ozi 4 dona')).toBe('Hojatxona qog\'ozi 4 dona');
    expect(m.translate('"Non" kodli tovar topilmadi')).toBe('Товар с кодом «Non» не найден');
  });
  it('backend xabari', () => {
    expect(m.translate("Mijozning 15 000 so'm qarzi bor. Avval qarzni yoping.")).toBe('У клиента долг 15 000 сум. Сначала погасите долг.');
  });
  it("o'zbekcha tanlansa — hech narsa o'zgarmaydi", () => {
    m.setLang('uz');
    expect(m.translate('Saqlash')).toBe('Saqlash');
    m.setLang('ru');
  });
});

describe('tovar nomi tarjima qilinmaydi', () => {
  it('"... 100 ta" tovar nomi o\'zgarmaydi, sof "5 ta" — шт.', () => {
    expect(m.translate('Qora choy paketli 100 ta')).toBe('Qora choy paketli 100 ta');
    expect(m.translate('5 ta')).toBe('5 шт.');
  });
});

describe('ichma-ich', () => {
  it('"75 soat 48 daq" → "75 ч 48 мин"', () => {
    expect(m.translate('75 soat 48 daq')).toBe('75 ч 48 мин');
  });
});

describe('shablon tanlash', () => {
  it('"Qarz 20 000 so\'m" → "Долг 20 000 сум"', () => {
    expect(m.translate("Qarz 20 000 so'm")).toBe('Долг 20 000 сум');
  });
});
