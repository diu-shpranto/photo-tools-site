import React, { useEffect, useRef, useState } from 'react';
import { Dropzone, usePhoto, usePhotos, ResultPreview, makeResult, PhotoMeta, ErrorBox, FocalControls, CropStage, useCropState, CustomSizeFields, sizeError, kbError, type Result } from '../components';
import { makeCanvas, canvasToBlob, drawCover, renderCropCanvas, baseName, PASSPORT_SIZES, mmToPx, encodeUnderKB } from '../core/image';

const SHEET_W = 1200, SHEET_H = 1800, SHEET_GAP = 24; // 4×6 inch @300 DPI

/**
 * Grid for n copies on the 4×6 sheet. Exact print size when it fits;
 * when the user asks for more copies than fit, each copy shrinks to
 * fit (scaled=true) instead of silently dropping copies.
 */
function sheetLayout(n: number, pw: number, ph: number) {
  let best = { cols: 1, rows: n, scale: 0, empty: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const scale = Math.min(
      (SHEET_W - (cols + 1) * SHEET_GAP) / (cols * pw),
      (SHEET_H - (rows + 1) * SHEET_GAP) / (rows * ph));
    const empty = cols * rows - n;
    // Prefer exact size (scale>=1), then least shrink, then fewest gaps.
    const score = Math.min(scale, 1) - empty * 0.01;
    const bestScore = Math.min(best.scale, 1) - best.empty * 0.01;
    if (score > bestScore) best = { cols, rows, scale, empty };
  }
  const scale = Math.min(1, best.scale);
  return { ...best, scale, scaled: scale < 0.999,
    cw: Math.max(1, Math.round(pw * scale)), ch: Math.max(1, Math.round(ph * scale)) };
}

function drawSheet(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement,
  n: number, pw: number, ph: number, outScale = 1) {
  const { cols, rows, cw, ch } = sheetLayout(n, pw, ph);
  const gap = SHEET_GAP * outScale;
  const w = cw * outScale, h = ch * outScale;
  const ox = (SHEET_W * outScale - (cols * w + (cols - 1) * gap)) / 2;
  const oy = (SHEET_H * outScale - (rows * h + (rows - 1) * gap)) / 2;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, SHEET_W * outScale, SHEET_H * outScale);
  for (let i = 0; i < n; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    ctx.drawImage(img, ox + col * (w + gap), oy + row * (h + gap), w, h);
  }
}

/** Passport size photo + copies on a 4×6 print sheet. Size/crop only. */
export function Passport() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [sizeId, setSizeId] = useState('45x55');
  const [custom, setCustom] = useState({ w: 413, h: 531, kb: 100, useKb: false });
  const [kbLimit, setKbLimit] = useState({ use: false, kb: 100 });
  const [copies, setCopies] = useState<number | 'custom'>(4);
  const [customCopies, setCustomCopies] = useState(5);
  const [single, setSingle] = useState<Result | null>(null);
  const [sheet, setSheet] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const sheetPreviewRef = useRef<HTMLCanvasElement>(null);
  const isCustom = sizeId === 'custom';
  const size = PASSPORT_SIZES.find(s => s.id === sizeId) ?? PASSPORT_SIZES[0];
  const pw0 = isCustom ? Math.min(8000, Math.max(10, custom.w || 10)) : mmToPx(size.mm[0]);
  const ph0 = isCustom ? Math.min(8000, Math.max(10, custom.h || 10)) : mmToPx(size.mm[1]);
  const customErr = (isCustom ? sizeError(custom.w, custom.h) : '')
    || (kbLimit.use ? kbError(kbLimit.kb) : '');
  const n = copies === 'custom' ? customCopies : copies;
  const copiesErr = copies === 'custom' && (!Number.isFinite(customCopies) || customCopies < 1 || customCopies > 50)
    ? 'Copies: type a number from 1 to 50.' : '';
  const layout = sheetLayout(Math.max(1, Math.min(50, n || 1)), pw0, ph0);
  const { crop, setCrop, resetCrop } = useCropState(photo, pw0, ph0, 0.35);

  // Live sheet preview (small render; download is full 1200×1800).
  useEffect(() => {
    const canvas = sheetPreviewRef.current;
    if (!canvas || !photo || n < 2 || copiesErr) return;
    const t = setTimeout(() => {
      const s = 0.3;
      const c = renderCropCanvas(photo, Math.max(10, Math.round(pw0 * s)),
        Math.max(10, Math.round(ph0 * s)), crop);
      canvas.width = Math.round(SHEET_W * s);
      canvas.height = Math.round(SHEET_H * s);
      drawSheet(canvas.getContext('2d')!, c, n, pw0, ph0, s);
    }, 120);
    return () => clearTimeout(t);
  }, [photo, crop, pw0, ph0, n, copiesErr]);

  const run = async () => {
    if (!photo || customErr || copiesErr) return;
    setWorking(true);
    try {
      const pw = pw0, ph = ph0;
      const c = renderCropCanvas(photo, pw, ph, crop);
      const blob = kbLimit.use
        ? (await encodeUnderKB(c, kbLimit.kb)).blob
        : await canvasToBlob(c, 'image/jpeg', 0.95);
      setSingle(makeResult(blob,
        isCustom ? `passport-custom-${pw}x${ph}.jpg` : `passport-${sizeId}.jpg`,
        isCustom
          ? `Custom size · ${pw}×${ph} px${kbLimit.use ? `, under ${kbLimit.kb}KB` : ''}`
          : `${size.label} · ${pw}×${ph} px at 300 DPI${kbLimit.use ? `, under ${kbLimit.kb}KB` : ''}`, undefined,
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: pw, outH: ph, beforeUrl: previewUrl || undefined }));
      if (n < 2) { setSheet(null); return; }
      const [sc, sctx] = makeCanvas(SHEET_W, SHEET_H);
      drawSheet(sctx, c, n, pw, ph);
      const sheetBlob = await canvasToBlob(sc, 'image/jpeg', 0.95);
      setSheet(makeResult(sheetBlob, `passport-sheet-4x6-${n}copies.jpg`,
        `4×6 inch print sheet · ${n} copies (${layout.cols}×${layout.rows})` +
        (layout.scaled ? ` · each ${layout.cw}×${layout.ch} px, smaller to fit` : ' · exact size')));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Passport size photo</h2>
      <p className="sub">Exact print size at 300 DPI, plus a 4×6 sheet for the studio. This tool sizes and crops — it does not change your background, so shoot against a plain wall.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — done on your phone." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            {PASSPORT_SIZES.map(s => (
              <button key={s.id} className={'chip' + (sizeId === s.id ? ' on' : '')} onClick={() => setSizeId(s.id)}>{s.label}</button>
            ))}
            <button className={'chip' + (isCustom ? ' on' : '')} onClick={() => setSizeId('custom')}>Custom size</button>
          </div>
          <p className="note">{isCustom
            ? 'Your office asks a different px size? Type width and height here.'
            : size.note}</p>
          {isCustom && (
            <CustomSizeFields w={custom.w} h={custom.h}
              onW={v => setCustom(c => ({ ...c, w: v }))}
              onH={v => setCustom(c => ({ ...c, h: v }))} />
          )}
          <div className="row">
            <label className="check"><input type="checkbox" checked={kbLimit.use}
              onChange={e => setKbLimit(k => ({ ...k, use: e.target.checked }))} />
              Keep single photo under KB limit (online forms)</label>
            <label className="field">Max size (KB)
              <input type="number" min={5} max={10240} value={kbLimit.kb || ''} disabled={!kbLimit.use}
                aria-label="Passport max size in KB"
                onChange={e => setKbLimit(k => ({ ...k, kb: +e.target.value }))} /></label>
          </div>
          <ErrorBox error={customErr} />
        </div>
        <CropStage photo={photo} w={pw0} h={ph0} crop={crop} setCrop={setCrop} resetCrop={resetCrop}
          previewUrl={previewUrl} badge={isCustom ? `Custom ${pw0}×${ph0}` : `${size.label} · 300 DPI`} />
        <div className="controls">
          <div className="customsize-label">How many copies?</div>
          <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="Number of copies">
            {[1, 2, 4, 6, 8].map(c => (
              <button key={c} className={'chip' + (copies === c ? ' on' : '')}
                onClick={() => setCopies(c)}>{c} {c === 1 ? 'copy' : 'copies'}</button>
            ))}
            <button className={'chip' + (copies === 'custom' ? ' on' : '')}
              onClick={() => setCopies('custom')}>Custom number</button>
          </div>
          {copies === 'custom' && (
            <label className="field">Copies (1–50)
              <input type="number" min={1} max={50} value={customCopies || ''}
                aria-label="Custom number of copies"
                onChange={e => setCustomCopies(+e.target.value)} /></label>
          )}
          <ErrorBox error={copiesErr} />
          <p className="note">{n < 2
            ? 'One photo only — no print sheet.'
            : `${n} copies on one 4×6 inch sheet (${layout.cols} across × ${layout.rows} down)` +
              (layout.scaled
                ? ` — each copy ${layout.cw}×${layout.ch} px, a little smaller so all ${n} fit. Fewer copies keep the exact size.`
                : ' at exact size.')}</p>
          {n >= 2 && !copiesErr && (
            <div className="preview passport-sheet-preview">
              <canvas ref={sheetPreviewRef} style={{ maxWidth: '100%', height: 'auto' }} />
              <div className="meta">Sheet preview — {n} copies · download is 1200×1800 px (4×6 inch)</div>
            </div>
          )}
          <button className="btn" disabled={working || !!customErr || !!copiesErr} onClick={run}>
            {working ? 'Working…' : n < 2 ? 'Make passport photo' : `Make passport photo + sheet (${n} copies)`}
          </button>
        </div>
      </>)}
      {single && <ResultPreview result={single} label="Passport photo" />}
      {sheet && <ResultPreview result={sheet} label="Print sheet" />}
    </div>
  );
}

const RATIOS: [string, number | null][] = [['Square 1:1', 1], ['Circle', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['16:9', 16 / 9], ['9:16', 9 / 16], ['3:2', 3 / 2]];

/** Crop: square / circle / ratio with zoom + focal point. */
export function Crop() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [ratioLabel, setRatioLabel] = useState('Square 1:1');
  const [custom, setCustom] = useState({ w: 800, h: 800 });
  const [ratioW, setRatioW] = useState(5);
  const [ratioH, setRatioH] = useState(4);
  const isCustom = ratioLabel === 'Custom size';
  const isCustomRatio = ratioLabel === 'Custom ratio';
  const customErr = isCustom ? sizeError(custom.w, custom.h)
    : isCustomRatio && (!(ratioW > 0) || !(ratioH > 0) || ratioW > 100 || ratioH > 100)
      ? 'Custom ratio: both numbers must be from 1 to 100 (like 5 and 4 for 5:4).' : '';
  const [fx, setFx] = useState(0.5); const [fy, setFy] = useState(0.5); const [zoom, setZoom] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const run = async () => {
    if (!photo || customErr) return;
    setWorking(true);
    try {
      const ratio = isCustom ? custom.w / custom.h
        : isCustomRatio ? ratioW / ratioH
        : RATIOS.find(([l]) => l === ratioLabel)![1] ?? 1;
      const base = Math.min(photo.width, photo.height, 1600);
      const w = isCustom ? custom.w : ratio >= 1 ? base : Math.round(base * ratio);
      const h = isCustom ? custom.h : ratio >= 1 ? Math.round(base / ratio) : base;
      const [c, ctx] = makeCanvas(w, h);
      if (ratioLabel === 'Circle') {
        ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, Math.PI * 2); ctx.clip();
      }
      drawCover(ctx, photo.bitmap, w, h, fx, fy, zoom);
      const isPng = ratioLabel === 'Circle';
      const blob = await canvasToBlob(c, isPng ? 'image/png' : 'image/jpeg', 0.95);
      const bigger = blob.size > photo.size;
      setResult(makeResult(blob, `${baseName(photo.name)}-cropped.${isPng ? 'png' : 'jpg'}`,
        `${w}×${h} px ${isCustomRatio ? `${ratioW}:${ratioH}` : ratioLabel}${isPng ? ' with transparent corners' : ''}`,
        bigger ? `⚠ Heads up: the cropped file (${(blob.size / 1000).toFixed(0)} KB) is bigger than your original (${(photo.size / 1000).toFixed(0)} KB). Cropping re-saves the photo, so a small or already-compressed original can grow. If file size matters, run it through Compress to 100KB next.` : undefined,
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: w, outH: h, beforeUrl: previewUrl || undefined }));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Crop image</h2>
      <p className="sub">Square, circle or ratio crop — zoom and slide until the framing is right.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — cropped on your phone." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        {previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" /></div>}
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            {RATIOS.map(([label]) => (
              <button key={label} className={'chip' + (ratioLabel === label ? ' on' : '')} onClick={() => setRatioLabel(label)}>{label}</button>
            ))}
            <button className={'chip' + (isCustomRatio ? ' on' : '')} onClick={() => setRatioLabel('Custom ratio')}>Custom ratio</button>
            <button className={'chip' + (isCustom ? ' on' : '')} onClick={() => setRatioLabel('Custom size')}>Custom size</button>
          </div>
          {isCustomRatio && (<>
            <div className="row">
              <label className="field">Ratio width
                <input type="number" min={1} max={100} value={ratioW || ''} aria-label="Custom ratio width"
                  onChange={e => setRatioW(+e.target.value)} /></label>
              <label className="field">Ratio height
                <input type="number" min={1} max={100} value={ratioH || ''} aria-label="Custom ratio height"
                  onChange={e => setRatioH(+e.target.value)} /></label>
            </div>
            <p className="note">Like 5 and 4 for a 5:4 crop. Output keeps your photo's full size where it can.</p>
            <ErrorBox error={customErr} />
          </>)}
          {isCustom && (<>
            <CustomSizeFields w={custom.w} h={custom.h}
              onW={v => setCustom(c => ({ ...c, w: v }))}
              onH={v => setCustom(c => ({ ...c, h: v }))} />
            <ErrorBox error={customErr} />
          </>)}
          <FocalControls fx={fx} fy={fy} zoom={zoom} setFx={setFx} setFy={setFy} setZoom={setZoom} />
          <button className="btn" disabled={working || !!customErr} onClick={run}>{working ? 'Working…' : isCustom ? `Crop to ${custom.w}×${custom.h}` : 'Crop photo'}</button>
        </div>
      </>)}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

/** Rotate (90° steps or any custom angle) / flip. */
export function Rotate() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [angle, setAngle] = useState(0);
  const [flipH, setFlipH] = useState(false); const [flipV, setFlipV] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const angleErr = !Number.isFinite(angle) || angle < -360 || angle > 360
    ? 'Angle must be from -360 to 360 degrees.' : '';
  const norm = ((angle % 360) + 360) % 360;
  const rad = (norm * Math.PI) / 180;
  const outW = photo ? Math.round(Math.abs(photo.width * Math.cos(rad)) + Math.abs(photo.height * Math.sin(rad))) : 0;
  const outH = photo ? Math.round(Math.abs(photo.width * Math.sin(rad)) + Math.abs(photo.height * Math.cos(rad))) : 0;
  const run = async () => {
    if (!photo || angleErr) return;
    setWorking(true);
    try {
      const w = outW, h = outH;
      const [c, ctx] = makeCanvas(w, h);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      ctx.rotate(rad);
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      ctx.drawImage(photo.bitmap, -photo.width / 2, -photo.height / 2);
      const blob = await canvasToBlob(c, 'image/jpeg', 0.95);
      setResult(makeResult(blob, `${baseName(photo.name)}-rotated.jpg`,
        `${w}×${h} px JPG · rotated ${norm}°`));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Rotate &amp; flip</h2>
      <p className="sub">Sideways phone photo? Turn it upright, or mirror it — full resolution kept.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — fixed on your phone." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        {previewUrl && <div className="preview" style={{ overflow: 'hidden' }}>
          <img src={previewUrl} alt="Your photo"
            style={{ transform: `rotate(${norm}deg) scale(${flipH ? -1 : 1}, ${flipV ? -1 : 1})`,
              maxHeight: 320, transition: 'transform .15s' }} />
        </div>}
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            <button className="chip" onClick={() => setAngle(a => a - 90)}>⟲ Left 90°</button>
            <button className="chip" onClick={() => setAngle(a => a + 90)}>⟳ Right 90°</button>
            <button className={'chip' + (flipH ? ' on' : '')} onClick={() => setFlipH(v => !v)}>Flip horizontal</button>
            <button className={'chip' + (flipV ? ' on' : '')} onClick={() => setFlipV(v => !v)}>Flip vertical</button>
          </div>
          <div className="row">
            <label className="field">Custom angle — {angle}°
              <input type="range" min={-180} max={180} value={Math.max(-180, Math.min(180, angle))}
                aria-label="Custom angle in degrees"
                onChange={e => setAngle(+e.target.value)} /></label>
            <label className="field">Degrees
              <input type="number" min={-360} max={360} value={angle}
                aria-label="Custom angle number"
                onChange={e => setAngle(+e.target.value)} /></label>
          </div>
          <ErrorBox error={angleErr} />
          <p className="note">Rotation: {norm}°{flipH ? ' · flipped ↔' : ''}{flipV ? ' · flipped ↕' : ''}
            {' '}· output {outW}×{outH} px{norm % 90 !== 0 ? ' (white corners where the photo turns)' : ''}</p>
          <button className="btn" disabled={working || !!angleErr} onClick={run}>{working ? 'Working…' : 'Make photo'}</button>
        </div>
      </>)}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

type Pos = 'bottom-right' | 'bottom-left' | 'bottom-center' | 'center' | 'top-right' | 'top-left' | 'top-center';
const POSITIONS: [Pos, string][] = [['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['bottom-center', 'Bottom center'], ['center', 'Center'], ['top-right', 'Top right'], ['top-left', 'Top left'], ['top-center', 'Top center']];

function drawTextOn(ctx: CanvasRenderingContext2D, w: number, h: number, text: string, pos: Pos,
  sizePct: number, color: string, opacity: number, pill: boolean) {
  const fontPx = Math.max(14, Math.round((w * sizePct) / 100));
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.font = `800 ${fontPx}px "Bricolage Grotesque", sans-serif`;
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  const pad = fontPx * 0.7;
  let x = w - tw - pad, y = h - fontPx;
  if (pos === 'bottom-left' || pos === 'top-left') x = pad;
  if (pos === 'bottom-center' || pos === 'top-center') x = (w - tw) / 2;
  if (pos === 'center') { x = (w - tw) / 2; y = h / 2; }
  if (pos === 'top-right' || pos === 'top-left' || pos === 'top-center') y = fontPx;
  if (pill) {
    ctx.fillStyle = 'rgba(18,59,58,0.72)';
    const bx = x - pad * 0.7, by = y - fontPx * 0.85, bw = tw + pad * 1.4, bh = fontPx * 1.7;
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, bh / 2); ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Watermark (semi-transparent text, optional tiling) or caption text. */
/** One merged tool: caption text OR watermark, switchable in place.
 *  Both SEO URLs (/add-text-to-photo, /add-watermark) open this tool
 *  with the matching mode preselected. */
export function TextTool({ mode: initialMode }: { mode: 'watermark' | 'text' }) {
  const [mode, setMode] = useState<'watermark' | 'text'>(initialMode);
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [text, setText] = useState(initialMode === 'watermark' ? '© Your Name' : 'Your text here');
  const [pos, setPos] = useState<Pos>('bottom-right');
  const [sizePct, setSizePct] = useState(initialMode === 'watermark' ? 4 : 6);
  const [color, setColor] = useState('#ffffff');
  const [opacity, setOpacity] = useState(initialMode === 'watermark' ? 55 : 100);
  const [tile, setTile] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const run = async () => {
    if (!photo || !text.trim()) return;
    setWorking(true);
    try {
      const [c, ctx] = makeCanvas(photo.width, photo.height);
      ctx.drawImage(photo.bitmap, 0, 0);
      if (mode === 'watermark' && tile) {
        for (let ry = 0.18; ry < 1; ry += 0.3) {
          for (let rx = 0.05; rx < 1; rx += 0.42) {
            ctx.save();
            ctx.translate(photo.width * rx, photo.height * ry);
            ctx.rotate(-0.42);
            drawTextOn(ctx, photo.width * 0.4, 10, text, 'bottom-left', sizePct * 2.2, color, opacity / 100, false);
            ctx.restore();
          }
        }
      } else {
        drawTextOn(ctx, photo.width, photo.height, text, pos, sizePct, color, opacity / 100, mode === 'text');
      }
      const blob = await canvasToBlob(c, 'image/jpeg', 0.95);
      setResult(makeResult(blob, `${baseName(photo.name)}-${mode}.jpg`, `${photo.width}×${photo.height} px JPG`));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Add text to photo</h2>
      <p className="sub">Name, date or caption — or switch to watermark and put your
        name across the photo so people know it is yours.</p>
      <div className="chips" role="group" aria-label="Text mode">
        <button type="button" className={'chip' + (mode === 'text' ? ' on' : '')}
          aria-pressed={mode === 'text'} onClick={() => setMode('text')}>Caption text</button>
        <button type="button" className={'chip' + (mode === 'watermark' ? ' on' : '')}
          aria-pressed={mode === 'watermark'} onClick={() => setMode('watermark')}>Watermark</button>
      </div>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — stamped on your phone." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        {previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" /></div>}
        <div className="controls">
          <label className="field">Text<input type="text" value={text} onChange={e => setText(e.target.value)} /></label>
          <div className="chips" style={{ marginTop: 0 }}>
            {POSITIONS.map(([p, label]) => (
              <button key={p} className={'chip' + (pos === p ? ' on' : '')} onClick={() => setPos(p)}>{label}</button>
            ))}
          </div>
          <div className="row">
            <label className="field">Size — {sizePct}% of width
              <input type="range" min={1} max={30} value={sizePct} aria-label="Text size"
                onChange={e => setSizePct(+e.target.value)} /></label>
            <label className="field">Size %
              <input type="number" min={1} max={30} value={sizePct || ''} aria-label="Custom text size percent"
                onChange={e => setSizePct(Math.max(1, Math.min(30, +e.target.value || 1)))} /></label>
            <label className="field">Opacity {opacity}%
              <input type="range" min={5} max={100} value={opacity} aria-label="Opacity"
                onChange={e => setOpacity(+e.target.value)} /></label>
            <label className="field">Opacity %
              <input type="number" min={5} max={100} value={opacity || ''} aria-label="Custom opacity percent"
                onChange={e => setOpacity(Math.max(5, Math.min(100, +e.target.value || 5)))} /></label>
            <label className="field">Colour<input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>
          </div>
          {mode === 'watermark' && (
            <label className="check"><input type="checkbox" checked={tile} onChange={e => setTile(e.target.checked)} /> Tile it diagonally across the whole photo</label>
          )}
          <button className="btn" disabled={working || !text.trim()} onClick={run}>{working ? 'Working…' : !text.trim() ? 'Type text first' : mode === 'watermark' ? 'Add watermark' : 'Add text'}</button>
        </div>
      </>)}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

/** Collage: side-by-side or grid from 2–6 photos. */
export function Collage() {
  const { items, busy, add, remove, move, clear } = usePhotos();
  const [layout, setLayout] = useState<'side' | 'grid' | 'custom'>('grid');
  const [columns, setColumns] = useState(3);
  const [cellSize, setCellSize] = useState(800);
  const [gap, setGap] = useState(16);
  const [bg, setBg] = useState('#ffffff');
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const usable = items.filter(i => i.photo);
  const collageErr = layout === 'custom' && (!Number.isFinite(columns) || columns < 1 || columns > 10)
    ? 'Columns must be from 1 to 10.'
    : !Number.isFinite(cellSize) || cellSize < 100 || cellSize > 2000
      ? 'Photo size in collage must be from 100 to 2000 px.'
      : !Number.isFinite(gap) || gap < 0 || gap > 200
        ? 'Gap must be from 0 to 200 px.' : '';
  const colsPreview = layout === 'side' ? Math.max(1, usable.length)
    : layout === 'grid' ? Math.max(1, Math.ceil(Math.sqrt(Math.max(1, usable.length))))
    : Math.max(1, Math.min(10, columns || 1));
  const rowsPreview = Math.ceil(Math.max(1, usable.length) / colsPreview);
  const renderCollage = (scale: number) => {
    const cell = Math.max(1, Math.round(cellSize * scale));
    const g = Math.round(gap * scale);
    const cols = layout === 'side' ? usable.length
      : layout === 'grid' ? Math.ceil(Math.sqrt(usable.length))
      : Math.min(columns, usable.length);
    const rows = Math.ceil(usable.length / cols);
    const w = cols * cell + g * (cols + 1), h = rows * cell + g * (rows + 1);
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    usable.forEach((item, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      ctx.save();
      ctx.translate(g + col * (cell + g), g + row * (cell + g));
      ctx.beginPath(); ctx.rect(0, 0, cell, cell); ctx.clip();
      drawCover(ctx, item.photo!.bitmap, cell, cell);
      ctx.restore();
    });
    return { canvas: c, w: cols * cellSize + gap * (cols + 1), h: rows * cellSize + gap * (rows + 1) };
  };

  // Live preview: debounced, downscaled render whenever photos, order or
  // layout/gap/size/background change. Download still renders full size.
  const usableKey = usable.map(i => i.id).join(',');
  useEffect(() => {
    if (usable.length < 2 || collageErr) { setPreviewUrl(''); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const outW = colsPreview * cellSize + gap * (colsPreview + 1);
      const { canvas } = renderCollage(Math.min(1, 720 / Math.max(1, outW)));
      const blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
      if (!cancelled) setPreviewUrl(URL.createObjectURL(blob));
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usableKey, layout, columns, cellSize, gap, bg, collageErr]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const run = async () => {
    if (usable.length < 2 || collageErr) return;
    setWorking(true);
    try {
      const { canvas, w, h } = renderCollage(1);
      const blob = await canvasToBlob(canvas, 'image/jpeg', 0.95);
      setResult(makeResult(blob, 'collage.jpg', `${w}×${h} px · ${usable.length} photos`));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Collage maker</h2>
      <p className="sub">Before/after, product shots, family grid — 2 to 6 photos in one frame.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone multiple title="Drop photos here" hint="JPG, PNG, WebP or HEIC — joined on your phone." onFiles={add} />
      </div>
      {busy && <p className="note">{busy}</p>}
      {items.length > 0 && (<>
        <div className="filelist">
          {items.map(item => (
            <div className="filerow" key={item.id}>
              {item.thumb && <img src={item.thumb} alt="" />}
              <div className="grow">
                <div className="name">{item.file.name}</div>
                <div className="meta">{item.error ?? (item.photo ? `${item.photo.width}×${item.photo.height}` : '')}</div>
              </div>
              <div className="rowbtns">
                <button className="minibtn plain" aria-label={`Move ${item.file.name} up`}
                  onClick={() => move(item.id, -1)}>↑</button>
                <button className="minibtn plain" aria-label={`Move ${item.file.name} down`}
                  onClick={() => move(item.id, 1)}>↓</button>
                <button className="minibtn plain" aria-label={`Remove ${item.file.name}`}
                  onClick={() => remove(item.id)}>✕</button>
              </div>
            </div>
          ))}
        </div>
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            <button className={'chip' + (layout === 'side' ? ' on' : '')} onClick={() => setLayout('side')}>Side by side</button>
            <button className={'chip' + (layout === 'grid' ? ' on' : '')} onClick={() => setLayout('grid')}>Grid</button>
            <button className={'chip' + (layout === 'custom' ? ' on' : '')} onClick={() => setLayout('custom')}>Custom columns</button>
          </div>
          <div className="row">
            {layout === 'custom' && (
              <label className="field">Columns (1–10)
                <input type="number" min={1} max={10} value={columns || ''} aria-label="Custom collage columns"
                  onChange={e => setColumns(+e.target.value)} /></label>
            )}
            <label className="field">Each photo size (px)
              <input type="number" min={100} max={2000} value={cellSize || ''} aria-label="Collage photo size in pixels"
                onChange={e => setCellSize(+e.target.value)} /></label>
            <label className="field">Gap (px)<input type="number" min={0} max={200} value={gap} onChange={e => setGap(+e.target.value)} /></label>
            <label className="field">Background<input type="color" value={bg} onChange={e => setBg(e.target.value)} /></label>
          </div>
          <ErrorBox error={collageErr} />
          {usable.length >= 2 && !collageErr && (
            <p className="note">{colsPreview} across × {rowsPreview} down · output{' '}
              {colsPreview * cellSize + gap * (colsPreview + 1)}×{rowsPreview * cellSize + gap * (rowsPreview + 1)} px</p>
          )}
          {previewUrl && usable.length >= 2 && !collageErr && (
            <div className="collagepreview">
              <div className="note" style={{ marginTop: 0 }}>Live preview — download will be full size.</div>
              <img src={previewUrl} alt="Collage live preview" />
            </div>
          )}
          <div className="row">
            <button className="btn" style={{ flex: 1, marginTop: 0 }} disabled={working || usable.length < 2 || !!collageErr} onClick={run}>
              {working ? 'Working…' : usable.length < 2 ? 'Add at least 2 photos' : 'Make collage'}
            </button>
            <button className="minibtn plain" onClick={() => { clear(); setResult(null); }}>Clear</button>
          </div>
        </div>
      </>)}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

const SOCIAL: [string, number, number][] = [
  ['Facebook cover 851×315', 851, 315],
  ['Facebook profile 720×720', 720, 720],
  ['Facebook post 1200×630', 1200, 630],
  ['Facebook portrait 1080×1350', 1080, 1350],
  ['YouTube thumbnail 1280×720', 1280, 720],
  ['YouTube banner 2560×1440', 2560, 1440],
  ['Instagram post 1080×1080', 1080, 1080],
  ['Instagram portrait 1080×1350', 1080, 1350],
  ['Instagram tall 1080×1440', 1080, 1440],
  ['Instagram story 1080×1920', 1080, 1920],
];

/** Social media right sizes, cover-crop with focal point. */
export function SocialSize() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [preset, setPreset] = useState(SOCIAL[3]);
  const [custom, setCustom] = useState({ w: 1080, h: 1080 });
  const isCustom = preset[0] === 'Custom size';
  const customErr = isCustom ? sizeError(custom.w, custom.h) : '';
  const outW = isCustom ? custom.w : preset[1];
  const outH = isCustom ? custom.h : preset[2];
  const [fx, setFx] = useState(0.5); const [fy, setFy] = useState(0.5); const [zoom, setZoom] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const run = async () => {
    if (!photo || customErr) return;
    setWorking(true);
    try {
      const w = outW, h = outH;
      const [c, ctx] = makeCanvas(w, h);
      drawCover(ctx, photo.bitmap, w, h, fx, fy, zoom);
      const blob = await canvasToBlob(c, 'image/jpeg', 0.95);
      setResult(makeResult(blob, `${baseName(photo.name)}-${w}x${h}.jpg`, `${preset[0]} · ${w}×${h} px JPG`));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Social media sizes</h2>
      <p className="sub">Exact platform dimensions, cropped to fill — no stretching, no surprise cut-offs.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here" hint="JPG, PNG, WebP or HEIC — sized on your phone." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        {previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" /></div>}
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            {SOCIAL.map(p => (
              <button key={p[0]} className={'chip' + (preset[0] === p[0] ? ' on' : '')} onClick={() => setPreset(p)}>{p[0]}</button>
            ))}
            <button className={'chip' + (isCustom ? ' on' : '')}
              onClick={() => setPreset(['Custom size', custom.w, custom.h])}>Custom size</button>
          </div>
          {isCustom && (<>
            <CustomSizeFields w={custom.w} h={custom.h}
              onW={v => setCustom(c => ({ ...c, w: v }))}
              onH={v => setCustom(c => ({ ...c, h: v }))} />
            <ErrorBox error={customErr} />
          </>)}
          <FocalControls fx={fx} fy={fy} zoom={zoom} setFx={setFx} setFy={setFy} setZoom={setZoom} />
          <button className="btn" disabled={working || !!customErr} onClick={run}>{working ? 'Working…' : `Make ${outW}×${outH}`}</button>
        </div>
      </>)}
      {result && <ResultPreview result={result} />}
    </div>
  );
}
