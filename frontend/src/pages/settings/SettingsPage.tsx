import { useEffect, useMemo, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { getUser, isAdmin } from '@/lib/auth';
import { logout } from '@/lib/session';
import { getPrinterSettings } from '@/lib/printer';
import { getScaleSettings } from '@/lib/scale';
import { useAsync } from '@/lib/useAsync';
import { useBreakpoint, usePhoneLandscape } from '@/lib/useBreakpoint';
import { useInstall } from '@/lib/install';
import { Page, useConfirm, useToast } from '@/components/ui';
import { Profile, StoreSection } from './Account';
import { Employees } from './Employees';
import { Printer } from './Printer';
import { Scale } from './Scale';
import { Install } from './Install';
import { Subscription } from './Subscription';
import { System } from './System';
import type { Employee, Me, StoreInfo } from './types';
import '@/styles/listpage.css';
import '../products/products.css';
import '../sales/sales.css';
import '../reports/reports.css';
import './settings.css';

type Sec = 'profile' | 'store' | 'staff' | 'subscription' | 'printer' | 'scale' | 'install' | 'system';

interface Item { key: Sec; icon: string; title: string; sub?: string; tone?: 'danger' | 'warning' }

const PRINTER_LABEL: Record<string, string> = {
  auto: 'Avtomatik', rawbt: 'RawBT (Android)', bluetooth: 'Bluetooth', qztray: 'QZ Tray (kompyuter)', browser: 'Brauzer orqali', share: 'Ulashish (iPhone)',
};

/**
 * Sozlamalar — rolga qarab alohida:
 *   Do'kon egasi: profil, do'kon, sotuvchilar (3 tagacha), obuna, printer, tarozi, tizim.
 *   Sotuvchi: faqat o'zi va shu qurilma — profil (parol/PIN), printer, tarozi, tizim.
 * Telefon: bo'limlar ro'yxati → bo'lim alohida sahifada (/settings/printer). Kompyuter: chapda ro'yxat, o'ngda bo'lim.
 */
export function SettingsPage() {
  const { sec } = useParams<{ sec?: Sec }>();
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const confirm = useConfirm();
  const desktop = useBreakpoint() === 'desktop';
  // Kompyuter va yotqizilgan telefon: chapda bo'limlar, o'ngda tanlangan bo'lim (yonma-yon)
  const landscape = usePhoneLandscape();
  const split = desktop || landscape;
  const admin = isAdmin();
  const me = useAsync(() => api<Me>('/api/auth/me'));
  const store = useAsync(() => (admin ? api<StoreInfo>('/api/stores/me') : Promise.resolve(null)));
  const staff = useAsync(() => (admin ? api<Employee[]>('/api/employees/') : Promise.resolve([] as Employee[])));

  // Eski havola: /settings#obuna (obuna tugaganda) → /settings/subscription
  useEffect(() => { if (loc.hash === '#obuna' && admin) nav('/settings/subscription', { replace: true }); }, [loc.hash, admin, nav]);

  const user = me.data ?? getUser();
  const days = me.data?.store.days_left;
  const cashiers = (staff.data ?? []).filter((e) => e.role === 'sotuvchi' && e.is_active).length;
  const pr = getPrinterSettings();
  const sc = getScaleSettings();
  const inst = useInstall();

  const items: Item[] = useMemo(() => {
    const own: Item[] = [
      { key: 'profile', icon: 'fa-user-shield', title: 'Profil va xavfsizlik', sub: `${user?.full_name ?? ''} · parol, PIN` },
    ];
    const shop: Item[] = admin ? [
      { key: 'store', icon: 'fa-shop', title: "Do'kon", sub: store.data?.name ?? undefined },
      { key: 'staff', icon: 'fa-users-gear', title: 'Sotuvchilar', sub: staff.data ? `${cashiers} / 3 faol` : undefined },
      {
        key: 'subscription', icon: 'fa-crown', title: 'Obuna va to\'lov',
        sub: days == null ? undefined : days < 0 ? 'Muddati tugagan' : `${days} kun qoldi`,
        tone: days != null && days < 0 ? 'danger' : days != null && days <= 5 ? 'warning' : undefined,
      },
    ] : [];
    const device: Item[] = [
      { key: 'printer', icon: 'fa-print', title: 'Chek printer', sub: PRINTER_LABEL[pr.method ?? 'auto'] ?? String(pr.method) },
      { key: 'scale', icon: 'fa-scale-balanced', title: 'Tarozi shtrix-kodi', sub: sc.enabled ? `Yoqilgan · ${sc.prefixes}` : "O'chirilgan" },
      {
        key: 'install', icon: 'fa-mobile-screen-button', title: "Ilovani o'rnatish",
        sub: inst.installed ? "O'rnatilgan" : "Ekranga qo'shish — oflayn ham ishlaydi",
      },
      { key: 'system', icon: 'fa-sliders', title: 'Tizim', sub: "Til, tungi rejim, oflayn sotuvlar, kesh" },
    ];
    return [...own, ...shop, ...device];
  }, [admin, user?.full_name, store.data?.name, staff.data, cashiers, days, pr.method, sc.enabled, sc.prefixes, inst.installed]);

  const groups: { title: string; keys: Sec[] }[] = admin
    ? [{ title: 'Men', keys: ['profile'] }, { title: "Do'kon", keys: ['store', 'staff', 'subscription'] }, { title: 'Shu qurilma', keys: ['install', 'printer', 'scale', 'system'] }]
    : [{ title: 'Men', keys: ['profile'] }, { title: 'Shu qurilma', keys: ['install', 'printer', 'scale', 'system'] }];

  // Sotuvchi do'kon bo'limlariga havola bilan kirsa — profilga
  const allowed = items.some((i) => i.key === sec);
  const active: Sec | null = sec && allowed ? sec : split ? 'profile' : null;

  const out = async () => {
    if (!(await confirm({ title: 'Tizimdan chiqish', message: 'Kassadan chiqmoqchimisiz?', confirmText: 'Chiqish', danger: true }))) return;
    const r = await logout();
    if (!r.ok) toast.show(`${r.pending} ta oflayn sotuv hali serverga yuborilmagan. Internetga ulanib, yuborilishini kuting.`, 'error');
  };

  const content: Record<Sec, ReactNode> = {
    profile: <Profile me={me.data} />,
    store: <StoreSection store={store.data} onSaved={(s) => store.setData(s)} />,
    staff: <Employees />,
    subscription: <Subscription me={me.data} onChanged={me.reload} />,
    printer: <Printer />,
    scale: <Scale />,
    install: <Install />,
    system: <System />,
  };

  const list = (
    <nav className="st-menu" aria-label="Sozlamalar bo'limlari">
      <div className="st-me">
        <span className="st-me__ava" aria-hidden="true">{(user?.full_name || '?').charAt(0).toUpperCase()}</span>
        <span className="st-me__main"><b>{user?.full_name}</b><small>{admin ? "Do'kon egasi" : 'Sotuvchi'} · @{user?.username}</small></span>
      </div>
      {groups.map((g) => (
        <section key={g.title} className="st-group" aria-label={g.title}>
          <h2>{g.title}</h2>
          <ul>
            {g.keys.map((k) => {
              const it = items.find((i) => i.key === k)!;
              return (
                <li key={k}>
                  <Link to={`/settings/${k}`} replace={split} className={`st-item${active === k ? ' is-active' : ''}`} aria-current={active === k ? 'page' : undefined}>
                    <span className="st-item__ico" aria-hidden="true"><i className={`fa-solid ${it.icon}`} /></span>
                    <span className="st-item__main">
                      <b>{it.title}</b>
                      {it.sub && <small className={it.tone ? `tone-${it.tone}` : undefined}>{it.sub}</small>}
                    </span>
                    <i className="fa-solid fa-chevron-right st-item__chev" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <button type="button" className="st-logout" onClick={out}><i className="fa-solid fa-right-from-bracket" aria-hidden="true" /> Tizimdan chiqish</button>
    </nav>
  );

  // Telefon/planshet: bo'lim tanlangan — faqat u (orqaga — ro'yxat)
  if (!split && active) {
    const it = items.find((i) => i.key === active)!;
    return (
      <Page title={it.title} titleHidden toolbar={
        <div className="sl-bar__row">
          <button type="button" className="lp-back" onClick={() => nav('/settings')} aria-label="Sozlamalarga qaytish"><i className="fa-solid fa-arrow-left" aria-hidden="true" /></button>
          <b className="st-crumb">{it.title}</b>
        </div>
      }>
        <div className="st-detail">{content[active]}</div>
      </Page>
    );
  }

  return (
    <Page title="Sozlamalar" titleHidden>
      {split ? (
        <div className={`st-split${landscape ? ' st-split--land' : ''}`}>
          {list}
          <div className="st-detail">{active && content[active]}</div>
        </div>
      ) : list}
    </Page>
  );
}
