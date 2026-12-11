import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cameraHelpSteps, cameraState, markCameraOk, onCameraChange, requestCamera, type CamState } from '@/lib/permissions';
import './camera.css';

/* ═══════════════════════════════════════════════════════════
   Kamera bilan shtrix-kod o'qish — ixcham panel (modal emas: savat ko'rinib turadi).

   Tezlik:
   • Brauzerda BarcodeDetector bo'lsa (Android Chrome, Edge) — tizimning o'z o'quvchisi, kadrlar
     to'xtovsiz tekshiriladi. Bo'lmasa (iPhone Safari) — html5-qrcode, faqat chakana formatlar bilan.
   • Faqat ramka ichidagi kod olinadi (yondagi tovarning kodi tasodifan o'qilmaydi).
   Fokus: uzluksiz avtofokus; ekranga bosilsa — shu nuqtaga fokus; telefon qo'llasa 1,6x zoom —
   kodni yaqin olib kelish shart emas (ko'p telefon 10 sm dan yaqinda fokus qilolmaydi).
   ═══════════════════════════════════════════════════════════ */

interface DetectedBarcode { rawValue: string; boundingBox: DOMRectReadOnly }
interface BarcodeDetectorLike { detect(src: CanvasImageSource): Promise<DetectedBarcode[]> }
interface BarcodeDetectorCtor {
  new (o?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}
interface Html5QrcodeInstance {
  start: (cam: unknown, cfg: unknown, ok: (text: string) => void, err: () => void) => Promise<void>;
  stop: () => Promise<void>;
  applyVideoConstraints?: (c: MediaTrackConstraints) => Promise<void>;
  getRunningTrackCapabilities?: () => MediaTrackCapabilities;
}
declare global {
  interface Window {
    BarcodeDetector?: BarcodeDetectorCtor;
    Html5Qrcode?: new (id: string, cfg?: unknown) => Html5QrcodeInstance;
  }
}

type Caps = MediaTrackCapabilities & { zoom?: { min: number; max: number }; torch?: boolean; focusMode?: string[] };
type Adv = MediaTrackConstraintSet & { zoom?: number; torch?: boolean; focusMode?: string; pointsOfInterest?: { x: number; y: number }[] };

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
// html5-qrcode: EAN_13=9, EAN_8=10, UPC_A=14, UPC_E=15, CODE_128=5, CODE_39=3, ITF=8, QR_CODE=0
const H5_FORMATS = [9, 10, 14, 15, 5, 3, 8, 0];
// Ramka (ekrandagi panelga nisbatan; CSS .cam__frame bilan bir xil): keng tasma — shtrix-kod keng bo'ladi
const ROI = { x: 0.05, y: 0.12, w: 0.9, h: 0.76 };
// Bir xil kod qayta qo'shiladi faqat ramkadan chiqib, shuncha vaqt ko'rinmay turgach
// (tovar kamera oldida ushlab turilsa — ikki marta qo'shilmaydi; ikkinchi dona — qayta ko'rsatiladi)
const GONE_MS = 800;
const START_ZOOM = 1.6;

let libLoading: Promise<void> | null = null;
function loadFallback(): Promise<void> {
  if (window.Html5Qrcode) return Promise.resolve();
  libLoading ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = '/static/vendor/html5-qrcode.min.js';
    s.onload = () => res();
    s.onerror = () => { libLoading = null; rej(new Error('lib')); };
    document.head.appendChild(s);
  });
  return libLoading;
}

async function nativeDetector(): Promise<BarcodeDetectorLike | null> {
  const BD = window.BarcodeDetector;
  if (!BD) return null;
  try {
    const supported = (await BD.getSupportedFormats?.()) ?? FORMATS;
    const formats = FORMATS.filter((f) => supported.includes(f));
    return formats.length ? new BD({ formats }) : null;
  } catch { return null; }
}

function errorText(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  const msg = String((e as Error)?.message ?? e);
  if (!navigator.mediaDevices?.getUserMedia) return "Kamera faqat xavfsiz (https) manzilda ishlaydi";
  if (name === 'NotAllowedError' || /Permission/i.test(msg)) return "Kameraga ruxsat berilmadi. Brauzer sozlamalarida shu sayt uchun kamerani yoqing.";
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Kamera topilmadi';
  if (name === 'NotReadableError') return "Kamera boshqa ilovada band. Uni yopib, qayta urining.";
  if (msg === 'lib') return "Skaner yuklanmadi. Internetni tekshiring.";
  return "Kamerani ochib bo'lmadi";
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Kod o'qilganda. Qaytgan matn (tovar nomi) panelda ko'rsatiladi; null — topilmadi */
  onScan: (code: string) => Promise<string | null> | string | null | void;
  /** Kassa: panel sahifa ichida (telefonda tepada, kompyuterda mahsulotlar ustida).
   *  Boshqa joylarda — body'ga chiqariladi va hamma narsadan ustun (menyu, sarlavha, modal) */
  inline?: boolean;
}

export function CameraScanner({ open, onClose, onScan, inline }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [last, setLast] = useState<{ text: string; ok: boolean; key: number } | null>(null);
  const [zoom, setZoom] = useState<{ min: number; max: number; value: number } | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);   // null — fonar yo'q
  const [fallback, setFallback] = useState(false);   // html5-qrcode (BarcodeDetector yo'q brauzer)
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  // Kamera ruxsati: granted — ishga tushadi; prompt/unknown — avval tushuntirish va tugma; denied — yo'riqnoma
  const [perm, setPerm] = useState<CamState | null>(null);
  const [asking, setAsking] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const h5Ref = useRef<Html5QrcodeInstance | null>(null);
  const scanRef = useRef(onScan);
  scanRef.current = onScan;
  // code — oxirgi qo'shilgan kod; seenAt — uni oxirgi marta kadrda ko'rgan vaqt
  const lastHit = useRef({ code: '', seenAt: 0 });
  const busy = useRef(false);

  // Bitta ko'rsatish — bitta qo'shish; boshqa kod — darhol
  const hit = useCallback(async (code: string) => {
    const now = Date.now();
    const same = code === lastHit.current.code;
    const wasGone = now - lastHit.current.seenAt > GONE_MS;
    if (same) lastHit.current.seenAt = now;          // hali ramkada — "ko'rinib turibdi"
    if (busy.current || (same && !wasGone)) return;
    lastHit.current = { code, seenAt: now };
    busy.current = true;
    try { navigator.vibrate?.(35); } catch { /* yo'q */ }
    try {
      const name = await scanRef.current(code);
      setLast({ text: name || code, ok: name !== null, key: now });
    } finally {
      busy.current = false;
      lastHit.current.seenAt = Date.now();      // qo'shish davom etgan vaqt ham hisobga olinadi
    }
  }, []);

  // Fon (boshqa ilova/ekran o'chdi) — kamera o'chadi, qaytganda yonadi
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // Ochilganda: klaviatura yopiladi va sahifa joyiga qaytadi. iOS'da klaviatura ochiq paytda paydo bo'lgan
  // panel avval noto'g'ri o'lchamda chizilib, keyin tugmalari bosilmay qolardi.
  useEffect(() => {
    if (!open) return;
    const a = document.activeElement as HTMLElement | null;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
    window.scrollTo(0, 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Esc — faqat kamera yopiladi (ostidagi modal/forma yopilmasin): ushlash bosqichida, boshqalarga o'tkazmasdan
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  // Ochilganda ruxsat holati tekshiriladi; sozlamalarda o'zgarsa — darhol ko'rinadi
  useEffect(() => {
    if (!open) { setPerm(null); return; }
    let off = false;
    void cameraState().then((s) => { if (!off) setPerm(s); });
    const unsub = onCameraChange((s) => setPerm(s));
    return () => { off = true; unsub(); };
  }, [open, visible]);

  const ask = async () => {
    setAsking(true);
    const s = await requestCamera();
    setAsking(false);
    setPerm(s === 'unknown' ? 'granted' : s);     // unknown — kamera band/topilmadi: ishga tushib, aniq xato ko'rsatiladi
  };

  useEffect(() => {
    if (!open || !visible || perm !== 'granted') return;
    let stopped = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    setError(null); setReady(false); setZoom(null); setTorch(null); setFallback(false);

    // Kamera imkoniyatlari: avtofokus, zoom, fonar
    const tune = async (track: MediaStreamTrack | null, caps: Caps | undefined, apply: (c: MediaTrackConstraints) => Promise<void>) => {
      trackRef.current = track;
      if (!caps) return;
      const adv: Adv = {};
      if (caps.focusMode?.includes('continuous')) adv.focusMode = 'continuous';
      if (caps.zoom && caps.zoom.max > 1) {
        const z = Math.min(caps.zoom.max, Math.max(caps.zoom.min, START_ZOOM));
        adv.zoom = z;
        setZoom({ min: caps.zoom.min, max: caps.zoom.max, value: z });
      }
      if (caps.torch) setTorch(false);
      if (Object.keys(adv).length) await apply({ advanced: [adv] }).catch(() => {});
    };

    (async () => {
      // Panel joyiga tushib, o'lchami aniq bo'lguncha kutiladi (aks holda video noto'g'ri kenglikda ochiladi)
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const detector = await nativeDetector();
      if (stopped) return;

      if (detector) {
        // ── Tizim o'quvchisi: o'zimizning video + to'xtovsiz tekshirish
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        const track = stream.getVideoTracks()[0];
        await tune(track, track.getCapabilities?.() as Caps | undefined, (c) => track.applyConstraints(c));
        setReady(true);
        markCameraOk(true);

        const loop = async () => {
          if (stopped) return;
          if (!busy.current && video.readyState >= 2) {
            try {
              const found = await detector.detect(video);
              // Faqat ekrandagi ramka ichidagi kod. Video "object-fit: cover" bilan kesilgan —
              // kod markazi video koordinatasidan ekran koordinatasiga o'giriladi.
              const W = video.videoWidth, H = video.videoHeight;
              const ew = video.clientWidth, eh = video.clientHeight;
              const k = Math.max(ew / W, eh / H);
              const ox = (W * k - ew) / 2, oy = (H * k - eh) / 2;
              const inFrame = found.find((b) => {
                const sx = ((b.boundingBox.x + b.boundingBox.width / 2) * k - ox) / ew;
                const sy = ((b.boundingBox.y + b.boundingBox.height / 2) * k - oy) / eh;
                return sx >= ROI.x && sx <= ROI.x + ROI.w && sy >= ROI.y && sy <= ROI.y + ROI.h;
              });
              if (inFrame?.rawValue) hit(inFrame.rawValue.trim());
            } catch { /* kadr tayyor emas */ }
          }
          raf = requestAnimationFrame(() => { void loop(); });
        };
        void loop();
      } else {
        // ── Zaxira: html5-qrcode (iPhone Safari va eski brauzerlar)
        await loadFallback();
        if (stopped || !window.Html5Qrcode) return;
        setFallback(true);
        const qr = new window.Html5Qrcode('cam-h5', { formatsToSupport: H5_FORMATS, verbose: false });
        h5Ref.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          {
            fps: 20, disableFlip: true,
            videoConstraints: { facingMode: 'environment', width: { ideal: 960 }, height: { ideal: 540 } },
          },
          (text) => { void hit(text.trim()); },
          () => {},
        );
        if (stopped) { qr.stop().catch(() => {}); return; }
        // Kutubxona yaratgan videoning o'z oqimi — zoom, fonar va fokus to'g'ridan-to'g'ri shu orqali
        const v = document.querySelector<HTMLVideoElement>('#cam-h5 video');
        const h5track = (v?.srcObject as MediaStream | null)?.getVideoTracks()[0] ?? null;
        if (h5track) {
          await tune(h5track, h5track.getCapabilities?.() as Caps | undefined, (c) => h5track.applyConstraints(c));
        } else {
          const caps = qr.getRunningTrackCapabilities?.() as Caps | undefined;
          await tune(null, caps, (c) => qr.applyVideoConstraints?.(c) ?? Promise.resolve());
        }
        setReady(true);
      }
    })().catch((e) => {
      if (stopped) return;
      if ((e as { name?: string })?.name === 'NotAllowedError') { markCameraOk(false); setPerm('denied'); return; }
      setError(errorText(e));
    });

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      h5Ref.current?.stop().catch(() => {});
      h5Ref.current = null;
      trackRef.current = null;
    };
  }, [open, visible, perm, hit]);

  const apply = (c: Adv) => {
    const t = trackRef.current;
    if (t) return t.applyConstraints({ advanced: [c] }).catch(() => {});
    return h5Ref.current?.applyVideoConstraints?.({ advanced: [c] } as MediaTrackConstraints).catch(() => {});
  };

  // Ekranga bosish — shu nuqtaga fokus, keyin yana uzluksiz avtofokus
  const tapFocus = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;      // tugma bosildi — fokus emas
    const t = trackRef.current;
    const caps = t?.getCapabilities?.() as (Caps & { pointsOfInterest?: unknown }) | undefined;
    if (!t || !caps?.focusMode) return;
    const r = e.currentTarget.getBoundingClientRect();
    const point = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    const c: Adv = { focusMode: caps.focusMode.includes('single-shot') ? 'single-shot' : 'continuous' };
    if (caps.pointsOfInterest) c.pointsOfInterest = [point];
    void apply(c)?.then(() => {
      if (c.focusMode === 'single-shot' && caps.focusMode?.includes('continuous')) {
        setTimeout(() => { void apply({ focusMode: 'continuous' }); }, 1200);
      }
    });
  };

  const toggleZoom = () => {
    if (!zoom) return;
    // 1x ↔ ~2x (telefon chegarasida)
    const next = zoom.value > zoom.min + 0.2 ? zoom.min : Math.min(zoom.max, 2);
    setZoom({ ...zoom, value: next });
    void apply({ zoom: next });
  };
  const toggleTorch = () => {
    if (torch === null) return;
    const v = !torch; setTorch(v); void apply({ torch: v });
  };

  if (!open) return null;
  const panel = (
    <section className={`cam${inline ? '' : ' cam--float'}`} role="dialog" aria-label="Kamera bilan skanerlash">
      <div className="cam__view" onPointerUp={tapFocus}>
        <video ref={videoRef} className="cam__video" playsInline muted autoPlay hidden={fallback} />
        {/* Doim ko'rinadi (hidden emas): kutubxona ishga tushganda konteyner o'lchamini o'qiydi */}
        <div id="cam-h5" className="cam__h5" />
        {perm !== null && perm !== 'granted' && (
          <div className="cam__perm" role="alert">
            {perm === 'denied' ? (
              <>
                <b><i className="fa-solid fa-video-slash" aria-hidden="true" /> Kameraga ruxsat yo'q</b>
                <ol>{cameraHelpSteps().map((t) => <li key={t}>{t}</li>)}</ol>
                <button type="button" className="cam__permbtn" onClick={ask} disabled={asking}>Qayta tekshirish</button>
              </>
            ) : (
              <>
                <b><i className="fa-solid fa-camera" aria-hidden="true" /> Shtrix-kodni kamera bilan o'qish</b>
                <p>Telefon ruxsat so'raydi — <u>"Ilovadan foydalanilganda"</u> (yoki "Ruxsat berish") ni tanlang. "Faqat shu safar" tanlansa, keyingi safar yana so'raydi.</p>
                <button type="button" className="cam__permbtn" onClick={ask} disabled={asking}>
                  {asking ? <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> : <i className="fa-solid fa-check" aria-hidden="true" />} Kameraga ruxsat berish
                </button>
              </>
            )}
          </div>
        )}
        {perm === 'granted' && !error && (
          // key — har o'qishda ramka bir marta yashil/qizil yonib o'chadi (CSS animatsiya)
          <div className={`cam__frame${last ? (last.ok ? ' is-ok' : ' is-bad') : ''}`} key={last?.key ?? 0} aria-hidden="true">
            {ready && <span className="cam__laser" />}
          </div>
        )}
        {error && <p className="cam__error" role="alert"><i className="fa-solid fa-video-slash" aria-hidden="true" />{error}</p>}
        {perm === 'granted' && !ready && !error && <p className="cam__wait"><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> Kamera…</p>}

        <div className="cam__tools">
          {torch !== null && (
            <button type="button" className={`cam__btn${torch ? ' is-on' : ''}`} onClick={toggleTorch} aria-pressed={torch} aria-label="Fonar">
              <i className="fa-solid fa-bolt" aria-hidden="true" />
            </button>
          )}
          {zoom && (
            <button type="button" className="cam__btn cam__btn--txt" onClick={toggleZoom} aria-label="Yaqinlashtirish">
              {zoom.value > zoom.min + 0.2 ? `${zoom.value.toFixed(1).replace('.0', '')}x` : '1x'}
            </button>
          )}
          <button type="button" className="cam__btn" onClick={onClose} aria-label="Kamerani yopish">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>

        {/* Faqat natija — ramka ichida, pastda kichik belgi */}
        {last && (
          <p className={`cam__status ${last.ok ? 'is-ok' : 'is-bad'}`} aria-live="polite" key={last.key}>
            <i className={`fa-solid ${last.ok ? 'fa-circle-check' : 'fa-circle-xmark'}`} aria-hidden="true" />
            {last.ok ? last.text : `Topilmadi: ${last.text}`}
          </p>
        )}
      </div>
    </section>
  );
  return inline ? panel : createPortal(panel, document.body);
}
