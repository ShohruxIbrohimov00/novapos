import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, download } from '@/lib/api';
import { getLang } from '@/lib/i18n';
import { isAdmin } from '@/lib/auth';
import { useBreakpoint } from '@/lib/useBreakpoint';
import { EmptyState, IconButton, Page, Select, Tabs, useToast } from '@/components/ui';
import { PeriodExtra, PeriodSelect, usePeriod } from '@/components/PeriodSelect';
import { Expenses } from './Expenses';
import { Overview } from './Overview';
import { Shifts } from './Shifts';
import { AuditLog } from './AuditLog';
import { Suppliers } from './Suppliers';
import '@/styles/listpage.css';
import '../products/products.css';
import '../customers/customers.css';
import '../sales/sales.css';
import './reports.css';

type Tab = 'overview' | 'shifts' | 'expenses' | 'suppliers' | 'audit';
const TABS: { value: Tab; label: string; icon: string }[] = [
  { value: 'overview', label: 'Umumiy', icon: 'fa-chart-pie' },
  { value: 'shifts', label: 'Smenalar', icon: 'fa-cash-register' },
  { value: 'expenses', label: 'Chiqimlar', icon: 'fa-receipt' },
  { value: 'suppliers', label: "Ta'minotchilar", icon: 'fa-truck' },
  { value: 'audit', label: 'Jurnal', icon: 'fa-clock-rotate-left' },
];

/**
 * Hisobot — faqat do'kon egasi. Sarlavha yo'q (nomi pastki menyuda).
 * Telefon/planshet: [Bo'lim ▾] [Davr ▾]; kompyuter: bo'lim tablari + davr. Ta'minotchilar — hozirgi holat (davrsiz).
 */
export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const desktop = useBreakpoint() === 'desktop';
  const tab = (TABS.some((t) => t.value === params.get('t')) ? params.get('t') : 'overview') as Tab;
  // Smenalar — sukut shu oy (kunlik ro'yxat kam ma'lumot beradi); qolgan bo'limlar — bugun
  const perDay = usePeriod();
  const perMonth = usePeriod('month');
  const per = tab === 'shifts' ? perMonth : perDay;
  const qs = `start_date=${per.start}&end_date=${per.end}`;
  const usesPeriod = tab !== 'suppliers';
  const toast = useToast();
  const [exporting, setExporting] = useState(false);

  // Excel: tanlangan davr (Ta'minotchilar bo'limida — kunlik davr) va interfeys tilida
  const exportXlsx = async () => {
    const p = usesPeriod ? per : perDay;
    setExporting(true);
    try {
      await download(`/api/reports/export?start_date=${p.start}&end_date=${p.end}&lang=${getLang()}`, `novapos_${p.start}_${p.end}.xlsx`);
      toast.show('Excel fayl yuklab olindi', 'success');
    } catch (e) { toast.show(e instanceof ApiError ? e.message : 'Yuklanmadi', 'error'); }
    finally { setExporting(false); }
  };

  if (!isAdmin()) {
    return (
      <Page title="Hisobot">
        <EmptyState icon="fa-lock" title="Hisobot faqat do'kon egasi uchun" text="Foyda va chiqimlarni administrator ko'radi" />
      </Page>
    );
  }

  const go = (t: Tab) => setParams(t === 'overview' ? {} : { t }, { replace: true });

  return (
    <Page title="Hisobot" titleHidden
          toolbar={
            <div className="sl-bar">
              <div className="sl-bar__row">
                {desktop
                  ? <div className="rp-tabs"><Tabs label="Bo'lim" value={tab} onChange={go} items={TABS} /></div>
                  : <Select<Tab> bare aria-label="Hisobot bo'limi" className="rp-secsel" value={tab} options={TABS} onChange={go} />}
                {usesPeriod ? <PeriodSelect p={per} /> : <span className="rp-now">Hozirgi holat</span>}
                <IconButton icon={exporting ? 'fa-spinner fa-spin' : 'fa-file-excel'} label="Excel'ga yuklab olish" className="lp-icon rp-xls"
                            disabled={exporting} onClick={exportXlsx} />
              </div>
              {usesPeriod && <PeriodExtra p={per} />}
            </div>
          }>
      {tab === 'overview' && <Overview qs={qs} onGo={go} />}
      {tab === 'shifts' && <Shifts qs={qs} />}
      {tab === 'expenses' && <Expenses qs={qs} label={per.label} />}
      {tab === 'suppliers' && <Suppliers />}
      {tab === 'audit' && <AuditLog qs={qs} />}
    </Page>
  );
}
