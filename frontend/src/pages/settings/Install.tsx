import { useInstall } from '@/lib/install';
import { Button, useToast } from '@/components/ui';

/** Ilovani bosh ekranga o'rnatish: Android — bitta tugma, iPhone — qadamma-qadam ko'rsatma */
export function Install() {
  const toast = useToast();
  const { installed, canPrompt, platform, install } = useInstall();

  const run = async () => {
    const r = await install();
    if (r === 'accepted') toast.show("Ilova o'rnatilmoqda — bosh ekranni tekshiring", 'success');
  };

  return (
    <section className="st-card" aria-labelledby="st-inst">
      <h2 id="st-inst" className="st-card__title"><i className="fa-solid fa-mobile-screen-button" aria-hidden="true" /> Ilovani o'rnatish</h2>

      {installed ? (
        <div className="st-row">
          <span><b>Ilova o'rnatilgan</b><small>NovaPOS bosh ekrandagi belgidan ochilgan</small></span>
          <span className="st-dot is-on" aria-hidden="true" />
        </div>
      ) : canPrompt ? (
        <>
          <p className="st-inst__lead">NovaPOS'ni telefon yoki kompyuter ekraniga ilova sifatida qo'shing: alohida oynada ochiladi, internet bo'lmaganda ham ishlaydi.</p>
          <Button icon="fa-download" onClick={run}>O'rnatish</Button>
        </>
      ) : platform === 'ios' ? (
        <>
          <p className="st-inst__lead">iPhone va iPad'da Apple o'rnatish tugmasiga ruxsat bermaydi — bir marta qo'lda qo'shiladi:</p>
          <ol className="st-inst__steps">
            <li>Saytni Safari brauzerida oching.</li>
            <li>Pastdagi «Ulashish» tugmasini bosing. <i className="fa-solid fa-arrow-up-from-bracket" aria-hidden="true" /></li>
            <li>Ro'yxatni pastga suring va «Ekranga qo'shish» ni tanlang. <i className="fa-regular fa-square-plus" aria-hidden="true" /></li>
            <li>O'ng yuqoridagi «Qo'shish» ni bosing.</li>
          </ol>
        </>
      ) : (
        <>
          <p className="st-inst__lead">Brauzer hozir o'rnatish oynasini bermadi. Uni brauzer menyusidan qo'shish mumkin:</p>
          <ol className="st-inst__steps">
            <li>Saytni Chrome brauzerida oching.</li>
            <li>O'ng yuqoridagi ⋮ menyuni bosing.</li>
            <li>«Ilovani o'rnatish» yoki «Bosh ekranga qo'shish» ni tanlang.</li>
            <li>«O'rnatish» ni bosing.</li>
          </ol>
          <small className="st-inst__note">Sahifani yangilasangiz, shu yerda «O'rnatish» tugmasi paydo bo'lishi mumkin.</small>
        </>
      )}
    </section>
  );
}
