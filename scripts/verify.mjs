// Headless verification: every route's prerendered HTML + real tool runs
// with sample files in /tmp/pt-test (photo.jpg/png/heic, signature.jpg, doc.pdf).
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.xml': 'application/xml', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(dist, p);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/html' });
    return res.end(readFileSync(join(dist, '404.html')));
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const { ROUTES } = await import(join(root, 'dist-ssr/entry-server.js'));
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); ok ? pass++ : fail++; };

// --- raw prerendered HTML ---
for (const route of ROUTES) {
  const html = await (await fetch(base + route.path)).text();
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
  const h1 = html.match(/<h1>([\s\S]*?)<\/h1>/)?.[1].replace(/<[^>]+>/g, '') ?? '';
  check(`route ${route.path}`, title === route.title && h1.length > 3, `title="${title.slice(0, 60)}" h1="${h1.slice(0, 50)}"`);
}
const sitemap = await (await fetch(base + '/sitemap.xml')).text();
check('sitemap.xml', (sitemap.match(/<url>/g) ?? []).length === ROUTES.length, `${ROUTES.length} urls`);
check('robots.txt', (await (await fetch(base + '/robots.txt')).text()).includes('Sitemap:'));

// --- image dimension parsers ---
function pngDims(b) { return [b.readUInt32BE(16), b.readUInt32BE(20)]; }
function jpgDims(b) {
  let i = 2;
  while (i < b.length - 9) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return [0, 0];
}
const isJpg = b => b[0] === 0xff && b[1] === 0xd8;
const isPng = b => b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome` });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
page.on('pageerror', e => console.log('PAGEERROR', e.message));

async function downloadAfter(clickFn) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), clickFn()]);
  const path = await dl.path();
  return { name: dl.suggestedFilename(), bytes: readFileSync(path) };
}
async function goto(path) { await page.goto(base + path, { waitUntil: 'networkidle' }); }
async function upload(file) {
  await page.setInputFiles('input[type=file]', file);
  await page.waitForTimeout(600);
}
const clickBtn = text => page.getByRole('button', { name: text, exact: false }).first().click();
const T = '/tmp/pt-test';

// hero resize 300x300 exact (defaults) under 100KB
await goto('/'); await upload(`${T}/photo.jpg`);
await clickBtn('Resize photo'); await page.waitForTimeout(800);
{
  const { name, bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('hero resize 300×300 <100KB', w === 300 && h === 300 && bytes.length <= 100 * 1024, `${name} ${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}
// job photo
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`);
await clickBtn('Make 300×300'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('job photo 300×300 <100KB', w === 300 && h === 300 && bytes.length <= 100 * 1024, `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}
// signature
await goto('/signature-resizer'); await upload(`${T}/signature.jpg`);
await clickBtn('Make 300×80'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('signature 300×80 <60KB', w === 300 && h === 80 && bytes.length <= 60 * 1024, `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}
// exact KB 100 and 20
for (const kb of [100, 20]) {
  await goto(`/compress-image-to-${kb}kb`); await upload(`${T}/photo.jpg`);
  await clickBtn(`Compress under ${kb}KB`); await page.waitForTimeout(1500);
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check(`compress ≤${kb}KB`, isJpg(bytes) && bytes.length <= kb * 1024, `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB (from 927KB)`);
}
// passport single + sheet
await goto('/passport-size-photo-maker'); await upload(`${T}/photo.jpg`);
await clickBtn('Make passport photo'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => page.getByRole('button', { name: /Download passport-45x55/ }).click());
  const [w, h] = jpgDims(bytes);
  check('passport 45×55mm @300dpi', w === 531 && h === 650, `${w}×${h}`);
  const sheet = await downloadAfter(() => page.getByRole('button', { name: /Download passport-sheet/ }).click());
  const [sw, sh] = jpgDims(sheet.bytes);
  check('passport 4×6 sheet', sw === 1200 && sh === 1800, `${sw}×${sh}`);
}
// jpg->png, png->jpg, heic->jpg
await goto('/jpg-to-png'); await upload(`${T}/photo.jpg`);
await clickBtn('Convert 1 photo'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = pngDims(bytes);
  check('jpg→png', isPng(bytes) && w === 1600 && h === 1200, `${w}×${h} ${(bytes.length / 1024).toFixed(0)}KB`);
}
await goto('/png-to-jpg'); await upload(`${T}/photo.png`);
await clickBtn('Convert 1 photo'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  check('png→jpg', isJpg(bytes), `${(bytes.length / 1024).toFixed(0)}KB (from 3111KB)`);
}
await goto('/heic-to-jpg'); await upload(`${T}/photo.heic`);
await page.waitForTimeout(4000);
await clickBtn('Convert 1 photo'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('heic→jpg', isJpg(bytes) && w === 1600 && h === 1200, `${w}×${h} ${(bytes.length / 1024).toFixed(0)}KB`);
}
// image->pdf
await goto('/image-to-pdf');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`]);
await page.waitForTimeout(800);
await clickBtn('Make PDF'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const text = bytes.toString('latin1');
  check('image→pdf valid 2 pages', text.startsWith('%PDF-') && text.includes('/Count 2') && text.trimEnd().endsWith('%%EOF'),
    `${(bytes.length / 1024).toFixed(0)}KB`);
}
// pdf->jpg
await goto('/pdf-to-jpg'); await upload(`${T}/doc.pdf`);
await page.waitForSelector('.filerow', { timeout: 30000 });
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('pdf→jpg page 1', isJpg(bytes) && w > 1000 && h > w, `${w}×${h} ${(bytes.length / 1024).toFixed(0)}KB`);
}
// crop circle -> png with transparency
await goto('/crop-image'); await upload(`${T}/photo.jpg`);
await clickBtn('Circle'); await clickBtn('Crop photo'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = pngDims(bytes);
  check('crop circle PNG', isPng(bytes) && w === h && w > 0, `${w}×${h}`);
}
// watermark
await goto('/add-watermark'); await upload(`${T}/photo.jpg`);
await clickBtn('Add watermark'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('watermark', isJpg(bytes) && w === 1600 && h === 1200, `${w}×${h}`);
}
// collage
await goto('/collage-maker');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`]);
await page.waitForTimeout(800);
await clickBtn('Make collage'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('collage side-by-side', isJpg(bytes) && w === 2 * 800 + 3 * 16 && h === 800 + 2 * 16, `${w}×${h}`);
}
// compressor batch (for screenshot too)
await goto('/image-compressor');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`]);
await page.waitForTimeout(800);
await clickBtn('Compress 2 photo'); await page.waitForTimeout(1000);
{
  const meta = await page.locator('.filerow .meta').first().textContent();
  check('compressor batch result', /→/.test(meta ?? ''), meta?.trim() ?? '');
}

// --- feedback fixes: privacy/about/404, crop sliders, done note, preset ---
{
  const privacy = await (await fetch(base + '/privacy')).text();
  const about = await (await fetch(base + '/about')).text();
  const home = await (await fetch(base + '/')).text();
  check('privacy page honest + github contact', privacy.includes('never leave') && privacy.includes('github.com/diu-shpranto/photo-tools-site') && privacy.includes('No tracking cookies'));
  check('about page + contact', about.includes('open source') && about.includes('github.com/diu-shpranto/photo-tools-site'));
  check('footer privacy/about links, no placeholder text',
    home.includes('href="/privacy"') && home.includes('href="/about"') && !home.includes('Placeholder name'));
  const nf = await fetch(base + '/definitely-not-a-page');
  const nfHtml = await nf.text();
  check('branded 404.html in dist root', existsSync(join(dist, '404.html')) && nf.status === 404 &&
    nfHtml.includes('does not exist') && nfHtml.includes('/job-photo-resizer'));
  check('404 not in sitemap, privacy/about are', !sitemap.includes('/404') && sitemap.includes('/privacy') && sitemap.includes('/about'));
}
await goto('/job-photo-resizer');
{
  const warn = await page.locator('text=cropped to a square').count();
  check('job page centre-crop warning by upload', warn > 0);
}
await upload(`${T}/photo.jpg`);
await page.waitForTimeout(600);
{
  const sliders = await page.locator('input[type=range]').count();
  const zoomLabel = await page.locator('text=Zoom — 100%').count();
  const canvas = await page.locator('.cropframe canvas').count();
  check('job crop sliders + live preview', sliders >= 3 && zoomLabel > 0 && canvas > 0, `sliders=${sliders}`);
  await clickBtn('Make 300×300'); await page.waitForTimeout(800);
  const done = await page.locator('.done').first().textContent();
  check('done safely-under note with exact KB', /Done ✓ safely under 100 KB — exact size [\d.]+ KB/.test(done ?? ''), done?.trim() ?? '');
  const dlName = await page.getByRole('button', { name: /Download/ }).first().textContent();
  check('download filename has no spaces', !(dlName ?? '').includes('job photo-'), dlName?.trim() ?? '');
}
await goto('/'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(600);
{
  const on = await page.locator('.chip.on').first().textContent();
  const sliders = await page.locator('input[type=range]').count();
  check('hero preset highlight kept + crop sliders', (on ?? '').includes('300×300') && sliders >= 3, `on="${on?.trim()}" sliders=${sliders}`);
}
await goto('/jpg-to-png');
check('png larger-file warning shown before convert', (await page.locator('text=much larger than JPG').count()) > 0);
await goto('/passport-size-photo-maker'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(600);
check('passport slider labels explain numbers', (await page.locator('text=100% = whole frame fits').count()) > 0);

// --- crop system: drag / zoom / grid / centre-face / blur / reset ---
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(700);
{
  const frame = page.locator('.cropframe');
  const state = async () => JSON.parse(await frame.getAttribute('data-crop-state'));
  const s0 = await state();
  await frame.scrollIntoViewIfNeeded();
  const box = await frame.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 90, box.y + box.height / 2 - 60, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const s1 = await state();
  check('crop drag repositions photo', Math.abs(s1.cx - s0.cx) > 0.02 || Math.abs(s1.cy - s0.cy) > 0.02,
    `cx ${s0.cx}→${s1.cx} cy ${s0.cy}→${s1.cy}`);
  // zoom slider to 400% -> blur warning; back to 150% -> sharp note
  const setRange = async (label, val) => page.evaluate(([label, val]) => {
    const el = document.querySelector(`input[aria-label="${label}"]`);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(val));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, [label, val]);
  await setRange('Zoom', 400); await page.waitForTimeout(500);
  const s2 = await state();
  const warn = await page.locator('.cropwarn').count();
  check('crop zoom slider + blur warning at 400%', s2.zoom > 3.9 && warn > 0, `zoom=${s2.zoom} warn=${warn}`);
  await setRange('Zoom', 150); await page.waitForTimeout(500);
  check('crop sharp note back at 150%', (await page.locator('.cropok').count()) > 0);
  await setRange('Straighten', 3); await page.waitForTimeout(300);
  const s3 = await state();
  check('crop straighten slider rotates', Math.abs(s3.rot - 3) < 0.2, `rot=${s3.rot}`);
  await clickBtn('Grid'); await page.waitForTimeout(200);
  check('crop grid toggle', (await page.locator('.cropgrid').count()) > 0);
  await clickBtn('Centre face'); await page.waitForTimeout(900);
  const note = await page.locator('.cropstage .note[role=status]').textContent().catch(() => '');
  check('centre-face honest note (detect or fallback)',
    /Face found|No face found|not available in this browser/.test(note ?? ''), (note ?? '').trim().slice(0, 80));
  await clickBtn('Reset'); await page.waitForTimeout(700);
  const s4 = await state();
  check('crop reset restores framing', Math.abs(s4.zoom - 1) < 0.02 && Math.abs(s4.rot) < 0.2, JSON.stringify(s4));
  const est = await page.locator('.cropmeta').textContent();
  check('crop live output + estimated KB', /300 × 300 px/.test(est ?? '') && /≈ \d+ KB/.test(est ?? ''), (est ?? '').replace(/\s+/g, ' ').slice(0, 90));
  // output still exact spec after interacting
  await clickBtn('Make 300×300'); await page.waitForTimeout(800);
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('job photo exact spec after crop interactions', w === 300 && h === 300 && bytes.length <= 100 * 1024,
    `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}
await goto('/signature-resizer'); await upload(`${T}/signature.jpg`); await page.waitForTimeout(700);
check('signature crop stage present', (await page.locator('.cropframe').count()) > 0
  && (await page.locator('button', { hasText: 'Centre' }).count()) > 0);
await goto('/passport-size-photo-maker'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(700);
check('passport crop stage present', (await page.locator('.cropframe').count()) > 0
  && (await page.locator('.cropbadge').textContent() ?? '').includes('45 × 55'));

// --- mobile: no overflow, upload above fold ---
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
for (const path of ['/', '/job-photo-resizer', '/compress-image-to-100kb']) {
  await mobile.goto(base + path, { waitUntil: 'networkidle' });
  const m = await mobile.evaluate(() => {
    const drop = document.querySelector('.drop');
    return { scrollW: document.documentElement.scrollWidth, dropBottom: drop ? drop.getBoundingClientRect().bottom + window.scrollY : 9999 };
  });
  check(`mobile ${path}`, m.scrollW <= 390 && m.dropBottom <= 844, `scrollW=${m.scrollW} dropBottom=${Math.round(m.dropBottom)}`);
}

// batch pages at 390px: no overflow, row controls inside viewport (long filename)
{
  const longName = { name: 'my-very-long-job-application-photo-final-version-2026.jpg', mimeType: 'image/jpeg', buffer: readFileSync(`${T}/photo.jpg`) };
  for (const [path, file] of [
    ['/jpg-to-png', longName], ['/png-to-jpg', `${T}/photo.png`], ['/webp-converter', longName],
    ['/image-compressor', longName], ['/image-to-pdf', longName], ['/collage-maker', longName],
  ]) {
    await mobile.goto(base + path, { waitUntil: 'networkidle' });
    await mobile.setInputFiles('input[type=file]', file);
    await mobile.waitForTimeout(900);
    const m = await mobile.evaluate(() => {
      const btns = [...document.querySelectorAll('.filerow .minibtn, .row .btn, .row .minibtn')];
      return {
        scrollW: document.documentElement.scrollWidth,
        maxRight: btns.length ? Math.max(...btns.map(b => b.getBoundingClientRect().right)) : 0,
        rows: document.querySelectorAll('.filerow').length,
      };
    });
    check(`mobile batch ${path} no overflow`, m.scrollW <= 390 && m.maxRight <= 391 && m.rows > 0,
      `scrollW=${m.scrollW} maxRight=${Math.round(m.maxRight)} rows=${m.rows}`);
  }
}


// --- feature batch 1: form presets + combined photo/signature ---
await goto('/job-photo-resizer');
{
  check('form preset picker present (Teletalk/BPSC/NTRCA/admission)',
    (await page.locator('button.chip', { hasText: 'Teletalk job' }).count()) > 0
    && (await page.locator('button.chip', { hasText: 'BPSC / BCS' }).count()) > 0
    && (await page.locator('button.chip', { hasText: 'NTRCA' }).count()) > 0
    && (await page.locator('button.chip', { hasText: 'University admission' }).count()) > 0);
  await page.locator('button.chip', { hasText: 'BPSC / BCS' }).click();
  await page.waitForTimeout(300);
  const note = await page.locator('.presetbox .note').textContent();
  const on = await page.locator('.presetbox .chip.on').textContent();
  check('preset switch BPSC shows spec text', (on ?? '').includes('BPSC') && /300×300/.test(note ?? '') && /300×80/.test(note ?? ''),
    (note ?? '').trim().slice(0, 80));
  await page.locator('button.chip', { hasText: 'University admission' }).click();
  await page.waitForTimeout(300);
  const note2 = await page.locator('.presetbox .note').textContent();
  check('admission preset labelled standard + check circular', /Standard admission spec/.test(note2 ?? '') && /check your own admission circular/.test(note2 ?? ''));
}
await goto('/signature-resizer');
check('signature page preset picker present', (await page.locator('.presetbox button.chip').count()) === 4);
await goto('/job-photo-and-signature');
{
  check('combined page two dropzones + preset picker',
    (await page.locator('input[type=file]').count()) === 2
    && (await page.locator('.presetbox button.chip').count()) === 4);
  await page.locator('input[type=file]').nth(0).setInputFiles(`${T}/photo.jpg`);
  await page.waitForTimeout(700);
  await page.locator('input[type=file]').nth(1).setInputFiles(`${T}/signature.jpg`);
  await page.waitForTimeout(900);
  check('combined crop stages both present', (await page.locator('.cropframe').count()) === 2);
  await clickBtn('Make both'); await page.waitForTimeout(1200);
  const dones = await page.locator('.done').count();
  check('combined make both results', dones >= 2, `done notes=${dones}`);
  const { name, bytes } = await downloadAfter(() => clickBtn('Download both (ZIP)'));
  // parse store-only zip: walk local headers, collect entries
  const entries = [];
  let off = 0;
  while (off + 30 <= bytes.length && bytes.readUInt32LE(off) === 0x04034b50) {
    const nameLen = bytes.readUInt16LE(off + 26);
    const extraLen = bytes.readUInt16LE(off + 28);
    const size = bytes.readUInt32LE(off + 18);
    const ename = bytes.toString('utf8', off + 30, off + 30 + nameLen);
    const data = bytes.subarray(off + 30 + nameLen + extraLen, off + 30 + nameLen + extraLen + size);
    entries.push({ ename, data });
    off += 30 + nameLen + extraLen + size;
  }
  const photoEntry = entries.find(e => e.ename.includes('job-photo'));
  const sigEntry = entries.find(e => e.ename.includes('signature'));
  const [pw, ph] = photoEntry ? jpgDims(photoEntry.data) : [0, 0];
  const [sw, sh] = sigEntry ? jpgDims(sigEntry.data) : [0, 0];
  check('combined ZIP photo exact spec', !!photoEntry && pw === 300 && ph === 300 && photoEntry.data.length <= 100 * 1024,
    `${name} ${photoEntry?.ename} ${pw}×${ph} ${((photoEntry?.data.length ?? 0) / 1024).toFixed(1)}KB`);
  check('combined ZIP signature exact spec', !!sigEntry && sw === 300 && sh === 80 && sigEntry.data.length <= 60 * 1024,
    `${sigEntry?.ename} ${sw}×${sh} ${((sigEntry?.data.length ?? 0) / 1024).toFixed(1)}KB`);
  check('combined ZIP has end-of-central-directory', bytes.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])));
}
{
  const combined = await (await fetch(base + '/job-photo-and-signature')).text();
  check('combined page in sitemap + internal links',
    sitemap.includes('/job-photo-and-signature')
    && combined.includes('href="/job-photo-resizer"') && combined.includes('href="/signature-resizer"'));
}

// --- feature batch 2: OCR (image-to-text) + QR generator/reader ---
{
  const home = await (await fetch(base + '/')).text();
  check('home + sitemap list OCR and QR tools',
    home.includes('href="/image-to-text"') && home.includes('href="/qr-code-generator"')
    && sitemap.includes('/image-to-text') && sitemap.includes('/qr-code-generator'));
}
// OCR engine/language normally download from jsDelivr CDN in the user's
// browser; the sandbox browser cannot reach it, so serve the exact same
// files locally (worker+core from node_modules, language data fixture).
await page.route('https://cdn.jsdelivr.net/**', async route => {
  const url = route.request().url();
  let file = null, type = 'application/javascript';
  if (url.includes('/tesseract.js@')) file = join(root, 'node_modules/tesseract.js/dist/worker.min.js');
  else if (url.includes('/tesseract.js-core@')) file = join(root, 'node_modules/tesseract.js-core', url.split('/').pop());
  else if (url.includes('@tesseract.js-data/')) { file = join(T, 'lang', url.split('/').pop()); type = 'application/gzip'; }
  if (file && existsSync(file)) {
    return route.fulfill({ status: 200, contentType: type, body: readFileSync(file),
      headers: { 'access-control-allow-origin': '*' } });
  }
  return route.abort();
});
await goto('/image-to-text');
{
  check('OCR language chips English/Bangla/both',
    (await page.locator('button.chip', { hasText: 'English' }).count()) >= 1
    && (await page.locator('button.chip', { hasText: 'বাংলা (Bangla)' }).count()) === 1
    && (await page.locator('button.chip', { hasText: 'English + বাংলা' }).count()) === 1);
  check('OCR honest first-download note', (await page.locator('text=First use downloads the OCR engine').count()) > 0);
}
await upload(`${T}/ocr.png`);
await page.waitForTimeout(700);
await clickBtn('Read text');
await page.waitForFunction(() => {
  const t = document.querySelector('textarea[aria-label="Extracted text"]');
  return t && t.value.trim().length > 5;
}, null, { timeout: 120000 });
{
  const val = await page.locator('textarea[aria-label="Extracted text"]').inputValue();
  const done = await page.locator('.done').first().textContent();
  check('OCR reads known text from test image',
    /PHOTO RESIZE/i.test(val) && /300/.test(val) && /Exact size/i.test(val),
    JSON.stringify(val.replace(/\n/g, ' / ')));
  check('OCR done note with confidence', /words read · confidence \d+%/.test(done ?? ''), (done ?? '').trim().slice(0, 90));
  const { name, bytes } = await downloadAfter(() => clickBtn('Download .txt'));
  check('OCR download .txt contains text', name.endsWith('-text.txt') && /PHOTO RESIZE/i.test(bytes.toString('utf8')), name);
}
await page.unroute('https://cdn.jsdelivr.net/**');

await goto('/qr-code-generator');
await page.locator('textarea[aria-label="QR text or link"]').fill('https://example.com/pranto-test-123');
await page.waitForTimeout(1000);
check('QR preview generated', (await page.locator('.qrpreview img').count()) === 1);
let qrBytes;
{
  const dl = await downloadAfter(() => page.getByRole('button', { name: /Download qr-code/ }).click());
  qrBytes = dl.bytes;
  const [w, h] = pngDims(qrBytes);
  check('QR download PNG 512×512', isPng(qrBytes) && w === 512 && h === 512, `${dl.name} ${w}×${h} ${(qrBytes.length / 1024).toFixed(1)}KB`);
  // Decode the downloaded QR back with jsQR (dev-only) to prove content.
  const pixels = await page.evaluate(async b64 => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/png;base64,' + b64; });
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height);
    return { data: Array.from(d.data), w: c.width, h: c.height };
  }, qrBytes.toString('base64'));
  const { default: jsQR } = await import('jsqr');
  const decoded = jsQR(new Uint8ClampedArray(pixels.data), pixels.w, pixels.h);
  check('QR decodes back to exact text', decoded?.data === 'https://example.com/pranto-test-123',
    JSON.stringify(decoded?.data ?? null));
}
{
  // Reader UI: BarcodeDetector where available, honest fallback otherwise.
  await page.setInputFiles('input[type=file]', { name: 'qr.png', mimeType: 'image/png', buffer: qrBytes });
  await page.waitForTimeout(1500);
  const result = await page.locator('textarea[aria-label="QR result"]').inputValue().catch(() => '');
  const err = (await page.locator('.err').allTextContents()).join(' ');
  const supported = await page.evaluate(() => 'BarcodeDetector' in window);
  check('QR reader reads back or honest fallback',
    supported ? result === 'https://example.com/pranto-test-123'
      : /not available in this browser/.test(err),
    supported ? JSON.stringify(result) : 'BarcodeDetector absent here — fallback shown');
}
for (const path of ['/image-to-text', '/qr-code-generator']) {
  await mobile.goto(base + path, { waitUntil: 'networkidle' });
  const m = await mobile.evaluate(() => ({ scrollW: document.documentElement.scrollWidth }));
  check(`mobile ${path} no overflow`, m.scrollW <= 390, `scrollW=${m.scrollW}`);
}


// --- feature batch 3: compress PDF, merge PDF, Bangla pages ---
{
  const orig = statSync(`${T}/big-scan.pdf`).size;
  await goto('/compress-pdf');
  await clickBtn('Smallest');
  await page.setInputFiles('input[type=file]', `${T}/big-scan.pdf`);
  await page.waitForFunction(() => document.body.innerText.includes('smaller'), null, { timeout: 60000 });
  const { name, bytes } = await downloadAfter(() => clickBtn('Download'));
  check('compress pdf shrinks big scan', name.endsWith('.pdf') && bytes.toString('ascii', 0, 4) === '%PDF' && bytes.length < orig,
    `${(orig / 1024).toFixed(0)}KB -> ${(bytes.length / 1024).toFixed(0)}KB`);
  writeFileSync(`${T}/compressed-out.pdf`, bytes);
  await goto('/pdf-to-jpg');
  await page.setInputFiles('input[type=file]', `${T}/compressed-out.pdf`);
  await page.waitForFunction(() => document.querySelectorAll('.filerow').length >= 2, null, { timeout: 60000 });
  const rows = await page.locator('.filerow').count();
  check('compressed pdf keeps 2 pages', rows === 2, `rows=${rows}`);
}
{
  await goto('/merge-pdf');
  await page.setInputFiles('input[type=file]', [`${T}/doc.pdf`, `${T}/big-scan.pdf`]);
  await page.waitForFunction(() => document.body.innerText.includes('Merge 2 PDFs (3 pages)'), null, { timeout: 60000 });
  await clickBtn('Merge 2 PDFs');
  await page.waitForFunction(() => document.body.innerText.includes('Download merged.pdf'), null, { timeout: 60000 });
  const { name, bytes } = await downloadAfter(() => clickBtn('Download merged.pdf'));
  check('merge pdf downloads merged file', name === 'merged.pdf' && bytes.toString('ascii', 0, 4) === '%PDF',
    `${name} ${(bytes.length / 1024).toFixed(0)}KB`);
  writeFileSync(`${T}/merged-out.pdf`, bytes);
  await goto('/pdf-to-jpg');
  await page.setInputFiles('input[type=file]', `${T}/merged-out.pdf`);
  await page.waitForFunction(() => document.querySelectorAll('.filerow').length >= 3, null, { timeout: 90000 });
  const rows = await page.locator('.filerow').count();
  check('merged pdf has 1+2=3 pages', rows === 3, `rows=${rows}`);
}
{
  const bnHtml = await (await fetch(base + '/bn')).text();
  check('bn home lang + hreflang', bnHtml.includes('<html lang="bn">') && bnHtml.includes('hreflang="bn"') && bnHtml.includes('hreflang="en"'));
  await goto('/bn/job-photo-resizer'); await upload(`${T}/photo.jpg`);
  await clickBtn('300×300 তৈরি করুন'); await page.waitForTimeout(900);
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('bn job photo 300x300 under 100KB', w === 300 && h === 300 && bytes.length < 100 * 1024, `${w}x${h} ${(bytes.length / 1024).toFixed(1)}KB`);
  await goto('/bn/signature-resizer'); await upload(`${T}/signature.jpg`);
  await clickBtn('300×80 তৈরি করুন'); await page.waitForTimeout(900);
  const sig = await downloadAfter(() => clickBtn('Download'));
  const [sw, sh] = jpgDims(sig.bytes);
  check('bn signature 300x80 under 60KB', sw === 300 && sh === 80 && sig.bytes.length < 60 * 1024, `${sw}x${sh} ${(sig.bytes.length / 1024).toFixed(1)}KB`);
  await goto('/bn/compress-image-to-100kb'); await upload(`${T}/photo.jpg`);
  await clickBtn('100KB-এর নিচে করুন'); await page.waitForTimeout(900);
  const comp = await downloadAfter(() => clickBtn('Download'));
  check('bn compress under 100KB', isJpg(comp.bytes) && comp.bytes.length < 100 * 1024, `${(comp.bytes.length / 1024).toFixed(1)}KB`);
}
for (const path of ['/compress-pdf', '/merge-pdf', '/bn', '/bn/job-photo-resizer']) {
  await mobile.goto(base + path, { waitUntil: 'networkidle' });
  const m = await mobile.evaluate(() => ({ scrollW: document.documentElement.scrollWidth }));
  check(`mobile ${path} no overflow`, m.scrollW <= 390, `scrollW=${m.scrollW}`);
}

// --- screenshots ---
mkdirSync(join(root, 'screenshots'), { recursive: true });
await goto('/'); await page.screenshot({ path: join(root, 'screenshots/home-desktop.png') });
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.screenshot({ path: join(root, 'screenshots/home-mobile.png') });
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`);
await clickBtn('Make 300×300'); await page.waitForTimeout(800);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/job-photo.png') });
await goto('/image-compressor');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`]);
await page.waitForTimeout(800);
await clickBtn('Compress 2 photo'); await page.waitForTimeout(1000);
await page.screenshot({ path: join(root, 'screenshots/compressor-result.png') });
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', `${T}/photo.jpg`);
await mobile.waitForTimeout(1200);
await mobile.screenshot({ path: join(root, 'screenshots/feedback-home-mobile-crop.png') });
await goto('/privacy'); await page.screenshot({ path: join(root, 'screenshots/feedback-privacy.png') });
await goto('/definitely-not-a-page'); await page.screenshot({ path: join(root, 'screenshots/feedback-404.png') });
await mobile.goto(base + '/jpg-to-png', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', { name: 'my-very-long-job-application-photo-final-version-2026.jpg', mimeType: 'image/jpeg', buffer: readFileSync(`${T}/photo.jpg`) });
await mobile.waitForTimeout(900);
await mobile.evaluate(() => document.querySelector('.filerow')?.scrollIntoView());
await mobile.waitForTimeout(400);
await mobile.screenshot({ path: join(root, 'screenshots/feedback-jpg-to-png-mobile.png') });
// crop-live screenshots: job photo crop stage, desktop + mobile
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(900);
await page.locator('.cropframe').scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
await page.screenshot({ path: join(root, 'screenshots/crop-live-desktop.png') });
await mobile.goto(base + '/job-photo-resizer', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', `${T}/photo.jpg`);
await mobile.waitForTimeout(1200);
{
  const m = await mobile.evaluate(() => {
    const f = document.querySelector('.cropframe');
    const r = f?.getBoundingClientRect();
    return { scrollW: document.documentElement.scrollWidth, frameW: r?.width ?? 0, frameRight: r?.right ?? 9999 };
  });
  check('mobile crop stage fits 390px', m.scrollW <= 390 && m.frameW > 200 && m.frameRight <= 391,
    `scrollW=${m.scrollW} frameW=${Math.round(m.frameW)} right=${Math.round(m.frameRight)}`);
}
await mobile.locator('.cropframe').scrollIntoViewIfNeeded(); await mobile.waitForTimeout(400);
await mobile.screenshot({ path: join(root, 'screenshots/crop-live-mobile.png') });

// feature1 screenshots: combined page desktop + mobile (both uploaded)
await goto('/job-photo-and-signature');
await page.locator('input[type=file]').nth(0).setInputFiles(`${T}/photo.jpg`);
await page.waitForTimeout(700);
await page.locator('input[type=file]').nth(1).setInputFiles(`${T}/signature.jpg`);
await page.waitForTimeout(900);
await clickBtn('Make both'); await page.waitForTimeout(1200);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/feature1-combined-desktop.png') });
await mobile.goto(base + '/job-photo-and-signature', { waitUntil: 'networkidle' });
await mobile.locator('input[type=file]').nth(0).setInputFiles(`${T}/photo.jpg`);
await mobile.waitForTimeout(900);
{
  const m = await mobile.evaluate(() => ({ scrollW: document.documentElement.scrollWidth }));
  check('mobile combined page no overflow', m.scrollW <= 390, `scrollW=${m.scrollW}`);
}
await mobile.evaluate(() => window.scrollTo(0, 0));
await mobile.screenshot({ path: join(root, 'screenshots/feature1-combined-mobile.png') });
// feature2 screenshots: OCR result + QR generator, desktop + mobile
await page.route('https://cdn.jsdelivr.net/**', async route => {
  const url = route.request().url();
  let file = null, type = 'application/javascript';
  if (url.includes('/tesseract.js@')) file = join(root, 'node_modules/tesseract.js/dist/worker.min.js');
  else if (url.includes('/tesseract.js-core@')) file = join(root, 'node_modules/tesseract.js-core', url.split('/').pop());
  else if (url.includes('@tesseract.js-data/')) { file = join(T, 'lang', url.split('/').pop()); type = 'application/gzip'; }
  if (file && existsSync(file)) {
    return route.fulfill({ status: 200, contentType: type, body: readFileSync(file),
      headers: { 'access-control-allow-origin': '*' } });
  }
  return route.abort();
});
await goto('/image-to-text');
await upload(`${T}/ocr.png`);
await page.waitForTimeout(700);
await clickBtn('Read text');
await page.waitForFunction(() => {
  const t = document.querySelector('textarea[aria-label="Extracted text"]');
  return t && t.value.trim().length > 5;
}, null, { timeout: 120000 });
await page.locator('.textout').scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await page.screenshot({ path: join(root, 'screenshots/feature2-ocr-desktop.png') });
await page.unroute('https://cdn.jsdelivr.net/**');
await mobile.goto(base + '/image-to-text', { waitUntil: 'networkidle' });
await mobile.evaluate(() => window.scrollTo(0, 0));
await mobile.screenshot({ path: join(root, 'screenshots/feature2-ocr-mobile.png') });
await goto('/qr-code-generator');
await page.locator('textarea[aria-label="QR text or link"]').fill('https://example.com/your-link');
await page.waitForTimeout(1000);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/feature2-qr-desktop.png') });
await mobile.goto(base + '/qr-code-generator', { waitUntil: 'networkidle' });
await mobile.waitForTimeout(1000);
await mobile.evaluate(() => window.scrollTo(0, 0));
await mobile.screenshot({ path: join(root, 'screenshots/feature2-qr-mobile.png') });

// feature3 screenshots: compress result, merge list, Bangla home + job photo
await goto('/compress-pdf');
await page.setInputFiles('input[type=file]', `${T}/big-scan.pdf`);
await page.waitForFunction(() => document.body.innerText.includes('smaller'), null, { timeout: 60000 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/feature3-compress-pdf-desktop.png') });
await mobile.goto(base + '/compress-pdf', { waitUntil: 'networkidle' });
await mobile.evaluate(() => window.scrollTo(0, 0));
await mobile.screenshot({ path: join(root, 'screenshots/feature3-compress-pdf-mobile.png') });
await goto('/merge-pdf');
await page.setInputFiles('input[type=file]', [`${T}/doc.pdf`, `${T}/big-scan.pdf`]);
await page.waitForFunction(() => document.body.innerText.includes('Merge 2 PDFs (3 pages)'), null, { timeout: 60000 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/feature3-merge-pdf-desktop.png') });
await goto('/bn');
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/feature3-bn-home-desktop.png') });
await mobile.goto(base + '/bn/job-photo-resizer', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', `${T}/photo.jpg`);
await mobile.waitForTimeout(1200);
await mobile.evaluate(() => window.scrollTo(0, 0));
await mobile.screenshot({ path: join(root, 'screenshots/feature3-bn-job-mobile.png') });
console.log('screenshots written');

await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
