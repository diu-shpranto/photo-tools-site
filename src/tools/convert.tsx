import React, { useEffect, useState } from 'react';
import { Dropzone, usePhotos, makeResult, plural, sizeChange, useAutoScroll, useResultUrls, type Result } from '../components';
import { makeCanvas, canvasToBlob, drawStretch, baseName, fmtKB, downloadBlob } from '../core/image';
import { imagesToPdf } from '../core/pdf';
import { makeZip } from '../core/zip';

type Fmt = 'image/jpeg' | 'image/png' | 'image/webp';
const EXT: Record<Fmt, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Batch format conversion. `fixed` locks the output format; otherwise user picks. */
export function FormatConvert({ fixed, title, hint }: { fixed?: Fmt; title: string; hint: string }) {
  const { items, busy, add, remove, clear } = usePhotos();
  const [fmt, setFmt] = useState<Fmt>(fixed ?? 'image/webp');
  const [results, setResults] = useState<Map<number, Result>>(new Map());
  useResultUrls(results.values());
  const [working, setWorking] = useState(false);
  const listRef = useAutoScroll<HTMLDivElement>(items.length > 0 ? items.length : null);
  const out = fixed ?? fmt;
  const run = async () => {
    setWorking(true);
    const next = new Map<number, Result>();
    for (const item of items) {
      if (!item.photo) continue;
      const [c, ctx] = makeCanvas(item.photo.width, item.photo.height);
      if (out === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(item.photo.bitmap, 0, 0);
      const blob = await canvasToBlob(c, out, out === 'image/png' ? undefined : 0.92);
      next.set(item.id, makeResult(blob, `${baseName(item.photo.name)}.${EXT[out]}`,
        `${item.photo.width}×${item.photo.height} px ${EXT[out].toUpperCase()}`));
    }
    setResults(next);
    setWorking(false);
  };
  return (
    <div className="panel">
      <h2>{title}</h2>
      <p className="sub">{hint}</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone multiple title="Drop photos here" hint="Many photos at once on your phone — no queue, no account." onFiles={add} />
      </div>
      {busy && <p className="note">{busy}</p>}
      {title.includes('HEIC') && items.some(i => /\.jpe?g$/i.test(i.file.name) || i.file.type === 'image/jpeg') && (
        <p className="note" role="status">Note: one of these files is already JPG — it does not need converting, but converting it again does no harm.</p>
      )}
      {out === 'image/png' && (
        <p className="note">Heads up: PNG files are usually much larger than JPG — often 5–10× the size.
          That is normal; PNG keeps every pixel exactly.</p>
      )}
      {items.length > 0 && (<>
        <div className="controls" ref={listRef}>
          {!fixed && (
            <div className="chips" style={{ marginTop: 0 }}>
              {(['image/webp', 'image/jpeg', 'image/png'] as Fmt[]).map(f => (
                <button key={f} className={'chip' + (fmt === f ? ' on' : '')} onClick={() => setFmt(f)}>To {EXT[f].toUpperCase()}</button>
              ))}
            </div>
          )}
          <div className="row">
            <button className="btn" style={{ flex: 1 }} disabled={working} onClick={run}>
              {working ? 'Converting…' : `Convert ${plural(items.filter(i => i.photo).length, 'photo')} to ${EXT[out].toUpperCase()}`}
            </button>
            <button className="minibtn plain" onClick={() => { clear(); setResults(new Map()); }}>Clear</button>
          </div>
          {results.size > 1 && (
            <div className="row">
              <button className="btn ghost" style={{ flex: 1, marginTop: 0 }} onClick={async () => {
                const entries = [...results.values()].map(r => ({ name: r.filename, blob: r.blob }));
                downloadBlob(await makeZip(entries), `converted-${EXT[out]}.zip`);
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

const PAGE_SIZES = [
  { id: 'a4', label: 'A4', mm: [210, 297] },
  { id: 'letter', label: 'Letter', mm: [216, 279] },
  { id: '4x6', label: '4×6 inch photo', mm: [102, 152] },
  { id: 'a5', label: 'A5', mm: [148, 210] },
] as const;

/** Images -> one PDF, reorderable, page size preset or custom mm. */
export function ImageToPdf() {
  const { items, busy, add, remove, move, clear } = usePhotos();
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [pageId, setPageId] = useState<string>('a4');
  const [customPage, setCustomPage] = useState({ w: 210, h: 297 });
  const [marginMm, setMarginMm] = useState(10);
  const pageErr = pageId === 'custom' &&
    (!(customPage.w >= 30) || !(customPage.h >= 30) || customPage.w > 1000 || customPage.h > 1000)
    ? 'Custom page: width and height must be from 30 to 1000 mm.' : '';
  const pageMm = pageId === 'custom' ? [customPage.w, customPage.h]
    : PAGE_SIZES.find(p => p.id === pageId)!.mm;
  const pageLabel = pageId === 'custom' ? `custom ${customPage.w}×${customPage.h} mm`
    : PAGE_SIZES.find(p => p.id === pageId)!.label;
  const run = async () => {
    const usable = items.filter(i => i.photo);
    if (!usable.length || pageErr) return;
    setWorking(true); setError('');
    try {
      const jpegs = [];
      for (const item of usable) {
        const p = item.photo!;
        const scale = Math.min(1, 2000 / Math.max(p.width, p.height));
        const [c, ctx] = makeCanvas(p.width * scale, p.height * scale);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        drawStretch(ctx, p.bitmap, c.width, c.height);
        const blob = await canvasToBlob(c, 'image/jpeg', 0.92);
        jpegs.push({
          bytes: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height,
          pageWidth: pageMm[0] * 72 / 25.4, pageHeight: pageMm[1] * 72 / 25.4, fit: true, marginPt: marginMm * 72 / 25.4,
        });
      }
      const pdf = await imagesToPdf(jpegs);
      setResult(makeResult(pdf, 'photos.pdf', `${plural(jpegs.length, 'page')}, ${pageLabel}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build the PDF.');
    } finally { setWorking(false); }
  };
  return (
    <div className="panel">
      <h2>Photos to PDF</h2>
      <p className="sub">Add photos, put them in order, download one tidy PDF. Built on your phone.</p>
      <div className="chips" role="group" aria-label="PDF page size">
        {PAGE_SIZES.map(p => (
          <button key={p.id} className={'chip' + (pageId === p.id ? ' on' : '')}
            onClick={() => setPageId(p.id)}>{p.label}</button>
        ))}
        <button className={'chip' + (pageId === 'custom' ? ' on' : '')}
          onClick={() => setPageId('custom')}>Custom page size</button>
      </div>
      {pageId === 'custom' && (<>
        <div className="row" style={{ marginTop: 12 }}>
          <label className="field">Page width (mm)
            <input type="number" min={30} max={1000} value={customPage.w || ''} aria-label="Custom page width in mm"
              onChange={e => setCustomPage(c => ({ ...c, w: +e.target.value }))} /></label>
          <label className="field">Page height (mm)
            <input type="number" min={30} max={1000} value={customPage.h || ''} aria-label="Custom page height in mm"
              onChange={e => setCustomPage(c => ({ ...c, h: +e.target.value }))} /></label>
        </div>
        {pageErr && <div className="err" role="alert">{pageErr}</div>}
      </>)}
      <div style={{ marginTop: 16 }}>
        <Dropzone multiple title="Drop photos here" hint="JPG, PNG, WebP or HEIC — one photo per page." onFiles={add} />
      </div>
      {busy && <p className="note">{busy}</p>}
      {error && <div className="err" role="alert">{error}</div>}
      {items.length > 0 && (<>
        <div className="filelist">
          {items.map((item, idx) => (
            <div className="filerow" key={item.id}>
              {item.thumb && <img src={item.thumb} alt="" />}
              <div className="grow">
                <div className="name">{idx + 1}. {item.file.name}</div>
                <div className="meta">{item.error ?? (item.photo ? `${item.photo.width}×${item.photo.height}` : '')}</div>
              </div>
              <button className="minibtn plain" onClick={() => move(item.id, -1)} aria-label="Move up">↑</button>
              <button className="minibtn plain" onClick={() => move(item.id, 1)} aria-label="Move down">↓</button>
              <button className="minibtn plain" onClick={() => remove(item.id)}>✕</button>
            </div>
          ))}
        </div>
        <div className="controls">
          <div className="customsize-label">Margin round each photo</div>
          <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="PDF margin">
            {[0, 10, 20].map(m => (
              <button key={m} className={'chip' + (marginMm === m ? ' on' : '')} onClick={() => setMarginMm(m)}>
                {m === 0 ? 'No margin' : `${m} mm margin`}</button>
            ))}
          </div>
          {items.find(i => i.photo)?.thumb && (
            <div className="preview">
              <div style={{ background: '#fff', border: '1px solid var(--line)', margin: '0 auto',
                width: 'min(260px, 80%)', aspectRatio: `${pageMm[0]} / ${pageMm[1]}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                padding: `${marginMm / pageMm[0] * 100}%`, boxSizing: 'border-box' }}>
                <img src={items.find(i => i.photo)!.thumb} alt="First page preview"
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              </div>
              <div className="meta">First page preview — {pageLabel}, {marginMm} mm margin. Every photo gets its own page like this.</div>
            </div>
          )}
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn" style={{ flex: 1, marginTop: 0 }} disabled={working || !!pageErr} onClick={run}>
            {working ? 'Building PDF…' : 'Make PDF'}
          </button>
          <button className="minibtn plain" onClick={() => { clear(); setResult(null); }}>Clear</button>
        </div>
      </>)}
      {result && <PdfResult result={result} />}
    </div>
  );
}

/** PDF -> JPG/PNG per page via pdf.js (Apache-2.0), lazy-loaded. */
export function PdfToJpg() {
  const [pages, setPages] = useState<Result[]>([]);
  useResultUrls(pages);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [fmt, setFmt] = useState<'image/jpeg' | 'image/png'>('image/jpeg');
  const [dpi, setDpi] = useState(144);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const run = async () => {
    const file = pdfFile; if (!file) return;
    setError(''); setPages([]); setBusy('Opening your PDF…');
    try {
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const data = new Uint8Array(await file.arrayBuffer());
      const doc = await pdfjs.getDocument({ data }).promise;
      const out: Result[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        setBusy(`Rendering page ${i} of ${doc.numPages}…`);
        const page = await doc.getPage(i);
        const viewport = page.getViewport({ scale: Math.max(36, Math.min(600, dpi || 144)) / 72 });
        const [c, ctx] = makeCanvas(viewport.width, viewport.height);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport } as Parameters<typeof page.render>[0]).promise;
        const blob = await canvasToBlob(c, fmt, fmt === 'image/jpeg' ? 0.92 : undefined);
        out.push(makeResult(blob, `${baseName(file.name)}-page-${i}.${fmt === 'image/jpeg' ? 'jpg' : 'png'}`,
          `Page ${i} · ${c.width}×${c.height} px`));
        setPages([...out]);
      }
      setBusy('');
    } catch (err) {
      setBusy('');
      setError(`Sorry, this PDF could not open. It may be broken or locked. (${err instanceof Error ? err.message : String(err)})`.slice(0, 300));
    }
  };
  return (
    <div className="panel">
      <h2>PDF to JPG</h2>
      <p className="sub">Every page out as a clean, sharp image — rendered on your phone, the PDF stays on your phone.</p>
      <div className="chips">
        <button className={'chip' + (fmt === 'image/jpeg' ? ' on' : '')} onClick={() => setFmt('image/jpeg')}>JPG</button>
        <button className={'chip' + (fmt === 'image/png' ? ' on' : '')} onClick={() => setFmt('image/png')}>PNG</button>
        {[72, 144, 300].map(d => (
          <button key={d} className={'chip' + (dpi === d ? ' on' : '')} onClick={() => setDpi(d)}>{d} DPI</button>
        ))}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <label className="field">Custom DPI (36–600)
          <input type="number" min={36} max={600} value={dpi || ''} aria-label="Custom render DPI"
            onChange={e => setDpi(+e.target.value)} /></label>
      </div>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop your PDF here" hint="One PDF at a time. Higher DPI = bigger, sharper page images."
          accept="application/pdf,.pdf" buttonLabel="Pick a PDF" onFiles={files => { if (files[0]) { setPdfFile(files[0]); setPages([]); setError(''); } }} small="or drag & drop" />
      </div>
      {pdfFile && !busy && (<>
        <p className="note">{pdfFile.name} · {fmtKB(pdfFile.size)} — check format and DPI above, then convert.</p>
        <button className="btn" onClick={run}>{pages.length ? 'Convert again' : `Convert PDF at ${dpi} DPI`}</button>
      </>)}
      {busy && <p className="note">{busy}</p>}
      {error && <div className="err" role="alert">{error}</div>}
      {pages.length > 0 && (
        <div className="filelist">
          {pages.map(p => (
            <div className="filerow" key={p.filename}>
              <img src={p.url} alt="" />
              <div className="grow">
                <div className="name">{p.filename}</div>
                <div className="meta">{p.meta} · {fmtKB(p.blob.size)}</div>
              </div>
              <button className="minibtn" onClick={() => downloadBlob(p.blob, p.filename)}>Download</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PdfResult({ result }: { result: Result }) {
  const ref = useAutoScroll<HTMLDivElement>(result.url);
  useEffect(() => () => URL.revokeObjectURL(result.url), [result.url]);
  return (
    <div className="preview" ref={ref}>
      <div className="done" role="status">Done ✓ your PDF is ready</div>
      <div className="meta">{result.meta} · <span className="ok">{fmtKB(result.blob.size)}</span></div>
      <button className="btn" onClick={() => downloadBlob(result.blob, result.filename)}>Download {result.filename}</button>
    </div>
  );
}
