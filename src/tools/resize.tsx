import React, { useEffect, useState } from 'react';
import { Dropzone, usePhoto, usePhotos, ResultPreview, makeResult, PhotoMeta, ErrorBox, CropStage, useCropState, kbNote, plural, sizeChange, useAutoScroll, useResultUrls, useSavedSettings, CustomSizeFields, sizeError, kbError, type Result } from '../components';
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
export function HeroResizer() {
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
    ? { w: v, activePreset: 'Custom size', h: Math.max(1, Math.round(v / ratio)) }
    : { w: v, activePreset: 'Custom size' });
  const setHeight = (v: number) => patch(lockRatio && v > 0
    ? { h: v, activePreset: 'Custom size', w: Math.max(1, Math.round(v * ratio)) }
    : { h: v, activePreset: 'Custom size' });
  const customErr = sizeError(w, h) || (useKb ? kbError(kb) : '');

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
    <Dropzone title="Drop a photo here"
      hint="JPG, PNG, WebP or iPhone photo. We fix it on your phone."
      onFiles={load} />
    <div className="chips">
      <span className="popular-label">Common sizes:</span>
      {([['300×300 job photo', 300, 300, 100], ['300×80 signature', 300, 80, 60],
        ['Under 100KB', 600, 600, 100], ['Under 50KB', 600, 600, 50],
        ['Under 200KB', 800, 800, 200], ['Under 500KB', 1200, 1200, 500]] as [string, number, number, number][]).map(([label, pw, ph, pkb]) => (
        <button key={label} className={'chip' + (activePreset === label ? ' on' : '')}
          onClick={() => preset(label, pw, ph, pkb)}>{label}</button>
      ))}
      <button className={'chip' + (activePreset === 'Custom size' ? ' on' : '')}
        onClick={() => patch({ activePreset: 'Custom size' })}>Custom size</button>
      <a className="chip" href="/passport-size-photo-maker">Passport Photo</a>
      <a className="chip" href="/batch-image-resizer">Many photos? →</a>
    </div>
    {busy && <p className="note">{busy}</p>}
    <ErrorBox error={error} />
    {photo && (
      <div className="panel" style={{ marginTop: 22 }} ref={panelRef}>
        <h2>Resize your photo</h2>
        <PhotoMeta photo={photo} />
        {mode !== 'stretch'
          ? <CropStage photo={photo} w={Math.min(8000, Math.max(10, w || 10))} h={Math.min(8000, Math.max(10, h || 10))} crop={crop} setCrop={setCrop}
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
          {activePreset === 'Custom size' ? (<>
          <CustomSizeFields w={w} h={h} onW={setWidth} onH={setHeight}
            kb={kb} onKb={v => { setKb(v); patch({ activePreset: 'Custom size' }); }} kbDisabled={!useKb}
            lock={lockRatio} onLock={setLockRatio} />
          <label className="check"><input type="checkbox" checked={useKb} onChange={e => setUseKb(e.target.checked)} /> Keep file under KB limit</label>
          </>) : (
            <p className="note" style={{ marginTop: 0 }}>Size: <strong>{w}×{h} px{useKb ? `, under ${kb}KB` : ''}</strong> ({activePreset}).
              Need a different size? Press “Custom size” above.</p>
          )}
          <ErrorBox error={customErr} />
          <div className="row">
            <button className="btn" disabled={working || !!customErr} onClick={run}>{working ? 'Working…' : 'Resize photo'}</button>
            <button className="minibtn plain" type="button" onClick={resetSettings}>Reset settings</button>
          </div>
          <p className="note">Your size settings are remembered on this device only.</p>
        </div>
        {result && <ResultPreview result={result} />}
      </div>
    )}
  </>);
}

/** Exact-KB compression page (presets, or custom-first for any KB). */
export function ExactKb({ targetKB, customFirst }:
  { targetKB: number; customFirst?: boolean }) {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [customKb, setCustomKb] = useState(customFirst ? 75 : 0);
  const [useCustom, setUseCustom] = useState(!!customFirst);
  const effKB = useCustom ? customKb : targetKB;
  const customErr = useCustom ? kbError(customKb) : '';
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const controlsRef = useAutoScroll<HTMLDivElement>(photo);
  const run = async () => {
    if (!photo || customErr) return;
    setWorking(true);
    try {
      const [c, ctx] = makeCanvas(photo.width, photo.height);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(photo.bitmap, 0, 0);
      const out = await encodeUnderKB(c, effKB, 0.92);
      const unreachable = out.blob.size > effKB * 1000;
      setResult(makeResult(out.blob, `${baseName(photo.name)}-under-${effKB}kb.jpg`,
        `${out.width}×${out.height} px JPG, ${fmtKB(out.blob.size)}`,
        unreachable
          ? `Could not reach ${effKB}KB with acceptable quality — the smallest we could make is ${fmtKB(out.blob.size)}. Try a bigger KB target.`
          : kbNote(out.blob.size, effKB, photo.size),
        { origW: photo.width, origH: photo.height, origSize: photo.size, outW: out.width, outH: out.height, beforeUrl: previewUrl || undefined }));
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>{customFirst ? 'Custom KB compressor' : `Compress to ${targetKB}KB`}</h2>
      <p className="sub">{customFirst
        ? 'Choose your target file size. Compress to any KB you need — type the number, pick a photo, download. Your photo stays on your phone.'
        : `Pick a photo. We make it less than ${targetKB}KB. It will still look good.`}</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop a photo here"
          hint="JPG, PNG, WebP or iPhone photo. Works on your phone."
          onFiles={load} />
      </div>
      {(
        <div className="chips">
          {[20, 50, 100, 200, 500].map(v => (
            <a key={v} className={'chip' + (!useCustom && v === targetKB ? ' on' : '')} href={`/compress-image-to-${v}kb`}>Under {v}KB</a>
          ))}
          <button type="button" className={'chip' + (useCustom ? ' on' : '')}
            onClick={() => { setUseCustom(true); if (!customKb) setCustomKb(75); }}>Custom size</button>
          <a className="chip" href="/batch-image-resizer">Many photos? →</a>
        </div>
      )}
      {useCustom && (
        <div className="controls">
          <CustomSizeFields kb={customKb} onKb={setCustomKb} />
          <ErrorBox error={customErr} />
        </div>
      )}
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (
        <div ref={controlsRef}>
          <PhotoMeta photo={photo} />
          {previewUrl && <div className="preview"><img src={previewUrl} alt="Your photo" /></div>}
          <p className="note">To reach {effKB}KB the photo's pixel size may also shrink a little
            (for example 1600×1200 → 1280×960). If your form needs exact pixels too, use the resizer on the home page.</p>
          <button className="btn" disabled={working || !!customErr} onClick={run}>{working ? 'Compressing…' : `Compress under ${effKB}KB`}</button>
        </div>
      )}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

/** Fixed-spec form photo: exact px, right KB ceiling, JPG. */
export function FixedSpec({ cleanWhite, noun }: { w?: number; h?: number; kb?: number; cleanWhite?: boolean; noun: string }) {
  const { settings: savedPreset, setSettings: savePreset, resetSettings: resetPreset } =
    useSavedSettings(`form-preset-${noun}`, {
      presetId: FORM_PRESETS[0].id, useCustom: false,
      cw: cleanWhite ? 300 : 300, ch: cleanWhite ? 80 : 300, ckb: cleanWhite ? 60 : 100,
    });
  const preset = FORM_PRESETS.find(p => p.id === savedPreset.presetId) ?? FORM_PRESETS[0];
  const setPreset = (p: FormPreset) =>
    savePreset(prev => ({ ...prev, presetId: p.id, useCustom: false }));
  const presetSpec = cleanWhite ? preset.signature : preset.photo;
  const spec = savedPreset.useCustom
    ? { w: savedPreset.cw, h: savedPreset.ch, kb: savedPreset.ckb }
    : presetSpec;
  const { w, h, kb } = spec;
  const customErr = savedPreset.useCustom ? (sizeError(w, h) || kbError(kb)) : '';
  const cropW = Math.min(8000, Math.max(10, w || 10));
  const cropH = Math.min(8000, Math.max(10, h || 10));
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const { crop, setCrop, resetCrop } = useCropState(photo, cropW, cropH, cleanWhite ? 0.5 : 0.35, cleanWhite);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const controlsRef = useAutoScroll<HTMLDivElement>(photo);
  const run = async () => {
    if (!photo || customErr) return;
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
      <h2>{noun === 'signature' ? 'Signature' : 'Job photo'}</h2>
      <p className="sub"><>{savedPreset.useCustom ? 'Custom size' : `Size for ${preset.label}`}: <strong>{w}×{h} px, JPG, under {kb}KB</strong>{cleanWhite ? ', back made white' : ''}.</></p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title={`Drop your ${noun} here`}
          hint="JPG, PNG, WebP or iPhone photo. Your photo stays on your phone."
          onFiles={load} />
      </div>
      <FormPresetPicker preset={preset} setPreset={p => { setPreset(p); setResult(null); }} />
      <div className="chips" style={{ marginTop: 10 }}>
        <button type="button" aria-pressed={savedPreset.useCustom}
          className={'chip' + (savedPreset.useCustom ? ' on' : '')}
          onClick={() => {
            savePreset(prev => ({ ...prev, useCustom: !prev.useCustom,
              ...(prev.useCustom || prev.cw ? {} : { cw: presetSpec.w, ch: presetSpec.h, ckb: presetSpec.kb }) }));
            setResult(null);
          }}>Custom size</button>
        {savedPreset.useCustom && <span className="note" style={{ marginTop: 0 }}>
          Your form asks a different size? Type it here.</span>}
      </div>
      {savedPreset.useCustom && (
        <div className="controls">
          <CustomSizeFields w={savedPreset.cw} h={savedPreset.ch} kb={savedPreset.ckb}
            onW={v => savePreset(prev => ({ ...prev, cw: v }))}
            onH={v => savePreset(prev => ({ ...prev, ch: v }))}
            onKb={v => savePreset(prev => ({ ...prev, ckb: v }))} />
          <ErrorBox error={customErr} />
        </div>
      )}
      <p className="note">Form choice is remembered on this device. <button className="minibtn plain" type="button"
        onClick={() => { resetPreset(); setResult(null); }}>Reset settings</button></p>
      {!cleanWhite && (
        <p className="note">Photo will be square. Keep your face in the middle. Drag the photo in the frame so your face is not cut.</p>
      )}
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (
        <div ref={controlsRef}>
          <PhotoMeta photo={photo} />
          <CropStage photo={photo} w={cropW} h={cropH} crop={crop} setCrop={setCrop} resetCrop={resetCrop}
            contain={cleanWhite} cleanWhite={cleanWhite} kbLimit={kb} previewUrl={previewUrl} />
          <button className="btn" disabled={working || !!customErr} onClick={run}>{working ? 'Working…' : `Make ${w}×${h} ${noun}`}</button>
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
    useSavedSettings('compressor', { quality: 75, useKb: false, kb: 100 });
  const quality = savedQ.quality;
  const setQuality = (v: number) => saveQ(prev => ({ ...prev, quality: v }));
  const customErr = savedQ.useKb ? kbError(savedQ.kb) : '';
  const [results, setResults] = useState<Map<number, Result>>(new Map());
  useResultUrls(results.values());
  const [working, setWorking] = useState(false);
  const [estimate, setEstimate] = useState('');
  // Estimate from the first photo at the chosen quality, scaled to the batch.
  useEffect(() => {
    const usable = items.filter(i => i.photo);
    if (!usable.length || savedQ.useKb) { setEstimate(''); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      const first = usable[0].photo!;
      const scale = Math.min(1, 800 / Math.max(first.width, first.height));
      const [c, ctx] = makeCanvas(first.width * scale, first.height * scale);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      drawStretch(ctx, first.bitmap, c.width, c.height);
      const blob = await canvasToBlob(c, 'image/jpeg', quality / 100);
      if (cancelled) return;
      const perPhoto = blob.size / (scale * scale);
      const totalIn = usable.reduce((s, i) => s + i.photo!.size, 0);
      const ratio = Math.min(1.5, perPhoto / Math.max(1, first.size));
      setEstimate(`About ${fmtKB(Math.round(totalIn * ratio))} total at quality ${quality} (was ${fmtKB(totalIn)}) — estimate, exact sizes show after compressing.`);
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [items, quality, savedQ.useKb]);
  const run = async () => {
    if (customErr) return;
    setWorking(true);
    const next = new Map<number, Result>();
    for (const item of items) {
      if (!item.photo) continue;
      const [c, ctx] = makeCanvas(item.photo.width, item.photo.height);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(item.photo.bitmap, 0, 0);
      if (savedQ.useKb) {
        const out = await encodeUnderKB(c, savedQ.kb, 0.92);
        next.set(item.id, makeResult(out.blob, `${baseName(item.photo.name)}-under-${savedQ.kb}kb.jpg`,
          `${out.width}×${out.height} px JPG, under ${savedQ.kb}KB · was ${fmtKB(item.photo.size)}`));
      } else {
        const blob = await canvasToBlob(c, 'image/jpeg', quality / 100);
        next.set(item.id, makeResult(blob, `${baseName(item.photo.name)}-compressed.jpg`,
          `${item.photo.width}×${item.photo.height} px · was ${fmtKB(item.photo.size)}`));
      }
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
            <input type="range" min={10} max={95} value={quality} disabled={savedQ.useKb} onChange={e => setQuality(+e.target.value)} />
          </label>
          {estimate && <p className="note" role="status" style={{ marginTop: 0 }}>{estimate}</p>}
          <label className="check"><input type="checkbox" checked={savedQ.useKb}
            onChange={e => saveQ(prev => ({ ...prev, useKb: e.target.checked }))} />
            Custom size — each photo under a KB limit</label>
          {savedQ.useKb && (<>
            <CustomSizeFields kb={savedQ.kb} onKb={v => saveQ(prev => ({ ...prev, kb: v }))} />
            <ErrorBox error={customErr} />
          </>)}
          <div className="row">
            <button className="btn" style={{ flex: 1 }} disabled={working || !!customErr} onClick={run}>{working ? 'Compressing…' : `Compress ${plural(items.filter(i => i.photo).length, 'photo')}`}</button>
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
