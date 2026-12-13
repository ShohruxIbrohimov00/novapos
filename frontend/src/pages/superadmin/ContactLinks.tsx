/** Do'kon egasi bilan bog'lanish: qo'ng'iroq va Telegram (telefon raqami bo'yicha) */
export function ContactLinks({ phone, name }: { phone: string | null; name: string }) {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.length === 9) d = '998' + d;                       // "90 123 45 67" ko'rinishida yozilgan
  if (d.length < 11) return <small className="st-muted">Telefon yo'q</small>;
  return (
    <span className="sa-contact">
      <a href={`tel:+${d}`} className="ui-icon-btn" aria-label={`${name} — qo'ng'iroq qilish`} title="Qo'ng'iroq qilish"><i className="fa-solid fa-phone" aria-hidden="true" /></a>
      <a href={`https://t.me/+${d}`} target="_blank" rel="noopener noreferrer" className="ui-icon-btn" aria-label={`${name} — Telegram`} title="Telegram"><i className="fa-brands fa-telegram" aria-hidden="true" /></a>
    </span>
  );
}
