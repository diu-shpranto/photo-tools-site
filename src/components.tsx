import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BRAND } from './config';
import { loadImageFile, downloadBlob, drawStretch, fmtKB, type LoadedImage } from './core/image';

export function Logo() {
  const dot = BRAND.endsWith('.');
  return <a className="logo" href="/">{dot ? BRAND.slice(0, -1) : BRAND}{dot && <span>.</span>}</a>;
}

const NAV = [
  ['Resize', '/'], ['Compress', '/image-compressor'], ['Job photo', '/job-photo-resizer'],
  ['Passport', '/passport-size-photo-maker'], ['Convert', '/jpg-to-png'], ['PDF', '/image-to-pdf'],
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (<>
    <header><div className="wrap head-in">
      <Logo />
      <nav>{NAV.map(([label, href]) => <a key={href + label} href={href}>{label}</a>)}</nav>
      <span className="file-no">Form&nbsp;No.&nbsp;300×300</span>
    </div></header>
    <main className="wrap">{children}</main>
    <footer><div className="wrap foot">
      <Logo />
      <span>Free photo tools that run in your browser. Your photos stay on your device.</span>
      <nav>{NAV.map(([label, href]) => <a key={href + label} href={href}>{label}</a>)}</nav>
      <span className="file-no">Placeholder name — final name TBD</span>
    </div></footer>
  </>);
}

export function Ticks() {
  return <div className="ticks"><span>No upload</span><span>No sign-up</span><span>No limit</span><span>No watermark</span><span>HEIC works</span></div>;
}

const ACCEPT = 'image/*,.heic,.heif';

export function Dropzone({ title, hint, multiple, accept, buttonLabel, onFiles, small }: {
  title: string; hint: string; multiple?: boolean; accept?: string; buttonLabel?: string;
  onFiles: (files: File[]) => void; small?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const pick = (list: FileList | null) => { if (list?.length) onFiles([...list]); };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) onFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onFiles]);
  return (
    <div className={'drop' + (drag ? ' drag' : '') + (accept?.includes('pdf') ? ' file' : '')}
      onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}>
      <span className="stamp">No upload</span>
      <h2>{title}</h2>
      <p>{hint}</p>
      <button className="btn" onClick={() => input.current?.click()}>{buttonLabel ?? (multiple ? 'Choose photos' : 'Choose photo')}</button>
      <input ref={input} type="file" accept={accept ?? ACCEPT} multiple={multiple} hidden
        onChange={e => { pick(e.target.files); e.target.value = ''; }} />
      <small>{small ?? 'or drag & drop — paste works too'}</small>
    </div>
  );
}

/** Single-photo state with honest decode errors (HEIC converted on-device). */
export function usePhoto() {
  const [photo, setPhoto] = useState<LoadedImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async (files: File[]) => {
    const file = files[0]; if (!file) return;
    setError(''); setBusy('Opening your photo…');
    try {
      const img = await loadImageFile(file, file.name, setBusy);
      setPhoto(img);
      const c = document.createElement('canvas');
      const scale = Math.min(1, 640 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      drawStretch(c.getContext('2d')!, img.bitmap, c.width, c.height);
      setPreviewUrl(c.toDataURL('image/jpeg', 0.85));
    } catch (err) {
      setPhoto(null); setPreviewUrl('');
      setError(err instanceof Error ? err.message : 'This photo could not be opened.');
    } finally { setBusy(''); }
  }, []);
  return { photo, previewUrl, error, busy, load, setError };
}

export interface BatchItem { id: number; file: File; photo?: LoadedImage; thumb?: string; error?: string }

export function usePhotos() {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [busy, setBusy] = useState('');
  const idRef = useRef(0);
  const add = useCallback(async (files: File[]) => {
    setBusy('Opening photos…');
    const fresh: BatchItem[] = [];
    for (const file of files) {
      const id = ++idRef.current;
      try {
        const photo = await loadImageFile(file, file.name, setBusy);
        const c = document.createElement('canvas');
        const scale = Math.min(1, 160 / Math.max(photo.width, photo.height));
        c.width = Math.max(1, Math.round(photo.width * scale)); c.height = Math.max(1, Math.round(photo.height * scale));
        drawStretch(c.getContext('2d')!, photo.bitmap, c.width, c.height);
        fresh.push({ id, file, photo, thumb: c.toDataURL('image/jpeg', 0.8) });
      } catch (err) {
        fresh.push({ id, file, error: err instanceof Error ? err.message : 'Could not open this photo.' });
      }
    }
    setItems(prev => [...prev, ...fresh]);
    setBusy('');
  }, []);
  const remove = useCallback((id: number) => setItems(prev => prev.filter(i => i.id !== id)), []);
  const move = useCallback((id: number, dir: -1 | 1) => setItems(prev => {
    const idx = prev.findIndex(i => i.id === id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= prev.length) return prev;
    const next = [...prev]; [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  }), []);
  const clear = useCallback(() => setItems([]), []);
  return { items, busy, add, remove, move, clear };
}

export interface Result { blob: Blob; url: string; filename: string; meta: string }

export function makeResult(blob: Blob, filename: string, meta: string): Result {
  return { blob, url: URL.createObjectURL(blob), filename, meta };
}

export function ResultPreview({ result, label }: { result: Result; label?: string }) {
  // Never display a small result stretched beyond its real pixels — that
  // upscale is what made 300×300 outputs look blurry in the preview even
  // when the file itself was sharp. Cap at natural size and say so.
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  return (
    <div className="preview">
      <img src={result.url} alt={label ?? 'Result preview'}
        onLoad={e => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        style={natural ? { width: `min(100%, ${natural.w}px)`, height: 'auto' } : undefined} />
      {natural && natural.w <= 600 && (
        <div className="meta">Shown at actual size ({natural.w}×{natural.h} px) — the downloaded file is exactly this sharp.</div>
      )}
      <div className="meta">{result.meta} · <span className="ok">{fmtKB(result.blob.size)}</span></div>
      <button className="btn teal" onClick={() => downloadBlob(result.blob, result.filename)}>Download {result.filename}</button>
    </div>
  );
}

export function PhotoMeta({ photo }: { photo: LoadedImage }) {
  return <p className="note">{photo.name} · {photo.width}×{photo.height} px · {fmtKB(photo.size)}</p>;
}

export function ErrorBox({ error }: { error: string }) {
  return error ? <div className="err" role="alert">{error}</div> : null;
}

export function Faq({ items }: { items: [string, string][] }) {
  return (
    <section className="section">
      <h2>Questions, <span>answered straight</span></h2>
      <div className="faq">
        {items.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </div>
    </section>
  );
}

export function Related({ links }: { links: [string, string][] }) {
  return (
    <section className="section">
      <h2>Related <span>tools</span></h2>
      <div className="related">{links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}</div>
    </section>
  );
}

/** Tool page shell: headline left, tool panel right, FAQ + related below. */
export function ToolPage({ badge, title, lede, children, faq, related }: {
  badge: string; title: React.ReactNode; lede: string; children: React.ReactNode;
  faq: [string, string][]; related: [string, string][];
}) {
  return (<>
    <section className="toolpage">
      <div className="toolgrid">
        <div>
          <span className="badge">{badge}</span>
          <h1>{title}</h1>
          <p className="lede">{lede}</p>
          <Ticks />
        </div>
        <div>{children}</div>
      </div>
    </section>
    <Faq items={faq} />
    <Related links={related} />
  </>);
}
