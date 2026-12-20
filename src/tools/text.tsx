import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dropzone, usePhoto, PhotoMeta, ErrorBox } from '../components';
import { downloadBlob, makeCanvas, drawStretch, baseName } from '../core/image';

/**
 * OCR + QR tools (feature batch 2). Both run on-device:
 * - OCR uses Tesseract.js (Apache-2.0), lazy-loaded only when the user
 *   presses "Read text". The engine + language data download once from the
 *   jsDelivr CDN and are cached by the browser; the image itself is never
 *   uploaded anywhere.
 * - QR generation uses the `qrcode` package (MIT) fully offline. The QR
 *   reader uses the browser BarcodeDetector API when it exists and says
 *   so honestly when it does not.
 */

const LANGS = [
  { id: 'eng', label: 'English' },
  { id: 'ben', label: 'বাংলা (Bangla)' },
  { id: 'eng+ben', label: 'English + বাংলা' },
] as const;
type LangId = typeof LANGS[number]['id'];

const STATUS_LABEL: Record<string, string> = {
  'loading tesseract core': 'Loading OCR engine…',
  'initializing tesseract': 'Starting OCR engine…',
  'loading language traineddata': 'Downloading language (first time only)…',
  'initializing api': 'Preparing…',
  'recognizing text': 'Reading text…',
};

interface OcrWorker {
  recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string; confidence: number } }>;
  terminate: () => Promise<unknown>;
}

export function ImageToText() {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [lang, setLang] = useState<LangId>('eng');
  const [text, setText] = useState('');
  const [confidence, setConfidence] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [ocrError, setOcrError] = useState('');
  const [copied, setCopied] = useState(false);
  const workerRef = useRef<{ lang: LangId; worker: OcrWorker } | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // Terminate the worker when leaving the page.
  useEffect(() => () => { void workerRef.current?.worker.terminate().catch(() => {}); }, []);

  const run = async () => {
    if (!photo || running) return;
    setRunning(true); setOcrError(''); setText(''); setConfidence(null); setCopied(false);
    setProgress(0); setStatus('Loading OCR engine…');
    try {
      // Prepare a clean canvas: cap very large photos, upscale small ones
      // so small screenshot text has enough pixels to read.
      const longEdge = Math.max(photo.width, photo.height);
      const scale = longEdge > 2400 ? 2400 / longEdge : longEdge < 1200 ? Math.min(2, 1600 / longEdge) : 1;
      const [canvas, ctx] = makeCanvas(
        Math.max(1, Math.round(photo.width * scale)),
        Math.max(1, Math.round(photo.height * scale)),
      );
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      drawStretch(ctx, photo.bitmap, canvas.width, canvas.height);

      if (!workerRef.current || workerRef.current.lang !== lang) {
        if (workerRef.current) await workerRef.current.worker.terminate().catch(() => {});
        const { createWorker } = await import('tesseract.js');
        const worker = await createWorker(lang, undefined, {
          logger: (m: { status: string; progress: number }) => {
            setStatus(STATUS_LABEL[m.status] ?? m.status);
            if (typeof m.progress === 'number') setProgress(Math.round(m.progress * 100));
          },
        });
        workerRef.current = { lang, worker: worker as unknown as OcrWorker };
      }
      const { data } = await workerRef.current.worker.recognize(canvas);
      const out = (data.text ?? '').trim();
      setText(out);
      setConfidence(typeof data.confidence === 'number' ? Math.round(data.confidence) : null);
      setStatus('');
      if (!out) {
        setOcrError('No text was found in this image. A sharper, straighter, higher-contrast image reads much better — and check the language choice above.');
      }
    } catch (err) {
      setStatus('');
      const raw = err instanceof Error ? err.message : String(err);
      const reason = /fetch|network|load|cdn|import/i.test(raw)
        ? 'The OCR engine could not download — first use needs a few MB, so check your connection and try again.'
        : /memory|allocation/i.test(raw)
          ? 'Your phone ran out of memory reading this image. Try a smaller screenshot or crop it first.'
          : `The OCR engine stopped: ${raw}`.slice(0, 240);
      setOcrError(reason);
    } finally {
      setRunning(false); setProgress(0);
    }
  };

  const copy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      textRef.current?.select();
      document.execCommand?.('copy');
      setCopied(true);
    }
  };

  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="panel">
      <h2>Screenshot or photo → text</h2>
      <p className="sub">ছবি থেকে লেখা — drop a screenshot, a photographed page or a notice. The reading happens
        on your phone; the image is never uploaded. First use downloads the OCR engine + language data
        (a few MB, cached after that), so give it a moment on a slow connection.</p>
      <div className="presetbox">
        <div className="presetlabel">Text language</div>
        <div className="chips" style={{ marginTop: 8 }}>
          {LANGS.map(l => (
            <button key={l.id} type="button" aria-pressed={lang === l.id}
              className={'chip' + (lang === l.id ? ' on' : '')}
              onClick={() => setLang(l.id)}>{l.label}</button>
          ))}
        </div>
        <p className="note">Pick the language that is actually in the image — the wrong one reads badly.
          Clear, straight, high-contrast text works best; handwriting and blurry photos usually do not.</p>
      </div>
      <div style={{ marginTop: 14 }}>
        <Dropzone title="Drop a photo here"
          hint="Screenshot, JPG, PNG, WebP or HEIC — paste works too. Photo stays on your phone."
          onFiles={files => { setText(''); setConfidence(null); setOcrError(''); load(files); }} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        {previewUrl && <div className="preview"><img src={previewUrl} alt="Image to read text from" /></div>}
        <button className="btn" disabled={running} onClick={run}>
          {running ? 'Reading…' : 'Read text'}
        </button>
      </>)}
      {running && (
        <div className="ocrprogress" role="status" aria-live="polite">
          <div className="bar"><i style={{ width: `${Math.max(4, progress)}%` }} /></div>
          <p className="note">{status} {progress}%</p>
        </div>
      )}
      <ErrorBox error={ocrError} />
      {text && (
        <div className="textout">
          <div className="done" role="status">
            Done ✓ {words} word{words === 1 ? '' : 's'} read
            {confidence !== null ? ` · confidence ${confidence}%` : ''} — check it before you rely on it, OCR makes mistakes.
          </div>
          <label className="field">Extracted text (editable)
            <textarea ref={textRef} rows={10} value={text} aria-label="Extracted text"
              onChange={e => { setText(e.target.value); setCopied(false); }} />
          </label>
          <div className="row">
            <button className="btn" onClick={copy}>{copied ? 'Copied ✓' : 'Copy text'}</button>
            <button className="btn ghost" onClick={() => downloadBlob(
              new Blob([text], { type: 'text/plain;charset=utf-8' }),
              `${photo ? baseName(photo.name) : 'image'}-text.txt`,
            )}>Download .txt</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ QR */

const QR_SIZES = [256, 512, 1024] as const;

interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect: (source: ImageBitmap) => Promise<DetectedBarcode[]> }

export function QrCodeGenerator() {
  const [value, setValue] = useState('');
  const [sizeMode, setSizeMode] = useState<'preset' | 'custom'>('preset');
  const [size, setSize] = useState<number>(512);
  const [fg, setFg] = useState('#22201c');
  const [bg, setBg] = useState('#ffffff');
  const [level, setLevel] = useState<'M' | 'Q' | 'H'>('M');
  const [dataUrl, setDataUrl] = useState('');
  const [qrError, setQrError] = useState('');

  const [readerSupported, setReaderSupported] = useState<boolean | null>(null);
  const [readResult, setReadResult] = useState('');
  const [readError, setReadError] = useState('');
  const [reading, setReading] = useState(false);

  useEffect(() => {
    setReaderSupported('BarcodeDetector' in window);
  }, []);

  const generate = useCallback(async () => {
    const text = value.trim();
    if (!text) { setDataUrl(''); setQrError(''); return; }
    try {
      const QRCode = (await import('qrcode')).default;
      const url = await QRCode.toDataURL(text, {
        width: size, margin: 2, errorCorrectionLevel: level,
        color: { dark: fg, light: bg },
      });
      setDataUrl(url); setQrError('');
    } catch (err) {
      setDataUrl('');
      setQrError('Text is too long for one QR code. Make it short and try again. '
        + `(${err instanceof Error ? err.message : 'code too dense'})`.slice(0, 160));
    }
  }, [value, size, fg, bg, level]);

  useEffect(() => {
    const t = setTimeout(generate, 250);
    return () => clearTimeout(t);
  }, [generate]);

  const download = async () => {
    if (!dataUrl) return;
    const blob = await (await fetch(dataUrl)).blob();
    downloadBlob(blob, `qr-code-${size}x${size}.png`);
  };

  const readQr = async (files: File[]) => {
    const file = files[0]; if (!file) return;
    setReadResult(''); setReadError('');
    const BD = (window as unknown as { BarcodeDetector?: new (o?: object) => BarcodeDetectorLike }).BarcodeDetector;
    if (!BD) {
      setReadError('QR reading is not available in this browser (no BarcodeDetector API). The generator above works everywhere; to read a QR, use your phone camera app.');
      return;
    }
    setReading(true);
    try {
      const bitmap = await createImageBitmap(file);
      const codes = await new BD({ formats: ['qr_code'] }).detect(bitmap);
      if (codes.length && codes[0].rawValue) setReadResult(codes[0].rawValue);
      else setReadError('No QR code found. Try a clear, straight photo. Keep the full code in the photo.');
    } catch {
      setReadError('Sorry, this QR code could not be read.');
    } finally { setReading(false); }
  };

  const lowContrast = fg.toLowerCase() === bg.toLowerCase();

  return (
    <div className="panel">
      <h2>QR code generator</h2>
      <p className="sub">Link, phone number, Wi-Fi name, any text — made on your phone, photo stays on your phone, no expiry,
        no tracking redirect. The code contains exactly what you type.</p>
      <div className="controls">
        <label className="field">Text or link
          <textarea rows={3} value={value} aria-label="QR text or link"
            placeholder="Type your link or text — e.g. https://example.com/your-link"
            onChange={e => setValue(e.target.value)} />
        </label>
        <div className="row">
          {sizeMode === 'preset' ? (
          <label className="field">Size
            <select value={QR_SIZES.includes(size as typeof QR_SIZES[number]) ? size : 512}
              aria-label="QR size"
              onChange={e => { if (e.target.value === 'custom') setSizeMode('custom'); else setSize(+e.target.value); }}>
              {QR_SIZES.map(s => <option key={s} value={s}>{s}×{s} px</option>)}
              <option value="custom">Custom size…</option>
            </select></label>
          ) : (
          <label className="field">Custom size (px)
            <input type="number" min={64} max={4096} value={size || ''} aria-label="Custom QR size in pixels"
              onChange={e => setSize(Math.max(64, Math.min(4096, +e.target.value || 64)))} />
            <button type="button" className="minibtn plain" onClick={() => { setSizeMode('preset'); setSize(512); }}>Use preset sizes</button></label>
          )}
          <label className="field">Error correction
            <select value={level} aria-label="Error correction" onChange={e => setLevel(e.target.value as 'M' | 'Q' | 'H')}>
              <option value="M">M — normal</option>
              <option value="Q">Q — print</option>
              <option value="H">H — logo/damage</option>
            </select></label>
          <label className="field">Code colour
            <input type="color" value={fg} aria-label="Code colour" onChange={e => setFg(e.target.value)} /></label>
          <label className="field">Background
            <input type="color" value={bg} aria-label="Background colour" onChange={e => setBg(e.target.value)} /></label>
        </div>
        {lowContrast && <p className="note">Code and background are the same colour — scanners will not see it. Keep the code dark on a light background.</p>}
      </div>
      <ErrorBox error={qrError} />
      {!value.trim() && (
        <div className="preview qrpreview">
          <p className="note" style={{ marginTop: 0 }}>Type your link or text above — your QR code will appear here.</p>
          <button className="btn" disabled>Download QR PNG</button>
        </div>
      )}
      {dataUrl && (
        <div className="preview qrpreview">
          <img src={dataUrl} alt="Generated QR code" style={{ width: 'min(280px, 100%)', height: 'auto' }} />
          <div className="meta">{size}×{size} px PNG · test it with your phone camera before printing</div>
          <button className="btn" onClick={download}>Download qr-code-{size}x{size}.png</button>
        </div>
      )}

      <div className="half">
        <h3 className="half-title">Read a QR code <span>স্ক্যান</span></h3>
        <p className="sub">Have a QR image or screenshot? Drop it here to see what is inside — read on your phone.</p>
        {readerSupported === false && (
          <p className="note" role="status">QR reading is not available in this browser (no BarcodeDetector API) —
            the generator above still works. To read a QR code, use your phone camera app.</p>
        )}
        <div style={{ marginTop: 14 }}>
          <Dropzone title="Put a QR photo here" hint="Screenshot or photo of a QR code. Photo stays on your phone."
            buttonLabel="Pick a QR photo" onFiles={readQr} />
        </div>
        {reading && <p className="note">Reading…</p>}
        <ErrorBox error={readError} />
        {readResult && (
          <div className="textout">
            <div className="done" role="status">Done ✓ QR code read</div>
            <label className="field">What the QR contains
              <textarea rows={3} readOnly value={readResult} aria-label="QR result" />
            </label>
            {/^https?:\/\//i.test(readResult.trim()) && (
              <p className="note">It is a link — check the address carefully before opening it:
                {' '}<a href={readResult.trim()} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>{readResult.trim()}</a></p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
