import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ScanHit } from './zxingRead';
import type { ScanRes } from './scanWorker';
import './camera.css';

/* ═══════════════════════════════════════════════════════════
   Kamera bilan shtrix-kod o'qish — skaner apparati kabi: tez, aniq, faqat ramka ichidagi kod.

   O'quvchi:
   • Android Chrome / Edge — tizimning o'z BarcodeDetector'i (ML Kit, juda tez).
   • iPhone Safari va qolganlar — ZXing-C++ (WebAssembly) alohida oqimda (worker): sahifa qotmaydi.
   Sifat: kamera 1920×1080 da ochiladi; o'quvchiga faqat ramka ichidagi qism, to'liq aniqlikda beriladi —
   kichik va uzoqdagi kod ham o'qiladi.
   Linza: iPhone Pro'da asosiy kamera 15–20 sm dan yaqinda fokus qilolmaydi. Uch/ikki linzali "virtual"
   kamera (Back Triple / Dual Wide) tanlanadi — telefon o'zi makro linzaga o'tadi. Linza tugmasi bilan
   boshqasini tanlash mumkin, tanlov eslab qolinadi.
   Zoom: telefon qo'llasa — haqiqiy (optik/sensor) zoom; qo'llamasa — raqamli (kesib kattalashtirish).
   ═══════════════════════════════════════════════════════════ */

interface DetectedBarcode { rawValue: string; format: string; boundingBox: DOMRectReadOnly }
interface BarcodeDetectorLike { detect(src: CanvasImageSource): Promise<DetectedBarcode[]> }
interface BarcodeDetectorCtor {
  new (o?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}
declare global {
  interface Window { BarcodeDetector?: BarcodeDetectorCtor }
}

type Caps = MediaTrackCapabilities & { zoom?: { min: number; max: number }; torch?: boolean; focusMode?: string[] };
type Adv = MediaTrackConstraintSet & { zoom?: number; torch?: boolean; focusMode?: string; pointsOfInterest?: { x: number; y: number }[] };
type Decode = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => Promise<ScanHit[]>;

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
// Nazorat raqami bor formatlar — bitta o'qish yetadi. Qolganlari (Code128, Code39, ITF) — ketma-ket 2 marta bir xil
const STRONG = new Set(['ean13', 'ean8', 'upca', 'upce', 'qrcode']);
// Ramka (panelga nisbatan; CSS .cam__frame bilan bir xil)
const ROI = { x: 0.06, y: 0.16, w: 0.88, h: 0.68 };
// O'quvchiga beriladigan rasmning eng katta tomoni (px): kattaroq — aniqroq, kichikroq — tezroq
const MAX_SIDE = 1280;
// Bir xil kod qayta qo'shiladi faqat ramkadan chiqib, shuncha vaqt ko'rinmay turgach
const GONE_MS = 800;
const LS_DEVICE = 'nova.cam.device';
// iPhone'ning ko'p linzali "virtual" kamerasi (ingliz/rus nomlari) — o'zi makro linzaga o'tadi
const VIRTUAL_RE = /triple|dual wide|тройн|двойн.*широк|сдвоен.*широк/i;
const FRONT_RE = /front|фронт|передн|old/i;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const fmtKey = (f: string) => f.toLowerCase().replace(/[^a-z0-9]/g, '');

// ── O'quvchilar ──
async function nativeDecoder(): Promise<Decode | null> {
  const BD = window.BarcodeDetector;
  if (!BD) return null;
  try {
    const supported = (await BD.getSupportedFormats?.()) ?? NATIVE_FORMATS;
    const formats = NATIVE_FORMATS.filter((f) => supported.includes(f));
    if (!formats.includes('ean_13')) return null;
    const det = new BD({ formats });
    return async (canvas) => (await det.detect(canvas)).map((b) => ({
      text: b.rawValue, format: b.format,
      cx: (b.boundingBox.x + b.boundingBox.width / 2) / canvas.width,
      cy: (b.boundingBox.y + b.boundingBox.height / 2) / canvas.height,
    }));
  } catch { return null; }
}

let worker: Worker | null = null;
let workerReady: Promise<void> | null = null;
let reqId = 0;
const pending = new Map<number, (h: ScanHit[]) => void>();
function wasmDecoder(): Promise<Decode> {
  // Bitta worker — kamera qayta ochilganda .wasm qayta yuklanmaydi
  if (!workerReady) {
    workerReady = new Promise<void>((res, rej) => {
      try {
        worker = new Worker(new URL('./scanWorker.ts', import.meta.url), { type: 'module' });
      } catch (e) { rej(e); return; }
      const t = setTimeout(() => rej(new Error('lib')), 20000);
      worker.onmessage = (e: MessageEvent<ScanRes>) => {
        if (e.data.id === -1) { clearTimeout(t); res(); return; }
        pending.get(e.data.id)?.(e.data.hits);
        pending.delete(e.data.id);
      };
      worker.onerror = () => { clearTimeout(t); rej(new Error('lib')); };
      worker.postMessage('warm');
    }).catch((e) => { worker?.terminate(); worker = null; workerReady = null; throw e; });
  }
  return workerReady.then(() => (canvas, ctx) => new Promise<ScanHit[]>((res) => {
    const id = ++reqId;
    pending.set(id, res);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    worker!.postMessage({ id, image }, [image.data.buffer]);
  }));
}
// Worker ishlamasa (juda eski brauzer) — o'sha o'quvchi sahifaning o'zida
async function mainThreadDecoder(): Promise<Decode> {
  const { zxingRead, zxingWarm } = await import('./zxingRead');
  await zxingWarm();
  return (canvas, ctx) => zxingRead(ctx.getImageData(0, 0, canvas.width, canvas.height));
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

function lensName(label: string, i: number): string {
  if (/triple|тройн/i.test(label)) return 'Avto (3 linza)';
  if (VIRTUAL_RE.test(label)) return 'Avto (2 linza)';
  if (/ultra|сверхшир/i.test(label)) return 'Keng (0.5x)';
  if (/tele/i.test(label)) return 'Teleobyektiv';
  if (/dual|двойн/i.test(label)) return 'Ikki linza';
  return `Kamera ${i + 1}`;
}

async function openStream(deviceId: string | null): Promise<MediaStream> {
  const base = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
  if (deviceId) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...base, deviceId: { exact: deviceId } } });
    } catch (e) {
      if ((e as { name?: string })?.name === 'NotAllowedError') throw e;
      localStorage.removeItem(LS_DEVICE);            // eslab qolingan kamera endi yo'q
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { ...base, facingMode: { ideal: 'environment' } } });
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

interface ZoomState { hw: boolean; min: number; max: number; base: number; value: number }

export function CameraScanner({ open, onClose, onScan, inline }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [last, setLast] = useState<{ text: string; ok: boolean; key: number } | null>(null);
  const [zoom, setZoom] = useState<ZoomState | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);   // null — fonar yo'q
  const [lenses, setLenses] = useState<{ id: string; name: string }[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(() => localStorage.getItem(LS_DEVICE));
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const zoomRef = useRef<ZoomState | null>(null);
  zoomRef.current = zoom;
  const scanRef = useRef(onScan);
  scanRef.current = onScan;
  // code — oxirgi qo'shilgan kod; seenAt — uni oxirgi marta kadrda ko'rgan vaqt
  const lastHit = useRef({ code: '', seenAt: 0 });
  const weak = useRef('');           // nazorat raqamsiz kod — tasdiq uchun oldingi kadrdagi qiymat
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

  useEffect(() => {
    if (!open || !visible) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    const videoEl = videoRef.current as (HTMLVideoElement & { cancelVideoFrameCallback?: (h: number) => void }) | null;
    setError(null); setReady(false); setTorch(null);

    (async () => {
      // Panel joyiga tushib, o'lchami aniq bo'lguncha kutiladi (aks holda video noto'g'ri kenglikda ochiladi)
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      // O'quvchi kamera bilan parallel tayyorlanadi
      const decoderP: Promise<Decode> = nativeDecoder().then((d) => d ?? wasmDecoder().catch(() => mainThreadDecoder()));
      decoderP.catch(() => {});
      stream = await openStream(deviceId);
      if (stopped) return;

      // Orqa kameralar ro'yxati (nomlari ruxsatdan keyin ko'rinadi)
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const back = devs.filter((d) => !FRONT_RE.test(d.label));
      const list = (back.length ? back : devs).map((d, i) => ({ id: d.deviceId, name: lensName(d.label, i) }));
      if (stopped) return;
      setLenses(list.length > 1 ? list : []);
      let track = stream.getVideoTracks()[0];
      // iPhone, birinchi marta: ko'p linzali virtual kamera bor bo'lsa — o'shanga o'tamiz (yaqindan fokus)
      if (!deviceId && isIOS) {
        const virt = back.find((d) => VIRTUAL_RE.test(d.label));
        if (virt) localStorage.setItem(LS_DEVICE, virt.deviceId);   // keyingi safar darhol shu ochiladi
        if (virt && virt.deviceId !== track.getSettings().deviceId) {
          stream.getTracks().forEach((t) => t.stop());
          stream = await openStream(virt.deviceId);
          if (stopped) return;
          track = stream.getVideoTracks()[0];
        }
      }
      if (stopped) return;
      const curLabel = devs.find((d) => d.deviceId === track.getSettings().deviceId)?.label ?? track.label;

      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => {});
      trackRef.current = track;

      // Imkoniyatlar: uzluksiz avtofokus, zoom, fonar
      const caps = track.getCapabilities?.() as Caps | undefined;
      const adv: Adv = {};
      if (caps?.focusMode?.includes('continuous')) adv.focusMode = 'continuous';
      let z: ZoomState;
      if (caps?.zoom && caps.zoom.max > caps.zoom.min) {
        // Virtual kamerada zoom 1 = keng (0.5x) linza, 2 = asosiy — asosiydan boshlaymiz, makroga o'zi o'tadi
        const base = VIRTUAL_RE.test(curLabel) && caps.zoom.max >= 2 ? 2 : Math.max(1, caps.zoom.min);
        const value = Math.min(caps.zoom.max, base * 1.5);
        z = { hw: true, min: caps.zoom.min, max: caps.zoom.max, base, value };
        adv.zoom = value;
      } else {
        // Zoom yo'q — raqamli: video kattalashtirib ko'rsatiladi, o'quvchiga shu qism to'liq aniqlikda beriladi
        z = { hw: false, min: 1, max: 3, base: 1, value: 1.5 };
      }
      setZoom(z);
      if (caps?.torch) setTorch(false);
      if (Object.keys(adv).length) await track.applyConstraints({ advanced: [adv] }).catch(() => {});

      const decode = await decoderP;
      if (stopped) return;
      setReady(true);

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback?.bind(video);
      const next = () => { if (!stopped) raf = rvfc ? rvfc(() => { void tick(); }) : requestAnimationFrame(() => { void tick(); }); };

      const tick = async () => {
        if (stopped) return;
        const W = video.videoWidth, H = video.videoHeight, ew = video.clientWidth, eh = video.clientHeight;
        if (busy.current || video.readyState < 2 || !W || !ew) { next(); return; }
        // Ekrandagi ramka → video koordinatasi (object-fit: cover + raqamli zoom markazdan)
        const zs = zoomRef.current;
        const dz = zs && !zs.hw ? zs.value : 1;
        const k = Math.max(ew / W, eh / H) * dz;
        let sx = (ROI.x * ew - ew / 2) / k + W / 2, sy = (ROI.y * eh - eh / 2) / k + H / 2;
        let sw = (ROI.w * ew) / k, sh = (ROI.h * eh) / k;
        sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(W - sx, sw); sh = Math.min(H - sy, sh);
        const f = Math.min(1, MAX_SIDE / Math.max(sw, sh));
        const dw = Math.round(sw * f), dh = Math.round(sh * f);
        if (canvas.width !== dw || canvas.height !== dh) { canvas.width = dw; canvas.height = dh; }
        try {
          ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
          const hits = await decode(canvas, ctx);
          if (stopped) return;
          // Bir nechta kod — ramka markaziga eng yaqini
          const best = hits.sort((a, b) => Math.hypot(a.cx - .5, a.cy - .5) - Math.hypot(b.cx - .5, b.cy - .5))[0];
          const code = best?.text.trim();
          if (code) {
            if (STRONG.has(fmtKey(best.format)) || weak.current === code) { weak.current = ''; void hit(code); }
            else weak.current = code;
          } else weak.current = '';
        } catch { /* kadr tayyor emas */ }
        next();
      };
      next();
    })().catch((e) => { if (!stopped) setError(errorText(e)); });

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      videoEl?.cancelVideoFrameCallback?.(raf);
      stream?.getTracks().forEach((t) => t.stop());
      trackRef.current = null;
    };
  }, [open, visible, hit, deviceId]);

  const apply = (c: Adv) => trackRef.current?.applyConstraints({ advanced: [c] }).catch(() => {});

  // Ekranga bosish — shu nuqtaga fokus, keyin yana uzluksiz avtofokus (Android; iPhone o'zi fokus qiladi)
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

  // Zoom: 1x → 1.5x → 2x → 3x → 1x (asosiy linzaga nisbatan, telefon chegarasida)
  const cycleZoom = () => {
    if (!zoom) return;
    const steps = [1, 1.5, 2, 3].map((s) => Math.min(zoom.max, zoom.base * s)).filter((v, i, a) => a.indexOf(v) === i);
    const i = steps.findIndex((s) => s > zoom.value + 0.05);
    const value = i < 0 ? steps[0] : steps[i];
    setZoom({ ...zoom, value });
    if (zoom.hw) void apply({ zoom: value });
  };
  const toggleTorch = () => {
    if (torch === null) return;
    const v = !torch; setTorch(v); void apply({ torch: v });
  };
  const nextLens = () => {
    if (lenses.length < 2) return;
    const cur = trackRef.current?.getSettings().deviceId ?? deviceId;
    const i = lenses.findIndex((l) => l.id === cur);
    const n = lenses[(i + 1) % lenses.length];
    localStorage.setItem(LS_DEVICE, n.id);
    setDeviceId(n.id);
    setLast({ text: n.name, ok: true, key: Date.now() });
  };

  if (!open) return null;
  const zx = zoom ? zoom.value / zoom.base : 1;
  const panel = (
    <section className={`cam${inline ? '' : ' cam--float'}`} role="dialog" aria-label="Kamera bilan skanerlash">
      <div className="cam__view" onPointerUp={tapFocus}>
        <video ref={videoRef} className="cam__video" playsInline muted autoPlay
               style={zoom && !zoom.hw && zoom.value !== 1 ? { transform: `scale(${zoom.value})` } : undefined} />
        {!error && (
          // key — har o'qishda ramka bir marta yashil/qizil yonib o'chadi (CSS animatsiya)
          <div className={`cam__frame${last ? (last.ok ? ' is-ok' : ' is-bad') : ''}`} key={last?.key ?? 0} aria-hidden="true">
            {ready && <span className="cam__laser" />}
          </div>
        )}
        {error && <p className="cam__error" role="alert"><i className="fa-solid fa-video-slash" aria-hidden="true" />{error}</p>}
        {!ready && !error && <p className="cam__wait"><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> Kamera…</p>}

        <div className="cam__tools">
          {torch !== null && (
            <button type="button" className={`cam__btn${torch ? ' is-on' : ''}`} onClick={toggleTorch} aria-pressed={torch} aria-label="Fonar">
              <i className="fa-solid fa-bolt" aria-hidden="true" />
            </button>
          )}
          {lenses.length > 1 && (
            <button type="button" className="cam__btn" onClick={nextLens} aria-label="Boshqa linza">
              <i className="fa-solid fa-camera-rotate" aria-hidden="true" />
            </button>
          )}
          {zoom && (
            <button type="button" className="cam__btn cam__btn--txt" onClick={cycleZoom} aria-label="Yaqinlashtirish">
              {`${(Math.round(zx * 10) / 10).toString()}x`}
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
