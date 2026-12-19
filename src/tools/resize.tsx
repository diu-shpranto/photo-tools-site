import React, { useState } from 'react';
import { Dropzone, usePhoto, usePhotos, ResultPreview, makeResult, PhotoMeta, ErrorBox, CropStage, useCropState, kbNote, plural, sizeChange, useAutoScroll, useResultUrls, type Result } from '../components';
import { makeCanvas, canvasToBlob, encodeUnderKB, drawStretch, renderCropCanvas, baseName, fmtKB, downloadBlob, type CropState } from '../core/image';
import { FORM_PRESETS, FormPresetPicker, type FormPreset } from './jobform';
import { makeZip } from '../core/zip';

type FitMode = 'fill' | 'fit' | 'stretch';

async function renderResized(photo: Parameters<typeof renderCropCanvas>[0], w: number, h: number, mode: FitMode, crop: CropState) {
  if (mode === 'fill') return renderCropCanvas(photo, w, h, crop);
  if (mode === 'fit') return renderCropCanvas(photo, w, h, crop, { contain: true });
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  drawStretch(ctx, photo.bitmap, w, h);
  return c;
}

/** Hero photo resizer: presets + custom px + fit/fill/stretch + exact-KB ceiling. */
export function HeroResizer({ bn }: { bn?: boolean }) {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [w, setW] = useState(300); const [h, setH] = useState(300);
  const [kb, setKb] = useState(100); const [useKb, setUseKb] = useState(true);
  const [mode, setMode] = useState<FitMode>('fill');
  const [lockRatio, setLockRatio] = useState(false);
  const { crop, setCrop, resetCrop } = useCropState(photo, Math.max(1, w), Math.max(1, h), 0.5, mode === 'fit');
  const [activePreset, setActivePreset] = useState('300×300 job photo');
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const panelRef = useAutoScroll<HTMLDivElement>(photo);

  const preset = (label: string, pw: number, ph: number, pkb: number | null) => {
    setActivePreset(label);
    setW(pw); setH(ph);
    if (pkb) { setKb(pkb); setUseKb(true); } else setUseKb(false);
  };
  // Aspect lock keeps the photo's own proportions while typing px.
  const ratio = photo ? photo.width / photo.height : w / Math.max(1, h);
  const setWidth = (v: number) => { setW(v); setActivePreset(''); if (lockRatio && v > 0) setH(Math.max(1, Math.round(v / ratio))); };
  const setHeight = (v: number) => { setH(v); setActivePreset(''); if (lockRatio && v > 0) setW(Math.max(1, Math.round(v * ratio))); };

  const run = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const canvas = await renderResized(photo, Math.max(1, w), Math.max(1, h), mode, crop);
      const compare = (outW: number, outH: number) => ({
        origW: photo.width, origH: photo.height, origSize: photo.size, outW, outH,
        beforeUrl: previewUrl || undefined,
      });
      if (useKb) {
        const out = await encodeUnderKB(canvas, Math.max(1, kb));
        setResult(makeResult(out.blob, `${baseName(photo.name)}-${out.width}x${out.height}.jpg`,
          `${out.width}×${out.height} px JPG, under ${kb}KB`, kbNote(out.blob.size, kb, photo.size),
          compare(out.width, out.height)));
      } else {
        const blob = await canvasToBlob(canvas, 'image/jpeg', 0.95);
        setResult(makeResult(blob, `${baseName(photo.name)}-${w}x${h}.jpg`, `${w}×${h} px JPG`,
          undefined, compare(Math.max(1, w), Math.max(1, h))));
      }
    } finally { setWorking(false); }
  };

  return (<>
    <Dropzone title={bn ? 'এখানে ছবি দিন' : 'Drop your photo here'}
      hint={bn ? 'JPG, PNG, WebP বা iPhone-এর HEIC। আপনার ফোনেই মাপ ঠিক করে ফেরত দেব।' : 'JPG, PNG, WebP or iPhone HEIC. We resize it on your device and hand it straight back.'}
      buttonLabel={bn ? 'ছবি বেছে নিন' : undefined} onFiles={load} />
    <div className="chips">
      {([['300×300 job photo', 300, 300, 100], ['300×80 signature', 300, 80, 60],
        ['Under 100KB', 600, 600, 100], ['Under 50KB', 600, 600, 50],
        ['Under 200KB', 800, 800, 200], ['Under 500KB', 1200, 1200, 500]] as [string, number, number, number][]).map(([label, pw, ph, pkb]) => (
        <button key={label} className={'chip' + (activePreset === label ? ' on' : '')}
          onClick={() => preset(label, pw, ph, pkb)}>{label}</button>
      ))}
      <a className="chip" href="/passport-size-photo-maker">Passport size</a>
      <a className="chip" href="/batch-image-resizer">Many photos? Batch →</a>
    </div>
    {busy && <p className="note">{busy}</p>}
    <ErrorBox error={error} />
    {photo && (
      <div className="panel" style={{ marginTop: 22 }} ref={panelRef}>
        <h2>Resize it</h2>
        <PhotoMeta photo={photo} />
        {mode !== 'stretch'
          ? <CropStage photo={photo} w={Math.max(1, w)} h={Math.max(1, h)} crop={crop} setCrop={setCrop}
              resetCrop={resetCrop} contain={mode === 'fit'} kbLimit={useKb ? kb : null} previewUrl={previewUrl} />
          : previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" />
              <div className="meta">Stretch mode: the whole photo is squeezed to exactly {w}×{h} px — shapes may distort.</div></div>}
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="Framing mode">
            {([['fill', 'Fill — crop to frame'], ['fit', 'Fit — whole photo, white bars'],
              ['stretch', 'Stretch — exact px']] as [FitMode, string][]).map(([m, label]) => (
              <button key={m} className={'chip' + (mode === m ? ' on' : '')} onClick={() => setMode(m)}>{label}</button>
            ))}
          </div>
          <div className="row">
            <label className="field">Width (px)<input type="number" min={1} value={w} onChange={e => setWidth(+e.target.value)} /></label>
            <label className="field">Height (px)<input type="number" min={1} value={h} onChange={e => setHeight(+e.target.value)} /></label>
            <label className="field">Max size (KB)<input type="number" min={1} value={kb} disabled={!useKb} onChange={e => setKb(+e.target.value)} /></label>
          </div>
          <label className="check"><input type="checkbox" checked={lockRatio} onChange={e => setLockRatio(e.target.checked)} />
            Lock aspect ratio (keep the photo's proportions)</label>
          <label className="check"><input type="checkbox" checked={useKb} onChange={e => setUseKb(e.target.checked)} /> Keep the file under the KB limit</label>
          <button className="btn" disabled={working} onClick={run}>{working ? 'Working…' : 'Resize photo'}</button>
        </div>
        {result && <ResultPreview result={result} />}
      </div>
    )}
  </>);
}

/** Exact-KB compression page (100 / 50 / 20 KB presets). */
export function ExactKb({ targetKB, bn }: { targetKB: number; bn?: boolean }) {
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
      const out = await encodeUnderKB(c, targetKB, 0.92);
      setResult(makeResult(out.blob, `${baseName(photo.name)}-under-${targetKB}kb.jpg`,
        `${out.width}×${out.height} px JPG, under ${targetKB}KB`, kbNote(out.blob.size, targetKB, photo.size),
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: out.width, outH: out.height, beforeUrl: previewUrl || undefined }));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>{bn ? `ছবি ${targetKB}KB-এর নিচে করুন` : `Compress to ${targetKB}KB`}</h2>
      <p className="sub">{bn
        ? `ছবি বেছে নিন — ${targetKB}KB-এর নিচে নামিয়ে দেব, quality যতটা রাখা যায় রেখে। ছবি আপনার ফোনেই থাকে, upload হয় না।`
        : `Pick a photo — we squeeze the JPG until it sits under ${targetKB}KB, keeping as much quality as the limit allows.`}</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title={bn ? 'এখানে ছবি দিন' : 'Drop your photo here'}
          hint={bn ? 'JPG, PNG, WebP বা iPhone-এর HEIC — সবই চলবে।' : 'JPG, PNG, WebP or HEIC — converted on your device.'}
          buttonLabel={bn ? 'ছবি বেছে নিন' : undefined} onFiles={load} />
      </div>
      {!bn && (
        <div className="chips">
          {[20, 50, 100, 200, 500].map(v => (
            <a key={v} className={'chip' + (v === targetKB ? ' on' : '')} href={`/compress-image-to-${v}kb`}>Under {v}KB</a>
          ))}
          <a className="chip" href="/batch-image-resizer">Many photos? Batch →</a>
        </div>
      )}
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (
        <div ref={controlsRef}>
          <PhotoMeta photo={photo} />
          {previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" /></div>}
          <button className="btn" disabled={working} onClick={run}>{working ? (bn ? 'কমপ্রেস হচ্ছে…' : 'Compressing…') : (bn ? `${targetKB}KB-এর নিচে করুন` : `Compress under ${targetKB}KB`)}</button>
        </div>
      )}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

/** Fixed-spec form photo: exact px, exact KB ceiling, JPG. */
export function FixedSpec({ cleanWhite, noun, bn }: { w?: number; h?: number; kb?: number; cleanWhite?: boolean; noun: string; bn?: boolean }) {
  const [preset, setPreset] = useState<FormPreset>(FORM_PRESETS[0]);
  const spec = cleanWhite ? preset.signature : preset.photo;
  const { w, h, kb } = spec;
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const { crop, setCrop, resetCrop } = useCropState(photo, w, h, cleanWhite ? 0.5 : 0.35, cleanWhite);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const controlsRef = useAutoScroll<HTMLDivElement>(photo);
  const run = async () => {
    if (!photo) return;
    setWorking(true);
    try {
      const c = renderCropCanvas(photo, w, h, crop, { contain: cleanWhite, cleanWhite });
      const out = await encodeUnderKB(c, kb);
      setResult(makeResult(out.blob, `${noun.replace(/\s+/g, '-')}-${w}x${h}.jpg`,
        `${out.width}×${out.height} px JPG, under ${kb}KB`, kbNote(out.blob.size, kb, photo.size),
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: out.width, outH: out.height, beforeUrl: previewUrl || undefined }));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>{bn ? (cleanWhite ? 'স্বাক্ষর তৈরি করুন' : 'ছবি তৈরি করুন') : `Make my ${noun}`}</h2>
      <p className="sub">{bn
        ? <>{preset.label}-এর জন্য ঠিক মাপ: <strong>{w}×{h} px, JPG, {kb}KB-এর নিচে</strong>{cleanWhite ? ', পেছনের কাগজ সাদা করে দেওয়া হবে' : ''}। ছবি আপনার ফোনেই থাকে, upload হয় না।</>
        : <>Exact spec for {preset.label}: <strong>{w}×{h} px, JPG, under {kb}KB</strong>{cleanWhite ? ', background cleaned to white' : ''}.</>}</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title={bn ? (cleanWhite ? 'এখানে স্বাক্ষরের ছবি দিন' : 'এখানে ছবি দিন') : `Drop your ${noun} here`}
          hint={bn ? 'JPG, PNG, WebP বা iPhone-এর HEIC — সবই চলবে।' : 'JPG, PNG, WebP or HEIC — done on your device, nothing uploads.'}
          buttonLabel={bn ? 'ছবি বেছে নিন' : undefined} onFiles={load} />
      </div>
      <FormPresetPicker preset={preset} setPreset={p => { setPreset(p); setResult(null); }} />
      {!cleanWhite && (
        <p className="note">{bn
          ? '⚠ ছবি চারকোনা করে crop হবে — মুখ মাঝখানের দিকে রাখুন। ছবি দেওয়ার পর frame-এর ভিতরে টেনে ঠিক জায়গায় বসান, যাতে মুখ কেটে না যায়।'
          : '⚠ The photo is cropped to a square — keep your face near the middle. After uploading, drag the photo inside the frame (or use Centre face) so nothing important is cut off.'}</p>
      )}
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (
        <div ref={controlsRef}>
          <PhotoMeta photo={photo} />
          <CropStage photo={photo} w={w} h={h} crop={crop} setCrop={setCrop} resetCrop={resetCrop}
            contain={cleanWhite} cleanWhite={cleanWhite} kbLimit={kb} previewUrl={previewUrl} />
          <button className="btn" disabled={working} onClick={run}>{working ? (bn ? 'তৈরি হচ্ছে…' : 'Working…') : (bn ? `${w}×${h} তৈরি করুন` : `Make ${w}×${h} ${noun}`)}</button>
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
  useResultUrls(results.values());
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
          {results.size > 0 && (
            <div className="row">
              <button className="btn ghost" style={{ flex: 1, marginTop: 0 }} onClick={async () => {
                const entries = [...results.values()].map(r => ({ name: r.filename, blob: r.blob }));
                downloadBlob(await makeZip(entries), 'compressed-photos.zip');
              }}>Download all {plural(results.size, 'file')} (ZIP)</button>
            </div>
          )}
        </div>
        <div className="filelist">
          {items.map(item => (
            <div className="filerow" key={item.id}>
              {item.thumb && <img src={item.thumb} alt="" />}
              <div className="grow">
                <div className="name">{item.file.name}</div>
                <div className="meta">{item.error ?? (item.photo
                  ? <>{item.photo.width}×{item.photo.height} · {fmtKB(item.photo.size)}{results.get(item.id)
                    ? <> → <b>{fmtKB(results.get(item.id)!.blob.size)}</b> · <span className="ok">{sizeChange(item.photo.size, results.get(item.id)!.blob.size)}</span></>
                    : ''}</>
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
