import React, { useState } from 'react';
import { Dropzone, usePhotos, makeResult, plural, sizeChange, useAutoScroll, useResultUrls, CustomSizeFields, sizeError, kbError, ErrorBox, type Result } from '../components';
import {
  makeCanvas, canvasToBlob, encodeUnderKB, drawStretch, drawCover, drawContain,
  baseName, fmtKB, downloadBlob, type LoadedImage,
} from '../core/image';
import { makeZip } from '../core/zip';

type Mode = 'resize' | 'exactkb' | 'convert';
type Fmt = 'image/jpeg' | 'image/png' | 'image/webp';
type Fit = 'fill' | 'fit' | 'stretch';
const EXT: Record<Fmt, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

interface BatchResult extends Result { outW: number; outH: number }
type Status = 'waiting' | 'processing' | 'done' | 'failed';
const STATUS_LABEL: Record<Status, string> = {
  waiting: 'Waiting', processing: 'Processing…', done: 'Done', failed: 'Failed',
};

async function processOne(
  photo: LoadedImage, mode: Mode,
  opts: { w: number; h: number; fit: Fit; kb: number; fmt: Fmt; quality: number },
): Promise<BatchResult> {
  const base = baseName(photo.name);
  if (mode === 'exactkb') {
    const [c, ctx] = makeCanvas(photo.width, photo.height);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(photo.bitmap, 0, 0);
    const out = await encodeUnderKB(c, Math.max(1, opts.kb), 0.92);
    return {
      ...makeResult(out.blob, `${base}-under-${opts.kb}kb.jpg`, `${out.width}×${out.height} px JPG, under ${opts.kb}KB`),
      outW: out.width, outH: out.height,
    };
  }
  if (mode === 'convert') {
    const [c, ctx] = makeCanvas(photo.width, photo.height);
    if (opts.fmt === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(photo.bitmap, 0, 0);
    const blob = await canvasToBlob(c, opts.fmt, opts.fmt === 'image/png' ? undefined : opts.quality / 100);
    return {
      ...makeResult(blob, `${base}.${EXT[opts.fmt]}`, `${photo.width}×${photo.height} px ${EXT[opts.fmt].toUpperCase()}`),
      outW: photo.width, outH: photo.height,
    };
  }
  // resize
  const w = Math.max(1, Math.round(opts.w)), h = Math.max(1, Math.round(opts.h));
  const [c, ctx] = makeCanvas(w, h);
  if (opts.fmt === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
  if (opts.fit === 'fill') drawCover(ctx, photo.bitmap, w, h);
  else if (opts.fit === 'fit') drawContain(ctx, photo.bitmap, w, h);
  else drawStretch(ctx, photo.bitmap, w, h);
  if (opts.kb > 0) {
    const out = await encodeUnderKB(c, opts.kb);
    return {
      ...makeResult(out.blob, `${base}-${out.width}x${out.height}.jpg`, `${out.width}×${out.height} px JPG, under ${opts.kb}KB`),
      outW: out.width, outH: out.height,
    };
  }
  const blob = await canvasToBlob(c, opts.fmt, opts.fmt === 'image/png' ? undefined : opts.quality / 100);
  return {
    ...makeResult(blob, `${base}-${w}x${h}.${EXT[opts.fmt]}`, `${w}×${h} px ${EXT[opts.fmt].toUpperCase()}`),
    outW: w, outH: h,
  };
}

/** Batch resize / exact-KB / convert with per-file results + ZIP download. */
export function BatchResizer() {
  const { items, busy, add, remove, clear } = usePhotos();
  const [mode, setMode] = useState<Mode>('exactkb');
  const [w, setW] = useState(300); const [h, setH] = useState(300);
  const [fit, setFit] = useState<Fit>('fill');
  const [kb, setKb] = useState(100);
  const [useKb, setUseKb] = useState(true);
  const [fmt, setFmt] = useState<Fmt>('image/jpeg');
  const [quality, setQuality] = useState(90);
  const [lockRatio, setLockRatio] = useState(false);
  const [results, setResults] = useState<Map<number, BatchResult>>(new Map());
  const [status, setStatus] = useState<Map<number, Status>>(new Map());
  const [errors, setErrors] = useState<Map<number, string>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [working, setWorking] = useState('');
  const [zipping, setZipping] = useState(false);
  const customErr = mode === 'resize'
    ? (sizeError(w, h) || (useKb ? kbError(kb) : ''))
    : mode === 'exactkb' ? kbError(kb) : '';
  useResultUrls(results.values());
  const listRef = useAutoScroll<HTMLDivElement>(items.length > 0 ? items.length : null);
  const usable = items.filter(i => i.photo);
  const ratio = usable[0]?.photo
    ? usable[0].photo.width / usable[0].photo.height : w / Math.max(1, h);
  const setCustomW = (v: number) => {
    setW(v);
    if (lockRatio && v > 0) setH(Math.max(1, Math.round(v / ratio)));
  };
  const setCustomH = (v: number) => {
    setH(v);
    if (lockRatio && v > 0) setW(Math.max(1, Math.round(v * ratio)));
  };

  // Sequential processing: one photo at a time keeps memory low on phones.
  // A failure marks that photo failed and the batch continues; retry re-runs
  // only the failed ones.
  const run = async (onlyIds?: number[]) => {
    if (customErr || working) return;
    const queue = usable.filter(i => !onlyIds || onlyIds.includes(i.id));
    if (!queue.length) return;
    const nextResults = new Map(onlyIds ? results : []);
    const nextStatus = new Map(status);
    const nextErrors = new Map(errors);
    if (!onlyIds) { nextStatus.clear(); nextErrors.clear(); }
    queue.forEach(i => { nextStatus.set(i.id, 'waiting'); nextErrors.delete(i.id); });
    setResults(new Map(nextResults));
    setStatus(new Map(nextStatus));
    setErrors(new Map(nextErrors));
    let done = 0;
    setProgress({ done: 0, total: queue.length });
    for (const item of queue) {
      setWorking(`Processing ${done + 1} of ${queue.length}…`);
      nextStatus.set(item.id, 'processing');
      setStatus(new Map(nextStatus));
      // Yield so the progress bar paints between heavy encodes.
      await new Promise(r => setTimeout(r, 0));
      try {
        nextResults.set(item.id, await processOne(item.photo!, mode,
          { w, h, fit, kb: mode === 'exactkb' ? kb : useKb ? kb : 0, fmt, quality }));
        nextStatus.set(item.id, 'done');
      } catch (err) {
        nextResults.delete(item.id);
        nextStatus.set(item.id, 'failed');
        nextErrors.set(item.id, err instanceof Error ? err.message : 'Sorry, this photo could not be processed.');
        setErrors(new Map(nextErrors));
      }
      done++;
      setProgress({ done, total: queue.length });
      setResults(new Map(nextResults));
      setStatus(new Map(nextStatus));
    }
    setWorking('');
  };

  const failedIds = usable.filter(i => status.get(i.id) === 'failed').map(i => i.id);

  const removeItem = (id: number) => {
    remove(id);
    setResults(prev => { const n = new Map(prev); n.delete(id); return n; });
    setStatus(prev => { const n = new Map(prev); n.delete(id); return n; });
    setErrors(prev => { const n = new Map(prev); n.delete(id); return n; });
  };

  const clearAll = () => {
    clear();
    setResults(new Map()); setStatus(new Map()); setErrors(new Map()); setProgress(null);
  };

  const downloadAll = async () => {
    const entries = [...results.values()];
    if (!entries.length) return;
    setZipping(true);
    try {
      const seen = new Map<string, number>();
      const named = entries.map(r => {
        const n = (seen.get(r.filename) ?? 0) + 1;
        seen.set(r.filename, n);
        return { name: n === 1 ? r.filename : r.filename.replace(/(\.[^.]+)$/, `-${n}$1`), blob: r.blob };
      });
      downloadBlob(await makeZip(named), 'photoresizex-batch.zip');
    } finally { setZipping(false); }
  };

  const totalOrig = usable.reduce((s, i) => s + i.photo!.size, 0);
  const totalOut = [...results.values()].reduce((s, r) => s + r.blob.size, 0);

  return (
    <div className="panel">
      <h2>Batch image resizer</h2>
      <p className="sub">Add many photos, pick one target for all of them — right size, right KB, or a new format.
        Every result is previewed with its size, and the whole batch downloads as one ZIP. Photo stays on your phone.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone multiple title="Drop photos here"
          hint="JPG, PNG, WebP or iPhone HEIC — as many as your device can hold." onFiles={add} />
      </div>
      {busy && <p className="note">{busy}</p>}
      {items.length > 0 && (<>
        <div className="controls" ref={listRef}>
          <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="Batch mode">
            {([['resize', 'Resize to px'], ['exactkb', 'Exact KB'], ['convert', 'Convert format']] as [Mode, string][]).map(([m, label]) => (
              <button key={m} className={'chip' + (mode === m ? ' on' : '')}
                onClick={() => { setMode(m); setResults(new Map()); setStatus(new Map()); setErrors(new Map()); setProgress(null); }}>{label}</button>
            ))}
          </div>

          {mode === 'resize' && (<>
            <div className="chips" style={{ marginTop: 0 }}>
              {([['300×300 job photo', 300, 300], ['300×80 signature', 300, 80],
                ['1080×1080 post', 1080, 1080], ['1280×720 thumbnail', 1280, 720]] as [string, number, number][]).map(([label, pw, ph]) => (
                <button key={label} className={'chip' + (w === pw && h === ph ? ' on' : '')}
                  onClick={() => { setW(pw); setH(ph); }}>{label}</button>
              ))}
            </div>
            <CustomSizeFields w={w} h={h} onW={setCustomW} onH={setCustomH}
              lock={lockRatio} onLock={setLockRatio} />
            <div className="row">
              <label className="field">Framing
                <select value={fit} onChange={e => setFit(e.target.value as Fit)} aria-label="Framing">
                  <option value="fill">Fill — crop to frame</option>
                  <option value="fit">Fit — whole photo, white bars</option>
                  <option value="stretch">Stretch — exact px, may distort</option>
                </select></label>
            </div>
            <div className="row">
              <label className="check"><input type="checkbox" checked={useKb} onChange={e => setUseKb(e.target.checked)} />
                Also keep each file under</label>
              <label className="field">Max size (KB)<input type="number" min={5} max={10240} value={kb || ''} disabled={!useKb} aria-label="Custom max size in KB" onChange={e => setKb(+e.target.value)} /></label>
              <span className="note" style={{ marginTop: 0 }}>{useKb ? 'You get JPG when KB limit is on.' : ''}</span>
            </div>
          </>)}

          {mode === 'exactkb' && (<>
            <div className="chips" style={{ marginTop: 0 }}>
              {[20, 50, 100, 200, 500].map(v => (
                <button key={v} className={'chip' + (kb === v ? ' on' : '')} onClick={() => setKb(v)}>Under {v}KB</button>
              ))}
            </div>
            <CustomSizeFields kb={kb} onKb={setKb} />
            <p className="note">Dimensions stay as they are unless the KB target forces a shrink. Output is JPG.</p>
          </>)}

          {mode !== 'exactkb' && !(mode === 'resize' && useKb) && (
            <div className="row">
              <div className="chips" style={{ marginTop: 0 }}>
                {(['image/jpeg', 'image/png', 'image/webp'] as Fmt[]).map(f => (
                  <button key={f} className={'chip' + (fmt === f ? ' on' : '')} onClick={() => setFmt(f)}>To {EXT[f].toUpperCase()}</button>
                ))}
              </div>
              {fmt !== 'image/png' && (
                <label className="field">Quality: {quality}
                  <input type="range" min={10} max={100} value={quality} onChange={e => setQuality(+e.target.value)} /></label>
              )}
            </div>
          )}
          {fmt === 'image/png' && mode !== 'exactkb' && (
            <p className="note">PNG files are usually much larger than JPG — often 5–10× the size. That is normal; PNG keeps every pixel exactly.</p>
          )}

          <ErrorBox error={customErr} />
          <div className="row">
            <button className="btn" style={{ flex: 1 }} disabled={!!working || !usable.length || !!customErr} onClick={() => run()}>
              {working || `Process ${plural(usable.length, 'photo')}`}
            </button>
            <button className="minibtn plain" disabled={!!working} onClick={clearAll}>Clear all</button>
          </div>
          {progress && (
            <div className="ocrprogress" role="progressbar" aria-valuemin={0}
              aria-valuemax={progress.total} aria-valuenow={progress.done}
              aria-label={`Processed ${progress.done} of ${progress.total} photos`}>
              <div className="bar"><i style={{ width: `${Math.round(progress.done / progress.total * 100)}%` }} /></div>
              <p className="note" style={{ marginTop: 6 }} role="status">
                {working
                  ? `Processing ${Math.min(progress.done + 1, progress.total)} of ${progress.total} ${progress.total === 1 ? 'photo' : 'photos'}…`
                  : `Processed ${progress.done} of ${progress.total} ${progress.total === 1 ? 'photo' : 'photos'}${failedIds.length ? ` · ${plural(failedIds.length, 'photo')} failed` : ''}`}
              </p>
            </div>
          )}
          {!working && failedIds.length > 0 && (
            <div className="row">
              <button className="btn ghost" style={{ flex: 1, marginTop: 0 }} onClick={() => run(failedIds)}>
                Retry {plural(failedIds.length, 'failed photo')}
              </button>
            </div>
          )}
          {results.size > 0 && (
            <div className="row">
              <button className="btn ghost" style={{ flex: 1, marginTop: 0 }} disabled={zipping} onClick={downloadAll}>
                {zipping ? 'Zipping…' : `Download all ${plural(results.size, 'file')} (ZIP)`}
              </button>
            </div>
          )}
          {results.size >= usable.length && usable.length > 0 && (
            <p className="note" role="status">Batch total: {fmtKB(totalOrig)} → {fmtKB(totalOut)} · {sizeChange(totalOrig, totalOut)}</p>
          )}
        </div>
        <div className="filelist batchgrid">
          {items.map(item => {
            const r = results.get(item.id);
            const st: Status | undefined = item.error ? 'failed' : status.get(item.id);
            return (
              <div className="filerow batchcard" key={item.id}>
                <img src={r?.url ?? item.thumb} alt="" />
                <div className="grow">
                  <div className="name" title={item.file.name}>{item.file.name}</div>
                  <div className="meta">{item.error ?? errors.get(item.id) ?? (item.photo
                    ? r
                      ? <>{item.photo.width}×{item.photo.height} · {fmtKB(item.photo.size)} → <b>{r.outW}×{r.outH} · {fmtKB(r.blob.size)}</b> · <span className="ok">{sizeChange(item.photo.size, r.blob.size)}</span></>
                      : `${item.photo.width}×${item.photo.height} · ${fmtKB(item.photo.size)}`
                    : '')}</div>
                  {st && <div className={'bstatus st-' + st} role="status">{STATUS_LABEL[st]}</div>}
                </div>
                <div className="batchactions">
                  {r && <button className="minibtn" onClick={() => downloadBlob(r.blob, r.filename)}>Download</button>}
                  {st === 'failed' && (
                    <button className="minibtn" disabled={!!working}
                      onClick={() => item.photo ? run([item.id]) : (removeItem(item.id), add([item.file]))}>Retry</button>
                  )}
                  <button className="minibtn plain" aria-label={`Remove ${item.file.name}`}
                    disabled={!!working} onClick={() => removeItem(item.id)}>✕</button>
                </div>
              </div>
            );
          })}
        </div>
      </>)}
    </div>
  );
}
