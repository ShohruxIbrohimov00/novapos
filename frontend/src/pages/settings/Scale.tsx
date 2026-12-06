import { useState } from 'react';
import { money, qty as fmtQty } from '@/lib/format';
import { getScaleSettings, parsePrefixes, parseScaleBarcode, saveScaleSettings, SCALE_DEFAULTS, type ScaleSettings } from '@/lib/scale';
import { Button, Field, Select, useToast } from '@/components/ui';

/** Tarozi shtrix-kodi sozlamalari (shu qurilma uchun) */
export function Scale() {
  const toast = useToast();
  const [s, setS] = useState<ScaleSettings>(getScaleSettings);
  const [test, setTest] = useState('');
  const set = (patch: Partial<ScaleSettings>) => setS((x) => ({ ...x, ...patch }));
  const prefixOk = parsePrefixes(s.prefixes).size > 0;

  const t = test.replace(/\D/g, '');
  const parsed = t.length === 13 ? parseScaleBarcode(t, { ...s, enabled: true }) : null;

  const save = () => {
    if (!prefixOk) { toast.show("Prefiksni to'g'ri yozing, masalan: 20-28", 'error'); return; }
    saveScaleSettings(s);
    toast.show('Tarozi sozlamalari saqlandi', 'success');
  };

  return (
    <section className="st-card" aria-labelledby="st-scale">
      <h2 id="st-scale" className="st-card__title"><i className="fa-solid fa-scale-balanced" aria-hidden="true" /> Tarozi shtrix-kodi</h2>
      <p className="st-muted">
        Tarozi chop etgan yorliqni kassada skanerlasangiz, tovar og'irligi bilan savatga tushadi.
        Tovarning <b>PLU kodi</b> tarozidagi tovar raqami bilan bir xil bo'lishi kerak.
      </p>
      <label className="st-toggle">
        <input type="checkbox" checked={s.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <span>Tarozi yorliqlarini o'qish</span>
      </label>
      {s.enabled && <>
        <div className="pf-grid2">
          <Field label="Prefiks" value={s.prefixes} onChange={(e) => set({ prefixes: e.target.value })}
                 error={!prefixOk ? 'Masalan: 20-28 yoki 21,22' : null} hint="Yorliq kodi shu raqamlar bilan boshlanadi. 29 — NovaPOS ichki kodlari uchun band" />
          <Select<ScaleSettings['codeLen']> label="Tovar kodi uzunligi" value={s.codeLen} onChange={(v) => set({ codeLen: v })}
                  options={[{ value: 4, label: '4 raqam' }, { value: 5, label: '5 raqam (odatiy)' }, { value: 6, label: '6 raqam' }]} />
        </div>
        <div className="ui-field">
          <span className="ui-field__label">Kod ichida</span>
          <div className="pf-seg" role="radiogroup" aria-label="Kod ichidagi qiymat">
            <button type="button" role="radio" aria-checked={s.mode === 'weight'} onClick={() => set({ mode: 'weight' })}>Og'irlik (gramm)</button>
            <button type="button" role="radio" aria-checked={s.mode === 'price'} onClick={() => set({ mode: 'price' })}>Narx (so'm)</button>
          </div>
        </div>
        <Field label="Tekshirish: yorliqni skanerlang" inputMode="numeric" value={test} placeholder="2200123015006"
               onChange={(e) => setTest(e.target.value)} data-scanner-off=""
               error={t.length === 13 && !parsed ? "Bu tarozi kodi emas (prefiks yoki nazorat raqami mos emas)" : null}
               hint={parsed ? `Tovar kodi (PLU): ${Number(parsed.item)} · ${parsed.mode === 'weight'
                 ? `og'irlik: ${fmtQty(parsed.value / 1000)} kg` : `narx: ${money(parsed.value)}`}` : undefined} />
      </>}
      <div className="st-btns st-btns--row">
        <Button variant="ghost" onClick={() => setS(SCALE_DEFAULTS)}>Standart</Button>
        <Button icon="fa-check" onClick={save}>Saqlash</Button>
      </div>
    </section>
  );
}
