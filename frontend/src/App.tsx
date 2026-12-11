import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { AppLockGate } from '@/components/AppLock';
import { SetupGate } from '@/components/SetupGate';
import { ConfirmProvider, ToastProvider } from '@/components/ui';
import { AuthPage } from '@/pages/auth/AuthPage';
import { CustomersPage } from '@/pages/customers/CustomersPage';
import { PosPage } from '@/pages/pos/PosPage';
import { getUser, isAdmin } from '@/lib/auth';
import { SalesPage } from '@/pages/sales/SalesPage';

// Kam ishlatiladigan sahifalar alohida bo'laklarda — ilova tezroq ochiladi (kassa darhol).
// Hamma bo'laklar Service Worker'da oldindan keshlanadi — internetsiz ham ochiladi.
const SuperDashboard = lazy(() => import('@/pages/superadmin/SuperDashboard').then((m) => ({ default: m.SuperDashboard })));
const SuperRequests = lazy(() => import('@/pages/superadmin/SuperRequests').then((m) => ({ default: m.SuperRequests })));
const SuperStores = lazy(() => import('@/pages/superadmin/SuperStores').then((m) => ({ default: m.SuperStores })));
const SuperCatalog = lazy(() => import('@/pages/superadmin/SuperCatalog').then((m) => ({ default: m.SuperCatalog })));
const ReportsPage = lazy(() => import('@/pages/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const SettingsPage = lazy(() => import('@/pages/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AiScanPage = lazy(() => import('@/pages/products/AiScanPage').then((m) => ({ default: m.AiScanPage })));
const NewProductPage = lazy(() => import('@/pages/products/NewProductPage').then((m) => ({ default: m.NewProductPage })));
const ProductDetailPage = lazy(() => import('@/pages/products/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage })));
const ProductsPage = lazy(() => import('@/pages/products/ProductsPage').then((m) => ({ default: m.ProductsPage })));
const SupplyHistoryPage = lazy(() => import('@/pages/products/SupplyHistoryPage').then((m) => ({ default: m.SupplyHistoryPage })));
const SupplyDocPage = lazy(() => import('@/pages/products/SupplyDocPage').then((m) => ({ default: m.SupplyDocPage })));
const CustomerHistoryPage = lazy(() => import('@/pages/customers/CustomerHistoryPage').then((m) => ({ default: m.CustomerHistoryPage })));
const InventoryListPage = lazy(() => import('@/pages/products/InventoryPage').then((m) => ({ default: m.InventoryListPage })));
const InventoryPage = lazy(() => import('@/pages/products/InventoryPage').then((m) => ({ default: m.InventoryPage })));

/**
 * Butun ilova /app/... manzilida. Eski manzillar (/pos, /products, /login ...) server va
 * Service Worker tomonidan shu yerga yo'naltiriladi.
 */
/** Superadmin sahifalari faqat superadmin uchun (do'kon egasi kassaga qaytariladi) */
function SuperOnly({ children }: { children: ReactNode }) {
  return getUser()?.role === 'super_admin' ? <>{children}</> : <Navigate to="/pos" replace />;
}

/** Ombor va hisobot — faqat do'kon egasi. Kassir tannarx va foydani ko'rmaydi (server ham bermaydi). */
function AdminOnly({ children }: { children: ReactNode }) {
  return isAdmin() ? <>{children}</> : <Navigate to="/pos" replace />;
}

function PageLoading() {
  return <div className="page-loading" role="status" aria-label="Yuklanmoqda"><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /></div>;
}

export function App() {
  return (
    <BrowserRouter basename="/app">
      <ToastProvider>
        <ConfirmProvider>
          <Routes>
            {/* Kirish sahifalari — menyusiz */}
            <Route path="/login" element={<AuthPage />} />
            <Route path="/register" element={<AuthPage />} />
            <Route element={<AppLockGate><SetupGate><AppShell><Suspense fallback={<PageLoading />}><Outlet /></Suspense></AppShell></SetupGate></AppLockGate>}>
              <Route path="/pos" element={<PosPage />} />
              <Route path="/customers" element={<CustomersPage />} />
              <Route path="/customers/:id" element={<CustomerHistoryPage />} />
              <Route path="/sales" element={<SalesPage />} />
              <Route path="/reports" element={<AdminOnly><ReportsPage /></AdminOnly>} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/settings/:sec" element={<SettingsPage />} />
              <Route path="/products" element={<AdminOnly><ProductsPage /></AdminOnly>} />
              <Route path="/products/new" element={<AdminOnly><NewProductPage /></AdminOnly>} />
              <Route path="/products/ai" element={<AdminOnly><AiScanPage /></AdminOnly>} />
              <Route path="/products/supply-history" element={<AdminOnly><SupplyHistoryPage /></AdminOnly>} />
              <Route path="/products/supply/new" element={<AdminOnly><SupplyDocPage /></AdminOnly>} />
              <Route path="/products/inventory" element={<AdminOnly><InventoryListPage /></AdminOnly>} />
              <Route path="/products/inventory/:id" element={<AdminOnly><InventoryPage /></AdminOnly>} />
              <Route path="/products/:id" element={<AdminOnly><ProductDetailPage /></AdminOnly>} />
              <Route path="/superadmin" element={<SuperOnly><SuperDashboard /></SuperOnly>} />
              <Route path="/superadmin/stores" element={<SuperOnly><SuperStores /></SuperOnly>} />
              <Route path="/superadmin/requests" element={<SuperOnly><SuperRequests /></SuperOnly>} />
              <Route path="/superadmin/catalog" element={<SuperOnly><SuperCatalog /></SuperOnly>} />
              <Route path="*" element={<Navigate to={getUser()?.role === 'super_admin' ? '/superadmin' : '/pos'} replace />} />
            </Route>
          </Routes>
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
