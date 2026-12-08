import { useCallback, useEffect, useState } from 'react';

/** Kirish va ro'yxatdan o'tish sahifalari tili — tanishtiruv sahifasi bilan umumiy ('novapos_lang') */
export type Lang = 'uz' | 'ru';

const KEY = 'novapos_lang';

function initial(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'uz' || v === 'ru') return v;
  } catch { /* xotira yopiq */ }
  return /^ru\b/i.test(navigator.language || '') ? 'ru' : 'uz';
}

export function useLang(): [Lang, (l: Lang) => void] {
  const [lang, setLangState] = useState<Lang>(initial);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(KEY, l); } catch { /* xotira yopiq */ }
  }, []);
  return [lang, setLang];
}

const uz = {
  home: 'Bosh sahifa',
  langLabel: 'Til',
  themeDark: 'Tungi rejim',
  themeLight: 'Kunduzgi rejim',

  sideTitle: "Do'koningiz kassasi — telefonda, planshetda, kompyuterda",
  side1: 'Skaner, tarozi va chek printer bilan ishlaydi',
  side2: 'Internet uzilsa ham sotuv davom etadi',
  side3: "Nasiya daftari, ombor va kunlik kassa hisoboti",
  sideFoot: "30 kun bepul. Karta so'ralmaydi.",
  slipItem: 'Sinov muddati — 30 kun',
  slipPrice: "0 so'm",

  loginTitle: 'Kirish',
  loginLead: 'Do\'koningiz kassasiga kiring',
  byPassword: 'Parol',
  byPin: 'PIN kod',
  methodLabel: 'Kirish usuli',
  username: 'Login',
  usernamePh: 'masalan: baraka',
  password: 'Parol',
  showPwd: "Parolni ko'rsatish",
  hidePwd: 'Parolni yashirish',
  capsLock: 'Caps Lock yoqilgan',
  pin: 'PIN kod',
  pinTypeHint: 'Raqamlarni klaviaturada yoki pastdagi tugmalarda tering',
  pinDel: "Oxirgi raqamni o'chirish",
  pinClear: 'Tozalash',
  otherUser: 'Boshqa login',
  signIn: 'Kirish',
  noStore: "Do'koningiz hali yo'qmi?",
  openStore: "Do'kon ochish",
  forgot: 'Parol yoki PIN esdan chiqdimi?',
  forgotText: "Kassir parolini va PIN kodini do'kon egasi Sozlamalar → Xodimlar bo'limida tiklaydi. Do'kon egasi parolini unutsa, NovaPOS xizmatiga murojaat qiladi.",
  errUser: 'Loginni yozing',
  errPwd: 'Parolni yozing',
  errPin: 'PIN kamida 4 ta raqam',
  errNetwork: "Server bilan aloqa yo'q. Internetni tekshirib, qayta urining.",
  errGeneric: "Kirib bo'lmadi. Qayta urining.",
  pinLead: 'PIN kodingizni kiriting',
  chooseUser: 'Kim kiryapti?',
  usePassword: 'Login va parol bilan kirish',
  usePin: 'PIN kod bilan kirish',
  forgetHere: "Bu qurilmadan o'chirish",
  forgetAsk: "Bu qurilmada PIN bilan kirish o'chirilsinmi? Keyingi safar login va parol kerak bo'ladi.",
  appNote: 'Ilovada birinchi marta login va parol bilan kirasiz. Keyingi safar shu qurilmada PIN kod yetarli.',

  regTitle: "Do'kon ochish",
  regLead: "30 kun bepul. Ikki qadam, bir daqiqa.",
  step: 'Qadam',
  step1: "Do'kon",
  step2: 'Kirish',
  storeName: "Do'kon nomi",
  storeNamePh: 'Masalan: Baraka Market',
  yourName: 'Ismingiz',
  yourNamePh: 'Ism va familiya',
  phone: 'Telefon',
  optional: 'ixtiyoriy',
  next: 'Davom etish',
  back: 'Orqaga',
  usernameHint: "Lotin harf, raqam, _ yoki . — 3–30 belgi. Shu bilan tizimga kirasiz",
  checking: 'Tekshirilmoqda…',
  free: "Bo'sh",
  taken: 'Bu login band',
  badFormat: '3–30 ta lotin harf, raqam, _ yoki .',
  pwdRules: 'Parol talablari',
  rLen: 'Kamida 8 belgi',
  rLetter: 'Harf bor',
  rDigit: 'Raqam bor',
  pinNew: 'PIN kod',
  pinNewHint: "Kassaga tez kirish uchun, 4–8 raqam. 1111 yoki 1234 kabi emas",
  pinRepeat: 'PIN kodni takrorlang',
  pinMismatch: 'PIN kodlar mos kelmadi',
  pinMatch: 'PIN kodlar mos',
  create: "Do'konni ochish",
  haveAccount: 'Hisobingiz bormi?',
  errStore: "Do'kon nomini yozing",
  errName: 'Ismingizni yozing',
  errPhone: "Telefon raqami to'liq emas",
  errSave: "Saqlanmadi. Qayta urining.",
};

export type Dict = typeof uz;

const ru: Dict = {
  home: 'Главная',
  langLabel: 'Язык',
  themeDark: 'Тёмная тема',
  themeLight: 'Светлая тема',

  sideTitle: 'Касса вашего магазина — на телефоне, планшете и компьютере',
  side1: 'Работает со сканером, весами и чековым принтером',
  side2: 'Продажи продолжаются даже без интернета',
  side3: 'Тетрадь долгов, склад и дневной кассовый отчёт',
  sideFoot: '30 дней бесплатно. Карта не нужна.',
  slipItem: 'Пробный период — 30 дней',
  slipPrice: '0 сум',

  loginTitle: 'Вход',
  loginLead: 'Войдите в кассу своего магазина',
  byPassword: 'Пароль',
  byPin: 'PIN-код',
  methodLabel: 'Способ входа',
  username: 'Логин',
  usernamePh: 'например: baraka',
  password: 'Пароль',
  showPwd: 'Показать пароль',
  hidePwd: 'Скрыть пароль',
  capsLock: 'Включён Caps Lock',
  pin: 'PIN-код',
  pinTypeHint: 'Введите цифры на клавиатуре или кнопками ниже',
  pinDel: 'Стереть последнюю цифру',
  pinClear: 'Очистить',
  otherUser: 'Другой логин',
  signIn: 'Войти',
  noStore: 'Ещё нет магазина?',
  openStore: 'Открыть магазин',
  forgot: 'Забыли пароль или PIN?',
  forgotText: 'Пароль и PIN кассира восстанавливает владелец магазина в разделе Настройки → Сотрудники. Если пароль забыл владелец, он обращается в поддержку NovaPOS.',
  errUser: 'Введите логин',
  errPwd: 'Введите пароль',
  errPin: 'PIN — минимум 4 цифры',
  errNetwork: 'Нет связи с сервером. Проверьте интернет и попробуйте снова.',
  errGeneric: 'Не удалось войти. Попробуйте снова.',
  pinLead: 'Введите PIN-код',
  chooseUser: 'Кто входит?',
  usePassword: 'Войти по логину и паролю',
  usePin: 'Войти по PIN-коду',
  forgetHere: 'Удалить с этого устройства',
  forgetAsk: 'Отключить вход по PIN на этом устройстве? В следующий раз понадобятся логин и пароль.',
  appNote: 'В приложении первый вход — по логину и паролю. Дальше на этом устройстве достаточно PIN-кода.',

  regTitle: 'Открыть магазин',
  regLead: '30 дней бесплатно. Два шага, одна минута.',
  step: 'Шаг',
  step1: 'Магазин',
  step2: 'Вход',
  storeName: 'Название магазина',
  storeNamePh: 'Например: Baraka Market',
  yourName: 'Ваше имя',
  yourNamePh: 'Имя и фамилия',
  phone: 'Телефон',
  optional: 'необязательно',
  next: 'Продолжить',
  back: 'Назад',
  usernameHint: 'Латинские буквы, цифры, _ или . — 3–30 символов. С ним вы будете входить',
  checking: 'Проверяем…',
  free: 'Свободен',
  taken: 'Этот логин занят',
  badFormat: '3–30 латинских букв, цифр, _ или .',
  pwdRules: 'Требования к паролю',
  rLen: 'Не меньше 8 символов',
  rLetter: 'Есть буква',
  rDigit: 'Есть цифра',
  pinNew: 'PIN-код',
  pinNewHint: 'Для быстрого входа в кассу, 4–8 цифр. Не 1111 и не 1234',
  pinRepeat: 'Повторите PIN-код',
  pinMismatch: 'PIN-коды не совпадают',
  pinMatch: 'PIN-коды совпадают',
  create: 'Открыть магазин',
  haveAccount: 'Уже есть аккаунт?',
  errStore: 'Введите название магазина',
  errName: 'Введите ваше имя',
  errPhone: 'Номер телефона неполный',
  errSave: 'Не сохранилось. Попробуйте снова.',
};

export const TEXT: Record<Lang, Dict> = { uz, ru };

/**
 * Server va lib/passwordRules xabarlari o'zbekcha keladi — rus tilida tarjima qilinadi.
 * Ro'yxatda yo'q xabar o'zgarishsiz qoladi (mazmuni baribir tushunarli bo'lsin).
 */
const RU_MESSAGES: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/^Login yoki parol noto'g'ri/, 'Неверный логин или пароль'],
  [/^Login yoki PIN noto'g'ri/, 'Неверный логин или PIN'],
  [/^Hisobingiz bloklangan/, 'Ваш аккаунт заблокирован. Обратитесь к владельцу магазина.'],
  [/^Do'kon bloklangan/, 'Магазин заблокирован. Свяжитесь с NovaPOS.'],
  [/^Bu login band/, 'Этот логин занят. Выберите другой.'],
  [/^Juda ko'p noto'g'ri urinish\. (\d+) daqiqadan/, (m) => `Слишком много неудачных попыток. Попробуйте через ${m[1]} мин.`],
  [/^Juda ko'p so'rov|^Urinishlar ko'p/, 'Слишком много попыток. Подождите минуту и попробуйте снова.'],
  [/^Parol kamida 8 belgi/, 'Пароль должен быть не короче 8 символов'],
  [/^Parol juda uzun/, 'Пароль слишком длинный'],
  [/^Parolda harf ham, raqam ham/, 'В пароле должны быть и буквы, и цифры'],
  [/^Bu parol juda oddiy/, 'Этот пароль слишком простой — выберите другой'],
  [/^PIN 4–8 ta raqam/, 'PIN — от 4 до 8 цифр'],
  [/^PIN bir xil raqamlardan/, 'PIN не должен состоять из одинаковых цифр'],
  [/^PIN ketma-ket raqamlar/, 'PIN не должен быть последовательностью (как 1234)'],
  [/^Login: 3–30/, 'Логин: 3–30 латинских букв, цифр, _ или . (без пробелов)'],
  [/^Do'kon nomi bo'sh/, 'Введите название магазина'],
  [/^Ismingizni yozing/, 'Введите ваше имя'],
  [/^Server xatosi/, 'Ошибка сервера. Попробуйте снова.'],
  [/^PIN noto'g'ri\. Yana (\d+) ta urinish/, (m) => `Неверный PIN. Осталось попыток: ${m[1]}.`],
  [/^PIN ko'p marta noto'g'ri/, 'PIN введён неверно слишком много раз. Войдите по логину и паролю.'],
  [/^Bu qurilma eslab qolinmagan/, 'Это устройство не запомнено. Войдите по логину и паролю.'],
  [/^PIN bilan kirish faqat/, 'Вход по PIN — только в установленном приложении. Войдите по логину и паролю.'],
];

export function translateMessage(msg: string, lang: Lang): string {
  if (lang === 'uz') return msg;
  for (const [re, out] of RU_MESSAGES) {
    const m = msg.match(re);
    if (m) return typeof out === 'string' ? out : out(m);
  }
  return msg;
}

/** Do'kon nomidan login taklifi: "O'tkir Market" → "otkirmarket" */
export function suggestUsername(store: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
    н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '',
    ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
  };
  const s = [...store.toLowerCase()].map((c) => map[c] ?? c).join('')
    .replace(/[^a-z0-9]/g, '').slice(0, 20);
  return s.length >= 3 ? s : '';
}

/** +998 90 123 45 67 ko'rinishida (O'zbekiston raqami); boshqa raqamlar faqat tozalanadi */
export function formatPhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (!d) return raw.trim().startsWith('+') ? '+' : '';
  // "90 123 45 67" (kodsiz) → +998 qo'shiladi; "+..." bilan yozilsa — foydalanuvchi kodni o'zi yozyapti
  if (!raw.trim().startsWith('+') && !d.startsWith('998') && d.length <= 9) d = '998' + d;
  if (!d.startsWith('998')) return '+' + d.slice(0, 15);
  d = d.slice(0, 12);
  const p = [d.slice(0, 3), d.slice(3, 5), d.slice(5, 8), d.slice(8, 10), d.slice(10, 12)].filter(Boolean);
  return '+' + p.join(' ');
}

/** Raqamlar soni bo'yicha: +998 bilan 12 ta raqam — to'liq */
export const phoneComplete = (v: string) => { const d = v.replace(/\D/g, ''); return !d || (d.startsWith('998') ? d.length === 12 : d.length >= 9); };
