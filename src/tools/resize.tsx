import React, { useState } from 'react';
import { Dropzone, usePhoto, usePhotos, ResultPreview, makeResult, PhotoMeta, ErrorBox, CropStage, useCropState, kbNote, plural, sizeChange, useAutoScroll, useResultUrls, useSavedSettings, type Result } from '../components';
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
  const { settings, setSettings, resetSettings } = useSavedSettings('hero-resizer', {
    w: 300, h: 300, kb: 100, useKb: true, mode: 'fill' as FitMode,
    lockRatio: false, activePreset: '300×300 job photo',
  });
  const { w, h, kb, useKb, mode, lockRatio, activePreset } = settings;
  const patch = (part: Partial<typeof settings>) => setSettings(prev => ({ ...prev, ...part }));
  const setKb = (v: number) => patch({ kb: v });
  const setUseKb = (v: boolean) => patch({ useKb: v });
  const setMode = (v: FitMode) => patch({ mode: v });
  const setLockRatio = (v: boolean) => patch({ lockRatio: v });
  const { crop, setCrop, resetCrop } = useCropState(photo, Math.max(1, w), Math.max(1, h), 0.5, mode === 'fit');
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const panelRef = useAutoScroll<HTMLDivElement>(photo);

  const preset = (label: string, pw: number, ph: number, pkb: number | null) => {
    patch(pkb
      ? { activePreset: label, w: pw, h: ph, kb: pkb, useKb: true }
      : { activePreset: label, w: pw, h: ph, useKb: false });
  };
  // Aspect lock keeps the photo's own proportions while typing px.
  const ratio = photo ? photo.width / photo.height : w / Math.max(1, h);
  const setWidth = (v: number) => patch(lockRatio && v > 0
    ? { w: v, activePreset: '', h: Math.max(1, Math.round(v / ratio)) }
    : { w: v, activePreset: '' });
  const setHeight = (v: number) => patch(lockRatio && v > 0
    ? { h: v, activePreset: '', w: Math.max(1, Math.round(v * ratio)) }
    : { h: v, activePreset: '' });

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
    <Dropzone title={bn ? 'এখানে ছবি দিন' : 'Drop a photo here'}
      hint={bn ? 'JPG, PNG, WebP বা iPhone-এর HEIC। আপনার ফোনেই মাপ ঠিক করে ফেরত দেব।' : 'JPG, PNG, WebP or iPhone photo. We fix it on your phone.'}
      buttonLabel={bn ? 'ছবি বেছে নিন' : undefined} onFiles={load} />
    <div className="chips">
      <span className="popular-label">{bn ? 'সাধারণ মাপ:' : 'Common sizes:'}</span>
      {([['300×300 job photo', 300, 300, 100], ['300×80 signature', 300, 80, 60],
        ['Under 100KB', 600, 600, 100], ['Under 50KB', 600, 600, 50],
        ['Under 200KB', 800, 800, 200], ['Under 500KB', 1200, 1200, 500]] as [string, number, number, number][]).map(([label, pw, ph, pkb]) => (
        <button key={label} className={'chip' + (activePreset === label ? ' on' : '')}
          onClick={() => preset(label, pw, ph, pkb)}>{label}</button>
      ))}
      <a className="chip" href="/passport-size-photo-maker">Passport Photo</a>
      <a className="chip" href="/batch-image-resizer">Many photos? →</a>
    </div>
    {busy && <p className="note">{busy}</p>}
    <ErrorBox error={error} />
    {photo && (
      <div className="panel" style={{ marginTop: 22 }} ref={panelRef}>
        <h2>{bn ? 'ছবির মাপ ঠিক করুন' : 'Resize your photo'}</h2>
        <PhotoMeta photo={photo} />
        {mode !== 'stretch'
          ? <CropStage photo={photo} w={Math.max(1, w)} h={Math.max(1, h)} crop={crop} setCrop={setCrop}
              resetCrop={resetCrop} contain={mode === 'fit'} kbLimit={useKb ? kb : null} previewUrl={previewUrl} />
          : previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" />
              <div className="meta">Stretch: photo is pulled to {w}×{h}. Faces may look long or fat.</div></div>}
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
            Lock aspect ratio (keep shape same)</label>
          <label className="check"><input type="checkbox" checked={useKb} onChange={e => setUseKb(e.target.checked)} /> Keep file under KB limit</label>
          <div className="row">
            <button className="btn" disabled={working} onClick={run}>{working ? 'Working…' : 'Resize photo'}</button>
            <button className="minibtn plain" type="button" onClick={resetSettings}>Reset settings</button>
          </div>
          <p className="note">Your size settings are remembered on this device only.</p>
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
        : `Pick a photo. We make it less than ${targetKB}KB. It will still look good.`}</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title={bn ? 'এখানে ছবি দিন' : 'Drop a photo here'}
          hint={bn ? 'JPG, PNG, WebP বা iPhone-এর HEIC — সবই চলবে।' : 'JPG, PNG, WebP or iPhone photo. Works on your phone.'}
          buttonLabel={bn ? 'ছবি বেছে নিন' : undefined} onFiles={load} />
      </div>
      {!bn && (
        <div className="chips">
          {[20, 50, 100, 200, 500].map(v => (
            <a key={v} className={'chip' + (v === targetKB ? ' on' : '')} href={`/compress-image-to-${v}kb`}>Under {v}KB</a>
          ))}
          <a className="chip" href="/batch-image-resizer">Many photos? →</a>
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

/** Fixed-spec form photo: exact px, right KB ceiling, JPG. */
export function FixedSpec({ cleanWhite, noun, bn }: { w?: number; h?: number; kb?: number; cleanWhite?: boolean; noun: string; bn?: boolean }) {
  const { settings: savedPreset, setSettings: savePreset, resetSettings: resetPreset } =
    useSavedSettings(`form-preset-${noun}`, { presetId: FORM_PRESETS[0].id });
  const preset = FORM_PRESETS.find(p => p.id === savedPreset.presetId) ?? FORM_PRESETS[0];
  const setPreset = (p: FormPreset) => savePreset({ presetId: p.id });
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
      <h2>{bn ? (cleanWhite ? 'স্বাক্ষর তৈরি করুন' : 'ছবি তৈরি করুন') : noun === 'signature' ? 'Signature' : 'Job photo'}</h2>
      <p className="sub">{bn
        ? <>{preset.label}-এর জন্য ঠিক মাপ: <strong>{w}×{h} px, JPG, {kb}KB-এর নিচে</strong>{cleanWhite ? ', পেছনের কাগজ সাদা করে দেওয়া হবে' : ''}। ছবি আপনার ফোনেই থাকে, upload হয় না।</>
        : <>Size for {preset.label}: <strong>{w}×{h} px, JPG, under {kb}KB</strong>{cleanWhite ? ', back made white' : ''}.</>}</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title={bn ? (cleanWhite ? 'এখানে স্বাক্ষরের ছবি দিন' : 'এখানে ছবি দিন') : `Drop your ${noun} here`}
          hint={bn ? 'JPG, PNG, WebP বা iPhone-এর HEIC — সবই চলবে।' : 'JPG, PNG, WebP or iPhone photo. Your photo stays on your phone.'}
          buttonLabel={bn ? 'ছবি বেছে নিন' : undefined} onFiles={load} />
      </div>
      <FormPresetPicker preset={preset} setPreset={p => { setPreset(p); setResult(null); }} />
      <p className="note">Form choice is remembered on this device. <button className="minibtn plain" type="button"
        onClick={() => { resetPreset(); setResult(null); }}>Reset settings</button></p>
      {!cleanWhite && (
        <p className="note">{bn
          ? 'ছবি চারকোনা করে crop হবে — মুখ মাঝখানের দিকে রাখুন। ছবি দেওয়ার পর frame-এর ভিতরে টেনে ঠিক জায়গায় বসান, যাতে মুখ কেটে না যায়।'
          : 'Photo will be square. Keep your face in the middle. Drag the photo in the frame so your face is not cut.'}</p>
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
  const { settings: savedQ, setSettings: saveQ, resetSettings: resetQ } =
    useSavedSettings('compressor', { quality: 75 });
  const quality = savedQ.quality;
  const setQuality = (v: number) => saveQ({ quality: v });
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
      <h2>Make photos small</h2>
      <p className="sub">Add many photos. No limit. Photo stays on your phone.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone multiple title="Drop photos here" hint="JPG, PNG, WebP or iPhone photo. You get JPG files." onFiles={add} />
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
            <button className="minibtn plain" type="button" onClick={resetQ}>Reset settings</button>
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
