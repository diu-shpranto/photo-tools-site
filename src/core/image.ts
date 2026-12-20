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
    // Quality 96: this JPEG is an intermediate every tool re-encodes from,
    // so it must not throw detail away before the real output is made.
    const out = await heic2any({ blob: bytes, toType: 'image/jpeg', quality: 0.96 });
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

/** Friendly ceilings so a huge file fails with words, not a frozen tab. */
export const MAX_IMAGE_BYTES = 60 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 120_000_000;

export async function loadImageFile(
  file: File | Blob, name = 'photo', onProgress?: (label: string) => void,
): Promise<LoadedImage> {
  const fname = (file as File).name || name;
  if (file.size > MAX_IMAGE_BYTES) {
    throw new ImageDecodeError(formatLabel(file, fname),
      `This photo is ${(file.size / 1024 / 1024).toFixed(0)} MB — too large for a browser tool to open safely. `
      + 'Please use a copy under 60 MB (most phone photos are 2–12 MB).');
  }
  const blob = await normalizeImageFile(file, fname, onProgress);
  try {
    const bitmap = await decodeBitmap(blob);
    if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) {
      const { width: bw, height: bh } = bitmap;
      const mp = Math.round(bw * bh / 1_000_000);
      bitmap.close();
      throw new ImageDecodeError(formatLabel(file, fname),
        `This photo is ${bw}×${bh} (${mp} megapixels) — too large for a browser tool. `
        + 'Please use a smaller copy (under ~120 megapixels).');
    }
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
/* Decimal KB everywhere (1 KB = 1000 bytes): many BD forms count
 * 100KB as 100,000 bytes, so display and targets use the same maths. */
export const fmtKB = (bytes: number) => bytes < 1000 ? `${bytes} B` : bytes < 1000 * 1000 ? `${(bytes / 1000).toFixed(bytes < 10000 ? 1 : 0)} KB` : `${(bytes / 1000 / 1000).toFixed(2)} MB`;

type Drawable = ImageBitmap | HTMLCanvasElement;
const srcW = (s: Drawable) => s.width;
const srcH = (s: Drawable) => s.height;

/**
 * Stepped downscale: halve repeatedly until within 2× of the target, then
 * one final draw. A single drawImage from a 2448×3264 phone photo straight
 * to 300×300 samples too few source pixels and looks soft/blurry — this is
 * the classic fix and keeps edges crisp at small sizes.
 */
function steppedDraw(ctx: CanvasRenderingContext2D, src: Drawable,
  sx: number, sy: number, sw: number, sh: number,
  dx: number, dy: number, dw: number, dh: number) {
  let cur: Drawable = src;
  let cx = sx, cy = sy, cw = sw, ch = sh;
  while (cw > dw * 2 || ch > dh * 2) {
    const nw = Math.max(Math.round(dw), Math.ceil(cw / 2));
    const nh = Math.max(Math.round(dh), Math.ceil(ch / 2));
    const [step, sctx] = makeCanvas(nw, nh);
    sctx.drawImage(cur, cx, cy, cw, ch, 0, 0, nw, nh);
    cur = step; cx = 0; cy = 0; cw = nw; ch = nh;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, cx, cy, cw, ch, dx, dy, dw, dh);
}

/**
 * Unsharp amount by output edge, matching the Android app (v1.0.8):
 * app amounts are 0.8 / 0.65 / 0.45 for ≤350 / ≤700 / ≤1200px, but the
 * app kernel is out = v + a·(4v − neighbours)/4 while this kernel is
 * out = v + a·(4v − neighbours) — so the same strength here is a/4.
 * (The old flat 0.22 was already ≈ app 0.88; raising it toward 0.8
 * would quadruple the correction and halo badly.)
 */
export function sharpenAmount(maxEdge: number): number {
  if (maxEdge <= 350) return 0.2;    // app 0.8
  if (maxEdge <= 700) return 0.1625; // app 0.65
  if (maxEdge <= 1200) return 0.1125; // app 0.45
  return 0;
}

/**
 * Mild unsharp mask (3×3) for small outputs — restores the edge contrast
 * downscaling removes. Amount is deliberately subtle to avoid halos.
 */
export function sharpenCanvas(canvas: HTMLCanvasElement, amount = 0.2) {
  const { width: w, height: h } = canvas;
  if (w < 3 || h < 3) return;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const out = new Uint8ClampedArray(d);
  const a = amount, center = 1 + 4 * a;
  for (let y = 0; y < h; y++) {
    const yu = Math.max(0, y - 1) * w, yd = Math.min(h - 1, y + 1) * w, yc = y * w;
    for (let x = 0; x < w; x++) {
      const xl = Math.max(0, x - 1), xr = Math.min(w - 1, x + 1);
      const i = (yc + x) * 4;
      if (d[i + 3] === 0) continue;
      for (let ch = 0; ch < 3; ch++) {
        out[i + ch] = center * d[i + ch]
          - a * (d[(yu + x) * 4 + ch] + d[(yd + x) * 4 + ch] + d[(yc + xl) * 4 + ch] + d[(yc + xr) * 4 + ch]);
      }
    }
  }
  img.data.set(out);
  ctx.putImageData(img, 0, 0);
}

/** Sharpen downscaled outputs up to 1200px edge (app parity; was ≤600px,
 *  which left passport 531×650 and social sizes unsharpened). Never on
 *  tiny outputs (favicons): shortest edge must be ≥80px, as in the app. */
function maybeSharpen(canvas: HTMLCanvasElement, downscaled: boolean) {
  if (!downscaled || Math.min(canvas.width, canvas.height) < 80) return;
  const amount = sharpenAmount(Math.max(canvas.width, canvas.height));
  if (amount > 0) sharpenCanvas(canvas, amount);
}

/** Draw bitmap into w×h, cover-crop around a focal point (0..1). Stepped + sharpened when small. */
export function drawCover(ctx: CanvasRenderingContext2D, img: ImageBitmap, w: number, h: number, fx = 0.5, fy = 0.5, zoom = 1) {
  const scale = Math.max(w / img.width, h / img.height) * zoom;
  const dw = img.width * scale, dh = img.height * scale;
  const dx = Math.min(0, Math.max(w - dw, w / 2 - dw * fx));
  const dy = Math.min(0, Math.max(h - dh, h / 2 - dh * fy));
  // Render to a temp canvas so sharpening never touches neighbouring
  // content (collage cells, clipped crops), then blit respecting the
  // caller's transform/clip.
  const [tmp, tctx] = makeCanvas(w, h);
  steppedDraw(tctx, img, 0, 0, img.width, img.height, dx, dy, dw, dh);
  maybeSharpen(tmp, scale < 1);
  ctx.drawImage(tmp, 0, 0);
}

/** Draw the whole bitmap stretched to w×h (stepped + sharpened when small). */
export function drawStretch(ctx: CanvasRenderingContext2D, img: Drawable, w: number, h: number) {
  const [tmp, tctx] = makeCanvas(w, h);
  steppedDraw(tctx, img, 0, 0, srcW(img), srcH(img), 0, 0, w, h);
  maybeSharpen(tmp, w < srcW(img) || h < srcH(img));
  ctx.drawImage(tmp, 0, 0);
}

/**
 * Edge enhancement for upscaled output: a real unsharp mask (fine blur,
 * amount ~0.9) plus a gentler wide-radius clarity pass and a touch of
 * contrast/saturation. The old 3×3 sharpen at 0.15 was invisible — and
 * skipped entirely above 16 MP, which is exactly a 2× phone photo.
 * Corrections are capped and tiny details are soft-thresholded so edges
 * get crisper without halos or amplified JPEG noise. This is still not
 * AI: it strengthens edges that exist, it cannot invent detail.
 * Processed in horizontal strips so a 32 MP output never needs several
 * full-size pixel buffers at once on a phone.
 */
export function enhanceUpscaledCanvas(canvas: HTMLCanvasElement, scale = 2) {
  const { width: w, height: h } = canvas;
  if (w < 8 || h < 8) return;
  const ctx = canvas.getContext('2d')!;
  // Blurred copies via downscale→upscale (fast, works everywhere).
  const blurred = (divisor: number) => {
    const [small, sctx] = makeCanvas(Math.max(1, Math.round(w / divisor)), Math.max(1, Math.round(h / divisor)));
    sctx.drawImage(canvas, 0, 0, small.width, small.height);
    return small;
  };
  const fineSmall = blurred(2);    // unsharp reference
  const claritySmall = blurred(8); // local-contrast reference
  const detailAmount = scale >= 3 ? 0.95 : 0.9;
  const clarityAmount = 0.24;
  const cap = 32;
  const stripH = Math.max(64, Math.min(512, Math.round(4_000_000 / w)));
  for (let y0 = 0; y0 < h; y0 += stripH) {
    const sh = Math.min(stripH, h - y0);
    const strip = (small: HTMLCanvasElement) => {
      const [c, cctx] = makeCanvas(w, sh);
      cctx.drawImage(small,
        0, y0 * small.height / h, small.width, sh * small.height / h,
        0, 0, w, sh);
      return cctx.getImageData(0, 0, w, sh).data;
    };
    const img = ctx.getImageData(0, y0, w, sh);
    const d = img.data;
    const fine = strip(fineSmall);
    const clarity = strip(claritySmall);
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 250) continue; // leave transparency edges alone
      let r = 0, g = 0, b = 0;
      for (let ch = 0; ch < 3; ch++) {
        const v = d[i + ch];
        let detail = v - fine[i + ch];
        if (Math.abs(detail) < 3) detail *= Math.abs(detail) / 3;
        let corr = detail * detailAmount + (v - clarity[i + ch]) * clarityAmount;
        corr = Math.max(-cap, Math.min(cap, corr));
        const out = (v + corr - 128) * 1.03 + 128; // slight contrast
        if (ch === 0) r = out; else if (ch === 1) g = out; else b = out;
      }
      const gray = (r + g + b) / 3; // slight saturation
      d[i] = gray + (r - gray) * 1.025;
      d[i + 1] = gray + (g - gray) * 1.025;
      d[i + 2] = gray + (b - gray) * 1.025;
    }
    ctx.putImageData(img, 0, y0);
  }
}

/**
 * High-quality upscale: grow in ≤1.5× steps with smoothing on, then
 * edge enhancement (unsharp + clarity). One big drawImage jump is
 * softer. This makes more pixels, not more detail — a soft photo
 * stays soft, just bigger, with crisper existing edges.
 */
export function upscaleCanvas(img: ImageBitmap, w: number, h: number): HTMLCanvasElement {
  let cur: Drawable = img;
  let cw = img.width, ch = img.height;
  while (cw < w || ch < h) {
    const nw = Math.min(w, Math.max(cw + 1, Math.round(cw * 1.5)));
    const nh = Math.min(h, Math.max(ch + 1, Math.round(ch * 1.5)));
    const [step, sctx] = makeCanvas(nw, nh);
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
    cur = step; cw = nw; ch = nh;
    if (nw === w && nh === h) break;
  }
  const [out, octx] = makeCanvas(w, h);
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(cur, 0, 0, cw, ch, 0, 0, w, h);
  enhanceUpscaledCanvas(out, Math.max(w / img.width, h / img.height));
  return out;
}

/** Draw the whole bitmap fitted inside w×h (stepped + sharpened when small).
 *  fx/fy position it (0..1), zoom > 1 crops in like drawCover. */
export function drawContain(ctx: CanvasRenderingContext2D, img: ImageBitmap, w: number, h: number, fx = 0.5, fy = 0.5, zoom = 1) {
  const scale = Math.min(w / img.width, h / img.height) * zoom;
  const dw = img.width * scale, dh = img.height * scale;
  const [tmp, tctx] = makeCanvas(w, h);
  steppedDraw(tctx, img, 0, 0, img.width, img.height, (w - dw) * fx, (h - dh) * fy, dw, dh);
  maybeSharpen(tmp, scale < 1);
  ctx.drawImage(tmp, 0, 0);
}

/**
 * Encode canvas as JPEG at/under targetKB at the HIGHEST quality that fits.
 * Fine binary search (12 steps, up to q0.98 — app parity) so a 300×300 job
 * photo under 100KB keeps near-max quality instead of landing needlessly
 * low. Quality is never pushed below 0.35 at a given size — past that,
 * shrinking the dimensions a gentle 8% step (stepped + sharpened) looks
 * sharper than a smeared full-size JPEG. Fixed-size callers (job
 * photo/signature) pass an already-exact canvas; if even q0.35 overflows,
 * dimensions shrink only as a last resort so the KB ceiling always holds.
 */
export async function encodeUnderKB(canvas: HTMLCanvasElement, targetKB: number, maxQuality = 0.98): Promise<{ blob: Blob; width: number; height: number }> {
  // Use 99% of the decimal ceiling (100KB -> 99,000 bytes, still safely
  // under the 100,000 a form counts) — app parity; the old 97% left
  // quality on the table for no reason.
  const target = Math.max(1000, Math.floor(targetKB * 1000 * 0.99));
  let current = canvas;
  // 8% steps need more attempts than the old 20% steps to reach a tight
  // target from a full-size photo (0.92^40 ≈ 0.036). The q0.35 floor is
  // checked first, so a size that cannot fit costs one encode, not 13.
  for (let attempt = 0; attempt < 40; attempt++) {
    let floor = await canvasToBlob(current, 'image/jpeg', 0.35);
    if (floor.size <= target && attempt > 0) {
      // Sharpen ONCE, at the final size only. Sharpening at every 8%
      // shrink step would stack ~7 unsharp passes and amplify noise/halos.
      maybeSharpen(current, true);
      floor = await canvasToBlob(current, 'image/jpeg', 0.35);
    }
    if (floor.size <= target) {
      const top = await canvasToBlob(current, 'image/jpeg', maxQuality);
      if (top.size <= target) return { blob: top, width: current.width, height: current.height };
      let lo = 0.35, hi = maxQuality, best: Blob = floor;
      for (let i = 0; i < 12; i++) {
        const q = (lo + hi) / 2;
        const blob = await canvasToBlob(current, 'image/jpeg', q);
        if (blob.size <= target) { best = blob; lo = q; } else hi = q;
      }
      return { blob: best, width: current.width, height: current.height };
    }
    if (Math.min(current.width, current.height) <= 40) break;
    const [next, nctx] = makeCanvas(current.width * 0.92, current.height * 0.92);
    nctx.fillStyle = '#fff'; nctx.fillRect(0, 0, next.width, next.height);
    // Stepped draw WITHOUT sharpening (see above — sharpened once, at
    // the size that finally fits).
    steppedDraw(nctx, current, 0, 0, current.width, current.height, 0, 0, next.width, next.height);
    current = next;
  }
  // Last resort: lowest quality at the smallest size reached.
  let lo = 0.05, hi = 0.35, best: Blob | null = null;
  for (let i = 0; i < 10; i++) {
    const q = (lo + hi) / 2;
    const blob = await canvasToBlob(current, 'image/jpeg', q);
    if (blob.size <= target) { best = blob; lo = q; } else hi = q;
  }
  const blob = best ?? await canvasToBlob(current, 'image/jpeg', 0.05);
  return { blob, width: current.width, height: current.height };
}

/* ---------------- interactive crop system ----------------
 * State: cx/cy = image centre as a fraction of the output frame,
 * zoom 1..4 (1 = cover/contain fit), rot = straighten degrees ±5.
 * The same state drives the on-screen stage and the final render, so
 * what the user frames is exactly what downloads. */
export interface CropState { cx: number; cy: number; zoom: number; rot: number }

export interface CropGeometry {
  dw: number; dh: number; // displayed image size in output px
  scale: number;          // output px per source px
  srcAcross: number;      // source pixels spanning the output width
  ex: number; ey: number; // rotated half-extents in output px
}

export function cropGeometry(iw: number, ih: number, w: number, h: number,
  state: CropState, contain = false): CropGeometry {
  const fit = contain ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  let scale = fit * state.zoom;
  const r = Math.abs(state.rot) * Math.PI / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  if (!contain && state.rot !== 0) {
    // Extra scale so the rotated photo still covers every frame corner.
    const dw0 = iw * scale, dh0 = ih * scale;
    const factor = Math.max(1, w / (dw0 * cos + dh0 * sin), h / (dw0 * sin + dh0 * cos));
    scale *= factor;
  }
  const dw = iw * scale, dh = ih * scale;
  return {
    dw, dh, scale,
    srcAcross: w / scale,
    ex: (dw * cos + dh * sin) / 2,
    ey: (dw * sin + dh * cos) / 2,
  };
}

/** Keep the photo covering the frame (cover) or inside it (contain). */
export function clampCrop(state: CropState, iw: number, ih: number, w: number, h: number,
  contain = false): CropState {
  const zoom = Math.min(4, Math.max(1, state.zoom));
  const rot = Math.min(5, Math.max(-5, state.rot));
  const g = cropGeometry(iw, ih, w, h, { ...state, zoom, rot }, contain);
  const range = (half: number, frame: number): [number, number] => {
    const a = half / frame, b = 1 - half / frame;
    return [Math.min(a, b), Math.max(a, b)];
  };
  const [lox, hix] = range(g.ex, w);
  const [loy, hiy] = range(g.ey, h);
  return {
    cx: Math.min(hix, Math.max(lox, state.cx)),
    cy: Math.min(hiy, Math.max(loy, state.cy)),
    zoom, rot,
  };
}

/** Default framing: focal point fy (0..1 of image height) at frame centre. */
export function defaultCrop(iw: number, ih: number, w: number, h: number,
  fy = 0.5, contain = false): CropState {
  const g = cropGeometry(iw, ih, w, h, { cx: 0.5, cy: 0.5, zoom: 1, rot: 0 }, contain);
  return clampCrop({ cx: 0.5, cy: 0.5 + (g.dh / h) * (0.5 - fy), zoom: 1, rot: 0 }, iw, ih, w, h, contain);
}

/**
 * Render the framed crop at exact output size w×h through the same
 * stepped-downscale + sharpening pipeline as every other tool (the
 * blur fix), with straighten rotation applied. cleanWhite thresholds
 * paper to pure white (signature).
 */
export function renderCropCanvas(photo: LoadedImage, w: number, h: number,
  state: CropState, opts: { contain?: boolean; cleanWhite?: boolean } = {}): HTMLCanvasElement {
  const contain = !!opts.contain;
  const s = clampCrop(state, photo.width, photo.height, w, h, contain);
  const g = cropGeometry(photo.width, photo.height, w, h, s, contain);
  // Intermediate: stepped-downscale the whole photo so the final rotated
  // draw never samples more than ~2 source px per output px.
  const k = Math.min(1, 2 * g.scale);
  let src: Drawable = photo.bitmap;
  if (k < 1) {
    const [inter, ictx] = makeCanvas(photo.width * k, photo.height * k);
    steppedDraw(ictx, photo.bitmap, 0, 0, photo.width, photo.height, 0, 0, inter.width, inter.height);
    src = inter;
  }
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(s.cx * w, s.cy * h);
  ctx.rotate(s.rot * Math.PI / 180);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, -g.dw / 2, -g.dh / 2, g.dw, g.dh);
  ctx.restore();
  if (opts.cleanWhite) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = lum > 200 ? 255 : Math.max(0, Math.min(255, (lum - 40) * 1.15));
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  } else {
    maybeSharpen(c, g.scale < 1);
  }
  return c;
}

export const PASSPORT_SIZES = [
  { id: '45x55', label: '45 × 55 mm', mm: [45, 55] as const, note: 'Bangladesh / EU passport & visa' },
  { id: '35x45', label: '35 × 45 mm', mm: [35, 45] as const, note: 'UK / Schengen visa, many ID cards' },
  { id: '2x2', label: '2 × 2 inch', mm: [50.8, 50.8] as const, note: 'US passport & visa' },
];
export const mmToPx = (mm: number, dpi = 300) => Math.round((mm / 25.4) * dpi);

/**
 * Set the JFIF density (DPI) bytes of a JPEG without re-encoding the
 * pixels. Canvas JPEGs carry a JFIF APP0 segment with density unit 0
 * (aspect ratio only, usually 1×1); we rewrite unit=1 (dots per inch)
 * and X/Y density = dpi, so print software reads the intended size.
 * If the JPEG has no JFIF segment, one is inserted after the SOI marker.
 */
export async function setJpegDpi(blob: Blob, dpi: number): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return blob; // not a JPEG
  // Walk segments looking for APP0 "JFIF\0".
  let i = 2;
  while (i + 4 <= bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    if (marker === 0xda || marker === 0xd9) break; // start of scan / EOI
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xe0 && len >= 16 &&
      String.fromCharCode(...bytes.subarray(i + 4, i + 9)) === 'JFIF\0') {
      const out = new Uint8Array(bytes);
      out[i + 11] = 1; // density unit: dots per inch
      out[i + 12] = d >> 8; out[i + 13] = d & 0xff; // X density
      out[i + 14] = d >> 8; out[i + 15] = d & 0xff; // Y density
      return new Blob([out as BlobPart], { type: 'image/jpeg' });
    }
    i += 2 + len;
  }
  // No JFIF segment — insert a minimal APP0 right after SOI.
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, // APP0, len 16, "JFIF\0"
    0x01, 0x01, 0x01, d >> 8, d & 0xff, d >> 8, d & 0xff, 0x00, 0x00,
  ]);
  const out = new Uint8Array(bytes.length + app0.length);
  out.set(bytes.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(bytes.subarray(2), 2 + app0.length);
  return new Blob([out as BlobPart], { type: 'image/jpeg' });
}

/**
 * Dependency-free .ico writer: PNG-compressed entries (16/32/48…),
 * the format every modern browser and Windows accept.
 */
export async function makeIco(pngs: { size: number; blob: Blob }[]): Promise<Blob> {
  const entries = await Promise.all(pngs.map(async p => ({
    size: p.size, data: new Uint8Array(await p.blob.arrayBuffer()),
  })));
  const header = new DataView(new ArrayBuffer(6));
  header.setUint16(0, 0, true); // reserved
  header.setUint16(2, 1, true); // type: icon
  header.setUint16(4, entries.length, true);
  const parts: BlobPart[] = [header.buffer];
  let offset = 6 + entries.length * 16;
  for (const e of entries) {
    const dir = new DataView(new ArrayBuffer(16));
    dir.setUint8(0, e.size >= 256 ? 0 : e.size); // width (0 = 256)
    dir.setUint8(1, e.size >= 256 ? 0 : e.size); // height
    dir.setUint8(2, 0); // palette colours
    dir.setUint8(3, 0); // reserved
    dir.setUint16(4, 1, true); // colour planes
    dir.setUint16(6, 32, true); // bits per pixel
    dir.setUint32(8, e.data.length, true);
    dir.setUint32(12, offset, true);
    parts.push(dir.buffer);
    offset += e.data.length;
  }
  for (const e of entries) parts.push(e.data as BlobPart);
  return new Blob(parts, { type: 'image/x-icon' });
}
