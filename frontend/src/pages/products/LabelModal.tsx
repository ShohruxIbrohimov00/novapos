import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { barcodeSvg, LABEL_SIZES, printLabels, type LabelSize } from '@/lib/barcode';
import { money } from '@/lib/format';
import { isWeight, UNIT_SHORT, type Product } from '@/lib/products';
import { getScaleSettings, makeScaleBarcode } from '@/lib/scale';
import { Button, Modal, Select, useToast } from '@/components/ui';

const SIZE_KEY = 'label_size';
type Kind = 'pack' | 'price';

/** "0,750" / "0.75" / "750 g" emas — faqat kg: 0.75 */
const parseKg = (s: string) => { const n = Number(s.replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; };
const kgText = (kg: number) => kg.toFixed(3).replace('.', ',');

/**
 * Yorliq (stiker) chop etish.
 *   Dona tovar — nom, narx, shtrix-kod (yo'q bo'lsa — avval ichki kod yaratiladi).
 *   Kg/litr tovar:
 *     "Qadoq" — vazn kiritiladi → jami narx; shtrix-kod tarozi formatida (prefiks + PLU + vazn),
 *               kassada skanerlansa aynan shu vazn savatga tushadi. PLU yo'q bo'lsa — avval beriladi.
 *     "Narx yorlig'i" — 1 kg narxi (javon uchun), tovarning oddiy shtrix-kodi bilan.
 * O'lcham shu qurilmada eslab qolinadi.
 */
export function LabelModal({ product, open, onClose, onChanged }: { product: Product; open: boolean; onClose: () => void; onChanged: (p: Product) => void }) {
  const toast = useToast();
  const weighed = isWeight(product.unit_type);
  const unit = UNIT_SHORT[product.unit_type];
  const [kind, setKind] = useState<Kind>('pack');
  const [size, setSize] = useState<LabelSize>(() => { try { return (localStorage.getItem(SIZE_KEY) as LabelSize) || '58x40'; } catch { return '58x40'; } });
  const [copies, setCopies] = useState(1);
  const [weight, setWeight] = useState('');
  const [busy, setBusy] = useState(false);
  const weightRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setCopies(1); setWeight(''); } }, [open]);

  const pack = weighed && kind === 'pack';
  const plu = product.short_code && /^\d+$/.test(product.short_code) ? product.short_code : null;
  const kg = parseKg(weight);
  const total = Math.round(kg * product.price_out);

  // Qadoq: kod vazndan yasaladi (xato bo'lsa — matni ko'rsatiladi); boshqa holat — tovarning shtrix-kodi
  const { code, error } = useMemo((): { code: string | null; error: string | null } => {
    if (!pack) return { code: product.barcode || null, error: null };
    if (!plu || kg <= 0) return { code: null, error: null };
    try { return { code: makeScaleBarcode(plu, kg * 1000, total, getScaleSettings()), error: null }; }
    catch (e) { return { code: null, error: (e as Error).message }; }
  }, [pack, product.barcode, plu, kg, total]);

  const need: 'barcode' | 'plu' | null = pack ? (plu ? null : 'plu') : (product.barcode ? null : 'barcode');

  const generate = async () => {
    setBusy(true);
    try {
      const p = await api<Product>(`/api/products/${product.id}/${need === 'plu' ? 'plu' : 'barcode'}`, 'POST');
      toast.show(need === 'plu' ? `PLU kod berildi: ${p.short_code}` : `Shtrix-kod yaratildi: ${p.barcode}`, 'success');
      onChanged(p);
      if (need === 'plu') setTimeout(() => weightRef.current?.focus(), 50);
    } catch (e) { toast.show((e as Error).message, 'error'); }
    finally { setBusy(false); }
  };

  const print = () => {
    if (!code) return;
    try { localStorage.setItem(SIZE_KEY, size); } catch { /* yopiq */ }
    const item = pack
      ? { name: product.name, price: money(total), code, sub: `${kgText(kg)} ${unit} × ${money(product.price_out, false)} so'm/${unit}` }
      : { name: product.name, price: money(product.price_out), code, unit: product.unit_type !== 'dona' ? unit : undefined };
    try {
      printLabels(Array.from({ length: copies }, () => item), size);
      if (pack) { setWeight(''); setCopies(1); weightRef.current?.focus(); toast.show('Yorliq chop etishga yuborildi — keyingi qadoq vaznini kiriting', 'success'); }
      else onClose();
    } catch (e) { toast.show((e as Error).message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Yorliq chop etish"
           footer={<>
             <Button variant="ghost" onClick={onClose}>Yopish</Button>
             {need ? <Button icon="fa-wand-magic-sparkles" loading={busy} onClick={generate}>{need === 'plu' ? 'PLU kod berish' : 'Shtrix-kod yaratish'}</Button>
               : <Button icon="fa-print" disabled={!code} onClick={print}>Chop etish ({copies})</Button>}
           </>}>
      <div className="lbl">
        {weighed && (
          <div className="pf-seg" role="radiogroup" aria-label="Yorliq turi">
            <button type="button" role="radio" aria-checked={kind === 'pack'} onClick={() => setKind('pack')}>Qadoq (vazn bilan)</button>
            <button type="button" role="radio" aria-checked={kind === 'price'} onClick={() => setKind('price')}>Narx yorlig'i (1 {unit})</button>
          </div>
        )}

        {need === 'barcode' && (
          <div className="lbl-empty">
            <i className="fa-solid fa-barcode" aria-hidden="true" />
            <p><b>Bu tovarda shtrix-kod yo'q.</b> Do'kon ichki kodi yaratiladi (29… bilan boshlanadi) — yorliqni chop etib tovarga
              yopishtirasiz, kassada skaner bilan o'qiladi.</p>
          </div>
        )}
        {need === 'plu' && (
          <div className="lbl-empty">
            <i className="fa-solid fa-scale-balanced" aria-hidden="true" />
            <p><b>Bu tovarda PLU kod yo'q.</b> Qadoq yorlig'idagi shtrix-kod ichida PLU va vazn yoziladi — kassa skanerlaganda
              tovarni PLU orqali taniydi va aynan shu vaznni savatga qo'shadi. Bo'sh raqam avtomatik beriladi.</p>
          </div>
        )}

        {!need && (
          <>
            {pack && (
              <div className="ui-field">
                <label className="ui-field__label" htmlFor="lbl-kg">Qadoq vazni ({unit}) · PLU {plu}</label>
                <div className="lbl-kg">
                  <input id="lbl-kg" ref={weightRef} inputMode="decimal" autoFocus placeholder="0,750" value={weight} data-scanner-off=""
                         onChange={(e) => setWeight(e.target.value.replace(/[^\d.,]/g, ''))}
                         onKeyDown={(e) => { if (e.key === 'Enter' && code) print(); }} />
                  <span className="lbl-kg__x">× {money(product.price_out, false)}</span>
                  <b className="lbl-kg__sum">= {money(total)}</b>
                </div>
                {error && <span className="ui-field__error">{error}</span>}
              </div>
            )}

            <div className={`lbl-preview lbl-preview--${size}`} aria-label="Yorliq ko'rinishi">
              <div className="lbl-preview__name" translate="no">{product.name}</div>
              {pack && <div className="lbl-preview__sub">{kgText(kg)} {unit} × {money(product.price_out, false)} so'm/{unit}</div>}
              <div className="lbl-preview__price">
                {pack ? money(total) : money(product.price_out)}
                {!pack && product.unit_type !== 'dona' && <small>/{unit}</small>}
              </div>
              {/* SVG — o'zimiz yasaymiz (kod — raqam/lotin, escape qilingan) */}
              {code ? <div className="lbl-preview__bc" dangerouslySetInnerHTML={{ __html: barcodeSvg(code, { height: 40, module: 2 }) }} />
                : <div className="lbl-preview__bc lbl-preview__bc--empty">vaznni kiriting</div>}
            </div>

            <Select<LabelSize> label="O'lcham" value={size} onChange={setSize} options={LABEL_SIZES} />
            <div className="ui-field">
              <span className="ui-field__label">Nusxa soni</span>
              <div className="lbl-copies" role="group" aria-label="Nusxa soni">
                <button type="button" onClick={() => setCopies((c) => Math.max(1, c - 1))} aria-label="Kamaytirish"><i className="fa-solid fa-minus" aria-hidden="true" /></button>
                <input inputMode="numeric" value={copies} aria-label="Nusxa soni"
                       onChange={(e) => setCopies(Math.max(1, Math.min(200, Number(e.target.value.replace(/\D/g, '')) || 1)))} />
                <button type="button" onClick={() => setCopies((c) => Math.min(200, c + 1))} aria-label="Ko'paytirish"><i className="fa-solid fa-plus" aria-hidden="true" /></button>
                {[5, 10, 20].map((n) => <button key={n} type="button" className="lbl-copies__q" onClick={() => setCopies(n)}>{n}</button>)}
              </div>
            </div>
            <p className="pf-help">
              {pack ? "Har qadoqni tortib, vaznini kiriting → Enter — yorliq chiqadi, keyingisiga tayyor. "
                : weighed ? "Javon uchun: kassada skanerlansa vazn so'raladi. " : ''}
              Chop etish oynasida yorliq printerini tanlang; termoprinterda "Chek lentasi" o'lchami.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
