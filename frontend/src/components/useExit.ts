// "Chiqish" tugmasi — hamma joyda bir xil (menyu, sozlamalar, profil).
// O'rnatilgan ilovada — qulflash (PIN bilan, internetsiz ham qaytib kiriladi); brauzerda — to'liq chiqish.
import { canLock, lockNow } from '@/lib/appLock';
import { logout } from '@/lib/session';
import { useConfirm, useToast } from '@/components/ui';

export function useExit(message = 'Kassadan chiqmoqchimisiz?') {
  const confirm = useConfirm();
  const toast = useToast();
  return async () => {
    if (canLock()) {
      const ok = await confirm({ title: 'Kassani qulflash', message: "Keyingi safar PIN kod bilan ochiladi (internetsiz ham). Boshqa hisobga o'tish — qulf ekranida.", confirmText: 'Qulflash' });
      if (ok) lockNow();
      return;
    }
    if (!(await confirm({ title: 'Tizimdan chiqish', message, confirmText: 'Chiqish', danger: true }))) return;
    const r = await logout();
    if (!r.ok) toast.show(`${r.pending} ta oflayn sotuv hali serverga yuborilmagan. Internetga ulanib, yuborilishini kuting.`, 'error');
  };
}
