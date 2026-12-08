import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { getToken } from './lib/auth';
import { setAuthToken } from './lib/db';
import { startI18n } from './lib/i18n';
import { startInstallCapture } from './lib/install';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/landscape.css';

// Interfeys tili (o'zbekcha / ruscha) — ekrandagi matnlar tanlangan tilda ko'rsatiladi
startI18n();

// "O'rnatish" taklifi sahifa ochilishi bilan keladi — Sozlamalar ochilishini kutmay ushlab qolamiz
startInstallCapture();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Eski sahifalar bilan bir xil Service Worker (oflayn rejim)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}

// SW fonda sinxronlashi uchun token IDB'da ham bo'lsin (kirish/do'kon almashganda yangilanadi)
setAuthToken(getToken());
