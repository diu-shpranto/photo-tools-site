import React, { useState } from 'react';
import { Dropzone, usePhoto, usePhotos, ResultPreview, makeResult, PhotoMeta, ErrorBox, FocalControls, CropStage, useCropState, CustomSizeFields, sizeError, kbError, type Result } from '../components';
import { makeCanvas, canvasToBlob, drawCover, renderCropCanvas, baseName, PASSPORT_SIZES, mmToPx, encodeUnderKB } from '../core/image';

/** Passport size photo + 4×6 print sheet. Size/crop only — no background change. */
export function Passport() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [sizeId, setSizeId] = useState('45x55');
  const [custom, setCustom] = useState({ w: 413, h: 531, kb: 100, useKb: false });
  const [single, setSingle] = useState<Result | null>(null);
  const [sheet, setSheet] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const isCustom = sizeId === 'custom';
  const size = PASSPORT_SIZES.find(s => s.id === sizeId) ?? PASSPORT_SIZES[0];
  const pw0 = isCustom ? Math.min(8000, Math.max(10, custom.w || 10)) : mmToPx(size.mm[0]);
  const ph0 = isCustom ? Math.min(8000, Math.max(10, custom.h || 10)) : mmToPx(size.mm[1]);
  const customErr = isCustom
    ? (sizeError(custom.w, custom.h) || (custom.useKb ? kbError(custom.kb) : '')) : '';
  const { crop, setCrop, resetCrop } = useCropState(photo, pw0, ph0, 0.35);
  const run = async () => {
    if (!photo || customErr) return;
    setWorking(true);
    try {
      const pw = pw0, ph = ph0;
      const c = renderCropCanvas(photo, pw, ph, crop);
      const blob = isCustom && custom.useKb
        ? (await encodeUnderKB(c, custom.kb)).blob
        : await canvasToBlob(c, 'image/jpeg', 0.95);
      setSingle(makeResult(blob,
        isCustom ? `passport-custom-${pw}x${ph}.jpg` : `passport-${sizeId}.jpg`,
        isCustom
          ? `Custom size · ${pw}×${ph} px${custom.useKb ? `, under ${custom.kb}KB` : ''}`
          : `${size.label} · ${pw}×${ph} px at 300 DPI`, undefined,
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: pw, outH: ph, beforeUrl: previewUrl || undefined }));
      // 4×6 inch print sheet at 300 DPI with as many copies as fit.
      const SW = 1200, SH = 1800, gap = 24;
      const cols = Math.max(1, Math.floor((SW + gap) / (pw + gap)));
      const rows = Math.max(1, Math.floor((SH + gap) / (ph + gap)));
      const [sc, sctx] = makeCanvas(SW, SH);
      sctx.fillStyle = '#fff'; sctx.fillRect(0, 0, SW, SH);
      const ox = (SW - (cols * pw + (cols - 1) * gap)) / 2, oy = (SH - (rows * ph + (rows - 1) * gap)) / 2;
      for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
        sctx.drawImage(c, ox + col * (pw + gap), oy + r * (ph + gap));
      }
      const sheetBlob = await canvasToBlob(sc, 'image/jpeg', 0.95);
      setSheet(makeResult(sheetBlob, `passport-sheet-4x6.jpg`, `4×6 inch print sheet · ${cols * rows} copies`));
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
          {isCustom && (<>
            <CustomSizeFields w={custom.w} h={custom.h} kb={custom.kb} kbDisabled={!custom.useKb}
              onW={v => setCustom(c => ({ ...c, w: v }))}
              onH={v => setCustom(c => ({ ...c, h: v }))}
              onKb={v => setCustom(c => ({ ...c, kb: v }))} />
            <label className="check"><input type="checkbox" checked={custom.useKb}
              onChange={e => setCustom(c => ({ ...c, useKb: e.target.checked }))} />
              Keep file under KB limit</label>
            <ErrorBox error={customErr} />
          </>)}
        </div>
        <CropStage photo={photo} w={pw0} h={ph0} crop={crop} setCrop={setCrop} resetCrop={resetCrop}
          previewUrl={previewUrl} badge={isCustom ? `Custom ${pw0}×${ph0}` : `${size.label} · 300 DPI`} />
        <div className="controls">
          <button className="btn" disabled={working || !!customErr} onClick={run}>{working ? 'Working…' : 'Make passport photo + sheet'}</button>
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
  const isCustom = ratioLabel === 'Custom size';
  const customErr = isCustom ? sizeError(custom.w, custom.h) : '';
  const [fx, setFx] = useState(0.5); const [fy, setFy] = useState(0.5); const [zoom, setZoom] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const run = async () => {
    if (!photo || customErr) return;
    setWorking(true);
    try {
      const ratio = isCustom ? custom.w / custom.h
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
      setResult(makeResult(blob, `${baseName(photo.name)}-cropped.${isPng ? 'png' : 'jpg'}`,
        `${w}×${h} px ${ratioLabel}${isPng ? ' with transparent corners' : ''}`));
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
            <button className={'chip' + (isCustom ? ' on' : '')} onClick={() => setRatioLabel('Custom size')}>Custom size</button>
          </div>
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

/** Rotate / flip. */
export function Rotate() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [turns, setTurns] = useState(0);
  const [flipH, setFlipH] = useState(false); const [flipV, setFlipV] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const run = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const swap = turns % 2 === 1;
      const w = swap ? photo.height : photo.width, h = swap ? photo.width : photo.height;
      const [c, ctx] = makeCanvas(w, h);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      ctx.rotate((turns * Math.PI) / 2);
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      ctx.drawImage(photo.bitmap, -photo.width / 2, -photo.height / 2);
      const blob = await canvasToBlob(c, 'image/jpeg', 0.95);
      setResult(makeResult(blob, `${baseName(photo.name)}-rotated.jpg`, `${w}×${h} px JPG`));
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
        {previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" /></div>}
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            <button className="chip" onClick={() => setTurns(t => (t + 3) % 4)}>⟲ Left 90°</button>
            <button className="chip" onClick={() => setTurns(t => (t + 1) % 4)}>⟳ Right 90°</button>
            <button className={'chip' + (flipH ? ' on' : '')} onClick={() => setFlipH(v => !v)}>Flip horizontal</button>
            <button className={'chip' + (flipV ? ' on' : '')} onClick={() => setFlipV(v => !v)}>Flip vertical</button>
          </div>
          <p className="note">Rotation: {turns * 90}°{flipH ? ' · flipped ↔' : ''}{flipV ? ' · flipped ↕' : ''}</p>
          <button className="btn" disabled={working} onClick={run}>{working ? 'Working…' : 'Apply & download-ready'}</button>
        </div>
      </>)}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

type Pos = 'bottom-right' | 'bottom-left' | 'bottom-center' | 'center' | 'top-right';
const POSITIONS: [Pos, string][] = [['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['bottom-center', 'Bottom center'], ['center', 'Center'], ['top-right', 'Top right']];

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
  if (pos === 'bottom-left') x = pad;
  if (pos === 'bottom-center') x = (w - tw) / 2;
  if (pos === 'center') { x = (w - tw) / 2; y = h / 2; }
  if (pos === 'top-right') y = fontPx;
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
            <label className="field">Size<input type="range" min={2} max={14} value={sizePct} onChange={e => setSizePct(+e.target.value)} /></label>
            <label className="field">Opacity {opacity}%<input type="range" min={15} max={100} value={opacity} onChange={e => setOpacity(+e.target.value)} /></label>
            <label className="field">Colour<input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>
          </div>
          {mode === 'watermark' && (
            <label className="check"><input type="checkbox" checked={tile} onChange={e => setTile(e.target.checked)} /> Tile it diagonally across the whole photo</label>
          )}
          <button className="btn" disabled={working} onClick={run}>{working ? 'Working…' : mode === 'watermark' ? 'Add watermark' : 'Add text'}</button>
        </div>
      </>)}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

/** Collage: side-by-side or grid from 2–6 photos. */
export function Collage() {
  const { items, busy, add, remove, clear } = usePhotos();
  const [layout, setLayout] = useState<'side' | 'grid'>('side');
  const [gap, setGap] = useState(16);
  const [bg, setBg] = useState('#ffffff');
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const usable = items.filter(i => i.photo);
  const run = async () => {
    if (usable.length < 2) return;
    setWorking(true);
    try {
      const cell = 800;
      const cols = layout === 'side' ? usable.length : Math.ceil(Math.sqrt(usable.length));
      const rows = Math.ceil(usable.length / cols);
      const w = cols * cell + gap * (cols + 1), h = rows * cell + gap * (rows + 1);
      const [c, ctx] = makeCanvas(w, h);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      usable.forEach((item, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        ctx.save();
        ctx.translate(gap + col * (cell + gap), gap + row * (cell + gap));
        ctx.beginPath(); ctx.rect(0, 0, cell, cell); ctx.clip();
        drawCover(ctx, item.photo!.bitmap, cell, cell);
        ctx.restore();
      });
      const blob = await canvasToBlob(c, 'image/jpeg', 0.95);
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
              <button className="minibtn plain" onClick={() => remove(item.id)}>✕</button>
            </div>
          ))}
        </div>
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }}>
            <button className={'chip' + (layout === 'side' ? ' on' : '')} onClick={() => setLayout('side')}>Side by side</button>
            <button className={'chip' + (layout === 'grid' ? ' on' : '')} onClick={() => setLayout('grid')}>Grid</button>
          </div>
          <div className="row">
            <label className="field">Gap (px)<input type="number" min={0} max={80} value={gap} onChange={e => setGap(+e.target.value)} /></label>
            <label className="field">Background<input type="color" value={bg} onChange={e => setBg(e.target.value)} /></label>
          </div>
          <div className="row">
            <button className="btn" style={{ flex: 1, marginTop: 0 }} disabled={working || usable.length < 2} onClick={run}>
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
  ['Facebook cover 820×312', 820, 312],
  ['Facebook profile 720×720', 720, 720],
  ['Facebook post 1200×630', 1200, 630],
  ['YouTube thumbnail 1280×720', 1280, 720],
  ['YouTube banner 2560×1440', 2560, 1440],
  ['Instagram post 1080×1080', 1080, 1080],
  ['Instagram portrait 1080×1350', 1080, 1350],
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
