import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { openCamera, releaseCamera } from '@/lib/camera';
import { cameraHelpSteps, cameraState, markCameraOk, onCameraChange, platform } from '@/lib/permissions';
import { drawRoi, loadReader, selfChecked, type Roi } from '@/lib/scanDecoder';
import './camera.css';

/* ═══════════════════════════════════════════════════════════
   Kamera bilan shtrix-kod o'qish — ixcham keng panel (modal emas: savat ko'rinib turadi).

   Kamera tugmasi bosilishi bilan kamera ochiladi; ruxsat kerak bo'lsa — faqat telefonning o'z oynasi chiqadi
   (oldidan qo'shimcha ekran yo'q). Rad etilgan bo'lsa — shu panelning o'zida qayta so'rash.
   Video har doim panelga mos keng to'rtburchak: o'lchami tinchiguncha ko'rsatilmaydi (kvadrat bo'lib "sakramaydi").
   Fokus: uzluksiz avtofokus; ekranga bosilsa — shu nuqtaga; telefon qo'llasa boshlang'ich zoom —
   kodni yaqin olib kelish shart emas (ko'p telefon 10 sm dan yaqinda fokus qilolmaydi).
   ═══════════════════════════════════════════════════════════ */

type Caps = MediaTrackCapabilities & { zoom?: { min: number; max: number }; torch?: boolean; focusMode?: string[] };
type Adv = MediaTrackConstraintSet & { zoom?: number; torch?: boolean; focusMode?: string; pointsOfInterest?: { x: number; y: number }[] };

// Ramka (ekrandagi panelga nisbatan; CSS .cam__frame bilan bir xil): keng tasma — shtrix-kod keng bo'ladi
const ROI: Roi = { x: 0.05, y: 0.1, w: 0.9, h: 0.8 };
// Bir xil kod qayta qo'shiladi faqat ramkadan chiqib, shuncha vaqt ko'rinmay turgach
// (tovar kamera oldida ushlab turilsa — ikki marta qo'shilmaydi; ikkinchi dona — qayta ko'rsatiladi)
const GONE_MS = 800;
const START_ZOOM = 1.5;
const SETTLE_STEP_MS = 70;     // video o'lchami tinchiganini tekshirish oralig'i
const SETTLE_MAX_MS = 1500;
const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
const TICK_MS = 45;            // o'qishlar orasidagi dam — telefon qizib, ekran qotmasin

function errorText(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  if (!navigator.mediaDevices?.getUserMedia) return "Kamera faqat xavfsiz (https) manzilda ishlaydi";
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Kamera topilmadi';
  if (name === 'NotReadableError' || name === 'AbortError') return "Kamera boshqa ilovada band. Uni yopib, qayta urining.";
  if (name === 'ScanLibError') return "Skaner yuklanmadi. Internetni tekshiring.";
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
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  // Ruxsat: null — muammo yo'q; 'ask' — so'rov oynasi yopib yuborilgan; 'denied' — rad etilgan
  const [blocked, setBlocked] = useState<'ask' | 'denied' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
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

  // Telefon sozlamalarida ruxsat yoqilsa — panel o'zi davom etadi
  useEffect(() => {
    if (!open) { setBlocked(null); return; }
    return onCameraChange((st) => { if (st === 'granted') { setBlocked(null); setAttempt((n) => n + 1); } });
  }, [open]);

  const retry = () => {
    // iPhone rad etilgan ruxsatni shu sahifa yangilanmaguncha qayta so'ramaydi — ilova yangilanadi (savat saqlanadi)
    if (blocked === 'denied' && platform() === 'ios') { location.reload(); return; }
    setBlocked(null); setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (!open || !visible) return;
    let stopped = false;
    let timer = 0;
    let stream: MediaStream | null = null;
    const video = videoRef.current!;
    setError(null); setReady(false); setZoom(null); setTorch(null);

    // iOS WebKit: yangi oqimning o'lchami/yo'nalishi birinchi lahzalarda o'zgaradi, video esa eski o'lchamda
    // chizilib qoladi (panelni to'ldirmaydi). Shuning uchun: o'lcham tinchiguncha ko'rsatilmaydi, keyin o'zgarsa — qayta ulanadi.
    let first = '';                // shu ulanishdagi birinchi o'lcham
    let shown = '';                // ekranda ko'rsatilgan o'lcham ('' — hali ko'rsatilmagan)
    let box = '';                  // panel o'lchami
    let fixing = false;
    let boxTimer = 0;
    const view = video.parentElement!;
    const dims = () => (video.videoWidth ? `${video.videoWidth}x${video.videoHeight}` : '');
    const boxSize = () => `${view.clientWidth}x${view.clientHeight}`;

    /** O'lcham ketma-ket 3 tekshiruvda bir xil bo'lguncha (ko'pi bilan 1,5 s) */
    const settle = async () => {
      const end = performance.now() + SETTLE_MAX_MS;
      let prev = dims();
      for (let same = 0; !stopped && same < 3 && performance.now() < end;) {
        await sleep(SETTLE_STEP_MS);
        const d = dims();
        same = d && d === prev ? same + 1 : 0;
        prev = d;
      }
    };
    /** Oqimni video'ga ulash; kutish paytida o'lcham o'zgargan bo'lsa — qaytadan (toza chizilishi uchun) */
    const attach = async () => {
      for (let i = 0; i < 3 && !stopped; i++) {
        first = '';
        video.srcObject = null;
        video.srcObject = stream;
        await video.play().catch((e) => { if ((e as Error).name !== 'AbortError') throw e; });
        while (!stopped && !(video.videoWidth && video.readyState >= 2)) await sleep(30);
        first ||= dims();
        await settle();
        if (dims() === first) return;
      }
    };
    const refit = async () => {
      if (stopped || fixing || !shown) return;
      fixing = true;
      try { await attach(); } catch { /* keyingi o'zgarishda yana uriniladi */ }
      finally { fixing = false; shown = dims() || shown; box = boxSize(); }
    };
    const onVideoResize = () => {
      first ||= dims();
      if (shown && dims() && dims() !== shown) void refit();
    };
    video.addEventListener('resize', onVideoResize);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      clearTimeout(boxTimer);
      boxTimer = window.setTimeout(() => { if (shown && boxSize() !== box) void refit(); }, 100);
    });
    ro?.observe(view);

    /** Uzluksiz fokus + boshlang'ich zoom. false — telefon hali hech qanday imkoniyat bildirmadi */
    const tune = async (track: MediaStreamTrack): Promise<boolean> => {
      const caps = track.getCapabilities?.() as Caps | undefined;
      const adv: Adv = {};
      if (caps?.focusMode?.includes('continuous')) adv.focusMode = 'continuous';
      if (caps?.zoom && caps.zoom.max > 1) {
        const z = Math.min(caps.zoom.max, Math.max(caps.zoom.min, START_ZOOM));
        adv.zoom = z;
        setZoom({ min: caps.zoom.min, max: caps.zoom.max, value: z });
      }
      if (caps?.torch) setTorch(false);
      if (Object.keys(adv).length) await track.applyConstraints({ advanced: [adv] }).catch(() => {});
      return !!(adv.zoom || caps?.torch);
    };

    (async () => {
      const reader = loadReader();                       // kamera bilan parallel yuklanadi
      reader.catch(() => {});                            // xato pastda, kutilgan joyda ko'rsatiladi
      stream = await openCamera();
      if (stopped) { releaseCamera(stream); return; }
      setBlocked(null);
      const track = stream.getVideoTracks()[0];
      trackRef.current = track;
      // Zoom/fokus kadr o'lchamini o'zgartirishi mumkin — shuning uchun video'ga ulashdan OLDIN.
      // Ba'zi Android'larda imkoniyatlar faqat oqim boshlangach ma'lum bo'ladi — unda ulangandan keyin yana bir marta.
      const tuned = await tune(track);
      if (stopped) return;
      await attach();
      if (!stopped && !tuned && await tune(track)) await settle();
      if (stopped) return;
      shown = dims(); box = boxSize();
      setReady(true);

      const read = await reader.catch(() => { throw Object.assign(new Error('lib'), { name: 'ScanLibError' }); });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      let prev = '';
      const loop = async () => {
        if (stopped) return;
        try {
          if (!busy.current && drawRoi(video, canvas, ctx, ROI)) {
            const code = await read(canvas, ctx);
            if (!stopped && code && (selfChecked(code) || code === prev)) void hit(code);
            if (code) prev = code;
          }
        } catch { /* shu kadr o'qilmadi — keyingisi */ }
        if (!stopped) timer = window.setTimeout(() => { void loop(); }, TICK_MS);
      };
      void loop();
    })().catch(async (e) => {
      if (stopped) return;
      const name = (e as { name?: string })?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        markCameraOk(false);
        const st = await cameraState();
        if (!stopped) setBlocked(st === 'prompt' ? 'ask' : 'denied');
        return;
      }
      setError(errorText(e));
    });

    return () => {
      stopped = true;
      clearTimeout(timer); clearTimeout(boxTimer);
      video.removeEventListener('resize', onVideoResize);
      ro?.disconnect();
      video.srcObject = null;
      releaseCamera(stream);
      trackRef.current = null;
    };
  }, [open, visible, attempt, hit]);

  const apply = (c: Adv) => trackRef.current?.applyConstraints({ advanced: [c] }).catch(() => {});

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
        <video ref={videoRef} className={`cam__video${ready ? ' is-ready' : ''}`} playsInline muted autoPlay />
        {blocked && (
          <div className="cam__perm" role="alert">
            <b><i className="fa-solid fa-video-slash" aria-hidden="true" /> {blocked === 'ask' ? 'Kameraga ruxsat bering' : "Kameraga ruxsat yo'q"}</b>
            {blocked === 'ask' && <p>Tugmani bosing va telefon so'raganda "Ruxsat berish" ni tanlang.</p>}
            <button type="button" className="cam__permbtn" onClick={retry}><i className="fa-solid fa-camera" aria-hidden="true" /> Qayta so'rash</button>
            {blocked === 'denied' && (
              <details className="cam__help">
                <summary>Baribir so'ramasa — qanday yoqiladi?</summary>
                <ol>{cameraHelpSteps().map((t) => <li key={t}>{t}</li>)}</ol>
              </details>
            )}
          </div>
        )}
        {!blocked && !error && (
          // key — har o'qishda ramka bir marta yashil/qizil yonib o'chadi (CSS animatsiya)
          <div className={`cam__frame${last ? (last.ok ? ' is-ok' : ' is-bad') : ''}`} key={last?.key ?? 0} aria-hidden="true" />
        )}
        {error && <p className="cam__error" role="alert"><i className="fa-solid fa-video-slash" aria-hidden="true" />{error}</p>}
        {!blocked && !ready && !error && <p className="cam__wait"><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> Kamera…</p>}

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
