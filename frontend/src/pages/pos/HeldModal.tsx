import { dateTime, money } from '@/lib/format';
import { IconButton, Modal } from '@/components/ui';
import { cartDiscountAmount, lineTotal } from './types';
import type { HeldCart } from './useCart';

interface Props {
  open: boolean;
  held: HeldCart[];
  /** Joriy savatda tovar bormi (qaytarganda u kechiktiriladi) */
  cartBusy: boolean;
  onResume: (id: string) => void;
  onDrop: (id: string) => void;
  onClose: () => void;
}

export function heldTotal(h: HeldCart): number {
  const sub = h.items.reduce((s, i) => s + lineTotal(i), 0);
  return sub - cartDiscountAmount(sub, h.discount);
}

/** Kechiktirilgan cheklar: mijoz qaytib kelganda savatni tiklash */
export function HeldModal({ open, held, cartBusy, onResume, onDrop, onClose }: Props) {
  return (
    <Modal open={open} onClose={onClose} title="Kechiktirilgan cheklar">
      {cartBusy && <p className="co-hint">Hozirgi savat ham kechiktiriladi — keyin shu ro'yxatdan qaytarasiz.</p>}
      {!held.length ? <p className="co-hint">Kechiktirilgan chek yo'q</p> : (
        <ul className="pos-held">
          {held.map((h) => (
            <li key={h.id}>
              <button type="button" className="pos-held__open" onClick={() => { onResume(h.id); onClose(); }}>
                <span className="pos-held__main">
                  <b>{h.label || h.items.map((i) => i.name).join(', ')}</b>
                  <small>{dateTime(h.at).slice(11)} · {h.items.length} xil tovar</small>
                </span>
                <span className="pos-held__sum">{money(heldTotal(h), false)}</span>
              </button>
              <IconButton icon="fa-trash-can" label="O'chirish" onClick={() => onDrop(h.id)} />
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
