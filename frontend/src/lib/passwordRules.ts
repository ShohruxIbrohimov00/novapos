// Parol va PIN talablari — serverdagi app/security.py bilan bir xil (foydalanuvchi xatoni darhol ko'rsin)
const COMMON = new Set(['password', 'parol', 'qwerty', 'qwerty123', 'admin', 'admin123', '12345678', '123456789', '1234567890',
  '11111111', '00000000', 'iloveyou', 'abc12345', 'password1', 'parol123', 'novapos', 'novapos123']);

export const PASSWORD_HINT = 'Kamida 8 belgi, harf va raqam';
export const PIN_HINT = '4–8 raqam, 1111 yoki 1234 kabi oddiy emas';

export function passwordProblem(p: string, username = ''): string | null {
  if (p.length < 8) return "Parol kamida 8 belgi bo'lsin";
  if (!/[A-Za-zА-Яа-яЎўҚқҒғҲҳ]/.test(p) || !/\d/.test(p)) return "Parolda harf ham, raqam ham bo'lsin";
  if (COMMON.has(p.toLowerCase()) || (username && p.toLowerCase().includes(username.toLowerCase()))) return 'Bu parol juda oddiy';
  return null;
}

export function pinProblem(p: string): string | null {
  if (!/^\d{4,8}$/.test(p)) return "PIN 4–8 ta raqam bo'lsin";
  if (new Set(p).size === 1) return "PIN bir xil raqamlardan iborat bo'lmasin";
  const steps = new Set([...p].slice(1).map((c, i) => Number(c) - Number(p[i])));
  if (steps.size === 1 && (steps.has(1) || steps.has(-1))) return 'PIN ketma-ket raqamlar bo\'lmasin (1234 kabi)';
  return null;
}
