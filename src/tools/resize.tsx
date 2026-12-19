import React, { useState } from 'react';
import { Dropzone, usePhoto, usePhotos, ResultPreview, makeResult, PhotoMeta, ErrorBox, FocalControls, CropPreview, kbNote, plural, useAutoScroll, type Result } from '../components';
import { makeCanvas, canvasToBlob, encodeUnderKB, drawCover, drawStretch, drawContain, baseName, fmtKB, downloadBlob } from '../core/image';

async function renderResized(photo: { bitmap: ImageBitmap }, w: number, h: number, cover: boolean, fx: number, fy: number, zoom: number) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  if (cover) drawCover(ctx, photo.bitmap, w, h, fx, fy, zoom);
  else drawStretch(ctx, photo.bitmap, w, h);
  return c;
}

/** Hero photo resizer: presets + custom px + optional exact-KB ceiling. */
export function HeroResizer() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [w, setW] = useState(300); const [h, setH] = useState(300);
  const [kb, setKb] = useState(100); const [useKb, setUseKb] = useState(true);
  const [cover, setCover] = useState(true);
  const [fx, setFx] = useState(0.5); const [fy, setFy] = useState(0.5); const [zoom, setZoom] = useState(1);
  const [activePreset, setActivePreset] = useState('300×300 job photo');
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const panelRef = useAutoScroll<HTMLDivElement>(photo);

  const preset = (label: string, pw: number, ph: number, pkb: number | null) => {
    setActivePreset(label);
    setW(pw); setH(ph);
    if (pkb) { setKb(pkb); setUseKb(true); } else setUseKb(false);
  };

  const run = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const canvas = await renderResized(photo, Math.max(1, w), Math.max(1, h), cover, fx, fy, zoom);
      if (useKb) {
        const out = await encodeUnderKB(canvas, Math.max(1, kb));
        setResult(makeResult(out.blob, `${baseName(photo.name)}-${out.width}x${out.height}.jpg`,
          `${out.width}×${out.height} px JPG, under ${kb}KB`, kbNote(out.blob.size, kb, photo.size)));
      } else {
        const blob = await canvasToBlob(canvas, 'image/jpeg', 0.95);
        setResult(makeResult(blob, `${baseName(photo.name)}-${w}x${h}.jpg`, `${w}×${h} px JPG`));
      }
    } finally { setWorking(false); }
  };

  return (<>
    <Dropzone title="Drop your photo here" hint="JPG, PNG, WebP or iPhone HEIC. We resize it on your device and hand it straight back." onFiles={load} />
    <div className="chips">
      {([['300×300 job photo', 300, 300, 100], ['300×80 signature', 300, 80, 60],
        ['Under 100KB', 600, 600, 100], ['Under 50KB', 600, 600, 50]] as [string, number, number, number][]).map(([label, pw, ph, pkb]) => (
        <button key={label} className={'chip' + (activePreset === label ? ' on' : '')}
          onClick={() => preset(label, pw, ph, pkb)}>{label}</button>
      ))}
      <a className="chip" href="/passport-size-photo-maker">Passport size</a>
    </div>
    {busy && <p className="note">{busy}</p>}
    <ErrorBox error={error} />
    {photo && (
      <div className="panel" style={{ marginTop: 22 }} ref={panelRef}>
        <h2>Resize it</h2>
        <PhotoMeta photo={photo} />
        {cover
          ? <CropPreview photo={photo} w={Math.max(1, w)} h={Math.max(1, h)} fx={fx} fy={fy} zoom={zoom} />
          : previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" /></div>}
        <div className="controls">
          <div className="row">
            <label className="field">Width (px)<input type="number" min={1} value={w} onChange={e => setW(+e.target.value)} /></label>
            <label className="field">Height (px)<input type="number" min={1} value={h} onChange={e => setH(+e.target.value)} /></label>
            <label className="field">Max size (KB)<input type="number" min={1} value={kb} disabled={!useKb} onChange={e => setKb(+e.target.value)} /></label>
          </div>
          <label className="check"><input type="checkbox" checked={useKb} onChange={e => setUseKb(e.target.checked)} /> Keep the file under the KB limit</label>
          <label className="check"><input type="checkbox" checked={cover} onChange={e => setCover(e.target.checked)} /> Crop to fill (no stretching)</label>
          {cover && <FocalControls fx={fx} fy={fy} zoom={zoom} setFx={setFx} setFy={setFy} setZoom={setZoom} />}
          <button className="btn" disabled={working} onClick={run}>{working ? 'Working…' : 'Resize photo'}</button>
        </div>
        {result && <ResultPreview result={result} />}
      </div>
    )}
  </>);
}

/** Exact-KB compression page (100 / 50 / 20 KB presets). */
export function ExactKb({ targetKB }: { targetKB: number }) {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const controlsRef = useAutoScroll<HTMLDivElement>(photo);
  const run = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const [c, ctx] = makeCanvas(photo.width, photo.height);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(photo.bitmap, 0, 0);
      const out = await encodeUnderKB(c, targetKB);
      setResult(makeResult(out.blob, `${baseName(photo.name)}-under-${targetKB}kb.jpg`,
        `${out.width}×${out.height} px JPG, under ${targetKB}KB`, kbNote(out.blob.size, targetKB, photo.size)));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Compress to {targetKB}KB</h2>
      <p className="sub">Pick a photo — we squeeze the JPG until it sits under {targetKB}KB, keeping as much quality as the limit allows.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop your photo here" hint="JPG, PNG, WebP or HEIC — converted on your device." onFiles={load} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (
        <div ref={controlsRef}>
          <PhotoMeta photo={photo} />
          {previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" /></div>}
          <button className="btn" disabled={working} onClick={run}>{working ? 'Compressing…' : `Compress under ${targetKB}KB`}</button>
        </div>
      )}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

/** Fixed-spec form photo: exact px, exact KB ceiling, JPG. */
export function FixedSpec({ w, h, kb, cleanWhite, noun }: { w: number; h: number; kb: number; cleanWhite?: boolean; noun: string }) {
  const { photo, error, busy, load } = usePhoto();
  const [fx, setFx] = useState(0.5); const [fy, setFy] = useState(cleanWhite ? 0.5 : 0.35); const [zoom, setZoom] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const controlsRef = useAutoScroll<HTMLDivElement>(photo);
  const run = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const [c, ctx] = makeCanvas(w, h);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      if (cleanWhite) {
        // Fit the whole signature inside, then threshold: paper -> pure
        // white, ink -> darker. Deterministic, no AI involved.
        drawContain(ctx, photo.bitmap, w, h, fx, fy, zoom);
        const img = ctx.getImageData(0, 0, w, h);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const v = lum > 200 ? 255 : Math.max(0, Math.min(255, (lum - 40) * 1.15));
          d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
      } else {
        drawCover(ctx, photo.bitmap, w, h, fx, fy, zoom);
      }
      const out = await encodeUnderKB(c, kb);
      setResult(makeResult(out.blob, `${noun.replace(/\s+/g, '-')}-${w}x${h}.jpg`,
        `${out.width}×${out.height} px JPG, under ${kb}KB`, kbNote(out.blob.size, kb, photo.size)));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Make my {noun}</h2>
      <p className="sub">Exact spec: <strong>{w}×{h} px, JPG, under {kb}KB</strong>{cleanWhite ? ', background cleaned to white' : ''}.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title={`Drop your ${noun} here`} hint="JPG, PNG, WebP or HEIC — done on your device, nothing uploads." onFiles={load} />
      </div>
      {!cleanWhite && (
        <p className="note">⚠ The photo is cropped to a square — keep your face near the middle.
          After uploading, use the Zoom / Move sliders to reposition so nothing important is cut off.</p>
      )}
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (
        <div ref={controlsRef}>
          <PhotoMeta photo={photo} />
          <CropPreview photo={photo} w={w} h={h} fx={fx} fy={fy} zoom={zoom} contain={cleanWhite} cleanWhite={cleanWhite} />
          <div className="controls">
            <FocalControls fx={fx} fy={fy} zoom={zoom} setFx={setFx} setFy={setFy} setZoom={setZoom} />
          </div>
          <button className="btn" disabled={working} onClick={run}>{working ? 'Working…' : `Make ${w}×${h} ${noun}`}</button>
        </div>
      )}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

/** Batch image compressor with a quality slider. */
export function Compressor() {
  const { items, busy, add, remove, clear } = usePhotos();
  const [quality, setQuality] = useState(75);
  const [results, setResults] = useState<Map<number, Result>>(new Map());
  const [working, setWorking] = useState(false);
  const run = async () => {
    setWorking(true);
    const next = new Map<number, Result>();
    for (const item of items) {
      if (!item.photo) continue;
      const [c, ctx] = makeCanvas(item.photo.width, item.photo.height);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(item.photo.bitmap, 0, 0);
      const blob = await canvasToBlob(c, 'image/jpeg', quality / 100);
      next.set(item.id, makeResult(blob, `${baseName(item.photo.name)}-compressed.jpg`,
        `${item.photo.width}×${item.photo.height} px · was ${fmtKB(item.photo.size)}`));
    }
    setResults(next);
    setWorking(false);
  };
  return (
    <div className="panel">
      <h2>Compress photos</h2>
      <p className="sub">Add as many as you like — batch compression, no limit, no upload.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone multiple title="Drop your photos here" hint="JPG, PNG, WebP or HEIC. Output is JPG at the quality you pick." onFiles={add} />
      </div>
      {busy && <p className="note">{busy}</p>}
      {items.length > 0 && (<>
        <div className="controls">
          <label className="field">Quality: {quality}
            <input type="range" min={10} max={95} value={quality} onChange={e => setQuality(+e.target.value)} />
          </label>
          <div className="row">
            <button className="btn" style={{ flex: 1 }} disabled={working} onClick={run}>{working ? 'Compressing…' : `Compress ${plural(items.filter(i => i.photo).length, 'photo')}`}</button>
            <button className="minibtn plain" onClick={() => { clear(); setResults(new Map()); }}>Clear</button>
          </div>
        </div>
        <div className="filelist">
          {items.map(item => (
            <div className="filerow" key={item.id}>
              {item.thumb && <img src={item.thumb} alt="" />}
              <div className="grow">
                <div className="name">{item.file.name}</div>
                <div className="meta">{item.error ?? (item.photo
                  ? `${item.photo.width}×${item.photo.height} · ${fmtKB(item.photo.size)}${results.get(item.id) ? ` → ${fmtKB(results.get(item.id)!.blob.size)}` : ''}`
                  : '')}</div>
              </div>
              {results.get(item.id) && (
                <button className="minibtn" onClick={() => downloadBlob(results.get(item.id)!.blob, results.get(item.id)!.filename)}>Download</button>
              )}
              <button className="minibtn plain" onClick={() => remove(item.id)}>✕</button>
            </div>
          ))}
        </div>
      </>)}
    </div>
  );
}
