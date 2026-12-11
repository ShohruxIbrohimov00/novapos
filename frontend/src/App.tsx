import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { AppLockGate } from '@/components/AppLock';
import { SetupGate } from '@/components/SetupGate';
import { ConfirmProvider, ToastProvider } from '@/components/ui';
import { AuthPage } from '@/pages/auth/AuthPage';
import { CustomersPage } from '@/pages/customers/CustomersPage';
import { CustomerHistoryPage } from '@/pages/customers/CustomerHistoryPage';
import { PosPage } from '@/pages/pos/PosPage';
import { SuperDashboard } from '@/pages/superadmin/SuperDashboard';
import { SuperRequests } from '@/pages/superadmin/SuperRequests';
import { SuperStores } from '@/pages/superadmin/SuperStores';
import { SuperCatalog } from '@/pages/superadmin/SuperCatalog';
import { getUser, isAdmin } from '@/lib/auth';
import { ReportsPage } from '@/pages/reports/ReportsPage';
import { SalesPage } from '@/pages/sales/SalesPage';
import { SettingsPage } from '@/pages/settings/SettingsPage';
import { AiScanPage } from '@/pages/products/AiScanPage';
import { NewProductPage } from '@/pages/products/NewProductPage';
import { ProductDetailPage } from '@/pages/products/ProductDetailPage';
import { ProductsPage } from '@/pages/products/ProductsPage';
import { SupplyHistoryPage } from '@/pages/products/SupplyHistoryPage';
import { SupplyDocPage } from '@/pages/products/SupplyDocPage';
import { InventoryListPage, InventoryPage } from '@/pages/products/InventoryPage';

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

export function App() {
  return (
    <BrowserRouter basename="/app">
      <ToastProvider>
        <ConfirmProvider>
          <Routes>
            {/* Kirish sahifalari — menyusiz */}
            <Route path="/login" element={<AuthPage />} />
            <Route path="/register" element={<AuthPage />} />
            <Route element={<AppLockGate><SetupGate><AppShell><Outlet /></AppShell></SetupGate></AppLockGate>}>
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
