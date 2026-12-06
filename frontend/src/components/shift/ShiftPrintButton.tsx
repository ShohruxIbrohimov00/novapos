import { useState } from 'react';
import { Button, useToast } from '@/components/ui';
import { printText } from '@/lib/printer';
import type { ShiftReport } from '@/lib/shift';
import { shiftReportText } from './shiftPrint';

/** X/Z-hisobotni chek printerda chop etish (Sozlamalar → Chek printer usuli bilan) */
export function ShiftPrintButton({ r, variant = 'ghost' }: { r: ShiftReport; variant?: 'ghost' | 'primary' }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const print = async () => {
    setBusy(true);
    try {
      toast.show(await printText(shiftReportText(r)), 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Chop etilmadi', 'error');
    } finally { setBusy(false); }
  };
  return <Button variant={variant} icon="fa-print" loading={busy} onClick={print}>Chop etish</Button>;
}
