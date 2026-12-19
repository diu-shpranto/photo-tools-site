import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BRAND } from './config';
import {
  loadImageFile, downloadBlob, drawStretch, drawCover, drawContain, fmtKB,
  cropGeometry, clampCrop, defaultCrop, renderCropCanvas, encodeUnderKB, canvasToBlob,
  type LoadedImage, type CropState,
} from './core/image';
import { CATEGORIES, breadcrumbFor } from './tools/catalog';

export function Logo() {
  // Minimal Japanese Atelier: vermillion hanko stamp + wordmark, final X in vermillion.
  const x = BRAND.endsWith('X');
  return <a className="logo" href="/"><span className="hanko" aria-hidden="true">写</span><span>{x ? BRAND.slice(0, -1) : BRAND}{x && <b>X</b>}</span></a>;
}

const NAV = [
  ['Resize', '/'], ['Job photo', '/job-photo-resizer'], ['Compress', '/compress-image-to-100kb'],
  ['Batch', '/batch-image-resizer'], ['PDF', '/image-to-pdf'], ['বাংলা', '/bn'],
];

export function Breadcrumb({ path }: { path: string }) {
  const crumbs = breadcrumbFor(path);
  if (crumbs.length < 2) return null;
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((c, i) => (
          <li key={c.href + c.label}>
            {i === crumbs.length - 1
              ? <span aria-current="page">{c.label}</span>
              : <a href={c.href}>{c.label}</a>}
            {i < crumbs.length - 1 && <span className="crumb-sep" aria-hidden="true">/</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Layout({ children, path = '/' }: { children: React.ReactNode; path?: string }) {
  return (<>
    <header><div className="wrap head-in">
      <Logo />
      <nav>{NAV.map(([label, href]) => <a key={href + label} href={href}>{label}</a>)}</nav>
      <span className="file-no">Exact size · Exact KB</span>
    </div></header>
    <main className="wrap"><Breadcrumb path={path} />{children}</main>
    <footer><div className="wrap">
      <div className="foot-grid">
        <div className="foot-brand">
          <Logo />
          <p>Free photo tools that run in your browser. Your photos never leave your device — no upload, no sign-up, no limit.</p>
          <nav className="foot-legal">
            <a href="/privacy">Privacy</a><a href="/about">About &amp; contact</a><a href="/bn">বাংলা version</a>
          </nav>
        </div>
        {CATEGORIES.filter(c => c.id !== 'bn').map(cat => (
          <nav className="foot-col" key={cat.id} aria-label={cat.label}>
            <h3>{cat.label}</h3>
            {cat.tools.slice(0, 6).map(t => <a key={t.href} href={t.href}>{t.name}</a>)}
          </nav>
        ))}
      </div>
      <div className="foot-base">
        <span>{BRAND} — exact size, exact KB.</span>
        <span>ছবি আপনার ফোনেই থাকে — কোথাও upload হয় না।</span>
      </div>
    </div></footer>
  </>);
}

export function Ticks() {
  return <div className="ticks"><span>No upload</span><span>No sign-up</span><span>No limit</span><span>No watermark</span><span>HEIC works</span></div>;
}

const ACCEPT = 'image/*,.heic,.heif';

export function Dropzone({ title, hint, multiple, accept, buttonLabel, onFiles, small, noPaste }: {
  title: string; hint: string; multiple?: boolean; accept?: string; buttonLabel?: string;
  onFiles: (files: File[]) => void; small?: string; noPaste?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const pick = (list: FileList | null) => { if (list?.length) onFiles([...list]); };
  useEffect(() => {
    if (noPaste) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) onFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onFiles, noPaste]);
  return (
    <div className={'drop' + (drag ? ' drag' : '') + (accept?.includes('pdf') ? ' file' : '')}
      onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}>
      <span className="stamp">No upload</span>
      <h2>{title}</h2>
      <p>{hint}</p>
      <button className="btn" onClick={() => input.current?.click()}>{buttonLabel ?? (multiple ? 'Choose photos' : 'Choose photo')}</button>
      <input ref={input} type="file" accept={accept ?? ACCEPT} multiple={multiple} hidden
        onChange={e => { pick(e.target.files); e.target.value = ''; }} />
      <small>{small ?? (noPaste ? 'or drag & drop' : 'or drag & drop — paste works too')}</small>
    </div>
  );
}

/** Single-photo state with honest decode errors (HEIC converted on-device). */
export function usePhoto() {
  const [photo, setPhoto] = useState<LoadedImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async (files: File[]) => {
    const file = files[0]; if (!file) return;
    setError(''); setBusy('Opening your photo…');
    try {
      const img = await loadImageFile(file, file.name, setBusy);
      setPhoto(prev => { prev?.bitmap.close(); return img; });
      const c = document.createElement('canvas');
      const scale = Math.min(1, 640 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      drawStretch(c.getContext('2d')!, img.bitmap, c.width, c.height);
      setPreviewUrl(c.toDataURL('image/jpeg', 0.85));
    } catch (err) {
      setPhoto(null); setPreviewUrl('');
      setError(err instanceof Error ? err.message : 'This photo could not be opened.');
    } finally { setBusy(''); }
  }, []);
  return { photo, previewUrl, error, busy, load, setError };
}

export interface BatchItem { id: number; file: File; photo?: LoadedImage; thumb?: string; error?: string }

export function usePhotos() {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [busy, setBusy] = useState('');
  const idRef = useRef(0);
  const add = useCallback(async (files: File[]) => {
    setBusy('Opening photos…');
    const fresh: BatchItem[] = [];
    for (const file of files) {
      const id = ++idRef.current;
      try {
        const photo = await loadImageFile(file, file.name, setBusy);
        const c = document.createElement('canvas');
        const scale = Math.min(1, 160 / Math.max(photo.width, photo.height));
        c.width = Math.max(1, Math.round(photo.width * scale)); c.height = Math.max(1, Math.round(photo.height * scale));
        drawStretch(c.getContext('2d')!, photo.bitmap, c.width, c.height);
        fresh.push({ id, file, photo, thumb: c.toDataURL('image/jpeg', 0.8) });
      } catch (err) {
        fresh.push({ id, file, error: err instanceof Error ? err.message : 'Could not open this photo.' });
      }
    }
    setItems(prev => [...prev, ...fresh]);
    setBusy('');
  }, []);
  const remove = useCallback((id: number) => setItems(prev => {
    prev.find(i => i.id === id)?.photo?.bitmap.close();
    return prev.filter(i => i.id !== id);
  }), []);
  const move = useCallback((id: number, dir: -1 | 1) => setItems(prev => {
    const idx = prev.findIndex(i => i.id === id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= prev.length) return prev;
    const next = [...prev]; [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  }), []);
  const clear = useCallback(() => setItems(prev => {
    prev.forEach(i => i.photo?.bitmap.close());
    return [];
  }), []);
  return { items, busy, add, remove, move, clear };
}

export interface Compare {
  origW: number; origH: number; origSize: number;
  outW: number; outH: number;
  /** Small preview of the original (data URL) for side-by-side. */
  beforeUrl?: string;
}

export interface Result { blob: Blob; url: string; filename: string; meta: string; note?: string; compare?: Compare }

export function makeResult(blob: Blob, filename: string, meta: string, note?: string, compare?: Compare): Result {
  return { blob, url: URL.createObjectURL(blob), filename, meta, note, compare };
}

/**
 * Revoke preview object URLs of results that have been replaced or
 * removed (batch/convert lists). Downloads use the Blob, not the URL.
 */
export function useResultUrls(results: Iterable<Result>) {
  const prev = useRef<string[]>([]);
  const urls = [...results].map(r => r.url);
  const key = urls.join('|');
  useEffect(() => {
    const keep = new Set(key ? key.split('|') : []);
    prev.current.forEach(u => { if (!keep.has(u)) URL.revokeObjectURL(u); });
    prev.current = [...keep];
  }, [key]);
  useEffect(() => () => { prev.current.forEach(u => URL.revokeObjectURL(u)); }, []);
}

/** "92% smaller" / "3.2× larger" — honest in both directions. */
export function sizeChange(origSize: number, outSize: number): string {
  if (!origSize || origSize === outSize) return 'same size';
  if (outSize < origSize) return `${Math.round((1 - outSize / origSize) * 100)}% smaller`;
  return `${(outSize / origSize).toFixed(1)}× larger`;
}

/** Before/after: original vs output dimensions, sizes and % change. */
export function BeforeAfter({ compare, outSize, afterUrl, afterLabel }: {
  compare: Compare; outSize: number; afterUrl?: string; afterLabel?: string;
}) {
  return (
    <div className="compare">
      <div className="compare-side">
        {compare.beforeUrl && <img src={compare.beforeUrl} alt="Original" />}
        <span className="compare-tag">Before</span>
        <b>{compare.origW}×{compare.origH} px</b>
        <span>{fmtKB(compare.origSize)}</span>
      </div>
      <div className="compare-arrow" aria-hidden="true">→</div>
      <div className="compare-side">
        {afterUrl && <img src={afterUrl} alt={afterLabel ?? 'Result'} />}
        <span className="compare-tag verm">After</span>
        <b>{compare.outW}×{compare.outH} px</b>
        <span>{fmtKB(outSize)} · <strong className="ok">{sizeChange(compare.origSize, outSize)}</strong></span>
      </div>
    </div>
  );
}

/** "Done ✓ safely under 100 KB · 72.8 KB · 92% smaller" confirmation line. */
export function kbNote(blobSize: number, limitKB: number, originalSize?: number): string {
  const exact = (blobSize / 1024).toFixed(1);
  const saved = originalSize && originalSize > blobSize
    ? ` · ${Math.round((1 - blobSize / originalSize) * 100)}% smaller than your original` : '';
  return `Done ✓ safely under ${limitKB} KB — exact size ${exact} KB${saved}`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Scroll an element into view when `trigger` becomes truthy (upload/result). */
export function useAutoScroll<T extends HTMLElement>(trigger: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (trigger) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [trigger]);
  return ref;
}

/** Zoom + move sliders with explained numbers, shared by crop-style tools. */
export function FocalControls({ fx, fy, zoom, setFx, setFy, setZoom }: {
  fx: number; fy: number; zoom: number;
  setFx: (n: number) => void; setFy: (n: number) => void; setZoom: (n: number) => void;
}) {
  return (<>
    <label className="field">Zoom — {Math.round(zoom * 100)}% (100% = whole frame fits)
      <input type="range" min={100} max={250} value={zoom * 100} onChange={e => setZoom(+e.target.value / 100)} /></label>
    <label className="field">Move left ↔ right — {Math.round(fx * 100)}% (50% = centre)
      <input type="range" min={0} max={100} value={fx * 100} onChange={e => setFx(+e.target.value / 100)} /></label>
    <label className="field">Move up ↔ down — {Math.round(fy * 100)}% (50% = centre)
      <input type="range" min={0} max={100} value={fy * 100} onChange={e => setFy(+e.target.value / 100)} /></label>
  </>);
}

/** Live preview of the exact crop that will be output. */
export function CropPreview({ photo, w, h, fx, fy, zoom, contain, cleanWhite }: {
  photo: LoadedImage; w: number; h: number; fx: number; fy: number; zoom: number;
  contain?: boolean; cleanWhite?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    const scale = Math.min(1, 420 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (contain) drawContain(ctx, photo.bitmap, canvas.width, canvas.height, fx, fy, zoom);
    else drawCover(ctx, photo.bitmap, canvas.width, canvas.height, fx, fy, zoom);
    if (cleanWhite) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const v = lum > 200 ? 255 : Math.max(0, Math.min(255, (lum - 40) * 1.15));
        d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }
  }, [photo, w, h, fx, fy, zoom, contain, cleanWhite]);
  return (
    <div className="preview">
      <canvas ref={ref} style={{ maxWidth: '100%', height: 'auto', border: '1px solid var(--ink)' }} />
      <div className="meta">Preview — this exact {w}×{h} crop is what downloads. Slide to reposition.</div>
    </div>
  );
}

/** Crop state that resets to sensible framing whenever a new photo loads. */
export function useCropState(photo: LoadedImage | null, w: number, h: number, fy = 0.5, contain = false) {
  const [crop, setCrop] = useState<CropState>({ cx: 0.5, cy: 0.5, zoom: 1, rot: 0 });
  const dims = useRef({ w, h, fy, contain });
  dims.current = { w, h, fy, contain };
  useEffect(() => {
    if (photo) {
      const d = dims.current;
      setCrop(defaultCrop(photo.width, photo.height, d.w, d.h, d.fy, d.contain));
    }
  }, [photo]);
  const resetCrop = useCallback(() => {
    if (photo) {
      const d = dims.current;
      setCrop(defaultCrop(photo.width, photo.height, d.w, d.h, d.fy, d.contain));
    }
  }, [photo]);
  return { crop, setCrop, resetCrop };
}

/**
 * Interactive crop stage (prototype-proven): drag to reposition, pinch /
 * wheel / slider zoom (synced), rule-of-thirds grid, centre-face via the
 * browser FaceDetector when available (honest centre-crop fallback),
 * straighten ±5°, reset, before/after, live actual-size output preview
 * with estimated KB and a blur warning when source pixels run out.
 * The same CropState renders the final file — framing = download.
 */
export function CropStage({ photo, w, h, crop, setCrop, resetCrop, contain, cleanWhite, kbLimit, previewUrl, badge }: {
  photo: LoadedImage; w: number; h: number;
  crop: CropState; setCrop: (c: CropState) => void; resetCrop: () => void;
  contain?: boolean; cleanWhite?: boolean; kbLimit?: number | null;
  previewUrl?: string; badge?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLCanvasElement>(null);
  const outRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastPinch = useRef(0);
  const raf = useRef(0);
  const [grid, setGrid] = useState(false);
  const [before, setBefore] = useState(false);
  const [hint, setHint] = useState(true);
  const [faceNote, setFaceNote] = useState('');
  const [estKB, setEstKB] = useState<number | null>(null);

  const apply = useCallback((next: CropState) => {
    setCrop(clampCrop(next, photo.width, photo.height, w, h, contain));
  }, [photo, w, h, contain, setCrop]);

  const animateTo = useCallback((target: CropState) => {
    cancelAnimationFrame(raf.current);
    const from = { ...crop };
    const to = clampCrop(target, photo.width, photo.height, w, h, contain);
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 450);
      const e = 1 - Math.pow(1 - p, 3);
      setCrop({
        cx: from.cx + (to.cx - from.cx) * e,
        cy: from.cy + (to.cy - from.cy) * e,
        zoom: from.zoom + (to.zoom - from.zoom) * e,
        rot: from.rot + (to.rot - from.rot) * e,
      });
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, [crop, photo, w, h, contain, setCrop]);

  // Draw the stage (what you frame) — direct bitmap draw, GPU-friendly.
  useEffect(() => {
    const frame = frameRef.current, canvas = stageRef.current;
    if (!frame || !canvas) return;
    const draw = () => {
      const fw = frame.clientWidth, fh = frame.clientHeight;
      if (!fw || !fh) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(fw * dpr); canvas.height = Math.round(fh * dpr);
      const ctx = canvas.getContext('2d')!;
      const g = cropGeometry(photo.width, photo.height, fw, fh, crop, contain);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.translate(crop.cx * fw, crop.cy * fh);
      ctx.rotate(crop.rot * Math.PI / 180);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(photo.bitmap, -g.dw / 2, -g.dh / 2, g.dw, g.dh);
      ctx.restore();
      if (cleanWhite) {
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const v = lum > 200 ? 255 : Math.max(0, Math.min(255, (lum - 40) * 1.15));
          d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [photo, crop, contain, cleanWhite, w, h]);

  // Live actual-size output + estimated KB (debounced, exact pipeline).
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const out = outRef.current;
      if (!out || w * h > 1600 * 1600) { setEstKB(null); return; }
      const rendered = renderCropCanvas(photo, w, h, crop, { contain, cleanWhite });
      out.width = w; out.height = h;
      out.getContext('2d')!.drawImage(rendered, 0, 0);
      try {
        const blob = kbLimit
          ? (await encodeUnderKB(rendered, kbLimit)).blob
          : await canvasToBlob(rendered, 'image/jpeg', 0.95);
        if (!cancelled) setEstKB(blob.size / 1024);
      } catch { if (!cancelled) setEstKB(null); }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [photo, w, h, crop, contain, cleanWhite, kbLimit]);

  const zoomAt = useCallback((newZoom: number, clientX: number, clientY: number) => {
    const frame = frameRef.current; if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const px = (clientX - rect.left) / rect.width;
    const py = (clientY - rect.top) / rect.height;
    const zoom = Math.min(4, Math.max(1, newZoom));
    const ratio = zoom / crop.zoom;
    apply({ ...crop, zoom, cx: px - (px - crop.cx) * ratio, cy: py - (py - crop.cy) * ratio });
  }, [crop, apply]);

  // Wheel zoom needs a non-passive listener to stop page scroll.
  useEffect(() => {
    const frame = frameRef.current; if (!frame) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setHint(false);
      zoomAt(crop.zoom * (e.deltaY < 0 ? 1.08 : 0.925), e.clientX, e.clientY);
    };
    frame.addEventListener('wheel', onWheel, { passive: false });
    return () => frame.removeEventListener('wheel', onWheel);
  }, [crop, zoomAt]);

  const onPointerDown = (e: React.PointerEvent) => {
    cancelAnimationFrame(raf.current);
    frameRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const p = [...pointers.current.values()];
      lastPinch.current = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    }
    setHint(false);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !frameRef.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = frameRef.current.getBoundingClientRect();
    if (pointers.current.size === 1) {
      apply({ ...crop, cx: crop.cx + (e.clientX - prev.x) / rect.width, cy: crop.cy + (e.clientY - prev.y) / rect.height });
    } else if (pointers.current.size === 2) {
      const p = [...pointers.current.values()];
      const dist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      if (lastPinch.current > 0) {
        zoomAt(crop.zoom * dist / lastPinch.current, (p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2);
      }
      lastPinch.current = dist;
    }
  };
  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    lastPinch.current = 0;
  };

  const centreFace = async () => {
    if (contain) { animateTo(defaultCrop(photo.width, photo.height, w, h, 0.5, true)); return; }
    const FD = (window as unknown as { FaceDetector?: new (o?: object) => { detect: (b: ImageBitmap) => Promise<{ boundingBox: { x: number; y: number; width: number; height: number } }[]> } }).FaceDetector;
    if (FD) {
      try {
        const faces = await new FD({ fastMode: true, maxDetectedFaces: 1 }).detect(photo.bitmap);
        if (faces.length) {
          const b = faces[0].boundingBox;
          const faceCx = (b.x + b.width / 2) / photo.width;
          const faceCy = (b.y + b.height / 2) / photo.height;
          const fit = Math.max(w / photo.width, h / photo.height);
          const zoom = Math.min(2.5, Math.max(1, 0.42 * w / (photo.width * fit * (b.width / photo.width))));
          const g = cropGeometry(photo.width, photo.height, w, h, { ...crop, zoom }, contain);
          animateTo({
            cx: 0.5 - (faceCx - 0.5) * g.dw / w,
            cy: 0.42 - (faceCy - 0.5) * g.dh / h,
            zoom, rot: crop.rot,
          });
          setFaceNote('Face found in your browser — centred it. Drag to fine-tune.');
          return;
        }
        setFaceNote('No face found in this photo — centred the crop instead. Drag to adjust.');
      } catch {
        setFaceNote('Face detection is not available in this browser — centred the crop instead. Drag to adjust.');
      }
    } else {
      setFaceNote('Face detection is not available in this browser — centred the crop instead. Drag to adjust.');
    }
    animateTo({ ...crop, cx: 0.5, cy: 0.5 });
  };

  const g = cropGeometry(photo.width, photo.height, w, h, crop, contain);
  const blur = !contain && g.srcAcross < w * 1.1;
  const rangeOf = (half: number, frame: number): [number, number] => {
    const a = half / frame, b = 1 - half / frame;
    return [Math.min(a, b), Math.max(a, b)];
  };
  const [lox, hix] = rangeOf(g.ex, w);
  const [loy, hiy] = rangeOf(g.ey, h);
  const sliderVal = (v: number, lo: number, hi: number) =>
    hi - lo < 0.001 ? 0 : Math.round(((v - lo) / (hi - lo)) * 200 - 100);
  const sliderPos = (val: number, lo: number, hi: number) => lo + ((val + 100) / 200) * (hi - lo);

  return (
    <div className="cropstage">
      <div className="cropframe" ref={frameRef} tabIndex={0} role="application"
        aria-label="Crop frame — drag to move, pinch or scroll to zoom"
        data-crop-state={JSON.stringify({ cx: +crop.cx.toFixed(3), cy: +crop.cy.toFixed(3), zoom: +crop.zoom.toFixed(3), rot: +crop.rot.toFixed(2) })}
        style={{ aspectRatio: `${w} / ${h}`, width: `min(100%, ${Math.round(440 * w / h)}px)` }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={endPointer} onPointerCancel={endPointer}
        onKeyDown={e => {
          const step = e.shiftKey ? 0.05 : 0.01;
          if (e.key === 'ArrowLeft') { apply({ ...crop, cx: crop.cx - step }); e.preventDefault(); }
          else if (e.key === 'ArrowRight') { apply({ ...crop, cx: crop.cx + step }); e.preventDefault(); }
          else if (e.key === 'ArrowUp') { apply({ ...crop, cy: crop.cy - step }); e.preventDefault(); }
          else if (e.key === 'ArrowDown') { apply({ ...crop, cy: crop.cy + step }); e.preventDefault(); }
          else if (e.key === '+' || e.key === '=') { apply({ ...crop, zoom: crop.zoom * 1.1 }); e.preventDefault(); }
          else if (e.key === '-') { apply({ ...crop, zoom: crop.zoom / 1.1 }); e.preventDefault(); }
        }}>
        <canvas ref={stageRef} />
        {grid && <div className="cropgrid"><i /><i /><i /><i /></div>}
        <span className="cropbadge">{badge ?? `${w} × ${h}`}</span>
        {hint && <span className="crophint">Drag to move · Pinch to zoom</span>}
      </div>
      <div className="cropbtns">
        <button type="button" className="minibtn" onClick={centreFace}>{contain ? '◎ Centre' : '◎ Centre face'}</button>
        <button type="button" className={'minibtn plain' + (grid ? ' on' : '')} aria-pressed={grid} onClick={() => setGrid(!grid)}>Grid</button>
        {previewUrl && (
          <button type="button" className={'minibtn plain' + (before ? ' on' : '')} aria-pressed={before} onClick={() => setBefore(!before)}>
            {before ? 'Showing before' : 'Before / after'}
          </button>
        )}
        <button type="button" className="minibtn plain" onClick={() => { cancelAnimationFrame(raf.current); resetCrop(); }}>Reset</button>
      </div>
      {faceNote && <p className="note" role="status">{faceNote}</p>}
      <div className="controls">
        <label className="field">Zoom — {Math.round(crop.zoom * 100)}% (100% = whole frame fits)
          <input type="range" min={100} max={400} value={Math.round(crop.zoom * 100)} aria-label="Zoom"
            onChange={e => {
              const rect = frameRef.current?.getBoundingClientRect();
              if (rect) zoomAt(+e.target.value / 100, rect.left + rect.width / 2, rect.top + rect.height / 2);
              else apply({ ...crop, zoom: +e.target.value / 100 });
            }} /></label>
        <label className="field">Move left ↔ right
          <input type="range" min={-100} max={100} value={sliderVal(crop.cx, lox, hix)} aria-label="Move left right"
            onChange={e => apply({ ...crop, cx: sliderPos(+e.target.value, lox, hix) })} /></label>
        <label className="field">Move up ↔ down
          <input type="range" min={-100} max={100} value={sliderVal(crop.cy, loy, hiy)} aria-label="Move up down"
            onChange={e => apply({ ...crop, cy: sliderPos(+e.target.value, loy, hiy) })} /></label>
        <label className="field">Straighten — {crop.rot.toFixed(1)}°
          <input type="range" min={-5} max={5} step={0.1} value={crop.rot} aria-label="Straighten"
            onChange={e => apply({ ...crop, rot: +e.target.value })} /></label>
      </div>
      <div className="cropout">
        <canvas ref={outRef} style={{ width: `min(180px, 100%)`, aspectRatio: `${w} / ${h}` }} />
        <div className="cropmeta">
          <div><b>{w} × {h} px</b> · JPG{kbLimit ? ` · under ${kbLimit} KB` : ''}</div>
          <div>Estimated size <span className="kb">{estKB !== null ? `≈ ${estKB.toFixed(0)} KB` : '…'}</span></div>
          <div>Source crop ≈ {Math.round(g.srcAcross)} px across · shown at actual output size</div>
        </div>
      </div>
      {blur
        ? <div className="cropwarn" role="alert">⚠ Zoomed in too far — the original photo is running out of pixels, so the {w}×{h} result will look soft/blurry. Zoom out a little for a sharp result.</div>
        : !contain && <div className="cropok">✓ Sharp — plenty of source pixels for a clean {w}×{h}.</div>}
      {before && previewUrl && (
        <div className="cropbefore">
          <img src={previewUrl} alt="Original photo before cropping" />
          <p>Before — original photo ({photo.width} × {photo.height})</p>
        </div>
      )}
    </div>
  );
}

export function ResultPreview({ result, label }: { result: Result; label?: string }) {
  // Never display a small result stretched beyond its real pixels — that
  // upscale is what made 300×300 outputs look blurry in the preview even
  // when the file itself was sharp. Cap at natural size and say so.
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const boxRef = useAutoScroll<HTMLDivElement>(result.url);
  // Free the preview object URL when this result is replaced/unmounted.
  // (Download uses the Blob directly, so revoking the preview URL is safe.)
  useEffect(() => () => URL.revokeObjectURL(result.url), [result.url]);
  return (
    <div className="preview" ref={boxRef}>
      {result.note && <div className="done" role="status">{result.note}</div>}
      {result.compare?.beforeUrl
        ? <BeforeAfter compare={result.compare} outSize={result.blob.size} afterUrl={result.url} afterLabel={label} />
        : <img src={result.url} alt={label ?? 'Result preview'}
            onLoad={e => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={natural ? { width: `min(100%, ${natural.w}px)`, height: 'auto' } : undefined} />}
      {result.compare && !result.compare.beforeUrl && (
        <BeforeAfter compare={result.compare} outSize={result.blob.size} />
      )}
      {natural && natural.w <= 600 && !result.compare?.beforeUrl && (
        <div className="meta">Shown at actual size ({natural.w}×{natural.h} px) — the downloaded file is exactly this sharp.</div>
      )}
      <div className="meta">{result.meta} · <span className="ok">{fmtKB(result.blob.size)}</span></div>
      <button className="btn" onClick={() => downloadBlob(result.blob, result.filename)}>Download {result.filename}</button>
    </div>
  );
}

export function PhotoMeta({ photo }: { photo: LoadedImage }) {
  return <p className="note">{photo.name} · {photo.width}×{photo.height} px · {fmtKB(photo.size)}</p>;
}

export function ErrorBox({ error }: { error: string }) {
  return error ? <div className="err" role="alert">{error}</div> : null;
}

export function Faq({ items }: { items: [string, string][] }) {
  return (
    <section className="section">
      <h2>Questions, <span>answered straight</span></h2>
      <div className="faq">
        {items.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </div>
    </section>
  );
}

export function Related({ links }: { links: [string, string][] }) {
  return (
    <section className="section">
      <h2>Related <span>tools</span></h2>
      <div className="related">{links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}</div>
    </section>
  );
}

/** Tool page shell: headline left, tool panel right, FAQ + related below. */
export function ToolPage({ badge, title, lede, children, faq, related }: {
  badge: string; title: React.ReactNode; lede: string; children: React.ReactNode;
  faq: [string, string][]; related: [string, string][];
}) {
  return (<>
    <section className="toolpage">
      <div className="toolgrid">
        <div>
          <span className="badge">{badge}</span>
          <h1>{title}</h1>
          <p className="lede">{lede}</p>
          <Ticks />
        </div>
        <div>{children}</div>
      </div>
    </section>
    <Faq items={faq} />
    <Related links={related} />
  </>);
}
