import { useEffect, useState, type ReactNode } from 'react';
import { getUser } from '@/lib/auth';
import { isStandalone } from '@/lib/trustedDevice';
import {
  cameraHelpSteps, cameraState, markSetupDone, onCameraChange, persistStorage, requestCamera, setupDone, type CamState,
} from '@/lib/permissions';
import './setup.css';

/**
 * O'rnatilgan ilova birinchi marta ochilganda — "Qurilmani sozlash": kamera ruxsati va doimiy xotira
 * (internetsiz sotuvlar va tovarlar keshi o'chib ketmasin). Bir marta ko'rsatiladi; keyin kamera
 * ruxsati tushib qolsa — kamera panelining o'zi qayta so'raydi.
 */
export function SetupGate({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(() => {
    const u = getUser();
    return isStandalone() && !setupDone() && !!u && u.role !== 'super_admin';
  });
  if (show) return <SetupScreen onDone={() => { markSetupDone(); setShow(false); }} />;
  return <>{children}</>;
}

function SetupScreen({ onDone }: { onDone: () => void }) {
  const [cam, setCam] = useState<CamState | null>(null);
  const [asking, setAsking] = useState(false);
  const [store, setStore] = useState<boolean | null>(null);

  useEffect(() => {
    void cameraState().then(setCam);
    void persistStorage().then(setStore);
    return onCameraChange(setCam);
  }, []);

  const ask = async () => {
    setAsking(true);
    const s = await requestCamera();
    setAsking(false);
    setCam(s === 'unknown' ? 'prompt' : s);
  };

  const camOk = cam === 'granted';
  return (
    <div className="setup" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="setup__box">
        <img src="/static/img/icon-192.png?v=2" alt="" width="52" height="52" className="setup__logo" />
        <h1 id="setup-title">Qurilmani sozlash</h1>
        <p className="setup__lead">Bir marta sozlang — keyin kassa to'xtovsiz ishlaydi.</p>

        <ul className="setup__list">
          <li className={camOk ? 'is-ok' : cam === 'denied' ? 'is-bad' : ''}>
            <i className={`fa-solid ${camOk ? 'fa-circle-check' : 'fa-camera'}`} aria-hidden="true" />
            <div>
              <b>Kamera</b>
              <span>Shtrix-kodni telefon kamerasi bilan o'qish uchun.</span>
              {cam === 'denied' ? (
                <ol>{cameraHelpSteps().map((t) => <li key={t}>{t}</li>)}</ol>
              ) : !camOk && (
                <>
                  <small>Telefon so'raganda <b>"Ilovadan foydalanilganda"</b> ni tanlang — "Faqat shu safar" emas.</small>
                  <button type="button" className="setup__btn" onClick={ask} disabled={asking || cam === null}>
                    {asking ? <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> : null} Ruxsat berish
                  </button>
                </>
              )}
            </div>
          </li>
          <li className={store ? 'is-ok' : ''}>
            <i className={`fa-solid ${store ? 'fa-circle-check' : 'fa-database'}`} aria-hidden="true" />
            <div>
              <b>Internetsiz ishlash</b>
              <span>{store === null ? 'Tekshirilmoqda…'
                : store ? "Tovarlar va internetsiz sotuvlar telefonda xavfsiz saqlanadi."
                : "Telefon xotirasi to'lsa, keshlangan ma'lumot o'chishi mumkin. Telefonda joy bo'shating."}</span>
            </div>
          </li>
        </ul>

        <button type="button" className="setup__go" onClick={onDone}>
          {camOk ? 'Tayyor — kassaga o\'tish' : 'Keyinroq'}
        </button>
      </div>
    </div>
  );
}
