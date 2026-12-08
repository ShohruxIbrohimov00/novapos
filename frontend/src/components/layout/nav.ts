import type { Role } from '@/lib/auth';

export interface NavLink {
  /** Manzil. `spa: true` — React ilovasi ichida (sahifa qayta yuklanmaydi) */
  to: string;
  icon: string;
  label: string;
  spa?: boolean;
  /** Faol deb hisoblanadigan manzil boshlari */
  match: string[];
}

// Hamma sahifa React ichida (`spa: true` — sahifa qayta yuklanmaydi).
export function navLinks(role: Role | undefined): NavLink[] {
  if (role === 'super_admin') {
    return [
      { to: '/app/superadmin', icon: 'fa-chart-pie', label: 'Panel', spa: true, match: ['/app/superadmin$', '/superadmin$'] },
      { to: '/app/superadmin/stores', icon: 'fa-shop', label: "Do'konlar", spa: true, match: ['/app/superadmin/stores', '/superadmin/stores'] },
      { to: '/app/superadmin/requests', icon: 'fa-hand-holding-dollar', label: "To'lovlar", spa: true, match: ['/app/superadmin/requests', '/superadmin/requests'] },
      { to: '/app/superadmin/catalog', icon: 'fa-barcode', label: 'Mahsulot bazasi', spa: true, match: ['/app/superadmin/catalog', '/superadmin/catalog'] },
    ];
  }
  const links: NavLink[] = [
    { to: '/app/pos', icon: 'fa-cash-register', label: 'Kassa', spa: true, match: ['/app/pos', '/pos'] },
    { to: '/app/sales', icon: 'fa-receipt', label: 'Tarix', spa: true, match: ['/app/sales', '/sales'] },
    { to: '/app/customers', icon: 'fa-users', label: 'Mijozlar', spa: true, match: ['/app/customers', '/customers'] },
  ];
  // Ombor va hisobot — faqat do'kon egasi (kassir tannarx va foydani ko'rmaydi)
  if (role === 'admin') {
    links.splice(2, 0, { to: '/app/products', icon: 'fa-boxes-stacked', label: 'Ombor', spa: true, match: ['/app/products', '/products', '/ai-scan'] });
    links.push({ to: '/app/reports', icon: 'fa-chart-column', label: 'Hisobot', spa: true, match: ['/app/reports', '/reports'] });
  }
  links.push({ to: '/app/settings', icon: 'fa-gear', label: 'Sozlama', spa: true, match: ['/app/settings', '/settings'] });
  return links;
}

export function isActive(link: NavLink, path: string): boolean {
  return link.match.some((m) => (m.endsWith('$') ? path === m.slice(0, -1) : path.startsWith(m)));
}
