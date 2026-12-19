import React, { useRef, useState } from 'react';
import { Dropzone, makeResult, plural, useAutoScroll, type Result } from '../components';
import { makeCanvas, canvasToBlob, baseName, fmtKB, downloadBlob } from '../core/image';
import { imagesToPdf } from '../core/pdf';

async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

function PdfDownload({ result }: { result: Result }) {
  const ref = useAutoScroll<HTMLDivElement>(result.url);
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
  const [preset, setPreset] = useState<(typeof PRESETS)[number]>(PRESETS[1]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  const run = async (picked?: File[]) => {
    const f = picked?.[0] ?? file;
    if (!f) return;
    setFile(f); setError(''); setResult(null); setBusy('Opening your PDF…');
    try {
      const pdfjs = await loadPdfJs();
      const data = new Uint8Array(await f.arrayBuffer());
      const doc = await pdfjs.getDocument({ data }).promise;
      const jpegs = [];
      for (let i = 1; i <= doc.numPages; i++) {
        setBusy(`Compressing page ${i} of ${doc.numPages}…`);
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 }); // points (72 DPI)
        const viewport = page.getViewport({ scale: preset.dpi / 72 });
        const [c, ctx] = makeCanvas(viewport.width, viewport.height);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport } as Parameters<typeof page.render>[0]).promise;
        const blob = await canvasToBlob(c, 'image/jpeg', preset.quality);
        jpegs.push({
          bytes: new Uint8Array(await blob.arrayBuffer()),
          width: c.width, height: c.height,
          pageWidth: base.width, pageHeight: base.height,
        });
      }
      const pdf = await imagesToPdf(jpegs);
      const saved = Math.round((1 - pdf.size / f.size) * 100);
      setResult(makeResult(pdf, `${baseName(f.name)}-compressed.pdf`,
        `${plural(doc.numPages, 'page')} · ${preset.label} (${preset.dpi} DPI)`,
        pdf.size < f.size
          ? `Done ✓ ${fmtKB(f.size)} → ${fmtKB(pdf.size)} — ${saved}% smaller`
          : `Heads up: the result (${fmtKB(pdf.size)}) is not smaller than your original (${fmtKB(f.size)}). Your PDF was already lean — try the Smallest preset, or keep the original.`));
      setBusy('');
    } catch (err) {
      setBusy('');
      setError(`This PDF could not be opened — it may be damaged or password-protected. (${err instanceof Error ? err.message : String(err)})`.slice(0, 300));
    }
  };

  return (
    <div className="panel">
      <h2>Compress PDF</h2>
      <p className="sub">Pick a strength, drop the PDF, download a lighter one. Everything happens on your device — the PDF never uploads.</p>
      <div className="chips" role="group" aria-label="Compression strength">
        {PRESETS.map(p => (
          <button key={p.id} className={'chip' + (preset.id === p.id ? ' on' : '')}
            onClick={() => { setPreset(p); setResult(null); }}>{p.label} · {p.dpi} DPI</button>
        ))}
      </div>
      <p className="note">{preset.blurb}</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone title="Drop your PDF here" hint="Scanned or photo PDFs shrink the most. One PDF at a time."
          accept="application/pdf,.pdf" buttonLabel="Choose PDF" onFiles={run} small="or drag & drop" />
      </div>
      {file && !busy && (
        <p className="note">{file.name} · {fmtKB(file.size)}
          {' '}— changed your mind on strength? Pick a preset, then{' '}
          <button className="minibtn plain" onClick={() => run()}>Compress again</button>
        </p>
      )}
      {busy && <p className="note">{busy}</p>}
      {error && <div className="err" role="alert">{error}</div>}
      <p className="note">⚠ Honest limit: pages are rebuilt as images, so text in the result cannot be selected or copied.
        Best for scanned documents, certificates and photo PDFs. For a text PDF you need to copy from, keep the original.</p>
      {result && <PdfDownload result={result} />}
    </div>
  );
}

interface MergeItem { id: number; file: File; pages?: number; error?: string }

/** Merge PDFs with pdf-lib (lazy-loaded), order chosen by the user. */
export function MergePdf() {
  const [items, setItems] = useState<MergeItem[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const idRef = useRef(0);

  const add = async (files: File[]) => {
    setError(''); setResult(null); setBusy('Reading PDFs…');
    const { PDFDocument } = await import('pdf-lib');
    const fresh: MergeItem[] = [];
    for (const file of files) {
      const id = ++idRef.current;
      try {
        const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: false });
        fresh.push({ id, file, pages: doc.getPageCount() });
      } catch {
        fresh.push({ id, file, error: 'Could not open — damaged or password-protected.' });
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
  const remove = (id: number) => setItems(prev => prev.filter(i => i.id !== id));

  const usable = items.filter(i => i.pages);
  const totalPages = usable.reduce((s, i) => s + (i.pages ?? 0), 0);

  const run = async () => {
    if (usable.length < 2) return;
    setBusy('Merging…'); setError('');
    try {
      const { PDFDocument } = await import('pdf-lib');
      const out = await PDFDocument.create();
      for (const item of usable) {
        const src = await PDFDocument.load(await item.file.arrayBuffer());
        const pages = await out.copyPages(src, src.getPageIndices());
        pages.forEach(p => out.addPage(p));
      }
      const bytes = await out.save();
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      setResult(makeResult(blob, 'merged.pdf',
        `${plural(usable.length, 'PDF')} → ${plural(totalPages, 'page')}`,
        `Done ✓ ${plural(totalPages, 'page')} in one PDF — text and quality kept exactly as they were.`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not merge these PDFs.');
    } finally { setBusy(''); }
  };

  return (
    <div className="panel">
      <h2>Merge PDF</h2>
      <p className="sub">Add two or more PDFs, put them in order, download one file. Merged on your device — nothing uploads, text stays text.</p>
      <div style={{ marginTop: 16 }}>
        <Dropzone multiple title="Drop your PDFs here" hint="Add as many as you like — reorder with the arrows."
          accept="application/pdf,.pdf" buttonLabel="Choose PDFs" onFiles={add} small="or drag & drop" />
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
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn" style={{ flex: 1, marginTop: 0 }} disabled={usable.length < 2 || !!busy} onClick={run}>
            {busy ? 'Merging…' : usable.length < 2 ? 'Add at least 2 PDFs' : `Merge ${usable.length} PDFs (${totalPages} pages)`}
          </button>
          <button className="minibtn plain" onClick={() => { setItems([]); setResult(null); }}>Clear</button>
        </div>
      </>)}
      {result && <PdfDownload result={result} />}
    </div>
  );
}
