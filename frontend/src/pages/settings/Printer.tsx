import { useEffect, useState } from 'react';
import { getUser } from '@/lib/auth';
import { Button, Field, Select, useToast } from '@/components/ui';
import { forgetBluetoothPrinter, getPrinterSettings, listQZPrinters, printText, savePrinterSettings, type PrintMethod } from '@/lib/printer';
import { receiptFooter } from '@/pages/pos/receipt';

type Method = PrintMethod;

const METHODS: { value: Method; icon: string; title: string; text: string }[] = [
  { value: 'auto', icon: 'fa-wand-magic-sparkles', title: 'Avtomatik', text: 'Qurilmaga qarab o\'zi tanlaydi' },
  { value: 'rawbt', icon: 'fa-android', title: 'RawBT', text: 'Android: USB yoki Bluetooth printer (RawBT ilovasi orqali)' },
  { value: 'bluetooth', icon: 'fa-bluetooth-b', title: 'Bluetooth', text: 'Chrome: printerga to\'g\'ridan-to\'g\'ri ulanish' },
  { value: 'qztray', icon: 'fa-desktop', title: 'QZ Tray', text: 'Kompyuter + USB printer (QZ Tray dasturi kerak)' },
  { value: 'browser', icon: 'fa-print', title: 'Brauzer', text: 'Oddiy chop etish oynasi' },
  { value: 'share', icon: 'fa-share-nodes', title: 'Ulashish', text: "iPhone: chekni printer ilovasiga yoki messenjerga yuborish" },
];

const read = getPrinterSettings;
const ls = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };

export function Printer() {
  const toast = useToast();
  const [s0] = useState(read);
  const [method, setMethod] = useState<Method>((METHODS.some((m) => m.value === s0.method) ? s0.method : 'auto') as Method);
  const [paper, setPaper] = useState<number>(s0.paper_width === 48 ? 48 : 32);
  const [name, setName] = useState(() => ls('receipt_store_name') || getUser()?.store_name || '');
  const [footer, setFooter] = useState(receiptFooter);
  const [qzPrinter, setQzPrinter] = useState<string>(s0.qz_printer_name ?? '');
  const [qzList, setQzList] = useState<string[] | null>(null);
  const [qzBusy, setQzBusy] = useState(false);
  const [btName, setBtName] = useState(s0.bt_device_name ?? '');
  const [saved, setSaved] = useState(true);
  const [testing, setTesting] = useState(false);
  useEffect(() => { setSaved(false); }, [method, paper, name, footer, qzPrinter]);
  useEffect(() => { setSaved(true); }, []);   // birinchi chizishda "saqlanmagan" deb belgilanmasin

  const save = (quiet = false) => {
    try {
      savePrinterSettings({ method, paper_width: paper, qz_printer_name: qzPrinter || null });
      localStorage.setItem('receipt_store_name', name.trim());
      localStorage.setItem('receipt_footer', footer.trim());
    } catch { toast.show('Brauzer xotirasi yopiq — saqlanmadi', 'error'); return; }
    setSaved(true);
    if (!quiet) toast.show('Printer sozlamalari saqlandi', 'success');
  };

  const test = async () => {
    save(true);
    setTesting(true);
    const W = paper;
    const c = (t: string) => ' '.repeat(Math.max(0, Math.floor((W - t.length) / 2))) + t;
    const lr = (l: string, r: string) => l + ' '.repeat(Math.max(1, W - l.length - r.length)) + r;
    const line = '-'.repeat(W);
    const txt = [c((name || 'NovaPOS').toUpperCase().slice(0, W)), c('SINOV CHEKI'), line, 'Non', lr('  2 x 2 000', '4 000'), 'Cola 1L', lr('  1 x 10 000', '10 000'),
      line, lr('JAMI:', "14 000 so'm"), line, c((footer || '').slice(0, W)), '', ''].join('\n');
    try { toast.show(await printText(txt), 'success'); } catch (e) { toast.show((e as Error).message || 'Chop etilmadi', 'error'); }
    finally { setTesting(false); setBtName(read().bt_device_name ?? ''); }
  };

  const findQZ = async () => {
    setQzBusy(true);
    try { setQzList(await listQZPrinters()); }
    catch (e) { toast.show((e as Error).message, 'error'); }
    finally { setQzBusy(false); }
  };

  return (
    <section className="st-card" aria-labelledby="st-printer">
      <h2 id="st-printer" className="st-card__title"><i className="fa-solid fa-print" aria-hidden="true" /> Chek printer</h2>
      <div className="st-methods" role="radiogroup" aria-label="Chop etish usuli">
        {METHODS.map((m) => (
          <button key={m.value} type="button" role="radio" aria-checked={method === m.value} className="st-method" onClick={() => setMethod(m.value)}>
            <i className={`fa-${m.value === 'rawbt' || m.value === 'bluetooth' ? 'brands' : 'solid'} ${m.icon}`} aria-hidden="true" />
            <span><b>{m.title}</b><small>{m.text}</small></span>
          </button>
        ))}
      </div>
      {method === 'bluetooth' && (
        <div className="st-muted">
          {btName ? <>Printer: <b>{btName}</b>{' '}
            <button type="button" className="st-link" onClick={() => { forgetBluetoothPrinter(); setBtName(''); }}>Boshqa printer tanlash</button></>
            : '"Sinov cheki" bosilganda printer tanlash oynasi chiqadi.'}
        </div>
      )}
      {method === 'qztray' && (
        <div className="st-qz">
          {qzList ? (
            <Select<string> label="Printer" value={qzPrinter} onChange={setQzPrinter}
                    options={[{ value: '', label: 'Kompyuterdagi asosiy printer' }, ...qzList.map((p) => ({ value: p, label: p }))]} />
          ) : (
            <p className="st-muted">{qzPrinter ? <>Printer: <b>{qzPrinter}</b>. </> : 'Kompyuterdagi asosiy printer ishlatiladi. '}
              QZ Tray o'rnatilmagan bo'lsa: <a href="https://qz.io/download" target="_blank" rel="noopener noreferrer">qz.io/download</a></p>
          )}
          <Button variant="ghost" size="sm" icon="fa-magnifying-glass" loading={qzBusy} onClick={findQZ}>Printerlarni topish</Button>
        </div>
      )}
      <div className="ui-field">
        <span className="ui-field__label">Qog'oz kengligi</span>
        <div className="pf-seg" role="radiogroup" aria-label="Qog'oz kengligi">
          <button type="button" role="radio" aria-checked={paper === 32} className="rp-seg-plain" onClick={() => setPaper(32)}>58 mm</button>
          <button type="button" role="radio" aria-checked={paper === 48} className="rp-seg-plain" onClick={() => setPaper(48)}>80 mm</button>
        </div>
      </div>
      <Field label="Chek tepasidagi nom" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <Field label="Chek pastidagi matn" value={footer} maxLength={80} onChange={(e) => setFooter(e.target.value)} />
      <div className="st-btns st-btns--row">
        <Button variant="outline" icon="fa-receipt" loading={testing} onClick={test}>Sinov cheki</Button>
        <Button icon="fa-check" onClick={() => save()} disabled={saved}>{saved ? 'Saqlangan' : 'Saqlash'}</Button>
      </div>
    </section>
  );
}
