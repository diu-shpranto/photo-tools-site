import React, { useEffect, useRef, useState } from 'react';
import { Dropzone, makeResult, plural, useAutoScroll, type Result } from '../components';
import { makeCanvas, canvasToBlob, baseName, fmtKB, downloadBlob } from '../core/image';
import { imagesToPdf } from '../core/pdf';
import { makeZip } from '../core/zip';

async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

function PdfDownload({ result }: { result: Result }) {
  const ref = useAutoScroll<HTMLDivElement>(result.url);
  useEffect(() => () => URL.revokeObjectURL(result.url), [result.url]);
  return (
    <div className="preview" ref={ref}>
      {result.note && <div className="done" role="status">{result.note}</div>}
      <div className="meta">{result.meta} · <span className="ok">{fmtKB(result.blob.size)}</span></div>
      <button className="btn" onClick={() => downloadBlob(result.blob, result.filename)}>Download {result.filename}</button>
    </div>
  );
}

const PRESETS = [
  { id: 'small', label: 'Smallest', dpi: 100, quality: 0.55, blurb: '100 DPI — for email and form uploads with tight limits. Text stays readable, photos soften.' },
  { id: 'balanced', label: 'Balanced', dpi: 150, quality: 0.72, blurb: '150 DPI — the sweet spot for scanned documents. Clear on screen, much smaller file.' },
  { id: 'sharp', label: 'Sharper', dpi: 200, quality: 0.85, blurb: '200 DPI — near-print quality, gentler size saving. For documents you may print later.' },
] as const;

/**
 * PDF compress: render each page with pdf.js, re-encode as JPEG at the
 * chosen resolution/quality, rebuild with the same page size. Honest
 * trade-off (stated on the page): text becomes part of the image, so
 * this suits scanned/photo PDFs, not text PDFs you need to copy from.
 */
export function CompressPdf() {
  const [preset, setPreset] = useState<(typeof PRESETS)[number] | 'custom'>(PRESETS[1]);
  const [customDpi, setCustomDpi] = useState(120);
  const [customQuality, setCustomQuality] = useState(65);
  const eff = preset === 'custom'
    ? { label: 'Custom', dpi: Math.max(36, Math.min(400, customDpi || 36)),
        quality: Math.max(10, Math.min(98, customQuality || 10)) / 100,
        blurb: `Custom — ${customDpi} DPI at ${customQuality}% JPG quality. Lower DPI and quality = smaller file, softer pages.` }
    : preset;
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  const pick = (picked: File[]) => { if (picked[0]) { setFile(picked[0]); setResult(null); setError(''); } };
  const run = async () => {
    const f = file;
    if (!f) return; setError(''); setResult(null); setBusy('Opening your PDF…');
    try {
      const pdfjs = await loadPdfJs();
      const data = new Uint8Array(await f.arrayBuffer());
      const doc = await pdfjs.getDocument({ data }).promise;
      const jpegs = [];
      for (let i = 1; i <= doc.numPages; i++) {
        setBusy(`Compressing page ${i} of ${doc.numPages}…`);
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 }); // points (72 DPI)
        const viewport = page.getViewport({ scale: eff.dpi / 72 });
        const [c, ctx] = makeCanvas(viewport.width, viewport.height);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport } as Parameters<typeof page.render>[0]).promise;
        const blob = await canvasToBlob(c, 'image/jpeg', eff.quality);
        jpegs.push({
          bytes: new Uint8Array(await blob.arrayBuffer()),
          width: c.width, height: c.height,
          pageWidth: base.width, pageHeight: base.height,
        });
      }
      const pdf = await imagesToPdf(jpegs);
      const saved = Math.round((1 - pdf.size / f.size) * 100);
      setResult(makeResult(pdf, `${baseName(f.name)}-compressed.pdf`,
        `${plural(doc.numPages, 'page')} · ${eff.label} (${eff.dpi} DPI)`,
        pdf.size < f.size
          ? `Done ✓ ${fmtKB(f.size)} → ${fmtKB(pdf.size)} — ${saved}% smaller`
          : `Warning: the result (${fmtKB(pdf.size)}) is not smaller than your original (${fmtKB(f.size)}). Your PDF was already lean — try the Smallest preset, or keep the original.`));
      setBusy('');
    } catch (err) {
      setBusy('');
      setError(`Sorry, this PDF could not open. It may be broken or locked. (${err instanceof Error ? err.message : String(err)})`.slice(0, 300));
    }
  };

  return (
    <div className="panel">
      <h2>Compress PDF</h2>
      <p className="sub">Pick a strength, drop the PDF, download a lighter one. Everything happens on your phone — the PDF stays on your phone.</p>
      <div className="chips" role="group" aria-label="Compression strength">
        {PRESETS.map(p => (
          <button key={p.id} className={'chip' + (preset !== 'custom' && preset.id === p.id ? ' on' : '')}
            onClick={() => { setPreset(p); setResult(null); }}>{p.label} · {p.dpi} DPI</button>
        ))}
        <button className={'chip' + (preset === 'custom' ? ' on' : '')}
          onClick={() => { setPreset('custom'); setResult(null); }}>Custom</button>
      </div>
      {preset === 'custom' && (
        <div className="row" style={{ marginTop: 12 }}>
          <label className="field">DPI (36–400)
            <input type="number" min={36} max={400} value={customDpi || ''} aria-label="Custom PDF DPI"
              onChange={e => setCustomDpi(+e.target.value)} /></label>
          <label className="field">JPG quality % (10–98)
            <input type="number" min={10} max={98} value={customQuality || ''} aria-label="Custom PDF JPG quality percent"
              onChange={e => setCustomQuality(+e.target.value)} /></label>
        </div>
      )}
      <p className="note">{eff.blurb}</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop your PDF here" hint="Scanned or photo PDFs shrink the most. One PDF at a time."
          accept="application/pdf,.pdf" buttonLabel="Pick a PDF" onFiles={pick} small="or drag & drop" />
      </div>
      {file && !busy && (<>
        <p className="note">{file.name} · {fmtKB(file.size)} — check the strength above, then press compress.</p>
        <button className="btn" onClick={() => run()}>{result ? 'Compress again' : `Compress PDF (${eff.label})`}</button>
      </>)}
      {busy && <p className="note">{busy}</p>}
      {error && <div className="err" role="alert">{error}</div>}
      <p className="note">Honest limit: pages are rebuilt as images, so text in the result cannot be selected or copied.
        Best for scanned documents, certificates and photo PDFs. For a text PDF you need to copy from, keep the original.</p>
      {result && <PdfDownload result={result} />}
    </div>
  );
}

interface MergeItem { id: number; file: File; pages?: number; error?: string }
interface PageRef { key: string; fileId: number; pageIndex: number; label: string; thumb?: string }

const MAX_THUMB_PAGES = 60;

/**
 * Merge PDFs with pdf-lib (lazy-loaded), order chosen by the user.
 * Optional page-level reorder: thumbnails rendered with pdf.js, pages
 * moved with arrows or removed — the merge then follows that exact
 * page order (and can interleave files).
 */
export function MergePdf() {
  const [items, setItems] = useState<MergeItem[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [pageOrder, setPageOrder] = useState<PageRef[] | null>(null);
  const idRef = useRef(0);

  const add = async (files: File[]) => {
    setError(''); setResult(null); setPageOrder(null); setBusy('Reading PDFs…');
    const { PDFDocument } = await import('pdf-lib');
    const fresh: MergeItem[] = [];
    for (const file of files) {
      const id = ++idRef.current;
      try {
        const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: false });
        fresh.push({ id, file, pages: doc.getPageCount() });
      } catch {
        fresh.push({ id, file, error: 'Could not open. File may be broken or locked.' });
      }
    }
    setItems(prev => [...prev, ...fresh]);
    setBusy('');
  };

  const move = (id: number, dir: -1 | 1) => setItems(prev => {
    const idx = prev.findIndex(i => i.id === id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= prev.length) return prev;
    const next = [...prev]; [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  });
  const remove = (id: number) => { setItems(prev => prev.filter(i => i.id !== id)); setPageOrder(null); };

  const usable = items.filter(i => i.pages);
  const totalPages = usable.reduce((s, i) => s + (i.pages ?? 0), 0);

  const buildPageOrder = async () => {
    if (totalPages > MAX_THUMB_PAGES) {
      setError(`Page reorder shows thumbnails, so it is limited to ${MAX_THUMB_PAGES} pages total (yours: ${totalPages}). You can still merge in file order.`);
      return;
    }
    setBusy('Making page photos…'); setError('');
    try {
      const pdfjs = await loadPdfJs();
      const refs: PageRef[] = [];
      for (const item of usable) {
        const data = new Uint8Array(await item.file.arrayBuffer());
        const doc = await pdfjs.getDocument({ data }).promise;
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          const base = page.getViewport({ scale: 1 });
          const scale = 140 / base.width;
          const viewport = page.getViewport({ scale });
          const [c, ctx] = makeCanvas(viewport.width, viewport.height);
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: ctx, viewport } as Parameters<typeof page.render>[0]).promise;
          refs.push({
            key: `${item.id}-${p - 1}`, fileId: item.id, pageIndex: p - 1,
            label: `${item.file.name} · page ${p}`,
            thumb: c.toDataURL('image/jpeg', 0.75),
          });
        }
      }
      setPageOrder(refs);
    } catch (err) {
      setError(`Could not render page thumbnails. (${err instanceof Error ? err.message : String(err)})`.slice(0, 240));
    } finally { setBusy(''); }
  };

  const movePage = (idx: number, dir: -1 | 1) => setPageOrder(prev => {
    if (!prev) return prev;
    const j = idx + dir;
    if (j < 0 || j >= prev.length) return prev;
    const next = [...prev]; [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  });
  const removePage = (idx: number) => setPageOrder(prev => prev ? prev.filter((_, i) => i !== idx) : prev);

  const run = async () => {
    const pageCount = pageOrder ? pageOrder.length : totalPages;
    if (usable.length < 1 || pageCount < 1 || (!pageOrder && usable.length < 2)) return;
    setBusy('Merging…'); setError('');
    try {
      const { PDFDocument } = await import('pdf-lib');
      const out = await PDFDocument.create();
      if (pageOrder) {
        const cache = new Map<number, Awaited<ReturnType<typeof PDFDocument.load>>>();
        for (const ref of pageOrder) {
          let src = cache.get(ref.fileId);
          if (!src) {
            const item = usable.find(i => i.id === ref.fileId)!;
            src = await PDFDocument.load(await item.file.arrayBuffer());
            cache.set(ref.fileId, src);
          }
          const [page] = await out.copyPages(src, [ref.pageIndex]);
          out.addPage(page);
        }
      } else {
        for (const item of usable) {
          const src = await PDFDocument.load(await item.file.arrayBuffer());
          const pages = await out.copyPages(src, src.getPageIndices());
          pages.forEach(p => out.addPage(p));
        }
      }
      const bytes = await out.save();
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      setResult(makeResult(blob, 'merged.pdf',
        `${plural(usable.length, 'PDF')} → ${plural(pageCount, 'page')}${pageOrder ? ' · your page order' : ''}`,
        `Done ✓ ${plural(pageCount, 'page')} in one PDF — text and quality kept exactly as they were.`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sorry, these PDFs could not join.');
    } finally { setBusy(''); }
  };

  const canMerge = pageOrder ? pageOrder.length >= 1 : usable.length >= 2;
  const outPages = pageOrder ? pageOrder.length : totalPages;

  return (
    <div className="panel">
      <h2>Merge PDF</h2>
      <p className="sub">Add two or more PDFs, put them in order, download one file. Merged on your phone — your files stay on your phone, text stays text.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone multiple title="Drop your PDFs here" hint="Add as many as you like — reorder files with the arrows, or reorder individual pages below."
          accept="application/pdf,.pdf" buttonLabel="Pick PDF files" onFiles={add} small="or drag & drop" />
      </div>
      {busy && <p className="note">{busy}</p>}
      {error && <div className="err" role="alert">{error}</div>}
      {items.length > 0 && (<>
        <div className="filelist">
          {items.map((item, idx) => (
            <div className="filerow" key={item.id}>
              <div className="grow">
                <div className="name">{idx + 1}. {item.file.name}</div>
                <div className="meta">{item.error ?? `${plural(item.pages ?? 0, 'page')} · ${fmtKB(item.file.size)}`}</div>
              </div>
              <button className="minibtn plain" onClick={() => move(item.id, -1)} aria-label="Move up">↑</button>
              <button className="minibtn plain" onClick={() => move(item.id, 1)} aria-label="Move down">↓</button>
              <button className="minibtn plain" onClick={() => remove(item.id)}>✕</button>
            </div>
          ))}
        </div>
        {!pageOrder && usable.length > 0 && (
          <button className="minibtn plain" style={{ marginTop: 14 }} disabled={!!busy} onClick={buildPageOrder}>
            Reorder individual pages…
          </button>
        )}
        {pageOrder && (<>
          <p className="note" role="status">Page order — {plural(pageOrder.length, 'page')}. Move pages with the
            arrows, remove ones you do not want, then merge. The result follows this exact order.</p>
          <div className="thumbgrid">
            {pageOrder.map((ref, idx) => (
              <figure className="thumbcard" key={ref.key}>
                {ref.thumb && <img src={ref.thumb} alt={ref.label} />}
                <figcaption>{idx + 1}. {ref.label}</figcaption>
                <div className="thumbbtns">
                  <button className="minibtn plain" onClick={() => movePage(idx, -1)} aria-label={`Move page ${idx + 1} earlier`}>←</button>
                  <button className="minibtn plain" onClick={() => movePage(idx, 1)} aria-label={`Move page ${idx + 1} later`}>→</button>
                  <button className="minibtn plain" onClick={() => removePage(idx)} aria-label={`Remove page ${idx + 1}`}>✕</button>
                </div>
              </figure>
            ))}
          </div>
          <button className="minibtn plain" style={{ marginTop: 12 }} onClick={() => setPageOrder(null)}>
            Back to file order
          </button>
        </>)}
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn" style={{ flex: 1, marginTop: 0 }} disabled={!canMerge || !!busy} onClick={run}>
            {busy ? 'Merging…' : !canMerge ? 'Add at least 2 PDFs' : `Merge ${usable.length} PDFs (${outPages} pages)`}
          </button>
          <button className="minibtn plain" onClick={() => { setItems([]); setResult(null); setPageOrder(null); }}>Clear</button>
        </div>
      </>)}
      {result && <PdfDownload result={result} />}
    </div>
  );
}

/** Parse "1-3, 5, 8-10" into ranges of 0-based page indices. Throws with a readable message. */
export function parseRanges(input: string, total: number): number[][] {
  const ranges: number[][] = [];
  for (const part of input.split(',').map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!m) throw new Error(`“${part}” is not a page or range. Use forms like 1-3, 5, 8-10.`);
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || b < a || b > total) {
      throw new Error(`Pages ${part} do not exist — this PDF has ${plural(total, 'page')} (1–${total}).`);
    }
    ranges.push(Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i));
  }
  if (!ranges.length) throw new Error('Type pages like 1-3 or 2.');
  return ranges;
}

/** Split PDF: page ranges into one PDF, separate PDFs in a ZIP, or every page separate. */
export function SplitPdf() {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(0);
  const [rangeText, setRangeText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  const load = async (files: File[]) => {
    const f = files[0]; if (!f) return;
    setFile(f); setResult(null); setError(''); setBusy('Reading your PDF…');
    try {
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.load(await f.arrayBuffer());
      setPages(doc.getPageCount());
      setRangeText(doc.getPageCount() > 1 ? `1-${doc.getPageCount()}` : '1');
    } catch {
      setFile(null); setPages(0);
      setError('Sorry, this PDF could not open. It may be broken or locked.');
    } finally { setBusy(''); }
  };

  const extract = async (mode: 'one' | 'zip-ranges' | 'zip-every') => {
    if (!file || !pages) return;
    setBusy('Splitting…'); setError(''); setResult(null);
    try {
      const { PDFDocument } = await import('pdf-lib');
      const src = await PDFDocument.load(await file.arrayBuffer());
      const makePdf = async (indices: number[]) => {
        const out = await PDFDocument.create();
        const copied = await out.copyPages(src, indices);
        copied.forEach(p => out.addPage(p));
        return new Blob([await out.save() as BlobPart], { type: 'application/pdf' });
      };
      const base = baseName(file.name);
      if (mode === 'one') {
        const indices = parseRanges(rangeText, pages).flat();
        const blob = await makePdf(indices);
        setResult(makeResult(blob, `${base}-pages-${rangeText.replace(/\s+/g, '')}.pdf`,
          `${plural(indices.length, 'page')} extracted from ${plural(pages, 'page')}`,
          `Done ✓ ${plural(indices.length, 'page')} in one PDF — text and quality kept exactly.`));
      } else {
        const groups = mode === 'zip-every'
          ? Array.from({ length: pages }, (_, i) => [i])
          : parseRanges(rangeText, pages);
        const entries = [];
        for (const g of groups) {
          const label = g.length === 1 ? `page-${g[0] + 1}` : `pages-${g[0] + 1}-${g[g.length - 1] + 1}`;
          entries.push({ name: `${base}-${label}.pdf`, blob: await makePdf(g) });
        }
        const zip = await makeZip(entries);
        setResult(makeResult(zip, `${base}-split.zip`,
          `${plural(entries.length, 'PDF')} in one ZIP`,
          `Done ✓ Split into ${plural(entries.length, 'separate PDF')}, bundled as a ZIP.`));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not split this PDF.');
    } finally { setBusy(''); }
  };

  return (
    <div className="panel">
      <h2>Split PDF</h2>
      <p className="sub">Take the pages you need out of a PDF — one range into a new PDF, several ranges as
        separate files, or every page on its own. Split on your phone, your file stays on your phone.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop your PDF here" hint="One PDF at a time."
          accept="application/pdf,.pdf" buttonLabel="Pick a PDF" onFiles={load} small="or drag & drop" />
      </div>
      {busy && <p className="note">{busy}</p>}
      {error && <div className="err" role="alert">{error}</div>}
      {file && pages > 0 && (<>
        <p className="note">{file.name} · {plural(pages, 'page')} · {fmtKB(file.size)}</p>
        <div className="controls">
          <label className="field">Pages to extract
            <input type="text" value={rangeText} aria-label="Page ranges" placeholder="1-3, 5"
              onChange={e => setRangeText(e.target.value)} /></label>
          <p className="note">Use commas and dashes: <strong>1-3, 5</strong> means pages 1, 2, 3 and 5.</p>
          <div className="row">
            <button className="btn" style={{ marginTop: 0 }} disabled={!!busy} onClick={() => extract('one')}>
              Extract as one PDF
            </button>
            <button className="btn ghost" style={{ marginTop: 0 }} disabled={!!busy} onClick={() => extract('zip-ranges')}>
              Each range separate (ZIP)
            </button>
            <button className="btn ghost" style={{ marginTop: 0 }} disabled={!!busy} onClick={() => extract('zip-every')}>
              Every page separate (ZIP)
            </button>
          </div>
        </div>
      </>)}
      {result && <PdfDownload result={result} />}
    </div>
  );
}

/** Rotate PDF pages 90/180/270°, all pages or a chosen range. */
export function RotatePdf() {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(0);
  const [angle, setAngle] = useState(90);
  const [scope, setScope] = useState<'all' | 'range'>('all');
  const [rangeText, setRangeText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  const load = async (files: File[]) => {
    const f = files[0]; if (!f) return;
    setFile(f); setResult(null); setError(''); setBusy('Reading your PDF…');
    try {
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.load(await f.arrayBuffer());
      setPages(doc.getPageCount());
      setRangeText(`1-${doc.getPageCount()}`);
    } catch {
      setFile(null); setPages(0);
      setError('Sorry, this PDF could not open. It may be broken or locked.');
    } finally { setBusy(''); }
  };

  const run = async () => {
    if (!file || !pages) return;
    setBusy('Rotating…'); setError(''); setResult(null);
    try {
      const { PDFDocument, degrees } = await import('pdf-lib');
      const doc = await PDFDocument.load(await file.arrayBuffer());
      const indices = scope === 'all'
        ? doc.getPageIndices()
        : parseRanges(rangeText, pages).flat();
      for (const i of indices) {
        const page = doc.getPage(i);
        page.setRotation(degrees(((page.getRotation().angle + angle) % 360 + 360) % 360));
      }
      const blob = new Blob([await doc.save() as BlobPart], { type: 'application/pdf' });
      setResult(makeResult(blob, `${baseName(file.name)}-rotated.pdf`,
        `${plural(indices.length, 'page')} rotated ${angle}° clockwise`,
        `Done ✓ ${plural(indices.length, 'page')} rotated ${angle}° — text and quality kept exactly.`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sorry, this PDF could not turn.');
    } finally { setBusy(''); }
  };

  return (
    <div className="panel">
      <h2>Rotate PDF</h2>
      <p className="sub">Scanned sideways or upside down? Turn every page — or only the ones you pick —
        upright again. Rotated on your phone, your file stays on your phone.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop your PDF here" hint="One PDF at a time."
          accept="application/pdf,.pdf" buttonLabel="Pick a PDF" onFiles={load} small="or drag & drop" />
      </div>
      {busy && <p className="note">{busy}</p>}
      {error && <div className="err" role="alert">{error}</div>}
      {file && pages > 0 && (<>
        <p className="note">{file.name} · {plural(pages, 'page')} · {fmtKB(file.size)}</p>
        <div className="controls">
          <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="Rotation angle">
            {[90, 180, 270].map(a => (
              <button key={a} className={'chip' + (angle === a ? ' on' : '')} onClick={() => setAngle(a)}>
                {a}° clockwise
              </button>
            ))}
          </div>
          <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="Which pages">
            <button className={'chip' + (scope === 'all' ? ' on' : '')} onClick={() => setScope('all')}>All pages</button>
            <button className={'chip' + (scope === 'range' ? ' on' : '')} onClick={() => setScope('range')}>Selected pages</button>
          </div>
          {scope === 'range' && (
            <label className="field">Pages to rotate
              <input type="text" value={rangeText} aria-label="Pages to rotate" placeholder="1-3, 5"
                onChange={e => setRangeText(e.target.value)} /></label>
          )}
          <button className="btn" disabled={!!busy} onClick={run}>
            {busy ? 'Rotating…' : `Rotate ${scope === 'all' ? 'all pages' : 'selected pages'} ${angle}°`}
          </button>
        </div>
      </>)}
      {result && <PdfDownload result={result} />}
    </div>
  );
}
