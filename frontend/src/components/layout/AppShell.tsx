import { useEffect, useState, type ReactNode } from 'react';
import { useAppUpdate } from '@/lib/appUpdate';
import { Link, useLocation } from 'react-router-dom';
import { getUser } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { useLang } from '@/lib/i18n';
import { useConfirm, useToast } from '@/components/ui';
import { isImpersonating, logout as doLogout } from '@/lib/session';
import { isActive, navLinks, type NavLink } from './nav';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import './shell.css';

const ROLE_LABEL: Record<string, string> = { admin: "Do'kon egasi", sotuvchi: 'Sotuvchi', cashier: 'Sotuvchi', super_admin: 'SuperAdmin' };

function NavItem({ link, path }: { link: NavLink; path: string }) {
  const active = isActive(link, path);
  const inner = (
    <>
      <i className={`fa-solid ${link.icon}`} aria-hidden="true" />
      <span className="nav-item__label">{link.label}</span>
    </>
  );
  const props = { className: `nav-item${active ? ' is-active' : ''}`, 'aria-current': active ? ('page' as const) : undefined, title: link.label };
  // React ichidagi sahifa — <Link>; eski sahifa — oddiy havola (to'liq yuklanadi)
  return link.spa
    ? <Link to={link.to.replace(/^\/app/, '') || '/'} {...props}>{inner}</Link>
    : <a href={link.to} {...props}>{inner}</a>;
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

/**
 * Telefon (<768): pastki menyu.  Planshet (768+): ixcham yon menyu.
 * Kompyuter (1440+): keng yon menyu — do'kon nomi, foydalanuvchi, tema, chiqish.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const update = useAppUpdate();
  const user = getUser();
  const loc = useLocation();
  const path = '/app' + (loc.pathname === '/' ? '' : loc.pathname);
  const links = navLinks(user?.role);
  const [theme, toggleTheme] = useTheme();
  const [lang, setLang] = useLang();
  const online = useOnline();
  const confirm = useConfirm();

  const toast = useToast();
  const isSuper = user?.role === 'super_admin';
  const logout = async () => {
    const ok = await confirm({ title: 'Tizimdan chiqish', message: isSuper ? 'SuperAdmin paneldan chiqmoqchimisiz?' : 'Kassadan chiqmoqchimisiz?', confirmText: 'Chiqish', danger: true });
    if (!ok) return;
    const r = await doLogout();
    if (!r.ok) toast.show(`${r.pending} ta oflayn sotuv hali serverga yuborilmagan. Internetga ulanib, yuborilishini kuting.`, 'error');
  };

  const support = isImpersonating();
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Asosiy menyu">
        <div className="sidebar__brand">
          <div className="brand-mark"><i className="fa-solid fa-bolt" aria-hidden="true" /></div>
          <div className="sidebar__brandtext">
            <b>{user?.store_name || 'NovaPOS'}</b>
            <small>NovaPOS</small>
          </div>
        </div>
        <div className="sidebar__links">
          {links.map((l) => <NavItem key={l.to} link={l} path={path} />)}
        </div>
        <div className="sidebar__foot">
          <div className="sidebar__user">
            <div className="sidebar__ava" aria-hidden="true">{(user?.full_name || '?').trim().charAt(0).toUpperCase()}</div>
            <div className="sidebar__usertext">
              <b>{user?.full_name}</b>
              <small>{user ? ROLE_LABEL[user.role] ?? '' : ''}</small>
            </div>
          </div>
          <button type="button" className="sidebar__btn" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Kunduzgi rejim' : 'Tungi rejim'}>
            <i className={`fa-solid ${theme === 'dark' ? 'fa-sun' : 'fa-moon'}`} aria-hidden="true" />
            <span className="sidebar__btnlabel">{theme === 'dark' ? 'Kunduzgi rejim' : 'Tungi rejim'}</span>
          </button>
          <button type="button" className="sidebar__btn" onClick={() => setLang(lang === 'ru' ? 'uz' : 'ru')}
                  aria-label={lang === 'ru' ? "O'zbek tiliga o'tish" : 'Переключить на русский'} translate="no">
            <i className="fa-solid fa-language" aria-hidden="true" />
            <span className="sidebar__btnlabel">{lang === 'ru' ? "O'zbekcha" : 'Русский'}</span>
          </button>
          <button type="button" className="sidebar__btn sidebar__btn--danger" onClick={logout} aria-label="Chiqish">
            <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
            <span className="sidebar__btnlabel">Chiqish</span>
          </button>
        </div>
      </nav>

      <div className="shell__main">
        {/* Support paneli sahifa ichida — avval .shell'dan tashqarida edi va pastki menyuni ekrandan surib chiqarardi */}
        {support && (
          <div className="support-bar" role="status">
            <i className="fa-solid fa-headset" aria-hidden="true" />
            <span className="support-bar__text">Support rejimi: {user?.store_name}</span>
            <button type="button" onClick={() => { doLogout(); }}>SuperAdmin'ga qaytish</button>
          </div>
        )}
        {!online && <div className="offline-bar" role="status"><i className="fa-solid fa-wifi" aria-hidden="true" /> Internet yo'q — ma'lumotlar keshdan</div>}
        {update.ready && (
          <div className="update-bar" role="status">
            <span><i className="fa-solid fa-circle-arrow-up" aria-hidden="true" /> Yangi versiya tayyor</span>
            <button type="button" onClick={update.apply}>Yangilash</button>
          </div>
        )}
        {/* Sahifadagi xato faqat sahifani almashtiradi — menyu ishlab turadi */}
        <ErrorBoundary resetKey={path}>{children}</ErrorBoundary>
      </div>

      <nav className="bottomnav" aria-label="Asosiy menyu">
        {links.map((l) => <NavItem key={l.to} link={l} path={path} />)}
        {/* Superadmin'da "Sozlama" sahifasi yo'q — telefonda chiqish shu yerda */}
        {isSuper && (
          <button type="button" className="nav-item nav-item--danger" onClick={logout} title="Chiqish">
            <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
            <span className="nav-item__label">Chiqish</span>
          </button>
        )}
      </nav>
    </div>
  );
}
