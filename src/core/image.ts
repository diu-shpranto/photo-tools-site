// Framework-free image core — shared later with the Expo app where possible.
export interface LoadedImage { bitmap: ImageBitmap; width: number; height: number; name: string; size: number; type: string }

/** The photo itself could not be opened (format/decode) — not a model failure. */
export class ImageDecodeError extends Error {
  format: string;
  constructor(format: string, detail?: string) {
    super(detail || `This photo format (${format}) could not be opened — try a JPG or PNG version of the same photo.`);
    this.name = 'ImageDecodeError';
    this.format = format;
  }
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'heif', 'mif1', 'mif2', 'msf1', 'avif']);
export function formatLabel(file: File | Blob, name = ''): string {
  const ext = (name || (file as File).name || '').split('.').pop()?.toUpperCase();
  if (ext && ext.length <= 5 && ext !== name.toUpperCase()) return ext === 'JPG' ? 'JPG' : ext;
  const sub = (file.type || '').split('/')[1]?.toUpperCase();
  return sub || 'unknown';
}

/** HEIC/HEIF by MIME type, extension, or ISO-BMFF ftyp magic bytes. */
export async function isHeic(file: File | Blob, name = ''): Promise<boolean> {
  // Magic bytes first: after HEIC→JPEG conversion the filename still ends
  // in .heic, and the converted bytes must not be converted again.
  try {
    const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    const ascii = (from: number, len: number) => String.fromCharCode(...head.subarray(from, from + len));
    if (head.length >= 12 && ascii(4, 4) === 'ftyp') {
      const brands = [ascii(8, 4)];
      for (let i = 16; i + 4 <= head.length; i += 4) brands.push(ascii(i, 4));
      // AVIF shares the container but Chrome decodes it natively — only
      // treat a file as HEIC when a HEIF-family brand is present.
      return brands.some(b => HEIC_BRANDS.has(b) && b !== 'avif');
    }
    const isJpeg = head[0] === 0xff && head[1] === 0xd8;
    const isPng = head[0] === 0x89 && ascii(1, 3) === 'PNG';
    const isGif = ascii(0, 3) === 'GIF';
    const isWebp = ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP';
    if (isJpeg || isPng || isGif || isWebp) return false;
  } catch { /* fall through to type/extension */ }
  const type = (file.type || '').toLowerCase();
  if (type === 'image/heic' || type === 'image/heif' || type === 'image/heic-sequence' || type === 'image/heif-sequence') return true;
  const fname = (name || (file as File).name || '').toLowerCase();
  return /\.(heic|heif)$/.test(fname);
}

/**
 * Turn any picked photo into a Blob the browser can decode. HEIC/HEIF
 * (common from phone galleries; Android Chrome cannot decode it) is
 * converted to JPEG on-device via heic2any (MIT), lazy-loaded so the
 * ~1.3 MB decoder chunk is only fetched when a HEIC photo is picked.
 */
export async function normalizeImageFile(
  file: File | Blob, name = 'photo', onProgress?: (label: string) => void,
): Promise<Blob> {
  if (!(await isHeic(file, name))) return file;
  onProgress?.('Converting your HEIC photo on this device…');
  try {
    const { default: heic2any } = await import('heic2any');
    // heic2any refuses blobs whose MIME type looks browser-readable
    // (ERR_USER "already browser readable") — hand it HEIC-typed bytes.
    const bytes = new Blob([await file.arrayBuffer()], { type: 'image/heic' });
    const out = await heic2any({ blob: bytes, toType: 'image/jpeg', quality: 0.92 });
    return Array.isArray(out) ? out[0] : out;
  } catch (err) {
    throw new ImageDecodeError('HEIC',
      `This photo format (HEIC) could not be converted on this device — try a JPG or PNG version of the same photo. (${err instanceof Error ? err.message : JSON.stringify(err)})`.slice(0, 300));
  }
}

function decodeViaImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image element failed to decode'));
    img.src = src;
    if (typeof img.decode === 'function') img.decode().then(() => resolve(img), () => { /* onload/onerror decides */ });
  });
}

async function bitmapFromImg(img: HTMLImageElement): Promise<ImageBitmap> {
  try { return await createImageBitmap(img); } catch { /* draw via canvas */ }
  const [canvas, ctx] = makeCanvas(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, 0, 0);
  return createImageBitmap(canvas);
}

/** createImageBitmap → <img>+objectURL → <img>+dataURL, in that order. */
export async function decodeBitmap(blob: Blob): Promise<ImageBitmap> {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* next */ }
  try { return await createImageBitmap(blob); } catch { /* next */ }
  const url = URL.createObjectURL(blob);
  try { return await bitmapFromImg(await decodeViaImg(url)); }
  catch { /* next */ } finally { URL.revokeObjectURL(url); }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('could not read the file'));
    reader.readAsDataURL(blob);
  });
  return bitmapFromImg(await decodeViaImg(dataUrl));
}

export async function loadImageFile(
  file: File | Blob, name = 'photo', onProgress?: (label: string) => void,
): Promise<LoadedImage> {
  const fname = (file as File).name || name;
  const blob = await normalizeImageFile(file, fname, onProgress);
  try {
    const bitmap = await decodeBitmap(blob);
    return { bitmap, width: bitmap.width, height: bitmap.height, name: fname, size: file.size, type: blob.type || file.type };
  } catch (err) {
    if (err instanceof ImageDecodeError) throw err;
    throw new ImageDecodeError(formatLabel(file, fname),
      `This photo could not be opened (${formatLabel(file, fname)}) — it may be damaged or in a format this browser cannot read. Try a JPG or PNG version of the same photo. (${err instanceof Error ? err.name + ': ' + err.message : String(err)})`.slice(0, 300));
  }
}
export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d')!; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  return [c, ctx];
}
export function canvasToBlob(c: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not create the file.'))), type, quality));
}
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export const baseName = (n: string) => n.replace(/\.[^.]+$/, '') || 'photo';
export const fmtKB = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`;

/** Draw bitmap into w×h, cover-crop around a focal point (0..1). */
export function drawCover(ctx: CanvasRenderingContext2D, img: ImageBitmap, w: number, h: number, fx = 0.5, fy = 0.5, zoom = 1) {
  const scale = Math.max(w / img.width, h / img.height) * zoom;
  const dw = img.width * scale, dh = img.height * scale;
  const dx = Math.min(0, Math.max(w - dw, w / 2 - dw * fx));
  const dy = Math.min(0, Math.max(h - dh, h / 2 - dh * fy));
  ctx.drawImage(img, dx, dy, dw, dh);
}

/** Encode canvas as JPEG at/under targetKB by binary-searching quality, then shrinking. */
export async function encodeUnderKB(canvas: HTMLCanvasElement, targetKB: number): Promise<{ blob: Blob; width: number; height: number }> {
  const target = targetKB * 1024;
  let current = canvas;
  for (let attempt = 0; attempt < 6; attempt++) {
    let lo = 0.05, hi = 0.95, best: Blob | null = null;
    for (let i = 0; i < 8; i++) {
      const q = (lo + hi) / 2;
      const blob = await canvasToBlob(current, 'image/jpeg', q);
      if (blob.size <= target) { best = blob; lo = q; } else hi = q;
    }
    if (best) return { blob: best, width: current.width, height: current.height };
    const [next, nctx] = makeCanvas(current.width * 0.8, current.height * 0.8);
    nctx.fillStyle = '#fff'; nctx.fillRect(0, 0, next.width, next.height);
    nctx.drawImage(current, 0, 0, next.width, next.height);
    current = next;
  }
  const blob = await canvasToBlob(current, 'image/jpeg', 0.05);
  return { blob, width: current.width, height: current.height };
}

export const PASSPORT_SIZES = [
  { id: '45x55', label: '45 × 55 mm', mm: [45, 55] as const, note: 'Bangladesh / EU passport & visa' },
  { id: '35x45', label: '35 × 45 mm', mm: [35, 45] as const, note: 'UK / Schengen visa, many ID cards' },
  { id: '2x2', label: '2 × 2 inch', mm: [50.8, 50.8] as const, note: 'US passport & visa' },
];
export const mmToPx = (mm: number, dpi = 300) => Math.round((mm / 25.4) * dpi);
