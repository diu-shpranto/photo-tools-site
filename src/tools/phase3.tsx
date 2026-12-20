import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dropzone, usePhoto, ResultPreview, makeResult, PhotoMeta, ErrorBox,
  CustomSizeFields, sizeError, FocalControls, type Result,
} from '../components';
import {
  makeCanvas, canvasToBlob, drawCover, drawStretch, baseName, fmtKB, downloadBlob,
  loadImageFile, setJpegDpi, makeIco, upscaleCanvas, type LoadedImage,
} from '../core/image';
import { makeZip } from '../core/zip';

/* ---------------- DPI & print size converter ---------------- */

const DPI_PRESETS = [72, 150, 300, 600];
const fmt2 = (n: number) => (Math.round(n * 100) / 100).toString();

/**
 * px ↔ inch/cm at any DPI, plus writing the DPI into a JPG's JFIF
 * header so print software opens it at the intended physical size.
 * Honest note on the page: DPI metadata does not add pixels.
 */
export function DpiConverter() {
  const { photo, error, busy, load } = usePhoto();
  const [pxW, setPxW] = useState(2480);
  const [pxH, setPxH] = useState(3508);
  const [dpi, setDpi] = useState(300);
  const [unit, setUnit] = useState<'in' | 'cm'>('in');
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (photo) { setPxW(photo.width); setPxH(photo.height); setResult(null); }
  }, [photo]);

  const per = unit === 'in' ? dpi : dpi / 2.54; // px per unit
  const printW = pxW / per, printH = pxH / per;
  const setPrint = (which: 'w' | 'h', v: number) => {
    if (!(v > 0)) return;
    if (which === 'w') setPxW(Math.max(1, Math.round(v * per)));
    else setPxH(Math.max(1, Math.round(v * per)));
  };

  const download = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const [c, ctx] = makeCanvas(photo.width, photo.height);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(photo.bitmap, 0, 0);
      const jpg = await canvasToBlob(c, 'image/jpeg', 0.96);
      const withDpi = await setJpegDpi(jpg, dpi);
      setResult(makeResult(withDpi, `${baseName(photo.name)}-${dpi}dpi.jpg`,
        `${photo.width}×${photo.height} px · ${dpi} DPI · prints ${fmt2(photo.width / dpi)}×${fmt2(photo.height / dpi)} inch`,
        `Done ✓ JPG saved with ${dpi} DPI written into the file header.`));
    } finally { setWorking(false); }
  };

  return (
    <div className="panel">
      <h2>DPI &amp; print size</h2>
      <p className="sub">How big will this photo print? Convert pixels to inches or centimetres at any DPI —
        or drop a photo and download it as a JPG with the DPI written into the file.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Put a photo here" hint="JPG, PNG, WebP or HEIC — pixels stay exactly as they are."
          onFiles={load} />
      </div>
      <div className="controls">
        <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="DPI">
          {DPI_PRESETS.map(d => (
            <button key={d} className={'chip' + (dpi === d ? ' on' : '')} onClick={() => setDpi(d)}>{d} DPI</button>
          ))}
        </div>
        <div className="row">
          <label className="field">Width (px)
            <input type="number" min={1} value={pxW} aria-label="Width in pixels"
              onChange={e => setPxW(Math.max(1, +e.target.value || 1))} /></label>
          <label className="field">Height (px)
            <input type="number" min={1} value={pxH} aria-label="Height in pixels"
              onChange={e => setPxH(Math.max(1, +e.target.value || 1))} /></label>
          <label className="field">DPI
            <input type="number" min={1} max={2400} value={dpi} aria-label="DPI value"
              onChange={e => setDpi(Math.max(1, +e.target.value || 1))} /></label>
        </div>
        <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="Unit">
          <button className={'chip' + (unit === 'in' ? ' on' : '')} onClick={() => setUnit('in')}>Inches</button>
          <button className={'chip' + (unit === 'cm' ? ' on' : '')} onClick={() => setUnit('cm')}>Centimetres</button>
        </div>
        <div className="row">
          <label className="field">Print width ({unit})
            <input type="number" min={0.1} step={0.1} value={fmt2(printW)} aria-label="Print width"
              onChange={e => setPrint('w', +e.target.value)} /></label>
          <label className="field">Print height ({unit})
            <input type="number" min={0.1} step={0.1} value={fmt2(printH)} aria-label="Print height"
              onChange={e => setPrint('h', +e.target.value)} /></label>
        </div>
        <p className="note" role="status">
          {pxW}×{pxH} px at {dpi} DPI prints <strong>{fmt2(printW)}×{fmt2(printH)} {unit === 'in' ? 'inches' : 'cm'}</strong>.
          {' '}A4 at 300 DPI is 2480×3508 px; a 4×6 inch print at 300 DPI is 1200×1800 px.
        </p>
        <table className="spectable">
          <thead><tr><th>DPI</th><th>Print size (inch)</th><th>Print size (cm)</th></tr></thead>
          <tbody>
            {DPI_PRESETS.map(d => (
              <tr key={d} className={d === dpi ? 'on' : ''}>
                <td>{d}</td>
                <td>{fmt2(pxW / d)} × {fmt2(pxH / d)}</td>
                <td>{fmt2(pxW / d * 2.54)} × {fmt2(pxH / d * 2.54)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">Honest limit: writing a DPI number into a file does not add pixels or sharpness.
          It only tells print software what physical size you intend. A small photo at 300 DPI still prints small.</p>
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        <div className="controls">
          <button className="btn" disabled={working} onClick={download}>
            {working ? 'Working…' : `Download JPG at ${dpi} DPI`}
          </button>
        </div>
      </>)}
      {result && <ResultPreview result={result} label="Photo with DPI set" />}
    </div>
  );
}

/* ---------------- Image metadata viewer & remover ---------------- */

interface MetaRow { label: string; value: string; warn?: boolean }
interface MetaSection { title: string; rows: MetaRow[] }

function fmtDate(v: unknown): string {
  if (v instanceof Date) return v.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  return String(v);
}

/**
 * Read EXIF (camera, date, GPS presence) with exifr, lazy-loaded, and
 * offer a cleaned copy re-encoded from pixels only — no EXIF, no
 * location, nothing uploaded either way. Only values actually present
 * in the file are shown, grouped in sections.
 */
export function ImageMetadata() {
  const [file, setFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState<LoadedImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [sections, setSections] = useState<MetaSection[]>([]);
  const [hasGps, setHasGps] = useState(false);
  const [gps, setGps] = useState<{ lat: number; lon: number } | null>(null);
  const [hasMeta, setHasMeta] = useState(false);
  const [outFmt, setOutFmt] = useState<'image/jpeg' | 'image/png'>('image/jpeg');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const load = useCallback(async (files: File[]) => {
    const f = files[0]; if (!f) return;
    setFile(f); setResult(null); setError(''); setSections([]);
    setHasGps(false); setHasMeta(false); setGps(null);
    setBusy('Reading photo info…');
    try {
      const img = await loadImageFile(f, f.name, setBusy);
      setPhoto(img);
      setOutFmt(img.type === 'image/png' ? 'image/png' : 'image/jpeg');
      // Small preview from the decoded pixels (works for HEIC too).
      const scale = Math.min(1, 480 / Math.max(img.width, img.height));
      const [pc, pctx] = makeCanvas(
        Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
      pctx.drawImage(img.bitmap, 0, 0, pc.width, pc.height);
      setPreviewUrl(URL.createObjectURL(await canvasToBlob(pc, 'image/jpeg', 0.85)));

      const exifr = (await import('exifr')).default;
      let tags: Record<string, unknown> | undefined;
      try { tags = await exifr.parse(f, { gps: true }) as Record<string, unknown> | undefined; }
      catch { tags = undefined; }
      const t = tags ?? {};
      const out: MetaSection[] = [];
      const push = (title: string, rows: MetaRow[]) => { if (rows.length) out.push({ title, rows }); };

      push('Image', [
        { label: 'File', value: f.name },
        { label: 'Format', value: (f.type || 'unknown').replace('image/', '').toUpperCase() },
        { label: 'Dimensions', value: `${img.width} × ${img.height} px` },
        { label: 'File size', value: fmtKB(f.size) },
        ...(t.Orientation ? [{ label: 'Orientation', value: String(t.Orientation) }] : []),
        ...(t.ColorSpace ? [{ label: 'Colour space', value: String(t.ColorSpace) }] : []),
      ]);

      const cameraRows: MetaRow[] = [];
      if (t.Make) cameraRows.push({ label: 'Make', value: String(t.Make) });
      if (t.Model) cameraRows.push({ label: 'Camera', value: [t.Make, t.Model].filter(Boolean).join(' ') });
      if (t.LensModel) cameraRows.push({ label: 'Lens', value: String(t.LensModel) });
      push('Camera', cameraRows);

      const dateRows: MetaRow[] = [];
      if (t.DateTimeOriginal) dateRows.push({ label: 'Taken', value: fmtDate(t.DateTimeOriginal) });
      if (t.CreateDate && t.CreateDate !== t.DateTimeOriginal) dateRows.push({ label: 'Created', value: fmtDate(t.CreateDate) });
      if (t.ModifyDate) dateRows.push({ label: 'Modified', value: fmtDate(t.ModifyDate) });
      push('Date', dateRows);

      const exposureRows: MetaRow[] = [];
      if (t.FNumber) exposureRows.push({ label: 'Aperture', value: `f/${t.FNumber}` });
      if (t.ExposureTime) {
        const s = Number(t.ExposureTime);
        exposureRows.push({ label: 'Shutter speed', value: s >= 1 ? `${s}s` : `1/${Math.round(1 / s)}s` });
      }
      if (t.ISO) exposureRows.push({ label: 'ISO', value: String(t.ISO) });
      if (t.FocalLength) exposureRows.push({ label: 'Focal length', value: `${t.FocalLength}mm` });
      if (t.Flash !== undefined && t.Flash !== null && t.Flash !== '') {
        exposureRows.push({ label: 'Flash', value: String(t.Flash) });
      }
      push('Exposure', exposureRows);

      const lat = typeof t.latitude === 'number' ? t.latitude : null;
      const lon = typeof t.longitude === 'number' ? t.longitude : null;
      if (lat !== null && lon !== null) {
        setHasGps(true); setGps({ lat, lon });
        push('GPS', [{
          label: 'Location (GPS)', warn: true,
          value: `Present — ${lat.toFixed(4)}, ${lon.toFixed(4)}. Anyone you send the original file to can see where this was taken.`,
        }]);
      } else {
        push('GPS', [{ label: 'Location (GPS)', value: 'Not present in this file.' }]);
      }

      const softwareRows: MetaRow[] = [];
      if (t.Software) softwareRows.push({ label: 'Software', value: String(t.Software) });
      if (t.Artist) softwareRows.push({ label: 'Artist', value: String(t.Artist) });
      if (t.Copyright) softwareRows.push({ label: 'Copyright', value: String(t.Copyright) });
      if (t.ImageDescription) softwareRows.push({ label: 'Description', value: String(t.ImageDescription) });
      push('Software', softwareRows);

      const found = cameraRows.length > 0 || dateRows.length > 0
        || exposureRows.length > 0 || softwareRows.length > 0 || (lat !== null && lon !== null);
      setHasMeta(found);
      if (!found) {
        out.push({
          title: 'Metadata',
          rows: [{
            label: 'EXIF',
            value: 'No camera metadata found in this file — it carries little or no hidden info. '
              + 'This is normal for screenshots, downloaded images and already-cleaned photos. '
              + 'You can still download a clean copy below.',
          }],
        });
      }
      setSections(out);
    } catch (err) {
      setPhoto(null); setPreviewUrl('');
      setError(err instanceof Error ? err.message
        : 'This photo could not be opened. Please try a JPG, PNG, WebP or HEIC photo.');
    } finally { setBusy(''); }
  }, []);

  const clean = async () => {
    if (!photo || !file) return;
    setBusy('Removing metadata…');
    try {
      const isPng = outFmt === 'image/png';
      const [c, ctx] = makeCanvas(photo.width, photo.height);
      if (!isPng) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(photo.bitmap, 0, 0);
      const blob = await canvasToBlob(c, outFmt, isPng ? undefined : 0.96);
      setResult(makeResult(blob, `${baseName(file.name)}-cleaned.${isPng ? 'png' : 'jpg'}`,
        `${photo.width}×${photo.height} px · no EXIF · no location`,
        `Done ✓ Metadata removed. Clean image is ready — ${fmtKB(file.size)} → ${fmtKB(blob.size)}.`));
    } finally { setBusy(''); }
  };

  return (
    <div className="panel">
      <h2>Image metadata</h2>
      <p className="sub">See what your photo quietly carries — camera, date, and whether it reveals where you were.
        Read on your phone; the file stays on your phone.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — metadata is read locally." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && file && sections.length > 0 && (<>
        <div className="metapreview">
          {previewUrl && <img src={previewUrl} alt="Your photo" />}
          <div>
            <div className="name">{file.name}</div>
            <div className="meta">{photo.width}×{photo.height} px · {fmtKB(file.size)}
              {hasGps ? ' · location inside' : hasMeta ? ' · metadata inside' : ' · no metadata found'}</div>
          </div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn" style={{ marginTop: 0 }} onClick={clean} disabled={!!busy}>
            Remove metadata{hasGps ? ' (removes location too)' : ''}
          </button>
          {gps && (
            <a className="btn ghost" style={{ marginTop: 0 }} target="_blank" rel="noreferrer"
              href={`https://www.google.com/maps?q=${gps.lat},${gps.lon}`}>See GPS place on map</a>
          )}
        </div>
        {sections.map(s => (
          <table className="spectable" key={s.title}>
            <thead><tr><th colSpan={2}>{s.title}</th></tr></thead>
            <tbody>
              {s.rows.map(r => (
                <tr key={r.label} className={r.warn ? 'warnrow' : ''}>
                  <th>{r.label}</th><td>{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
        <div className="controls">
          <div className="row">
            <span className="note" style={{ marginTop: 0 }}>Clean image as:</span>
            <div className="chips" style={{ marginTop: 0 }}>
              {(['image/jpeg', 'image/png'] as const).map(f => (
                <button key={f} className={'chip' + (outFmt === f ? ' on' : '')}
                  onClick={() => { setOutFmt(f); setResult(null); }}>
                  {f === 'image/jpeg' ? 'JPG' : 'PNG'}
                </button>
              ))}
            </div>
          </div>
          <button className="btn" onClick={clean} disabled={!!busy}>
            Remove metadata{hasGps ? ' (removes location too)' : ''}
          </button>
          <p className="note">The clean image is re-encoded from the pixels alone, at the same dimensions —
            camera info, date and location do not come with it. JPG is saved at high quality (96), so the
            picture looks the same, but the file size can change a little. PNG keeps every pixel exactly
            and is usually much larger.</p>
        </div>
      </>)}
      {result && <ResultPreview result={result} label="Clean image" />}
    </div>
  );
}

/* ---------------- Padding & border ---------------- */

const CANVAS_PRESETS = [
  { id: 'auto', label: 'Photo + padding', w: 0, h: 0 },
  { id: 'square', label: 'Square', w: 1, h: 1 },
  { id: 'ig', label: 'Instagram 1080×1080', w: 1080, h: 1080 },
  { id: '4x6', label: '4×6 inch print', w: 1200, h: 1800 },
  { id: 'story', label: 'Story 1080×1920', w: 1080, h: 1920 },
] as const;

/** Padding + border frame around a photo, optional fixed canvas size. */
export function AddBorder() {
  const { photo, error, busy, load } = usePhoto();
  const [pad, setPad] = useState(60);
  const [border, setBorder] = useState(6);
  const [borderColor, setBorderColor] = useState('#22201c');
  const [bg, setBg] = useState('#ffffff');
  const [presetId, setPresetId] = useState<(typeof CANVAS_PRESETS)[number]['id'] | 'custom'>('auto');
  const [custom, setCustom] = useState({ w: 1080, h: 1080 });
  const customErr = presetId === 'custom' ? sizeError(custom.w, custom.h) : '';
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const previewRef = useRef<HTMLCanvasElement>(null);

  const dims = useCallback((): [number, number] => {
    if (!photo) return [0, 0];
    if (presetId === 'custom')
      return [Math.min(8000, Math.max(10, custom.w || 10)),
        Math.min(8000, Math.max(10, custom.h || 10))];
    const p = CANVAS_PRESETS.find(x => x.id === presetId)!;
    if (p.id === 'auto') return [photo.width + 2 * (pad + border), photo.height + 2 * (pad + border)];
    if (p.id === 'square') {
      const s = Math.max(photo.width, photo.height) + 2 * (pad + border);
      return [s, s];
    }
    return [p.w, p.h];
  }, [photo, pad, border, presetId, custom]);

  const render = useCallback((scale: number): HTMLCanvasElement | null => {
    if (!photo) return null;
    const [W, H] = dims();
    const [c, ctx] = makeCanvas(Math.max(1, Math.round(W * scale)), Math.max(1, Math.round(H * scale)));
    ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
    const inset = (pad + border) * scale;
    const innerW = Math.max(1, c.width - 2 * inset), innerH = Math.max(1, c.height - 2 * inset);
    const s = Math.min(innerW / photo.width, innerH / photo.height);
    const dw = photo.width * s, dh = photo.height * s;
    const dx = (c.width - dw) / 2, dy = (c.height - dh) / 2;
    ctx.save();
    ctx.translate(dx, dy);
    drawStretch(ctx, photo.bitmap, Math.round(dw), Math.round(dh));
    ctx.restore();
    if (border > 0) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = Math.max(1, border * scale);
      const bi = (pad + border / 2) * scale;
      ctx.strokeRect(bi, bi, c.width - 2 * bi, c.height - 2 * bi);
    }
    return c;
  }, [photo, pad, border, borderColor, bg, dims]);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !photo) return;
    const [W] = dims();
    const rendered = render(Math.min(1, 640 / Math.max(1, W)));
    if (!rendered) return;
    canvas.width = rendered.width; canvas.height = rendered.height;
    canvas.getContext('2d')!.drawImage(rendered, 0, 0);
  }, [photo, render, dims]);

  const run = async () => {
    if (!photo || customErr) return;
    setWorking(true);
    try {
      const c = render(1)!;
      const blob = await canvasToBlob(c, 'image/jpeg', 0.96);
      setResult(makeResult(blob, `${baseName(photo.name)}-border.jpg`,
        `${c.width}×${c.height} px · padding ${pad}px · border ${border}px`, undefined,
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: c.width, outH: c.height }));
    } finally { setWorking(false); }
  };

  const [outW, outH] = dims();
  return (
    <div className="panel">
      <h2>Add border &amp; padding</h2>
      <p className="sub">A clean frame around your photo — white padding for Instagram, a thin border for print,
        or an exact canvas size the photo sits inside.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — framed on your phone." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        <div className="preview"><canvas ref={previewRef} style={{ maxWidth: '100%', height: 'auto' }} />
          <div className="meta">Preview — output {outW}×{outH} px ({photo.width}×{photo.height} photo + {pad + border}px padding/border each side)</div>
        </div>
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            {CANVAS_PRESETS.map(p => (
              <button key={p.id} className={'chip' + (presetId === p.id ? ' on' : '')}
                onClick={() => setPresetId(p.id)}>{p.label}</button>
            ))}
            <button className={'chip' + (presetId === 'custom' ? ' on' : '')}
              onClick={() => setPresetId('custom')}>Custom size</button>
          </div>
          {presetId === 'custom' && (<>
            <CustomSizeFields w={custom.w} h={custom.h}
              onW={v => setCustom(c => ({ ...c, w: v }))}
              onH={v => setCustom(c => ({ ...c, h: v }))} />
            <ErrorBox error={customErr} />
          </>)}
          <div className="row">
            <label className="field">Padding — {pad}px
              <input type="range" min={0} max={300} value={Math.min(300, pad)} aria-label="Padding"
                onChange={e => setPad(+e.target.value)} /></label>
            <label className="field">Padding (px)
              <input type="number" min={0} max={1000} value={pad} aria-label="Custom padding in pixels"
                onChange={e => setPad(Math.max(0, Math.min(1000, +e.target.value || 0)))} /></label>
            <label className="field">Border thickness — {border}px
              <input type="range" min={0} max={60} value={Math.min(60, border)} aria-label="Border thickness"
                onChange={e => setBorder(+e.target.value)} /></label>
            <label className="field">Border (px)
              <input type="number" min={0} max={200} value={border} aria-label="Custom border thickness in pixels"
                onChange={e => setBorder(Math.max(0, Math.min(200, +e.target.value || 0)))} /></label>
          </div>
          <div className="row">
            <label className="field">Background<input type="color" value={bg} onChange={e => setBg(e.target.value)} /></label>
            <label className="field">Border colour<input type="color" value={borderColor} onChange={e => setBorderColor(e.target.value)} /></label>
          </div>
          <button className="btn" disabled={working || !!customErr} onClick={run}>
            {working ? 'Working…' : `Make ${outW}×${outH} framed photo`}
          </button>
        </div>
      </>)}
      {result && <ResultPreview result={result} label="Framed photo" />}
    </div>
  );
}

/* ---------------- Favicon generator ---------------- */

const FAVICON_PNG_SIZES = [16, 32, 48, 180, 192, 512];
const FAVICON_SNIPPET = `<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`;

/** Image → favicon.ico (16/32/48 PNG entries) + PNG sizes + HTML snippet. */
export function FaviconGenerator() {
  const { photo, error, busy, load } = usePhoto();
  const [padPct, setPadPct] = useState(0);
  const [fx, setFx] = useState(0.5); const [fy, setFy] = useState(0.5); const [zoom, setZoom] = useState(1);
  const [bg, setBg] = useState('');
  const [customSizes, setCustomSizes] = useState<number[]>([]);
  const [customSize, setCustomSize] = useState(96);
  const [sizeErr, setSizeErr] = useState('');
  const [previews, setPreviews] = useState<{ size: number; url: string; blob: Blob }[]>([]);
  const [ico, setIco] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);
  const [working, setWorking] = useState(false);

  const renderSize = useCallback(async (size: number): Promise<Blob> => {
    const [c, ctx] = makeCanvas(size, size);
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size); }
    const inset = Math.round(size * padPct / 100);
    ctx.save();
    ctx.translate(inset, inset);
    drawCover(ctx, photo!.bitmap, size - 2 * inset, size - 2 * inset, fx, fy, zoom);
    ctx.restore();
    return canvasToBlob(c, 'image/png');
  }, [photo, padPct, bg, fx, fy, zoom]);

  useEffect(() => {
    if (!photo) { setPreviews([]); setIco(null); return; }
    let cancelled = false;
    (async () => {
      const out: { size: number; url: string; blob: Blob }[] = [];
      for (const size of [...FAVICON_PNG_SIZES, ...customSizes]) {
        const blob = await renderSize(size);
        out.push({ size, blob, url: URL.createObjectURL(blob) });
      }
      if (!cancelled) {
        setPreviews(prev => { prev.forEach(p => URL.revokeObjectURL(p.url)); return out; });
      } else {
        out.forEach(p => URL.revokeObjectURL(p.url));
      }
    })();
    return () => { cancelled = true; };
  }, [photo, renderSize, customSizes]);

  const addCustomSize = () => {
    if (!Number.isFinite(customSize) || customSize < 8 || customSize > 1024) {
      setSizeErr('Custom size must be from 8 to 1024 px.'); return;
    }
    if (FAVICON_PNG_SIZES.includes(customSize) || customSizes.includes(customSize)) {
      setSizeErr(`${customSize}×${customSize} is already in the list below.`); return;
    }
    setSizeErr('');
    setCustomSizes(prev => [...prev, customSize].sort((a, b) => a - b));
  };

  const makeIcoFile = async () => {
    if (!previews.length) return;
    setWorking(true);
    try {
      const blob = await makeIco(previews.filter(p => [16, 32, 48].includes(p.size)));
      setIco(makeResult(blob, 'favicon.ico', 'ICO with 16×16, 32×32 and 48×48 PNG entries',
        'Done ✓ favicon.ico ready — put it in your site root and add the HTML below.'));
    } finally { setWorking(false); }
  };

  const downloadZip = async () => {
    if (!previews.length) return;
    const icoBlob = await makeIco(previews.filter(p => [16, 32, 48].includes(p.size)));
    const zip = await makeZip([
      { name: 'favicon.ico', blob: icoBlob },
      ...previews.map(p => ({
        name: p.size === 180 ? 'apple-touch-icon.png' : `favicon-${p.size}x${p.size}.png`,
        blob: p.blob,
      })),
    ]);
    downloadBlob(zip, 'favicons.zip');
  };

  const copySnippet = async () => {
    try { await navigator.clipboard.writeText(FAVICON_SNIPPET); setCopied(true); }
    catch { setCopied(false); }
  };

  return (
    <div className="panel">
      <h2>Favicon generator</h2>
      <p className="sub">Your logo or photo turned into a proper favicon.ico plus every PNG size browsers and
        phones ask for — made on your phone, photo stays on your phone.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop your logo or photo here" hint="Square works best. JPG, PNG, WebP or HEIC." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        <div className="controls">
          <p className="note" style={{ marginTop: 0 }}>Square crop: drag the sliders to choose which part of a
            non-square logo stays in the icon — zoom in so the mark fills the square.</p>
          <FocalControls fx={fx} fy={fy} zoom={zoom} setFx={setFx} setFy={setFy} setZoom={setZoom} />
          <div className="row">
            <label className="field">Padding — {padPct}%
              <input type="range" min={0} max={30} value={padPct} aria-label="Favicon padding"
                onChange={e => setPadPct(+e.target.value)} /></label>
            <label className="field">Padding %
              <input type="number" min={0} max={45} value={padPct} aria-label="Custom favicon padding percent"
                onChange={e => setPadPct(Math.max(0, Math.min(45, +e.target.value || 0)))} /></label>
            <label className="field">Custom size (px)
              <input type="number" min={8} max={1024} value={customSize || ''} aria-label="Custom favicon size in pixels"
                onChange={e => setCustomSize(+e.target.value)} /></label>
            <button className="minibtn" onClick={addCustomSize}>Add size</button>
          </div>
          <ErrorBox error={sizeErr} />
          {customSizes.length > 0 && (
            <p className="note">Custom sizes added: {customSizes.map(s => `${s}×${s}`).join(', ')} — included in the ZIP.</p>
          )}
          <div className="row">
            <label className="check">
              <input type="checkbox" checked={bg !== ''} onChange={e => setBg(e.target.checked ? '#ffffff' : '')} />
              Solid background
            </label>
            {bg !== '' && (
              <label className="field">Background<input type="color" value={bg} onChange={e => setBg(e.target.value)} /></label>
            )}
          </div>
          <p className="note">Tip: at 16×16 only a bold, simple shape survives. If the tiny preview below is
            unreadable, crop tighter or use fewer details.</p>
        </div>
        {previews.length > 0 && (<>
          <div className="favrow">
            {previews.map(p => (
              <figure key={p.size}>
                <img src={p.url} alt={`Favicon ${p.size}×${p.size}`} width={Math.min(p.size, 64)} height={Math.min(p.size, 64)} />
                <figcaption>{p.size}×{p.size}</figcaption>
                <button className="minibtn plain"
                  onClick={() => downloadBlob(p.blob, p.size === 180 ? 'apple-touch-icon.png' : `favicon-${p.size}x${p.size}.png`)}>
                  PNG
                </button>
              </figure>
            ))}
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn" style={{ marginTop: 0 }} disabled={working} onClick={makeIcoFile}>
              {working ? 'Working…' : 'Make favicon.ico'}
            </button>
            <button className="btn ghost" style={{ marginTop: 0 }} onClick={downloadZip}>Download all (ZIP)</button>
          </div>
          <label className="field" style={{ marginTop: 20 }}>HTML to paste in your &lt;head&gt;
            <textarea readOnly rows={3} value={FAVICON_SNIPPET} aria-label="Favicon HTML snippet" />
          </label>
          <button className="minibtn plain" style={{ marginTop: 10 }} onClick={copySnippet}>
            {copied ? 'Copied ✓' : 'Copy HTML'}
          </button>
        </>)}
      </>)}
      {ico && <ResultPreview result={ico} label="favicon.ico" />}
    </div>
  );
}

/* ---------------- Blur & pixelate ---------------- */

interface Region { x: number; y: number; w: number; h: number } // fractions 0..1

/** Render blur/pixelate over a region (or whole image) at a given scale. */
function renderObscured(photo: LoadedImage, mode: 'blur' | 'pixelate', strength: number,
  region: Region | null, scale: number): HTMLCanvasElement {
  const W = Math.max(1, Math.round(photo.width * scale));
  const H = Math.max(1, Math.round(photo.height * scale));
  const [c, ctx] = makeCanvas(W, H);
  ctx.drawImage(photo.bitmap, 0, 0, W, H);
  const r = region ?? { x: 0, y: 0, w: 1, h: 1 };
  const rx = Math.round(r.x * W), ry = Math.round(r.y * H);
  const rw = Math.max(1, Math.round(r.w * W)), rh = Math.max(1, Math.round(r.h * H));
  if (mode === 'pixelate') {
    const block = Math.max(2, Math.round(strength * scale));
    const tw = Math.max(1, Math.floor(rw / block)), th = Math.max(1, Math.floor(rh / block));
    const [tiny, tctx] = makeCanvas(tw, th);
    tctx.drawImage(photo.bitmap, r.x * photo.width, r.y * photo.height,
      r.w * photo.width, r.h * photo.height, 0, 0, tw, th);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tiny, rx, ry, rw, rh);
    ctx.restore();
  } else {
    const radius = Math.max(1, strength * scale);
    const margin = Math.ceil(radius * 2);
    const [tmp, tctx] = makeCanvas(rw + margin * 2, rh + margin * 2);
    tctx.filter = `blur(${radius}px)`;
    tctx.drawImage(photo.bitmap,
      r.x * photo.width - margin / scale, r.y * photo.height - margin / scale,
      r.w * photo.width + (margin * 2) / scale, r.h * photo.height + (margin * 2) / scale,
      0, 0, tmp.width, tmp.height);
    ctx.save();
    ctx.beginPath(); ctx.rect(rx, ry, rw, rh); ctx.clip();
    ctx.drawImage(tmp, rx - margin, ry - margin);
    ctx.restore();
  }
  return c;
}

/**
 * Blur or pixelate a dragged rectangle (face, plate, document number)
 * or the whole image. Honest copy: strong pixelate/blur hides detail,
 * light blur can sometimes be partially reversed — use strong settings
 * for anything sensitive.
 */
export function BlurImage() {
  const { photo, error, busy, load } = usePhoto();
  const [mode, setMode] = useState<'blur' | 'pixelate'>('pixelate');
  const [strength, setStrength] = useState(24);
  const [areaMode, setAreaMode] = useState(true);
  const [region, setRegion] = useState<Region | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => { setRegion(null); setResult(null); }, [photo]);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !photo) return;
    const t = setTimeout(() => {
      const scale = Math.min(1, 640 / photo.width);
      const rendered = areaMode && !region
        ? (() => { const [c, ctx] = makeCanvas(photo.width * scale, photo.height * scale);
            ctx.drawImage(photo.bitmap, 0, 0, c.width, c.height); return c; })()
        : renderObscured(photo, mode, strength, areaMode ? region : null, scale);
      canvas.width = rendered.width; canvas.height = rendered.height;
      canvas.getContext('2d')!.drawImage(rendered, 0, 0);
    }, 60);
    return () => clearTimeout(t);
  }, [photo, mode, strength, areaMode, region]);

  const posOf = (e: React.PointerEvent) => {
    const rect = wrapRef.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };
  const onDown = (e: React.PointerEvent) => {
    if (!areaMode) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragStart.current = posOf(e);
    setRegion({ ...dragStart.current, w: 0, h: 0 });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!areaMode || !dragStart.current) return;
    const p = posOf(e), s = dragStart.current;
    setRegion({
      x: Math.min(s.x, p.x), y: Math.min(s.y, p.y),
      w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y),
    });
  };
  const onUp = () => { dragStart.current = null; };

  const run = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const c = renderObscured(photo, mode, strength, areaMode ? region : null, 1);
      const blob = await canvasToBlob(c, 'image/jpeg', 0.96);
      setResult(makeResult(blob, `${baseName(photo.name)}-${mode === 'blur' ? 'blurred' : 'pixelated'}.jpg`,
        `${photo.width}×${photo.height} px · ${mode} strength ${strength}${areaMode && region ? ' · selected area only' : ' · whole image'}`,
        undefined,
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: photo.width, outH: photo.height }));
    } finally { setWorking(false); }
  };

  return (
    <div className="panel">
      <h2>Blur &amp; pixelate</h2>
      <p className="sub">Hide a face, number plate, NID number or address before you share the photo.
        Drag a box over the sensitive part, or cover the whole image.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — hidden on your phone, never uploaded." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        <div className="regionwrap" ref={wrapRef}
          style={{ aspectRatio: `${photo.width} / ${photo.height}`, touchAction: areaMode ? 'none' : 'auto' }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <canvas ref={previewRef} />
          {areaMode && region && region.w > 0 && (
            <div className="regionrect" style={{
              left: `${region.x * 100}%`, top: `${region.y * 100}%`,
              width: `${region.w * 100}%`, height: `${region.h * 100}%`,
            }} />
          )}
        </div>
        <p className="note" role="status">
          {areaMode
            ? region && region.w > 0.01
              ? `Area selected: ${Math.round(region.w * photo.width)}×${Math.round(region.h * photo.height)} px. Drag again to redo it.`
              : 'This is your original photo — nothing hidden yet. Drag on the photo to draw a box on the part to hide.'
            : 'Full photo will be covered. Use “Select area” to hide one part.'}
        </p>
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            <button className={'chip' + (mode === 'pixelate' ? ' on' : '')} onClick={() => setMode('pixelate')}>Pixelate</button>
            <button className={'chip' + (mode === 'blur' ? ' on' : '')} onClick={() => setMode('blur')}>Blur</button>
            <button className={'chip' + (!areaMode ? ' on' : '')} onClick={() => setAreaMode(false)}>Whole image</button>
            <button className={'chip' + (areaMode ? ' on' : '')} onClick={() => setAreaMode(true)}>Select area</button>
          </div>
          <div className="row">
            <label className="field">Strength — {strength}px
              <input type="range" min={4} max={80} value={Math.min(80, strength)} aria-label="Strength"
                onChange={e => setStrength(+e.target.value)} /></label>
            <label className="field">Strength (px)
              <input type="number" min={1} max={200} value={strength} aria-label="Custom strength in pixels"
                onChange={e => setStrength(Math.max(1, Math.min(200, +e.target.value || 1)))} /></label>
          </div>
          <p className="note">For anything truly sensitive use strong pixelate. A light blur can sometimes be
            partially sharpened back by software — pixels that are gone cannot.</p>
          <button className="btn" disabled={working || (areaMode && (!region || region.w < 0.01))} onClick={run}>
            {working ? 'Working…' : areaMode && (!region || region.w < 0.01) ? 'Draw a box first' : `Make ${mode === 'blur' ? 'blurred' : 'pixelated'} photo`}
          </button>
        </div>
      </>)}
      {result && <ResultPreview result={result} label="Obscured photo" />}
    </div>
  );
}

/* ---------------- Brightness / contrast / saturation ---------------- */

/** Slider photo adjustments with live preview; full-res download. */
export function BrightnessContrast() {
  const { photo, error, busy, load } = usePhoto();
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const previewRef = useRef<HTMLCanvasElement>(null);

  const filter = `brightness(${1 + brightness / 100}) contrast(${1 + contrast / 100}) saturate(${1 + saturation / 100})`;

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !photo) return;
    const scale = Math.min(1, 640 / photo.width);
    canvas.width = Math.round(photo.width * scale);
    canvas.height = Math.round(photo.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.filter = filter;
    ctx.drawImage(photo.bitmap, 0, 0, canvas.width, canvas.height);
  }, [photo, filter]);

  const reset = () => { setBrightness(0); setContrast(0); setSaturation(0); };

  const run = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const [c, ctx] = makeCanvas(photo.width, photo.height);
      ctx.filter = filter;
      ctx.drawImage(photo.bitmap, 0, 0);
      const blob = await canvasToBlob(c, 'image/jpeg', 0.96);
      setResult(makeResult(blob, `${baseName(photo.name)}-edited.jpg`,
        `${photo.width}×${photo.height} px · brightness ${brightness > 0 ? '+' : ''}${brightness} · contrast ${contrast > 0 ? '+' : ''}${contrast} · saturation ${saturation > 0 ? '+' : ''}${saturation}`,
        undefined,
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: photo.width, outH: photo.height }));
    } finally { setWorking(false); }
  };

  const slider = (label: string, value: number, set: (n: number) => void) => (
    <label className="field">{label} — {value > 0 ? '+' : ''}{value}
      <input type="range" min={-100} max={100} value={value} aria-label={label}
        onChange={e => set(+e.target.value)} /></label>
  );

  return (
    <div className="panel">
      <h2>Brightness &amp; contrast</h2>
      <p className="sub">A dark room photo, a washed-out scan, dull colours — three sliders, live preview,
        full-resolution download. Photo stays on your phone.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — adjusted on your phone." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        <div className="preview">
          <canvas ref={previewRef} style={{ maxWidth: '100%', height: 'auto' }} />
          <div className="meta">Live preview — download is full {photo.width}×{photo.height} px.</div>
        </div>
        <div className="controls">
          {slider('Brightness', brightness, setBrightness)}
          {slider('Contrast', contrast, setContrast)}
          {slider('Saturation', saturation, setSaturation)}
          <div className="row">
            <button className="btn" style={{ marginTop: 0, flex: 1 }} disabled={working} onClick={run}>
              {working ? 'Working…' : 'Make photo'}
            </button>
            <button className="minibtn plain" onClick={reset}>Reset</button>
          </div>
          <p className="note">Tip for documents: brightness +20 and contrast +30 usually makes grey paper
            white and text black. For faces, small steps — +10 brightness is plenty.</p>
        </div>
      </>)}
      {result && <ResultPreview result={result} label="Edited photo" />}
    </div>
  );
}

/* ---------------- Image upscaler (honest, no AI) ---------------- */

interface LivePreview {
  before: string; after: string;
  outW: number; outH: number; format: 'jpg' | 'png';
}

export function ImageUpscaler() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [scale, setScale] = useState<2 | 3 | 4 | 'custom'>(2);
  const [customW, setCustomW] = useState(1200);
  const [format, setFormat] = useState<'jpg' | 'png'>('jpg');
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const [live, setLive] = useState<LivePreview | null>(null);
  const [split, setSplit] = useState(50);
  const liveGen = useRef(0);

  const outW = photo ? (scale === 'custom' ? customW : photo.width * scale) : 0;
  const outH = photo && outW > 0 ? Math.round(photo.height * outW / photo.width) : 0;
  const err = !photo ? ''
    : scale === 'custom' && !(customW > photo.width)
      ? `Custom width must be bigger than your photo (${photo.width} px).`
      : outW > 8000 || outH > 8000 || outW * outH > 64_000_000
        ? 'That is too big for a phone browser. Pick a smaller size (max 8000 px each side).'
        : '';

  // Live before/after preview: a tightly zoomed centre crop, original
  // vs the upscaled+enhanced crop at the same display size. The crop is
  // only ~120–170 original px wide, so on a phone (~330 CSS px wide
  // preview) it shows at roughly 200–270% — at the old 480px crop the
  // preview was actually a downscale and no difference could be seen.
  // Rendered at 680px wide and debounced; the download below is still
  // the full-size output. Re-renders when scale/format changes.
  useEffect(() => {
    if (!photo) { setLive(null); return; }
    if (err || outW <= 0) return; // keep last good preview; error shows below
    const gen = ++liveGen.current;
    const timer = setTimeout(async () => {
      try {
        const factor = outW / photo.width;
        // Centre crop, 4:3, 120–170 original px wide (tighter at 3×/4×).
        const targetCropW = Math.round(Math.min(170, Math.max(120, 340 / factor)));
        let cw = Math.min(photo.width, Math.round(photo.height * 4 / 3), targetCropW);
        let ch = Math.round(cw * 3 / 4);
        if (ch > photo.height) { ch = photo.height; cw = Math.round(ch * 4 / 3); }
        cw = Math.max(1, cw); ch = Math.max(1, ch);
        const sx = Math.round((photo.width - cw) / 2);
        const sy = Math.round((photo.height - ch) / 2);
        const crop = await createImageBitmap(photo.bitmap, sx, sy, cw, ch);
        const DW = 680, DH = Math.max(1, Math.round(DW * ch / cw));
        const [beforeC, beforeCtx] = makeCanvas(DW, DH);
        beforeCtx.imageSmoothingEnabled = true;
        beforeCtx.imageSmoothingQuality = 'high';
        beforeCtx.drawImage(crop, 0, 0, DW, DH);
        // Same stepped upscale + sharpen as the real download, crop only.
        const up = upscaleCanvas(crop, Math.max(1, Math.round(cw * factor)),
          Math.max(1, Math.round(ch * factor)));
        crop.close();
        const [afterC, afterCtx] = makeCanvas(DW, DH);
        afterCtx.imageSmoothingEnabled = true;
        afterCtx.imageSmoothingQuality = 'high';
        afterCtx.drawImage(up, 0, 0, DW, DH);
        const before = beforeC.toDataURL('image/jpeg', 0.9);
        const after = format === 'jpg'
          ? afterC.toDataURL('image/jpeg', 0.96)
          : afterC.toDataURL('image/png');
        if (liveGen.current === gen) setLive({ before, after, outW, outH, format });
      } catch { /* preview is a nicety — the tool itself still works */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [photo, outW, outH, format, err]);

  const run = async () => {
    if (!photo || err) return;
    setWorking(true);
    try {
      // Let the button state paint before the heavy canvas work.
      await new Promise(r => setTimeout(r, 30));
      const canvas = upscaleCanvas(photo.bitmap, outW, outH);
      const blob = format === 'jpg'
        ? await canvasToBlob(canvas, 'image/jpeg', 0.96)
        : await canvasToBlob(canvas, 'image/png');
      setResult(makeResult(blob, `${baseName(photo.name)}-${outW}x${outH}.${format}`,
        `${outW}×${outH} px ${format.toUpperCase()} · was ${photo.width}×${photo.height} px`,
        `Done ✓ ${outW}×${outH} px — ${fmtKB(blob.size)}`,
        { origW: photo.width, origH: photo.height, origSize: photo.size,
          outW, outH, beforeUrl: previewUrl || undefined }));
    } finally { setWorking(false); }
  };

  return (
    <div className="panel">
      <h2>Make a small photo bigger</h2>
      <p className="sub">2×, 3× or 4× bigger, or pick your own width. Photo stays on your phone.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — made bigger on your phone." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        {live && (
          <div className="preview ba-live">
            <div className="ba" style={{ aspectRatio: '4 / 3' }}>
              <img className="ba-img" src={live.after} alt="After — upscaled preview" draggable={false} />
              <img className="ba-img" src={live.before} alt="Before — original preview" draggable={false}
                style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
              <span className="ba-tag ba-tag-before">Before</span>
              <span className="ba-tag ba-tag-after">After</span>
              <div className="ba-handle" style={{ left: `${split}%` }} aria-hidden="true">
                <span className="ba-knob">↔</span>
              </div>
              <input className="ba-range" type="range" min={0} max={100} value={split}
                aria-label="Before and after comparison slider"
                onChange={e => setSplit(+e.target.value)} />
            </div>
            <div className="meta">
              <strong>Zoomed view</strong> — the centre part shown big (about 200% on a
              phone), same display size both sides. Drag the line to compare the edges.<br />
              Before <strong>{photo.width}×{photo.height} px</strong> ({fmtKB(photo.size)})
              {' → '}After <strong>{live.outW}×{live.outH} px</strong> {live.format.toUpperCase()}.
              Download is the full size.
              {Math.max(photo.width, photo.height) >= 1600 && (<><br />
                Your photo is already large, so the visible difference will be small —
                the main gain is the bigger size with crisper edges.</>)}
            </div>
          </div>
        )}
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="How much bigger">
            {([2, 3, 4] as const).map(n => (
              <button key={n} className={'chip' + (scale === n ? ' on' : '')}
                onClick={() => setScale(n)}>{n}× bigger</button>
            ))}
            <button className={'chip' + (scale === 'custom' ? ' on' : '')}
              onClick={() => setScale('custom')}>Custom width</button>
          </div>
          {scale === 'custom' && (
            <label className="field">New width (px)
              <input type="number" min={photo.width + 1} max={8000} value={customW}
                aria-label="Custom width in pixels"
                onChange={e => setCustomW(+e.target.value)} /></label>
          )}
          <div className="chips" role="group" aria-label="File type">
            <button className={'chip' + (format === 'jpg' ? ' on' : '')} onClick={() => setFormat('jpg')}>JPG</button>
            <button className={'chip' + (format === 'png' ? ' on' : '')} onClick={() => setFormat('png')}>PNG</button>
          </div>
          {err
            ? <p className="note" role="alert">{err}</p>
            : <p className="note">New size: <strong>{outW}×{outH} px</strong> (was {photo.width}×{photo.height} px).</p>}
          <button className="btn" disabled={working || !!err} onClick={run}>
            {working ? 'Working…' : `Make it ${outW}×${outH}`}
          </button>
          <p className="note">Honest note: this makes the photo bigger and sharpens the
            edges that are already there — it is not AI. New detail cannot be created,
            so a soft or blurry photo stays soft, just bigger with crisper edges.
            It helps when a form or print shop asks for a bigger size.</p>
        </div>
      </>)}
      {result && <ResultPreview result={result} label="Bigger photo" />}
    </div>
  );
}
