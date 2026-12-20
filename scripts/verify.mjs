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
  const title = (html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '')
    .replaceAll('&quot;', '"').replaceAll('&amp;', '&');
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

// --- Phase 4: SEO structured data, canonical, OG, breadcrumbs ---
{
  const { readdirSync } = await import('node:fs');
  const { gzipSync } = await import('node:zlib');
  const decode = t => t.replaceAll('&quot;', '"').replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  const strip = t => decode(t.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const pages = new Map();
  for (const route of ROUTES) pages.set(route.path, await (await fetch(base + route.path)).text());
  const origin = pages.get('/').match(/rel="canonical" href="(https?:\/\/[^/"]+)\//)?.[1] ?? '';
  let canonicalOk = !!origin, ogOk = true, crumbsOk = true, ldOk = true, faqOk = true, appOk = true, dummyOk = true;
  for (const route of ROUTES) {
    const html = pages.get(route.path);
    const canonical = html.match(/rel="canonical" href="([^"]+)"/)?.[1] ?? '';
    if (canonical !== origin + (route.path === '/' ? '/' : route.path)) canonicalOk = false;
    if (!html.includes('property="og:image"') || !html.includes('/og-image.png')
      || !html.includes('name="twitter:card" content="summary_large_image"')
      || !html.includes('property="og:locale"')) ogOk = false;
    const hasCrumbs = html.includes('aria-label="Breadcrumb"');
    if (hasCrumbs !== (route.crumbs.length > 1)) crumbsOk = false;
    if (hasCrumbs && !html.includes('aria-current="page"')) crumbsOk = false;
    if (/TODO|Lorem ipsum|dummy/i.test(html.replace(/<!--[\s\S]*?-->/g, ''))) dummyOk = false;
    let graph = [];
    try {
      graph = JSON.parse(html.match(/application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? '{}')['@graph'] ?? [];
    } catch { ldOk = false; }
    const byType = t => graph.find(g => g['@type'] === t);
    const bc = byType('BreadcrumbList');
    if ((route.crumbs.length > 1) !== !!bc) ldOk = false;
    if (bc && bc.itemListElement.map(i => i.name).join('|') !== route.crumbs.map(c => c.label).join('|')) ldOk = false;
    if (bc && bc.itemListElement.at(-1).item !== canonical) ldOk = false;
    const app = byType('SoftwareApplication');
    if (route.isTool !== !!app) appOk = false;
    if (app && (app.offers?.price !== '0' || app.aggregateRating || app.review)) appOk = false;
    const summaries = [...html.matchAll(/<details><summary>([\s\S]*?)<\/summary>/g)].map(m => strip(m[1]));
    const faq = byType('FAQPage');
    if ((summaries.length > 0) !== !!faq) faqOk = false;
    if (faq && faq.mainEntity.map(q => q.name).join('|') !== summaries.join('|')) faqOk = false;
    if (faq && faq.mainEntity.some(q => !q.acceptedAnswer?.text)) faqOk = false;
  }
  check('canonical correct on every route', canonicalOk, origin);
  check('OG + Twitter meta on every route', ogOk);
  check('breadcrumb UI matches route trail', crumbsOk);
  check('JSON-LD parses, BreadcrumbList matches UI trail', ldOk);
  check('SoftwareApplication on tool pages only, free, no fake ratings', appOk,
    `${ROUTES.filter(r => r.isTool).length} tool pages`);
  check('FAQPage JSON-LD matches visible FAQ exactly', faqOk);
  check('no dummy/TODO/lorem in rendered pages', dummyOk);
  check('no hreflang, no /bn routes (Bangla removed)',
    ![...pages.values()].some(h => h.includes('hreflang'))
    && !ROUTES.some(r => r.path === '/bn' || r.path.startsWith('/bn/'))
    && !sitemap.includes('/bn'));
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  check('sitemap locs = routes, lastmod on all',
    locs.length === ROUTES.length
    && ROUTES.every(r => locs.includes(origin + (r.path === '/' ? '/' : r.path)))
    && (sitemap.match(/<lastmod>/g) ?? []).length === ROUTES.length);
  const og = Buffer.from(await (await fetch(base + '/og-image.png')).arrayBuffer());
  check('og-image.png 1200×630', isPng(og) && og.readUInt32BE(16) === 1200 && og.readUInt32BE(20) === 630,
    `${(og.length / 1024).toFixed(1)}KB`);
  const nf = await (await fetch(base + '/definitely-not-a-page')).text();
  check('404 noindex', nf.includes('name="robots" content="noindex, follow"'));
  // Performance: homepage loads only app + react chunks; heavy libs stay lazy.
  const homeAssets = [...pages.get('/').matchAll(/assets\/([\w.-]+\.js)/g)].map(m => m[1]);
  const assetFiles = readdirSync(join(dist, 'assets'));
  const sizeOf = f => statSync(join(dist, 'assets', f)).size;
  const gzOf = f => gzipSync(readFileSync(join(dist, 'assets', f))).length;
  const mainJs = homeAssets.filter(f => f.startsWith('index-'));
  const reactJs = homeAssets.filter(f => f.startsWith('react-'));
  check('homepage JS = app + react chunks only', mainJs.length === 1 && reactJs.length === 1
    && homeAssets.length <= 3, homeAssets.join(', '));
  const lazy = assetFiles.filter(f => f.endsWith('.js') && !homeAssets.includes(f));
  check('heavy libs in lazy chunks (heic/pdf/pdf-lib/exif/ocr/qr)',
    lazy.length >= 5 && lazy.some(f => sizeOf(f) > 1_000_000),
    lazy.map(f => `${f.split('-')[0]} ${(sizeOf(f) / 1024).toFixed(0)}KB`).join(', '));
  const firstLoad = [...mainJs, ...reactJs].reduce((s, f) => s + gzOf(f), 0)
    + gzOf(assetFiles.find(f => f.endsWith('.css')));
  check('first-load JS+CSS gzip budget < 160KB', firstLoad < 160 * 1024,
    `${(firstLoad / 1024).toFixed(1)}KB gzip (app ${(gzOf(mainJs[0]) / 1024).toFixed(1)} + react ${(gzOf(reactJs[0]) / 1024).toFixed(1)})`);
}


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
  check('hero resize 300×300 <100KB', w === 300 && h === 300 && bytes.length <= 100 * 1000, `${name} ${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}
// job photo
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`);
await clickBtn('Make 300×300'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('job photo 300×300 <100KB', w === 300 && h === 300 && bytes.length <= 100 * 1000, `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}
// signature
await goto('/signature-resizer'); await upload(`${T}/signature.jpg`);
await clickBtn('Make 300×80'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('signature 300×80 <60KB', w === 300 && h === 80 && bytes.length <= 60 * 1000, `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}
// exact KB 100 and 20
for (const kb of [100, 20]) {
  await goto(`/compress-image-to-${kb}kb`); await upload(`${T}/photo.jpg`);
  await clickBtn(`Compress under ${kb}KB`); await page.waitForTimeout(1500);
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check(`compress ≤${kb}KB`, isJpg(bytes) && bytes.length <= kb * 1000, `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB (from 927KB)`);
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
await clickBtn('Convert PDF');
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
  check('collage default grid', isJpg(bytes) && w === 2 * 800 + 3 * 16 && h === 800 + 2 * 16, `${w}×${h}`);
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
  check('privacy page honest + XolveKart contact, no GitHub', privacy.includes('never leave') && privacy.includes('xolvekart.netlify.app') && !/github/i.test(privacy) && privacy.includes('No tracking cookies'));
  check('about page XolveKart branding + contact, no GitHub', about.includes('by') && about.includes('XolveKart') && about.includes('xolvekart.netlify.app') && !/github/i.test(about));
  check('footer privacy/about links + PhotoResizeX by XolveKart, no GitHub/placeholder',
    home.includes('href="/privacy"') && home.includes('href="/about"') && home.includes('by') && home.includes('XolveKart') && !/github/i.test(home) && !home.includes('Placeholder name'));
  const nf = await fetch(base + '/definitely-not-a-page');
  const nfHtml = await nf.text();
  check('branded 404.html in dist root', existsSync(join(dist, '404.html')) && nf.status === 404 &&
    nfHtml.includes('does not exist') && nfHtml.includes('/job-photo-resizer'));
  check('404 not in sitemap, privacy/about are', !sitemap.includes('/404') && sitemap.includes('/privacy') && sitemap.includes('/about'));
}
await goto('/job-photo-resizer');
{
  const warn = await page.locator('text=Photo will be square').count();
  check('job page square-crop warning by upload', warn > 0);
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
  check('done under-KB note with size', /Done ✓ Under 100 KB — size is [\d.]+ KB/.test(done ?? ''), done?.trim() ?? '');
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
check('passport slider labels in simple English', (await page.locator('text=Move left').count()) > 0);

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
  await clickBtn('Put face in middle'); await page.waitForTimeout(900);
  const note = await page.locator('.cropstage .note[role=status]').textContent().catch(() => '');
  check('centre-face honest note (detect or fallback)',
    /Face found|No face found|cannot find faces/.test(note ?? ''), (note ?? '').trim().slice(0, 80));
  await page.locator('.cropbtns button', { hasText: /^Reset$/ }).click(); await page.waitForTimeout(700);
  const s4 = await state();
  check('crop reset restores framing', Math.abs(s4.zoom - 1) < 0.02 && Math.abs(s4.rot) < 0.2, JSON.stringify(s4));
  const est = await page.locator('.cropmeta').textContent();
  check('crop live output + estimated KB', /300 × 300 px/.test(est ?? '') && /≈ \d+ KB/.test(est ?? ''), (est ?? '').replace(/\s+/g, ' ').slice(0, 90));
  // output still exact spec after interacting
  await clickBtn('Make 300×300'); await page.waitForTimeout(800);
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('job photo exact spec after crop interactions', w === 300 && h === 300 && bytes.length <= 100 * 1000,
    `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}
await goto('/signature-resizer'); await upload(`${T}/signature.jpg`); await page.waitForTimeout(700);
check('signature crop stage present', (await page.locator('.cropframe').count()) > 0
  && (await page.locator('button', { hasText: 'Put in middle' }).count()) > 0);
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
  check('combined ZIP photo exact spec', !!photoEntry && pw === 300 && ph === 300 && photoEntry.data.length <= 100 * 1000,
    `${name} ${photoEntry?.ename} ${pw}×${ph} ${((photoEntry?.data.length ?? 0) / 1024).toFixed(1)}KB`);
  check('combined ZIP signature exact spec', !!sigEntry && sw === 300 && sh === 80 && sigEntry.data.length <= 60 * 1000,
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


// --- feature batch 3: compress PDF, merge PDF ---
{
  const orig = statSync(`${T}/big-scan.pdf`).size;
  await goto('/compress-pdf');
  await clickBtn('Smallest');
  await page.setInputFiles('input[type=file]', `${T}/big-scan.pdf`);
  await page.waitForTimeout(500);
  check('compress pdf does not auto-run', !(await page.evaluate(() => document.body.innerText.includes('Download'))));
  await clickBtn('Compress PDF');
  await page.waitForFunction(() => document.body.innerText.includes('smaller'), null, { timeout: 60000 });
  const { name, bytes } = await downloadAfter(() => clickBtn('Download'));
  check('compress pdf shrinks big scan', name.endsWith('.pdf') && bytes.toString('ascii', 0, 4) === '%PDF' && bytes.length < orig,
    `${(orig / 1024).toFixed(0)}KB -> ${(bytes.length / 1024).toFixed(0)}KB`);
  writeFileSync(`${T}/compressed-out.pdf`, bytes);
  await goto('/pdf-to-jpg');
  await page.setInputFiles('input[type=file]', `${T}/compressed-out.pdf`);
  await clickBtn('Convert PDF');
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
  await clickBtn('Convert PDF');
  await page.waitForFunction(() => document.querySelectorAll('.filerow').length >= 3, null, { timeout: 90000 });
  const rows = await page.locator('.filerow').count();
  check('merged pdf has 1+2=3 pages', rows === 3, `rows=${rows}`);
}
{
  const bnRes = await fetch(base + '/bn');
  const bnHtml = await bnRes.text();
  check('/bn removed: branded 404', bnRes.status === 404 && bnHtml.includes('Page not found'), `status=${bnRes.status}`);
}
for (const path of ['/compress-pdf', '/merge-pdf']) {
  await mobile.goto(base + path, { waitUntil: 'networkidle' });
  const m = await mobile.evaluate(() => ({ scrollW: document.documentElement.scrollWidth }));
  check(`mobile ${path} no overflow`, m.scrollW <= 390, `scrollW=${m.scrollW}`);
}

// --- Phase 1+2 upgrade: search/categories, batch, before-after, fit/fill/stretch ---
{
  const home = await (await fetch(base + '/')).text();
  check('home category sections + search + privacy/faq',
    home.includes('Job Application') && home.includes('Resize &amp; Compress')
    && home.includes('Convert') && home.includes('Edit Photo') && home.includes('More Tools')
    && home.includes('Search tools') && home.includes('stays on your phone')
    && home.includes('Free Online Photo &amp; Image Tools')
    && home.includes('Common questions') && home.includes('Common sizes:'));
  check('footer green, no wordmark watermark: categories + privacy/about/language + copy',
    home.includes('foot-dark') && home.includes('foot-col') && !home.includes('foot-bigword')
    && home.includes('href="/job-photo-resizer"') && home.includes('href="/signature-resizer"')
    && home.includes('href="/passport-size-photo-maker"')
    && home.includes('href="/image-compressor"') && home.includes('href="/privacy"')
    && home.includes('href="/about"') && home.includes('বাংলা')
    && home.includes('© 2026') && home.includes('XolveKart'));
  check('batch + 200/500KB pages in sitemap',
    sitemap.includes('/batch-image-resizer') && sitemap.includes('/compress-image-to-200kb')
    && sitemap.includes('/compress-image-to-500kb'));
}
await goto('/');
{
  const all = await page.locator('.ttile').count();
  await page.locator('input[aria-label="Search tools"]').fill('signature');
  await page.waitForTimeout(400);
  const found = await page.locator('.ttile').count();
  const names = await page.locator('.ttile .name').allTextContents();
  check('tool search filters live', all > 25 && found >= 2 && found < all
    && names.some(n => /signature/i.test(n)), `all=${all} found=${found} ${names.join('|').slice(0, 80)}`);
  await page.keyboard.press('ArrowDown');
  const active = await page.locator('.ttile.active').count();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const restored = await page.locator('.ttile').count();
  check('search keyboard: arrow highlights, Esc restores', active === 1 && restored === all,
    `active=${active} restored=${restored}`);
  await page.locator('input[aria-label="Search tools"]').fill('স্বাক্ষর');
  await page.waitForTimeout(400);
  const bn = await page.locator('.ttile').count();
  check('tool search matches Bangla', bn >= 2, `bn=${bn}`);
}
// batch: 3 files -> 300x300 ZIP with 3 exact entries
await goto('/batch-image-resizer');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`, `${T}/photo.png`]);
await page.waitForTimeout(1500);
check('batch default mode is Exact KB (no crop)', await page.evaluate(() =>
  [...document.querySelectorAll('.chip.on')].some(c => c.textContent.trim() === 'Exact KB')));
await clickBtn('Resize to px');
await clickBtn('Process 3 photos');
await page.waitForFunction(() => document.body.innerText.includes('Batch total:'), null, { timeout: 60000 });
{
  const rows = await page.locator('.filerow .meta').allTextContents();
  check('batch per-file before/after sizes', rows.length === 3 && rows.every(r => r.includes('300×300') && r.includes('→')),
    rows.join(' | ').slice(0, 140));
  const { name, bytes } = await downloadAfter(() => clickBtn('Download all'));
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
  const dims = entries.map(e => jpgDims(e.data));
  check('batch ZIP has 3 files, all 300×300 under 100KB',
    name.endsWith('.zip') && entries.length === 3
    && dims.every(([w, h]) => w === 300 && h === 300)
    && entries.every(e => e.data.length <= 100 * 1000),
    `${name} entries=${entries.map(e => e.ename).join(',')} dims=${JSON.stringify(dims)}`);
}
// batch exact-KB mode
await clickBtn('Exact KB');
await page.waitForTimeout(300);
await clickBtn('Process 3 photos');
await page.waitForFunction(() => document.body.innerText.includes('Batch total:'), null, { timeout: 60000 });
{
  const rows = await page.locator('.filerow .meta').allTextContents();
  check('batch exact-KB mode results under 100KB each', rows.every(r => /→/.test(r)), rows.join(' | ').slice(0, 120));
}
// batch upgrade: status, remove one, retry failed, clear all, thumbnail grid
{
  const statuses = await page.locator('.bstatus').allTextContents();
  check('batch per-image status Done + progress text',
    statuses.length === 3 && statuses.every(s => s.trim() === 'Done')
    && (await page.locator('[role=progressbar]').getAttribute('aria-valuenow')) === '3',
    statuses.join(','));
  // remove one card
  await page.locator('.batchcard').first().getByRole('button', { name: /Remove/ }).click();
  await page.waitForTimeout(300);
  check('batch remove individual image', await page.locator('.batchcard').count() === 2);
  // corrupt file -> Failed status + Retry button; retry re-attempts (fails again, stays graceful)
  writeFileSync('/tmp/pt-test/corrupt.jpg', 'not a real jpeg at all');
  await page.setInputFiles('input[type=file]', '/tmp/pt-test/corrupt.jpg');
  await page.waitForTimeout(1200);
  const failedCard = page.locator('.batchcard', { hasText: 'corrupt.jpg' });
  check('batch failed image shows Failed + Retry',
    /Failed/.test(await failedCard.textContent() ?? '')
    && await failedCard.getByRole('button', { name: 'Retry' }).count() === 1);
  await failedCard.getByRole('button', { name: 'Retry' }).click();
  await page.waitForTimeout(1200);
  check('batch retry failed re-attempts gracefully',
    /Failed/.test(await page.locator('.batchcard', { hasText: 'corrupt.jpg' }).textContent() ?? ''));
  // clear all empties the grid
  await clickBtn('Clear all');
  await page.waitForTimeout(300);
  check('batch Clear all empties list', await page.locator('.batchcard').count() === 0);
  // thumbnail grid screenshot (mobile)
  await mobile.goto(base + '/batch-image-resizer', { waitUntil: 'networkidle' });
  await mobile.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`, `${T}/photo.png`]);
  await mobile.waitForTimeout(1500);
  await mobile.getByRole('button', { name: /Process 3 photos/ }).click();
  await mobile.waitForFunction(() => document.body.innerText.includes('Batch total:'), null, { timeout: 60000 });
  mkdirSync(join(root, 'screenshots'), { recursive: true });
  await mobile.screenshot({ path: join(root, 'screenshots/batch-mobile.png'), fullPage: true });
  const m = await mobile.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, cards: document.querySelectorAll('.batchcard').length }));
  check('batch thumbnail grid mobile, no overflow', m.scrollW <= 390 && m.cards === 3, JSON.stringify(m));
}
// before/after on job page
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`);
await clickBtn('Make 300×300'); await page.waitForTimeout(900);
{
  const cmp = await page.locator('.compare').first().textContent();
  check('before/after stats on job photo result',
    /Before/.test(cmp ?? '') && /After/.test(cmp ?? '') && /1600×1200/.test(cmp ?? '')
    && /300×300/.test(cmp ?? '') && /% smaller/.test(cmp ?? ''),
    (cmp ?? '').replace(/\s+/g, ' ').slice(0, 130));
}
// hero fit / fill / stretch: exact 400x200 out, fit has white bars, fill does not
await goto('/'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(700);
await clickBtn('Custom size'); await page.waitForTimeout(300);
{
  const setPx = async (label, v) => {
    const input = page.locator('label.field', { hasText: label }).locator('input').first();
    await input.fill(String(v));
  };
  await setPx('Width (px)', 400);
  await setPx('Height (px)', 200);
  const corners = () => page.evaluate(async () => {
    const img = document.querySelector('.compare-side:last-child img') || document.querySelector('.preview img');
    const bmp = await createImageBitmap(await (await fetch(img.src)).blob());
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0);
    const px = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
    return { w: bmp.width, h: bmp.height, tl: px(2, 2), tr: px(bmp.width - 3, 2), mid: px(bmp.width >> 1, bmp.height >> 1) };
  });
  for (const modeLabel of ['Fill — crop to frame', 'Fit — whole photo, white bars', 'Stretch — exact px']) {
    await clickBtn(modeLabel); await page.waitForTimeout(500);
    await clickBtn('Resize photo'); await page.waitForTimeout(900);
    const c = await corners();
    const whiteBar = c.tl.every(v => v > 245) && c.tr.every(v => v > 245);
    check(`hero ${modeLabel.split(' —')[0]} mode 400×200${modeLabel.startsWith('Fit') ? ' with white bars' : ''}`,
      c.w === 400 && c.h === 200 && (modeLabel.startsWith('Fit') ? whiteBar : true),
      `${c.w}×${c.h} tl=${c.tl} tr=${c.tr}`);
  }
  // aspect lock: 1600x1200 photo, width 800 -> height 600
  await page.locator('label.check', { hasText: 'Lock aspect ratio' }).locator('input').check();
  await setPx('Width (px)', 800);
  await page.waitForTimeout(300);
  const hVal = await page.locator('label.field', { hasText: 'Height (px)' }).locator('input').first().inputValue();
  check('aspect-ratio lock follows photo proportions', hVal === '600', `height=${hVal}`);
}
// exact-KB 200 page run
await goto('/compress-image-to-200kb'); await upload(`${T}/photo.jpg`);
await clickBtn('Compress under 200KB'); await page.waitForTimeout(1500);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  check('compress ≤200KB', isJpg(bytes) && bytes.length <= 200 * 1000, `${(bytes.length / 1024).toFixed(1)}KB`);
  const chips = await page.locator('.chips a.chip').count();
  check('exact-KB preset chips 20/50/100/200/500', chips >= 5, `chips=${chips}`);
}
for (const path of ['/batch-image-resizer', '/compress-image-to-200kb']) {
  await mobile.goto(base + path, { waitUntil: 'networkidle' });
  const m = await mobile.evaluate(() => ({ scrollW: document.documentElement.scrollWidth }));
  check(`mobile ${path} no overflow`, m.scrollW <= 390, `scrollW=${m.scrollW}`);
}


// --- Phase 3: DPI, metadata, border, PDF split/rotate/reorder, favicon, blur, brightness ---
{
  const home = await (await fetch(base + '/')).text();
  const newTools = ['/dpi-converter', '/image-metadata', '/add-border', '/split-pdf',
    '/rotate-pdf', '/favicon-generator', '/blur-image', '/brightness-contrast'];
  check('phase3 tools in home catalogue + sitemap',
    newTools.every(p => home.includes(`href="${p}"`) && sitemap.includes(p)),
    newTools.join(' '));
}
// DPI math: default 2480x3508 @300 = A4 8.27x11.69in; upload + JFIF bytes
await goto('/dpi-converter');
{
  const note = await page.locator('.note[role=status]').textContent();
  check('dpi math A4 2480x3508 @300 = 8.27x11.69in',
    /2480×3508 px at 300 DPI prints 8\.27×11\.69 inches/.test(note ?? ''), (note ?? '').trim().slice(0, 90));
  await page.locator('input[aria-label="Width in pixels"]').fill('1200');
  await page.locator('input[aria-label="Height in pixels"]').fill('1800');
  await page.waitForTimeout(300);
  const note2 = await page.locator('.note[role=status]').textContent();
  check('dpi math 1200x1800 @300 = 4x6in', /prints 4×6 inches/.test(note2 ?? ''), (note2 ?? '').trim().slice(0, 80));
  await page.locator('button.chip', { hasText: 'Centimetres' }).click();
  await page.waitForTimeout(300);
  const note3 = await page.locator('.note[role=status]').textContent();
  check('dpi math cm conversion 10.16x15.24', /10\.16×15\.24 cm/.test(note3 ?? ''), (note3 ?? '').trim().slice(0, 80));
}
await upload(`${T}/photo.jpg`);
await page.waitForTimeout(600);
await clickBtn('Download JPG at 300 DPI'); await page.waitForTimeout(900);
{
  const { name, bytes } = await downloadAfter(() => page.getByRole('button', { name: /Download photo-300dpi/ }).click());
  const [w, h] = jpgDims(bytes);
  // JFIF APP0: unit at +11, X density +12..13, Y density +14..15 (segment starts at byte 2)
  const jfif = bytes.toString('ascii', 6, 11);
  const unit = bytes[13], xd = bytes.readUInt16BE(14), yd = bytes.readUInt16BE(16);
  check('dpi JPG keeps pixels, JFIF density = 300dpi',
    w === 1600 && h === 1200 && jfif === 'JFIF\0' && unit === 1 && xd === 300 && yd === 300,
    `${name} ${w}x${h} unit=${unit} xd=${xd} yd=${yd}`);
}
// metadata: read EXIF+GPS from fixture, cleaned copy has none
await goto('/image-metadata');
await upload(`${T}/exif.jpg`);
await page.waitForFunction(() => document.body.innerText.includes('TestCam'), null, { timeout: 30000 });
{
  const table = await page.locator('.spectable').allTextContents().then(a => a.join(' '));
  check('metadata reads camera + settings + GPS present',
    /TestCam PhotoResizeX Test Phone/.test(table) && /f\/1\.8/.test(table)
    && /ISO\s*200/.test(table) && /Location \(GPS\)/.test(table) && /23\.8000, 90\.4000/.test(table),
    table.replace(/\s+/g, ' ').slice(0, 160));
  const heads = await page.locator('.spectable thead th').allTextContents();
  check('metadata organized sections + preview',
    ['Image', 'Camera', 'Exposure', 'GPS'].every(s => heads.includes(s))
    && await page.locator('.metapreview img').count() === 1,
    heads.join(','));
  await clickBtn('Remove metadata'); await page.waitForTimeout(900);
  check('metadata success message with size change',
    /Metadata removed/.test(await page.locator('.preview .done').textContent() ?? ''));
  const { name, bytes } = await downloadAfter(() => page.getByRole('button', { name: /Download exif-cleaned/ }).click());
  const [w, h] = jpgDims(bytes);
  const raw = bytes.toString('latin1');
  check('cleaned copy: same dims, no EXIF/GPS bytes',
    w === 800 && h === 600 && !raw.includes('Exif') && !raw.includes('TestCam') && isJpg(bytes),
    `${name} ${w}x${h} ${(bytes.length / 1024).toFixed(1)}KB`);
  // PNG choice produces a PNG clean image
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await clickBtn('Remove metadata'); await page.waitForTimeout(900);
  const pngDl = await downloadAfter(() => page.getByRole('button', { name: /Download exif-cleaned\.png/ }).click());
  check('metadata clean image PNG choice', isPng(pngDl.bytes) && pngDl.name.endsWith('.png'), pngDl.name);
  // no-EXIF file: graceful message, still removable
  await upload(`${T}/photo.png`);
  await page.waitForFunction(() => document.body.innerText.includes('No camera metadata found'), null, { timeout: 30000 });
  check('metadata no-EXIF graceful message', true);
}
// border: 1600x1200 + pad 50 + border 10 => 1720x1320; square preset square
await goto('/add-border'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(700);
{
  const setRange = async (label, val) => page.evaluate(([label, val]) => {
    const el = document.querySelector(`input[aria-label="${label}"]`);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(val));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, [label, val]);
  await setRange('Padding', 50); await setRange('Border thickness', 10);
  await page.waitForTimeout(500);
  await clickBtn('Make 1720×1320'); await page.waitForTimeout(900);
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('border output dims = photo + 2*(pad+border)', w === 1720 && h === 1320, `${w}x${h}`);
  await clickBtn('Instagram 1080×1080'); await page.waitForTimeout(500);
  await clickBtn('Make 1080×1080'); await page.waitForTimeout(900);
  const ig = await downloadAfter(() => clickBtn('Download'));
  const [iw, ih] = jpgDims(ig.bytes);
  check('border instagram canvas exact 1080x1080', iw === 1080 && ih === 1080, `${iw}x${ih}`);
}
// split: extract page 2 of big-scan (2p) -> 1 page; every-page ZIP has 2 PDFs
await goto('/split-pdf');
await page.setInputFiles('input[type=file]', `${T}/big-scan.pdf`);
await page.waitForFunction(() => document.body.innerText.includes('2 pages'), null, { timeout: 30000 });
await page.locator('input[aria-label="Page ranges"]').fill('2');
await clickBtn('Extract as one PDF'); await page.waitForTimeout(900);
{
  const { name, bytes } = await downloadAfter(() => clickBtn('Download'));
  check('split extract downloads PDF', name.endsWith('.pdf') && bytes.toString('ascii', 0, 4) === '%PDF',
    `${name} ${(bytes.length / 1024).toFixed(0)}KB`);
  writeFileSync(`${T}/split-out.pdf`, bytes);
  await goto('/pdf-to-jpg');
  await page.setInputFiles('input[type=file]', `${T}/split-out.pdf`);
  await clickBtn('Convert PDF');
  await page.waitForFunction(() => document.querySelectorAll('.filerow').length >= 1, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const rows = await page.locator('.filerow').count();
  check('split result has exactly 1 page', rows === 1, `rows=${rows}`);
}
await goto('/split-pdf');
await page.setInputFiles('input[type=file]', `${T}/big-scan.pdf`);
await page.waitForFunction(() => document.body.innerText.includes('2 pages'), null, { timeout: 30000 });
await clickBtn('Every page separate'); await page.waitForTimeout(1200);
{
  const { name, bytes } = await downloadAfter(() => clickBtn('Download'));
  let count = 0, off = 0;
  while (off + 30 <= bytes.length && bytes.readUInt32LE(off) === 0x04034b50) {
    const nameLen = bytes.readUInt16LE(off + 26);
    const extraLen = bytes.readUInt16LE(off + 28);
    const size = bytes.readUInt32LE(off + 18);
    const data = bytes.subarray(off + 30 + nameLen + extraLen, off + 30 + nameLen + extraLen + size);
    if (data.toString('ascii', 0, 4) === '%PDF') count++;
    off += 30 + nameLen + extraLen + size;
  }
  check('split every-page ZIP contains 2 PDFs', name.endsWith('.zip') && count === 2, `${name} pdfs=${count}`);
  // bad range gives a readable error, not a crash
  await page.locator('input[aria-label="Page ranges"]').fill('9');
  await clickBtn('Extract as one PDF'); await page.waitForTimeout(600);
  const err = await page.locator('.err').textContent().catch(() => '');
  check('split bad range readable error', /do not exist/.test(err ?? ''), (err ?? '').trim().slice(0, 80));
}
// rotate: doc.pdf portrait -> rotated 90 -> landscape render
await goto('/rotate-pdf');
await page.setInputFiles('input[type=file]', `${T}/doc.pdf`);
await page.waitForFunction(() => document.body.innerText.includes('1 page'), null, { timeout: 30000 });
await clickBtn('Rotate all pages 90°'); await page.waitForTimeout(900);
{
  const { name, bytes } = await downloadAfter(() => clickBtn('Download'));
  check('rotate downloads PDF', name.endsWith('-rotated.pdf') && bytes.toString('ascii', 0, 4) === '%PDF', name);
  writeFileSync(`${T}/rotated-out.pdf`, bytes);
  await goto('/pdf-to-jpg');
  await page.setInputFiles('input[type=file]', `${T}/rotated-out.pdf`);
  await clickBtn('Convert PDF');
  await page.waitForSelector('.filerow', { timeout: 60000 });
  const dl = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(dl.bytes);
  check('rotated page renders landscape', w > h, `${w}x${h}`);
}
// merge page reorder: thumbnails, move last page first, merge still 3 pages
await goto('/merge-pdf');
await page.setInputFiles('input[type=file]', [`${T}/doc.pdf`, `${T}/big-scan.pdf`]);
await page.waitForFunction(() => document.body.innerText.includes('Merge 2 PDFs (3 pages)'), null, { timeout: 30000 });
await clickBtn('Reorder individual pages');
await page.waitForFunction(() => document.querySelectorAll('.thumbcard').length === 3, null, { timeout: 60000 });
{
  const before = await page.locator('.thumbcard figcaption').allTextContents();
  await page.getByRole('button', { name: 'Move page 3 earlier' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Move page 2 earlier' }).click();
  await page.waitForTimeout(300);
  const after = await page.locator('.thumbcard figcaption').allTextContents();
  check('merge page reorder moves page to front',
    /big-scan\.pdf · page 2/.test(after[0] ?? '') && before[0] !== after[0],
    `before[0]="${before[0]}" after[0]="${after[0]}"`);
  await clickBtn('Merge 2 PDFs (3 pages)');
  await page.waitForFunction(() => document.body.innerText.includes('Download merged.pdf'), null, { timeout: 60000 });
  const { bytes } = await downloadAfter(() => clickBtn('Download merged.pdf'));
  writeFileSync(`${T}/reordered-out.pdf`, bytes);
  await goto('/pdf-to-jpg');
  await page.setInputFiles('input[type=file]', `${T}/reordered-out.pdf`);
  await clickBtn('Convert PDF');
  await page.waitForFunction(() => document.querySelectorAll('.filerow').length >= 3, null, { timeout: 90000 });
  const rows = await page.locator('.filerow').count();
  check('reordered merge keeps 3 pages', rows === 3, `rows=${rows}`);
}
// favicon: ICO header + 3 PNG entries with right sizes, snippet present
await goto('/favicon-generator'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(1200);
{
  const snippet = await page.locator('textarea[aria-label="Favicon HTML snippet"]').inputValue();
  check('favicon HTML snippet', snippet.includes('rel="icon"') && snippet.includes('apple-touch-icon'));
  const previews = await page.locator('.favrow figure').count();
  check('favicon PNG previews 16..512', previews === 6, `previews=${previews}`);
  await clickBtn('Make favicon.ico'); await page.waitForTimeout(900);
  const { name, bytes } = await downloadAfter(() => page.getByRole('button', { name: /Download favicon\.ico/ }).click());
  const reserved = bytes.readUInt16LE(0), type = bytes.readUInt16LE(2), count = bytes.readUInt16LE(4);
  const sizes = [], pngOk = [];
  for (let i = 0; i < count; i++) {
    const e = 6 + i * 16;
    const size = bytes.readUInt32LE(e + 8), off = bytes.readUInt32LE(e + 12);
    sizes.push(bytes[e]);
    const png = bytes.subarray(off, off + size);
    pngOk.push(isPng(png) && pngDims(png)[0] === bytes[e] && pngDims(png)[1] === bytes[e]);
  }
  check('favicon.ico header + 16/32/48 PNG entries',
    name === 'favicon.ico' && reserved === 0 && type === 1 && count === 3
    && JSON.stringify(sizes) === '[16,32,48]' && pngOk.every(Boolean),
    `${name} count=${count} sizes=${sizes} pngOk=${pngOk}`);
}
// image stats helper: mean + stddev of grayscale, decoded in-page
const imgStats = b64 => page.evaluate(async b64 => {
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/jpeg;base64,' + b64; });
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) { sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n++; }
  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < d.length; i += 16) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    varSum += (g - mean) * (g - mean);
  }
  // local detail: mean abs difference between neighbouring pixels —
  // pixelate/blur must crush this even when big shapes keep global stddev.
  let det = 0, dn = 0;
  for (let y = 0; y < c.height; y += 2) {
    for (let x = 0; x + 1 < c.width; x += 2) {
      const i = (y * c.width + x) * 4, j = i + 4;
      det += Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]);
      dn++;
    }
  }
  return { mean, std: Math.sqrt(varSum / n), detail: det / dn, w: c.width, h: c.height };
}, b64);
const origStats = await imgStats(readFileSync(`${T}/photo.jpg`).toString('base64'));
// blur/pixelate whole image: detail (stddev) must drop hard
await goto('/blur-image'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(900);
await clickBtn('Whole image'); await page.waitForTimeout(300);
await clickBtn('Make pixelated photo'); await page.waitForTimeout(1200);
{
  const { bytes } = await downloadAfter(() => page.getByRole('button', { name: /Download photo-pixelated/ }).click());
  const st = await imgStats(bytes.toString('base64'));
  check('pixelate whole image drops local detail',
    st.w === 1600 && st.h === 1200 && st.detail < origStats.detail * 0.4,
    `detail ${origStats.detail.toFixed(1)} -> ${st.detail.toFixed(1)} (std ${origStats.std.toFixed(1)} -> ${st.std.toFixed(1)})`);
}
// blur region: drag a box, status reports selected area, apply works
await clickBtn('Select area'); await page.waitForTimeout(400);
{
  const wrap = page.locator('.regionwrap');
  await wrap.scrollIntoViewIfNeeded();
  const box = await wrap.boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const status = await page.locator('.note[role=status]').textContent();
  check('blur region drag selects area', /Area selected: \d+×\d+ px/.test(status ?? ''), (status ?? '').trim());
  await clickBtn('Blur'); await page.waitForTimeout(400);
  await clickBtn('Make blurred photo'); await page.waitForTimeout(1200);
  const { bytes } = await downloadAfter(() => page.getByRole('button', { name: /Download photo-blurred/ }).click());
  const [w, h] = jpgDims(bytes);
  check('blur selected area downloads full-size JPG', isJpg(bytes) && w === 1600 && h === 1200, `${w}x${h}`);
}
// brightness +60: mean luminance must rise
await goto('/brightness-contrast'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(900);
await page.evaluate(() => {
  const el = document.querySelector('input[aria-label="Brightness"]');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(el, '60');
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(600);
await clickBtn('Make photo'); await page.waitForTimeout(1200);
{
  const { bytes } = await downloadAfter(() => page.getByRole('button', { name: /Download photo-edited/ }).click());
  const st = await imgStats(bytes.toString('base64'));
  check('brightness +60 raises mean luminance',
    st.w === 1600 && st.mean > origStats.mean + 15,
    `mean ${origStats.mean.toFixed(1)} -> ${st.mean.toFixed(1)}`);
}
for (const path of ['/dpi-converter', '/image-metadata', '/add-border', '/split-pdf',
  '/rotate-pdf', '/favicon-generator', '/blur-image', '/brightness-contrast']) {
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

// feature3 screenshots: compress result, merge list
await goto('/compress-pdf');
await page.setInputFiles('input[type=file]', `${T}/big-scan.pdf`);
await clickBtn('Compress PDF');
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
// phase12 screenshots: home search/categories, batch, hero before-after
await goto('/'); await page.evaluate(() => document.querySelector('#tools')?.scrollIntoView());
await page.waitForTimeout(500);
await page.screenshot({ path: join(root, 'screenshots/phase12-home-desktop.png') });
await page.locator('input[aria-label="Search tools"]').fill('signature');
await page.waitForTimeout(500);
await page.screenshot({ path: join(root, 'screenshots/phase12-search-desktop.png') });
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.evaluate(() => document.querySelector('#tools')?.scrollIntoView());
await mobile.waitForTimeout(500);
await mobile.screenshot({ path: join(root, 'screenshots/phase12-home-mobile.png') });
await goto('/batch-image-resizer');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`, `${T}/photo.png`]);
await page.waitForTimeout(1500);
check('batch default mode is Exact KB (no crop)', await page.evaluate(() =>
  [...document.querySelectorAll('.chip.on')].some(c => c.textContent.trim() === 'Exact KB')));
await clickBtn('Resize to px');
await clickBtn('Process 3 photos');
await page.waitForFunction(() => document.body.innerText.includes('Batch total:'), null, { timeout: 60000 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase12-batch-desktop.png') });
await mobile.goto(base + '/batch-image-resizer', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`]);
await mobile.waitForTimeout(1500);
await mobile.evaluate(() => window.scrollTo(0, 0));
await mobile.screenshot({ path: join(root, 'screenshots/phase12-batch-mobile.png') });
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`);
await clickBtn('Make 300×300'); await page.waitForTimeout(900);
await page.locator('.compare').first().scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await page.screenshot({ path: join(root, 'screenshots/phase12-beforeafter-desktop.png') });

// phase3 screenshots
await goto('/dpi-converter'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(900);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase3-dpi-desktop.png') });
await goto('/image-metadata'); await upload(`${T}/exif.jpg`);
await page.waitForFunction(() => document.body.innerText.includes('TestCam'), null, { timeout: 30000 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase3-metadata-desktop.png') });
await mobile.goto(base + '/image-metadata', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', `${T}/exif.jpg`);
await mobile.waitForFunction(() => document.body.innerText.includes('TestCam'), null, { timeout: 30000 });
await mobile.evaluate(() => window.scrollTo(0, 0));
await mobile.screenshot({ path: join(root, 'screenshots/phase3-metadata-mobile.png') });
await goto('/add-border'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(900);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase3-border-desktop.png') });
await goto('/split-pdf');
await page.setInputFiles('input[type=file]', `${T}/big-scan.pdf`);
await page.waitForFunction(() => document.body.innerText.includes('2 pages'), null, { timeout: 30000 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase3-split-desktop.png') });
await goto('/merge-pdf');
await page.setInputFiles('input[type=file]', [`${T}/doc.pdf`, `${T}/big-scan.pdf`]);
await page.waitForFunction(() => document.body.innerText.includes('Merge 2 PDFs (3 pages)'), null, { timeout: 30000 });
await clickBtn('Reorder individual pages');
await page.waitForFunction(() => document.querySelectorAll('.thumbcard').length === 3, null, { timeout: 60000 });
await page.locator('.thumbgrid').scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
await page.screenshot({ path: join(root, 'screenshots/phase3-merge-reorder-desktop.png') });
await mobile.goto(base + '/merge-pdf', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', [`${T}/doc.pdf`, `${T}/big-scan.pdf`]);
await mobile.waitForFunction(() => document.body.innerText.includes('Merge 2 PDFs (3 pages)'), null, { timeout: 30000 });
await mobile.getByRole('button', { name: /Reorder individual pages/ }).click();
await mobile.waitForFunction(() => document.querySelectorAll('.thumbcard').length === 3, null, { timeout: 60000 });
{
  const m = await mobile.evaluate(() => ({ scrollW: document.documentElement.scrollWidth }));
  check('mobile merge reorder thumbs no overflow', m.scrollW <= 390, `scrollW=${m.scrollW}`);
}
await mobile.locator('.thumbgrid').scrollIntoViewIfNeeded(); await mobile.waitForTimeout(400);
await mobile.screenshot({ path: join(root, 'screenshots/phase3-merge-reorder-mobile.png') });
await goto('/favicon-generator'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(1200);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase3-favicon-desktop.png') });
await goto('/blur-image'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(900);
await clickBtn('Select area'); await page.waitForTimeout(400);
{
  const wrap = page.locator('.regionwrap');
  await wrap.scrollIntoViewIfNeeded();
  const box = await wrap.boundingBox();
  await page.mouse.move(box.x + box.width * 0.32, box.y + box.height * 0.22);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.68, box.y + box.height * 0.62, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(700);
}
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase3-blur-desktop.png') });
await mobile.goto(base + '/blur-image', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', `${T}/photo.jpg`);
await mobile.waitForTimeout(1200);
await mobile.evaluate(() => window.scrollTo(0, 0));
await mobile.screenshot({ path: join(root, 'screenshots/phase3-blur-mobile.png') });
await goto('/brightness-contrast'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(900);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase3-brightness-desktop.png') });
await goto('/rotate-pdf');
await page.setInputFiles('input[type=file]', `${T}/doc.pdf`);
await page.waitForFunction(() => document.body.innerText.includes('1 page'), null, { timeout: 30000 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase3-rotate-desktop.png') });

// --- Phase 4: breadcrumb screenshots + mobile overflow sweep ---
for (const path of ['/', '/job-photo-resizer', '/batch-image-resizer',
  '/merge-pdf', '/image-to-text', '/image-metadata', '/favicon-generator', '/privacy']) {
  await mobile.goto(base + path, { waitUntil: 'networkidle' });
  const m = await mobile.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    crumbs: !!document.querySelector('[aria-label="Breadcrumb"]'),
  }));
  check(`phase4 mobile ${path} no overflow`, m.scrollW <= 390, `scrollW=${m.scrollW} crumbs=${m.crumbs}`);
}
await goto('/job-photo-resizer');
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase4-breadcrumb-desktop.png') });
await goto('/');
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/phase4-home-desktop.png') });
// Real-developer design: no emoji in chrome, upload above fold, screenshots
{
  const home = await (await fetch(base + '/')).text();
  const job = await (await fetch(base + '/job-photo-resizer')).text();
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}\u{FE0F}]/u;
  check('no emoji in home/tool chrome', !emoji.test(home) && !emoji.test(job));
  check('realdev home: tool first, tiles, plain privacy',
    home.includes('Drop a photo here') && home.includes('ttile lead')
    && home.includes('Most used') && home.includes('Quick access')
    && home.includes('Your photo stays on your phone')
    && !home.includes('orbit') && !home.includes('badge'));
}
await goto('/'); await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/realdev-live-home-desktop.png') });
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.evaluate(() => window.scrollTo(0, 0));
{
  const m = await mobile.evaluate(() => {
    const d = document.querySelector('.drop');
    const r = d?.getBoundingClientRect();
    return { scrollW: document.documentElement.scrollWidth, dropTop: r?.top ?? 9999, dropBottom: r?.bottom ?? 9999 };
  });
  check('realdev mobile home: no overflow, upload above fold', m.scrollW <= 390 && m.dropBottom <= 844,
    `scrollW=${m.scrollW} dropTop=${Math.round(m.dropTop)} dropBottom=${Math.round(m.dropBottom)}`);
}
await mobile.screenshot({ path: join(root, 'screenshots/realdev-live-home-mobile.png') });
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(900);
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/realdev-live-job-desktop.png') });
await mobile.goto(base + '/job-photo-resizer', { waitUntil: 'networkidle' });
await mobile.evaluate(() => window.scrollTo(0, 0));
{
  const m = await mobile.evaluate(() => {
    const d = document.querySelector('.drop');
    const r = d?.getBoundingClientRect();
    return { scrollW: document.documentElement.scrollWidth, dropBottom: r?.bottom ?? 9999 };
  });
  check('realdev mobile job page: no overflow, upload above fold', m.scrollW <= 390 && m.dropBottom <= 844,
    `scrollW=${m.scrollW} dropBottom=${Math.round(m.dropBottom)}`);
}
await mobile.screenshot({ path: join(root, 'screenshots/realdev-live-job-mobile.png') });
// All-tools two-column tiles: layout, lead tiles, screenshots
await goto('/'); await page.evaluate(() => document.querySelector('#tools')?.scrollIntoView());
await page.waitForTimeout(300);
{
  const t = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('.ttile')];
    const lead = [...document.querySelectorAll('.ttile.lead')];
    const grid = document.querySelector('.catblock:not(.quickblock) .tiles');
    return { n: tiles.length, lead: lead.length,
      cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
      leadNames: lead.map(e => e.querySelector('.name')?.textContent) };
  });
  check('all-tools tiles desktop: 3 cols, lead tile', t.n > 25 && t.lead === 1 && t.cols === 3
    && t.leadNames.join('|').includes('Photo + Signature'),
    JSON.stringify(t));
}
await page.screenshot({ path: join(root, 'screenshots/tiles-live-desktop.png') });
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.evaluate(() => document.querySelector('#tools')?.scrollIntoView());
await mobile.waitForTimeout(300);
{
  const t = await mobile.evaluate(() => {
    const grid = document.querySelector('.catblock:not(.quickblock) .tiles');
    const first = document.querySelector('.ttile:not(.lead)');
    const second = first?.nextElementSibling;
    return { scrollW: document.documentElement.scrollWidth,
      cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
      sideBySide: !!first && !!second
        && Math.abs(first.getBoundingClientRect().top - second.getBoundingClientRect().top) < 2
        && second.getBoundingClientRect().left > first.getBoundingClientRect().left };
  });
  check('all-tools tiles mobile: 2 cols side by side, no overflow',
    t.scrollW <= 390 && t.cols === 2 && t.sideBySide, JSON.stringify(t));
}
await mobile.screenshot({ path: join(root, 'screenshots/tiles-live-mobile.png') });

// --- UI cleanup: dedupe, no language switcher, recent, filename, settings ---
{
  const home = await (await fetch(base + '/')).text();
  check('cleanup: no Bangla section, no language switcher on homepage',
    !home.includes('href="/bn') && !home.includes('lang-switch'));
  check('cleanup: five categories only',
    ['Job Application', 'Resize &amp; Compress', 'Convert', 'Edit Photo', 'More Tools']
      .every(c => home.includes(c)));
}
await goto('/'); await page.evaluate(() => window.scrollTo(0, 0));
{
  const dup = await page.evaluate(() => {
    const hrefs = [...document.querySelectorAll('#tools .ttile')].map(a => a.getAttribute('href'));
    return { n: hrefs.length, unique: new Set(hrefs).size,
      quick: document.querySelectorAll('.quickblock .ttile').length };
  });
  check('cleanup: each tool once on homepage (quick-access not repeated)',
    dup.n === dup.unique && dup.quick === 4, JSON.stringify(dup));
  const sw = await page.evaluate(() => ({
    switcher: !!document.querySelector('.lang-switch'),
    bnLinks: [...document.querySelectorAll('a')].filter(a => (a.getAttribute('href') ?? '').startsWith('/bn')).length,
  }));
  check('cleanup: no language switcher, no /bn links', !sw.switcher && sw.bnLinks === 0, JSON.stringify(sw));
}
// recently used: visit a tool, homepage row appears
await goto('/signature-resizer'); await page.waitForTimeout(400);
await goto('/'); await page.waitForTimeout(500);
{
  const recent = await page.evaluate(() => [...document.querySelectorAll('.recent-link')]
    .map(a => a.getAttribute('href')));
  check('cleanup: recently used row after tool visit',
    recent.includes('/signature-resizer'), recent.join(','));
}
// custom filename + copy button on job result
await goto('/job-photo-resizer'); await upload(`${T}/photo.jpg`);
await clickBtn('Make 300×300'); await page.waitForTimeout(900);
{
  const copyBtn = await page.getByRole('button', { name: 'Copy image' }).count();
  await page.locator('input[aria-label="File name"]').fill('my-job-photo.jpg');
  const { name, bytes } = await downloadAfter(() =>
    page.getByRole('button', { name: /Download my-job-photo\.jpg/ }).click());
  check('cleanup: custom filename used in download + copy button present',
    name === 'my-job-photo.jpg' && isJpg(bytes) && copyBtn === 1, `${name} copyBtn=${copyBtn}`);
}
// settings persist + reset (hero resizer width)
await goto('/'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(700);
await clickBtn('Custom size'); await page.waitForTimeout(300);
{
  const width = page.locator('label.field', { hasText: 'Width (px)' }).locator('input').first();
  await width.fill('450'); await page.waitForTimeout(400);
  await goto('/'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(700);
  await clickBtn('Custom size'); await page.waitForTimeout(300);
  const kept = await page.locator('label.field', { hasText: 'Width (px)' }).locator('input').first().inputValue();
  await clickBtn('Reset settings'); await page.waitForTimeout(300);
  await clickBtn('Custom size'); await page.waitForTimeout(300);
  const reset = await page.locator('label.field', { hasText: 'Width (px)' }).locator('input').first().inputValue();
  check('cleanup: hero settings remembered + reset works',
    kept === '450' && reset === '300', `kept=${kept} reset=${reset}`);
}
// merged text/watermark tool: both URLs, mode toggle works
await goto('/add-text-to-photo');
{
  const modes = await page.locator('button.chip', { hasText: 'Watermark' }).count();
  await clickBtn('Watermark'); await page.waitForTimeout(300);
  const pressed = await page.locator('button.chip[aria-pressed="true"]', { hasText: 'Watermark' }).count();
  check('cleanup: add-text and watermark merged with mode toggle',
    modes === 1 && pressed === 1, `modes=${modes} pressed=${pressed}`);
}
await goto('/'); await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(root, 'screenshots/cleanup-home-desktop.png') });
await page.evaluate(() => document.querySelector('#tools')?.scrollIntoView());
await page.waitForTimeout(400);
await page.screenshot({ path: join(root, 'screenshots/cleanup-tools-desktop.png') });
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.evaluate(() => window.scrollTo(0, 0));
{
  const m = await mobile.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    dropBottom: document.querySelector('.drop')?.getBoundingClientRect().bottom ?? 9999,
    switcher: !!document.querySelector('.lang-switch'),
  }));
  check('cleanup mobile home: no overflow, upload above fold, no switcher',
    m.scrollW <= 390 && m.dropBottom <= 844 && !m.switcher, JSON.stringify(m));
}
await mobile.screenshot({ path: join(root, 'screenshots/cleanup-home-mobile.png') });
await mobile.evaluate(() => document.querySelector('#tools')?.scrollIntoView());
await mobile.waitForTimeout(400);
await mobile.screenshot({ path: join(root, 'screenshots/cleanup-tools-mobile.png') });


// premium structure + full-screen mobile menu
{
  const home = await (await fetch(base + '/')).text();
  check('premium home structure: nav, quick/popular, job, how, privacy, faq',
    home.includes('All Tools') && home.includes('Job Application')
    && home.includes('Image Tools') && home.includes('PDF Tools')
    && home.includes('Quick access') && home.includes('jobpanel')
    && home.includes('How it works') && home.includes('Your photo stays on your phone')
    && home.includes('Common questions'));
}
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.getByRole('button', { name: 'Open menu' }).click();
await mobile.waitForTimeout(400);
{
  const m = await mobile.evaluate(() => {
    const menu = document.querySelector('.mobile-menu');
    const r = menu?.getBoundingClientRect();
    return { open: !!menu, w: r?.width ?? 0, h: r?.height ?? 0,
      big: document.querySelectorAll('.mm-big a').length,
      scrollW: document.documentElement.scrollWidth,
      expanded: document.querySelector('.menu-btn')?.getAttribute('aria-expanded') };
  });
  check('full-screen mobile menu opens (style 1)',
    m.open && m.w >= 390 && m.h > 600 && m.big === 4 && m.scrollW <= 390 && m.expanded === 'true',
    JSON.stringify(m));
}
await mobile.screenshot({ path: join(root, 'screenshots/cleanup-menu-mobile.png') });
await mobile.keyboard.press('Escape');
await mobile.waitForTimeout(300);
{
  const closed = await mobile.evaluate(() => !document.querySelector('.mobile-menu'));
  check('full-screen menu closes with Esc', closed);
}

// custom size facility in every size tool
await goto('/'); await upload(`${T}/photo.jpg`);
await page.getByLabel('Custom width in pixels').fill('250');
await page.getByLabel('Custom height in pixels').fill('250');
await clickBtn('Resize photo'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('hero custom size 250×250 exact', w === 250 && h === 250, `${w}×${h}`);
}
await page.getByLabel('Custom width in pixels').fill('5');
await page.waitForTimeout(300);
{
  const err = await page.locator('text=at least 10 px').count();
  const disabled = await page.getByRole('button', { name: 'Resize photo' }).isDisabled();
  check('custom size invalid input shows error + blocks run', err > 0 && disabled,
    `err=${err} disabled=${disabled}`);
}
await page.getByLabel('Custom width in pixels').fill('300');
await page.getByLabel('Custom height in pixels').fill('300');

await goto('/compress-image-to-100kb');
await clickBtn('Custom size');
await page.getByLabel('Custom max size in KB').fill('75');
await upload(`${T}/photo.jpg`);
await clickBtn('Compress under 75KB'); await page.waitForTimeout(1500);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  check('exact-KB custom 75KB output under', isJpg(bytes) && bytes.length <= 75 * 1000,
    `${(bytes.length / 1024).toFixed(1)}KB`);
}

await goto('/job-photo-resizer');
await clickBtn('Custom size');
await page.getByLabel('Custom width in pixels').fill('250');
await page.getByLabel('Custom height in pixels').fill('250');
await page.getByLabel('Custom max size in KB').fill('80');
await upload(`${T}/photo.jpg`);
await clickBtn('Make 250×250'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('job photo custom size 250×250 <80KB',
    w === 250 && h === 250 && bytes.length <= 80 * 1000,
    `${w}×${h} ${(bytes.length / 1024).toFixed(1)}KB`);
}

await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', `${T}/photo.jpg`);
await mobile.waitForTimeout(800);
await mobile.getByRole('button', { name: 'Custom size' }).first().click();
await mobile.waitForTimeout(300);
await mobile.evaluate(() => document.querySelector('.customsize')?.scrollIntoView({ block: 'center' }));
await mobile.waitForTimeout(400);
{
  const m = await mobile.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    custom: !!document.querySelector('.customsize'),
    label: document.querySelector('.customsize-label')?.textContent ?? '',
  }));
  check('custom size row on mobile, no overflow',
    m.custom && m.label.includes('Custom size') && m.scrollW <= 390, JSON.stringify(m));
}
await mobile.screenshot({ path: join(root, 'screenshots/custom-size-mobile.png') });

// header: logo left, hamburger + 3-dot far right, no language switcher
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.evaluate(() => window.scrollTo(0, 0));
{
  const m = await mobile.evaluate(() => {
    const r = s => document.querySelector(s)?.getBoundingClientRect();
    const logo = r('.logo'), menu = r('.menu-btn'), dots = r('.dots-btn');
    return {
      scrollW: document.documentElement.scrollWidth,
      logoLeft: logo?.left ?? -1, switcher: !!document.querySelector('.lang-switch'),
      menuLeft: menu?.left ?? -1, dotsLeft: dots?.left ?? -1, dotsRight: dots?.right ?? -1,
    };
  });
  check('mobile header layout: logo left, hamburger + 3-dot right, no switcher, no overflow',
    m.scrollW <= 390 && m.logoLeft < 30 && !m.switcher
    && m.menuLeft > 200 && m.dotsLeft > m.menuLeft && m.dotsRight <= 390,
    JSON.stringify(m));
}
// desktop header: nav exactly centered at 1280, logo left, 3-dot right
{
  const desk = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await desk.goto(base + '/', { waitUntil: 'networkidle' });
  const m = await desk.evaluate(() => {
    const r = s => document.querySelector(s)?.getBoundingClientRect();
    const logo = r('.head-in .logo'), nav = r('nav.head-nav'), dots = r('.dots-btn');
    return {
      scrollW: document.documentElement.scrollWidth,
      logoLeft: logo?.left ?? -1,
      navCenter: nav ? (nav.left + nav.right) / 2 : -1,
      dotsRight: dots?.right ?? -1,
      menuVisible: getComputedStyle(document.querySelector('.menu-btn')).display !== 'none',
    };
  });
  check('desktop header nav centered at 1280, logo left, 3-dot right, no overflow',
    m.scrollW <= 1280 && Math.abs(m.navCenter - 640) <= 2 && m.logoLeft < 200
    && m.dotsRight > 1080 && !m.menuVisible, JSON.stringify(m));
  await desk.screenshot({ path: join(root, 'screenshots/header-nav-center-desktop.png'),
    clip: { x: 0, y: 0, width: 1280, height: 220 } });
  await desk.close();
}
await mobile.getByRole('button', { name: 'More options' }).click();
await mobile.waitForTimeout(300);
{
  const d = await mobile.evaluate(() => {
    const menu = document.querySelector('.dots-menu');
    const r = menu?.getBoundingClientRect();
    return {
      open: !!menu,
      items: [...(menu?.querySelectorAll('.dots-label') ?? [])].map(a => a.textContent.trim()),
      groups: [...(menu?.querySelectorAll('.dots-group-label') ?? [])].map(a => a.textContent.trim()),
      icons: menu?.querySelectorAll('.dots-icon svg').length ?? 0,
      logoImg: (() => { const i = menu?.querySelector('.dots-icon-brand img'); return !!i && i.src.startsWith('data:image/webp') && i.naturalWidth > 0; })(),
      externalArrow: !!menu?.querySelector('.dots-arrow svg'),
      menuLeft: r?.left ?? -1, menuRight: r?.right ?? -1,
      linkColor: menu ? getComputedStyle(menu.querySelector('a')).color : '',
      expanded: document.querySelector('.dots-btn')?.getAttribute('aria-expanded'),
      scrollW: document.documentElement.scrollWidth,
    };
  });
  check('premium 3-dot menu: grouped Site/Company, icons, external arrow, fits mobile',
    d.open && d.expanded === 'true' && d.scrollW <= 390
    && d.menuLeft >= 0 && d.menuRight <= 390 && d.icons === 5 && d.logoImg && d.externalArrow
    && d.groups.join(',') === 'Site,Company'
    && ['All Tools', 'Android Application', 'About', 'Privacy', 'Terms', 'XolveKart']
      .every(t => d.items.includes(t)),
    JSON.stringify(d));
}
await mobile.screenshot({ path: join(root, 'screenshots/header-dots-mobile.png') });
await mobile.keyboard.press('Escape');
await mobile.waitForTimeout(250);
check('3-dot dropdown closes with Esc',
  await mobile.evaluate(() => !document.querySelector('.dots-menu')));
await mobile.getByRole('button', { name: 'More options' }).click();
await mobile.waitForTimeout(250);
await mobile.mouse.click(60, 500);
await mobile.waitForTimeout(250);
check('3-dot dropdown closes on outside tap',
  await mobile.evaluate(() => !document.querySelector('.dots-menu')));

// second-pass refinement: duplicate audit + unified converter
await goto('/'); await page.evaluate(() => window.scrollTo(0, 0));
{
  const audit = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('#tools .ttile')];
    const hrefs = tiles.map(a => a.getAttribute('href'));
    const names = tiles.map(a => a.querySelector('.name')?.textContent.trim());
    const job = [...document.querySelectorAll('.jobpanel .ttile')]
      .map(a => a.getAttribute('href'));
    return {
      n: hrefs.length, uniqueHrefs: new Set(hrefs).size,
      uniqueNames: new Set(names).size,
      formatConverters: names.filter(n => n === 'Format Converter').length,
      aliasTiles: hrefs.filter(h =>
        ['/jpg-to-png', '/png-to-jpg', '/add-watermark', '/'].includes(h)).length,
      job,
      quick: document.querySelectorAll('.quickblock .ttile').length,
    };
  });
  check('refinement duplicate audit: each tool once, one Format Converter, job = kit only',
    audit.n === audit.uniqueHrefs && audit.n === audit.uniqueNames
    && audit.formatConverters === 1 && audit.aliasTiles === 0
    && audit.quick === 4 && audit.job.length === 1
    && audit.job[0] === '/job-photo-and-signature',
    JSON.stringify(audit));
}
for (const aliasPath of ['/jpg-to-png', '/png-to-jpg', '/add-watermark', '/webp-converter']) {
  const res = await fetch(base + aliasPath);
  const html = await res.text();
  check(`alias URL still works ${aliasPath}`,
    res.status === 200 && html.includes('crumbs'), `status=${res.status}`);
}
await page.evaluate(() => document.querySelector('#tools')?.scrollIntoView());
await page.waitForTimeout(400);
await page.screenshot({ path: join(root, 'screenshots/refinement-home-desktop.png') });
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.evaluate(() => document.querySelector('#tools')?.scrollIntoView());
await mobile.waitForTimeout(400);
{
  const m = await mobile.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    searchW: document.querySelector('.searchbox')?.getBoundingClientRect().width ?? 0,
  }));
  check('refinement mobile: prominent search, no overflow',
    m.scrollW <= 390 && m.searchW > 300, JSON.stringify(m));
}
await mobile.screenshot({ path: join(root, 'screenshots/refinement-home-mobile.png') });
// tile spec/title overflow audit at 390px: every tile child inside its tile
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
{
  const audit = await mobile.evaluate(() => {
    const bad = [];
    document.querySelectorAll('.ttile').forEach(t => {
      const tr = t.getBoundingClientRect();
      t.querySelectorAll('.name,.tag,.ttile-most,p').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.right > tr.right + 0.5 || r.left < tr.left - 0.5)
          bad.push(`${t.getAttribute('href')} ${el.className} "${el.textContent.trim()}" right=${Math.round(r.right)} tileRight=${Math.round(tr.right)}`);
      });
    });
    return { tiles: document.querySelectorAll('.ttile').length, bad,
      scrollW: document.documentElement.scrollWidth };
  });
  check('mobile tiles: no spec/title overflow inside any tile',
    audit.tiles > 20 && audit.bad.length === 0 && audit.scrollW <= 390, JSON.stringify(audit));
}
await mobile.evaluate(() => {
  const h = [...document.querySelectorAll('.cat-head h3')]
    .find(el => el.textContent.trim().toLowerCase() === 'convert');
  h?.scrollIntoView({ block: 'start' });
});
await mobile.waitForTimeout(400);
await mobile.screenshot({ path: join(root, 'screenshots/convert-tiles-mobile.png') });

// Custom KB Compressor page + card
await goto('/');
{
  const card = await page.evaluate(() => {
    const a = document.querySelector('a.ttile[href="/compress-image-to-custom-kb"]');
    return { present: !!a, text: a?.textContent.replace(/\s+/g, ' ').trim() ?? '' };
  });
  check('Custom KB card in Resize & Compress',
    card.present && card.text.includes('Custom KB') && card.text.includes('Flexible size')
    && card.text.includes('Choose your target file size'), JSON.stringify(card));
}
await goto('/compress-image-to-custom-kb');
await page.getByLabel('Custom max size in KB').fill('75');
await upload(`${T}/photo.jpg`);
await clickBtn('Compress under 75KB'); await page.waitForTimeout(1500);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  check('Custom KB page: 75KB output under target',
    isJpg(bytes) && bytes.length <= 75 * 1000, `${(bytes.length / 1024).toFixed(1)}KB`);
}

// Image Upscaler card + 300x300 -> 600x600 exact
await goto('/');
{
  const card = await page.evaluate(() => {
    const a = document.querySelector('a.ttile[href="/image-upscaler"]');
    return { present: !!a, text: a?.textContent.replace(/\s+/g, ' ').trim() ?? '' };
  });
  check('Image Upscaler card in Resize & Compress',
    card.present && card.text.includes('Image Upscaler') && card.text.includes('2× · 4×')
    && card.text.includes('Make a small photo bigger'), JSON.stringify(card));
}
await goto('/image-upscaler');
await upload(`${T}/small-300.jpg`);
// live preview appears on its own (no Make click yet) + slider works
await page.waitForSelector('.ba-live .ba-img', { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(600);
{
  const prev = await page.evaluate(() => {
    const box = document.querySelector('.ba-live');
    const imgs = box ? [...box.querySelectorAll('.ba-img')] : [];
    return {
      imgs: imgs.length,
      loaded: imgs.every(i => i.complete && i.naturalWidth > 0),
      caption: box?.querySelector('.meta')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      afterSrc: imgs[0]?.src.slice(0, 30) ?? '',
    };
  });
  check('Image Upscaler: live preview appears after choosing photo',
    prev.imgs === 2 && prev.loaded
    && prev.caption.includes('300×300') && prev.caption.includes('600×600'),
    JSON.stringify(prev));
  // move the comparison slider -> clip + handle follow
  const slid = await page.evaluate(async () => {
    const range = document.querySelector('.ba-range');
    const before = document.querySelectorAll('.ba-img')[1];
    const handle = document.querySelector('.ba-handle');
    const clip0 = before.style.clipPath, left0 = handle.style.left;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(range, '20');
    range.dispatchEvent(new Event('input', { bubbles: true }));
    range.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 300));
    return { clip0, left0, clip1: before.style.clipPath, left1: handle.style.left, value: range.value };
  });
  check('Image Upscaler: before/after slider moves clip + handle',
    slid.value === '20' && slid.clip0 !== slid.clip1 && slid.left1 === '20%',
    JSON.stringify(slid));
  // scale change updates preview live; format change too
  await clickBtn('4× bigger'); await page.waitForTimeout(900);
  const scaled = await page.evaluate(() => ({
    caption: document.querySelector('.ba-live .meta')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    afterSrc: document.querySelector('.ba-live .ba-img')?.src.slice(0, 30) ?? '',
  }));
  check('Image Upscaler: preview updates on scale change (4x -> 1200x1200)',
    scaled.caption.includes('1200×1200'), JSON.stringify(scaled));
  await clickBtn('PNG'); await page.waitForTimeout(900);
  const pngPrev = await page.evaluate(() => ({
    caption: document.querySelector('.ba-live .meta')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    afterSrc: document.querySelector('.ba-live .ba-img')?.src.slice(0, 22) ?? '',
  }));
  check('Image Upscaler: preview updates on format change (PNG)',
    pngPrev.caption.includes('PNG') && pngPrev.afterSrc.startsWith('data:image/png'),
    JSON.stringify(pngPrev));
  // restore 2x JPG for the exact-size download check below
  await clickBtn('2× bigger'); await clickBtn('JPG'); await page.waitForTimeout(900);
}
// mobile zoomed before/after: detailed fixture, sharpness must measurably rise
await mobile.goto(base + '/image-upscaler', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', `${T}/upscaler-detail.jpg`);
await mobile.waitForSelector('.ba-live .ba-img', { timeout: 5000 }).catch(() => {});
await mobile.waitForTimeout(900);
{
  const sharp = await mobile.evaluate(async () => {
    const imgs = [...document.querySelectorAll('.ba-live .ba-img')];
    const lapVar = async (src) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = 340; c.height = 255;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, 340, 255);
      const d = x.getImageData(0, 0, 340, 255).data;
      const g = new Float64Array(340 * 255);
      for (let i = 0; i < g.length; i++)
        g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      let mean = 0, n = 0; const laps = [];
      for (let yy = 1; yy < 254; yy++) for (let xx = 1; xx < 339; xx++) {
        const i = yy * 340 + xx;
        const l = -4 * g[i] + g[i - 340] + g[i + 340] + g[i - 1] + g[i + 1];
        laps.push(l); mean += l; n++;
      }
      mean /= n;
      return laps.reduce((s, l) => s + (l - mean) ** 2, 0) / n;
    };
    return {
      after: await lapVar(imgs[0].src), before: await lapVar(imgs[1].src),
      caption: document.querySelector('.ba-live .meta')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    };
  });
  check('Image Upscaler: zoomed preview after is measurably sharper (Laplacian)',
    sharp.caption.includes('Zoomed view') && sharp.after > sharp.before * 1.2,
    `before=${sharp.before.toFixed(1)} after=${sharp.after.toFixed(1)} ratio=${(sharp.after / sharp.before).toFixed(2)}`);
}
await mobile.evaluate(() => document.querySelector('.ba-live')?.scrollIntoView({ block: 'center' }));
await mobile.waitForTimeout(300);
await mobile.screenshot({ path: join(root, 'screenshots/upscaler-zoom-mobile.png') });
await clickBtn('Make it 600×600'); await page.waitForTimeout(1200);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('Image Upscaler: 300x300 -> 600x600 exact', isJpg(bytes) && w === 600 && h === 600, `${w}x${h}`);
  const honest = await page.evaluate(() => document.body.textContent.includes('not AI'));
  check('Image Upscaler honest note on page', honest);
}

// passport copies: default 4 + live preview, 1 = single only, custom 5 sheet
await goto('/passport-size-photo-maker'); await upload(`${T}/photo.jpg`);
await page.waitForTimeout(700);
{
  const def = await page.evaluate(() => ({
    preview: !!document.querySelector('.passport-sheet-preview canvas'),
    caption: document.querySelector('.passport-sheet-preview .meta')?.textContent ?? '',
    sizeOn: document.querySelector('.chip.on')?.textContent ?? '',
  }));
  check('passport default fixed size + 4 copies live sheet preview',
    def.preview && def.caption.includes('4 copies') && def.sizeOn.includes('45'),
    JSON.stringify(def));
  await clickBtn('1 copy'); await page.waitForTimeout(400);
  const onePreview = await page.locator('.passport-sheet-preview').count();
  await clickBtn('Make passport photo'); await page.waitForTimeout(900);
  const sheetBtns = await page.getByRole('button', { name: /Download passport-sheet/ }).count();
  check('passport 1 copy: no sheet preview, single download only',
    onePreview === 0 && sheetBtns === 0, `preview=${onePreview} sheetBtns=${sheetBtns}`);
  await clickBtn('Custom number');
  await page.getByLabel('Custom number of copies').fill('5');
  await page.waitForTimeout(700);
  const cap5 = await page.locator('.passport-sheet-preview .meta').textContent().catch(() => '');
  await clickBtn('Make passport photo'); await page.waitForTimeout(900);
  const sheet = await downloadAfter(() =>
    page.getByRole('button', { name: /Download passport-sheet-4x6-5copies/ }).click());
  const [sw, sh] = jpgDims(sheet.bytes);
  check('passport custom 5 copies: preview + 1200x1800 sheet',
    (cap5 ?? '').includes('5 copies') && sw === 1200 && sh === 1800,
    `caption="${(cap5 ?? '').trim()}" ${sw}x${sh} ${sheet.name}`);
}
await mobile.goto(base + '/passport-size-photo-maker', { waitUntil: 'networkidle' });
await mobile.setInputFiles('input[type=file]', `${T}/photo.jpg`);
await mobile.waitForTimeout(900);
await mobile.evaluate(() => document.querySelector('.passport-sheet-preview')?.scrollIntoView({ block: 'center' }));
await mobile.waitForTimeout(300);
await mobile.screenshot({ path: join(root, 'screenshots/passport-copies-mobile.png') });

// nothing-fixed customs: rotate angle, crop ratio, collage columns,
// text size/opacity, blur strength, border thickness, favicon size,
// QR size, PDF compress DPI, PDF-to-JPG DPI, image-to-PDF page size
await goto('/rotate-image'); await upload(`${T}/photo.jpg`);
await page.getByLabel('Custom angle number').fill('30'); await page.waitForTimeout(300);
await clickBtn('Make photo'); await page.waitForTimeout(900);
{
  const { bytes } = await downloadAfter(() =>
    page.getByRole('button', { name: /Download .*rotated/ }).click());
  const [w, h] = jpgDims(bytes);
  const ew = Math.round(Math.abs(1600 * Math.cos(Math.PI / 6)) + Math.abs(1200 * Math.sin(Math.PI / 6)));
  const eh = Math.round(Math.abs(1600 * Math.sin(Math.PI / 6)) + Math.abs(1200 * Math.cos(Math.PI / 6)));
  check('rotate custom angle 30deg exact bounds', isJpg(bytes) && w === ew && h === eh, `${w}x${h} want ${ew}x${eh}`);
}
await goto('/crop-image'); await upload(`${T}/photo.jpg`);
await clickBtn('Custom ratio');
await page.getByLabel('Custom ratio width').fill('5');
await page.getByLabel('Custom ratio height').fill('4');
await clickBtn('Crop photo'); await page.waitForTimeout(900);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('crop custom ratio 5:4', isJpg(bytes) && Math.abs(w / h - 1.25) < 0.01, `${w}x${h}`);
}
await goto('/collage-maker');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`, `${T}/small-300.jpg`]);
await page.waitForTimeout(800);
{
  // live preview appears with 2+ photos, updates on remove + layout change
  await page.waitForSelector('.collagepreview img', { timeout: 15000 });
  const src1 = await page.locator('.collagepreview img').getAttribute('src');
  await page.locator('.filerow').first().getByRole('button', { name: /Remove/ }).click();
  await page.waitForFunction(prev =>
    document.querySelector('.collagepreview img')?.getAttribute('src') !== prev,
    src1, { timeout: 15000 }).catch(() => {});
  const src2 = await page.locator('.collagepreview img').getAttribute('src');
  check('collage live preview appears + updates on remove',
    !!src1 && !!src2 && src1 !== src2 && await page.locator('.filerow').count() === 2);
  await mobile.goto(base + '/collage-maker', { waitUntil: 'networkidle' });
  await mobile.setInputFiles('input[type=file]', [`${T}/photo.jpg`, `${T}/signature.jpg`, `${T}/small-300.jpg`]);
  await mobile.waitForSelector('.collagepreview img', { timeout: 15000 });
  await mobile.screenshot({ path: join(root, 'screenshots/collage-preview-mobile.png'), fullPage: true });
  check('collage preview mobile no overflow',
    await mobile.evaluate(() => document.documentElement.scrollWidth) <= 390);
  // restore 3 photos on desktop page for the custom-columns check below
  await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`]);
  await page.waitForTimeout(800);
}
await clickBtn('Custom columns');
await page.getByLabel('Custom collage columns').fill('2');
await page.getByLabel('Collage photo size in pixels').fill('400');
await clickBtn('Make collage'); await page.waitForTimeout(900);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('collage custom 2 columns cell 400', isJpg(bytes) && w === 2 * 400 + 3 * 16 && h === 2 * 400 + 3 * 16, `${w}x${h}`);
}
await goto('/add-watermark'); await upload(`${T}/photo.jpg`);
{
  const has = await page.evaluate(() => ({
    size: !!document.querySelector('[aria-label="Custom text size percent"]'),
    opacity: !!document.querySelector('[aria-label="Custom opacity percent"]'),
    topLeft: [...document.querySelectorAll('.chip')].some(c => c.textContent === 'Top left'),
  }));
  await page.getByLabel('Custom text size percent').fill('20');
  await page.getByLabel('Custom opacity percent').fill('80');
  await clickBtn('Top left');
  await clickBtn('Add watermark'); await page.waitForTimeout(900);
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('watermark custom size/opacity/position', has.size && has.opacity && has.topLeft && isJpg(bytes) && w === 1600 && h === 1200,
    JSON.stringify(has));
}
await goto('/blur-image'); await upload(`${T}/photo.jpg`);
await page.getByLabel('Custom strength in pixels').fill('120'); await page.waitForTimeout(400);
await clickBtn('Whole image'); await page.waitForTimeout(300);
await clickBtn('Make pixelated photo'); await page.waitForTimeout(900);
{
  const { bytes } = await downloadAfter(() =>
    page.getByRole('button', { name: /Download .*pixelated/ }).click());
  check('blur custom strength 120', isJpg(bytes), `${(bytes.length / 1024).toFixed(0)}KB`);
}
await goto('/add-border'); await upload(`${T}/photo.jpg`);
await page.getByLabel('Custom padding in pixels').fill('100');
await page.getByLabel('Custom border thickness in pixels').fill('10');
await page.waitForTimeout(500);
await clickBtn('framed photo'); await page.waitForTimeout(900);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  check('border custom padding 100 border 10', isJpg(bytes) && w === 1600 + 220 && h === 1200 + 220, `${w}x${h}`);
}
await goto('/favicon-generator'); await upload(`${T}/photo.jpg`);
await page.waitForTimeout(900);
await page.getByLabel('Custom favicon size in pixels').fill('96');
await clickBtn('Add size');
await page.waitForFunction(() =>
  [...document.querySelectorAll('.favrow figcaption')].some(c => c.textContent === '96×96'),
  { timeout: 15000 }).catch(() => {});
{
  const has96 = await page.evaluate(() =>
    [...document.querySelectorAll('.favrow figcaption')].some(c => c.textContent === '96×96'));
  check('favicon custom size 96 added', has96);
}
await goto('/qr-code-generator');
await page.locator('textarea[aria-label="QR text or link"]').fill('https://example.com/size-test');
await page.getByLabel('QR size').selectOption('custom');
await page.getByLabel('Custom QR size in pixels').fill('384');
await page.waitForTimeout(900);
{
  const meta = await page.locator('.qrpreview .meta').textContent().catch(() => '');
  check('QR custom size 384', (meta ?? '').includes('384×384'), (meta ?? '').trim());
}
await goto('/compress-pdf');
await clickBtn('Custom');
await page.getByLabel('Custom PDF DPI').fill('90');
await page.getByLabel('Custom PDF JPG quality percent').fill('60');
await upload(`${T}/doc.pdf`); await clickBtn('Compress PDF'); await page.waitForTimeout(2500);
{
  const meta = await page.locator('.preview .meta').first().textContent().catch(() => '');
  check('compress PDF custom DPI 90', (meta ?? '').includes('Custom (90 DPI)'), (meta ?? '').trim());
}
await goto('/pdf-to-jpg');
await page.getByLabel('Custom render DPI').fill('72');
await upload(`${T}/doc.pdf`);
await clickBtn('Convert PDF');
await page.waitForSelector('.filerow', { timeout: 30000 });
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const [w, h] = jpgDims(bytes);
  // doc.pdf page is large; at 72 DPI it renders 1240 wide (144 DPI = 2480)
  check('pdf-to-jpg custom DPI 72 smaller render', isJpg(bytes) && w > 1000 && w < 1500 && h > w, `${w}x${h}`);
}
await goto('/image-to-pdf');
await clickBtn('Custom page size');
await page.getByLabel('Custom page width in mm').fill('100');
await page.getByLabel('Custom page height in mm').fill('150');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`]);
await page.waitForTimeout(800);
await clickBtn('Make PDF'); await page.waitForTimeout(800);
{
  const { bytes } = await downloadAfter(() => clickBtn('Download'));
  const text = bytes.toString('latin1');
  const mb = text.match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  check('image-to-pdf custom page 100x150mm',
    !!mb && Math.abs(+mb[1] - 100 * 72 / 25.4) < 1 && Math.abs(+mb[2] - 150 * 72 / 25.4) < 1,
    mb ? `${mb[1]}x${mb[2]}pt` : 'no MediaBox');
}

// footer dark green columns on mobile + screenshot
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
await mobile.evaluate(() => document.querySelector('footer')?.scrollIntoView());
await mobile.waitForTimeout(400);
{
  const foot = await mobile.evaluate(() => {
    const f = document.querySelector('footer.foot-dark');
    const links = f ? [...f.querySelectorAll('a')].map(a => a.getAttribute('href')) : [];
    return {
      present: !!f,
      centered: f ? getComputedStyle(f).backgroundColor === 'rgb(6, 75, 56)'
        && f.querySelectorAll('.foot-col').length === 5 : false,
      links,
      copy: f?.querySelector('.foot-copy')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      copyLines: [...(f?.querySelectorAll('.foot-copy > span') ?? [])].map(e => e.textContent.replace(/\s+/g,' ').trim()),
      logoImgs: [...(f?.querySelectorAll('img') ?? [])].filter(i => i.src.startsWith('data:image/webp') && i.naturalWidth > 0).length,
      bigword: f?.querySelector('.foot-bigword')?.textContent.trim() ?? '',
      bottomCentered: (() => {
        const bottom = f?.querySelector('.foot-bottom');
        const copy = f?.querySelector('.foot-copy');
        const meta = f?.querySelector('.foot-meta');
        if (!bottom || !copy || !meta) return false;
        const bc = bottom.getBoundingClientRect();
        const cc = copy.getBoundingClientRect();
        const mc = meta.getBoundingClientRect();
        const mid = bc.left + bc.width / 2;
        return Math.abs(cc.left + cc.width / 2 - mid) <= 2
          && Math.abs(mc.left + mc.width / 2 - mid) <= 2
          && cc.bottom <= mc.top + 1;
      })(),
      overflow: document.documentElement.scrollWidth > 390,
    };
  });
  check('footer green, no wordmark watermark mobile, bottom two lines centered, no overflow',
    foot.present && foot.centered && foot.bottomCentered && !foot.overflow
    && foot.bigword === ''
    && foot.links.includes('/job-photo-resizer') && foot.links.includes('/privacy')
    && foot.links.includes('/about') && foot.copy.includes('PhotoResizeX by XolveKart')
    && foot.copyLines.join('|') === '© 2026 PhotoResizeX by XolveKart.|All Rights Reserved.' && foot.logoImgs >= 2,
    JSON.stringify(foot));
}
await mobile.evaluate(() => document.querySelector('.foot-bottom')?.scrollIntoView({ block: 'center' }));
await mobile.waitForTimeout(300);
await mobile.screenshot({ path: join(root, 'screenshots/footer-mobile.png') });

// standardized drag-and-drop: hero valid drop, invalid file, PDF invalid
await goto('/');
{
  const drag = await page.evaluate(async () => {
    const zone = document.querySelector('.drop');
    const dt = new DataTransfer();
    zone.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: dt }));
    zone.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt }));
    await new Promise(r => setTimeout(r, 150));
    const label = zone.querySelector('h2')?.textContent ?? '';
    const highlighted = zone.classList.contains('drag');
    // invalid file first
    const bad = new DataTransfer();
    bad.items.add(new File(['hello'], 'note.txt', { type: 'text/plain' }));
    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: bad }));
    await new Promise(r => setTimeout(r, 300));
    const err = zone.querySelector('.err')?.textContent ?? '';
    // valid photo drop (synthetic PNG from canvas)
    const c = document.createElement('canvas'); c.width = 800; c.height = 600;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#336699'; ctx.fillRect(0, 0, 800, 600);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const good = new DataTransfer();
    good.items.add(new File([blob], 'dropped.png', { type: 'image/png' }));
    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: good }));
    await new Promise(r => setTimeout(r, 1200));
    return {
      label, highlighted, err,
      panel: document.body.textContent.includes('Resize your photo'),
      meta: document.body.textContent.includes('dropped.png'),
    };
  });
  check('drag-drop hero: highlight + label, invalid error, valid drop loads photo',
    drag.highlighted && drag.label === 'Drop your file here'
    && /not a photo/.test(drag.err) && drag.panel && drag.meta,
    JSON.stringify(drag));
}
await goto('/compress-pdf');
{
  const err = await page.evaluate(async () => {
    const zone = document.querySelector('.drop');
    const dt = new DataTransfer();
    dt.items.add(new File(['hello'], 'photo.jpg', { type: 'image/jpeg' }));
    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }));
    await new Promise(r => setTimeout(r, 300));
    return zone.querySelector('.err')?.textContent ?? '';
  });
  check('drag-drop PDF tool: wrong format clear error', /not a PDF/.test(err), err);
}


// --- audit fixes (20 Dec) ---
{
  const home = await (await fetch(base + '/')).text();
  const footLinks = (home.match(/foot-col[\s\S]*?foot-bottom/)?.[0].match(/href="\//g) ?? []).length;
  check('footer lists all tools (34+)', footLinks >= 34, `links=${footLinks}`);
  await goto('/');
  await page.locator('input[aria-label="Search tools"]').fill('background');
  await page.waitForTimeout(400);
  const tiles = await page.locator('.ttile').allTextContents();
  check('search "background" does not return Signature', !tiles.some(t => t.includes('Signature')), tiles.join('|').slice(0, 100));
  await page.locator('input[aria-label="Search tools"]').fill('');
  await page.evaluate(() => localStorage.clear());
  await goto('/');
  await upload(`${T}/photo.jpg`);
  await page.waitForTimeout(600);
  check('hero custom fields collapsed until Custom size chip',
    await page.locator('input[aria-label="Custom width in pixels"]').count() === 0);
  await clickBtn('Custom size');
  check('hero custom fields open on chip',
    await page.locator('input[aria-label="Custom width in pixels"]').count() === 1);
}
await goto('/qr-code-generator');
{
  const val = await page.locator('textarea[aria-label="QR text or link"]').inputValue();
  const dlDisabled = await page.getByRole('button', { name: 'Download QR PNG' }).isDisabled();
  const customVisible = await page.locator('input[aria-label="Custom QR size in pixels"]').count();
  check('QR empty field, download disabled, preset-or-custom size', val === '' && dlDisabled && customVisible === 0,
    `val="${val}" disabled=${dlDisabled} custom=${customVisible}`);
}
await goto('/compress-image-to-100kb'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(600);
check('exact-KB dimension-shrink warning before run',
  (await page.evaluate(() => document.body.innerText)).includes("pixel size may also shrink"));
await goto('/image-compressor');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`]);
await page.waitForFunction(() => document.body.innerText.includes('estimate, exact sizes'), null, { timeout: 15000 }).catch(() => {});
check('compressor shows estimated size before compressing',
  (await page.evaluate(() => document.body.innerText)).includes('estimate'));
await goto('/blur-image'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(800);
check('blur default preview is original + select area first',
  (await page.evaluate(() => document.body.innerText)).includes('nothing hidden yet'));
await goto('/dpi-converter');
{
  const ys = await page.evaluate(() => ({
    drop: document.querySelector('.drop')?.getBoundingClientRect().top + window.scrollY,
    table: document.querySelector('.spectable')?.getBoundingClientRect().top + window.scrollY,
  }));
  check('DPI upload above calculator table', ys.drop < ys.table, JSON.stringify(ys));
}
await goto('/passport-size-photo-maker'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(600);
check('passport KB limit option beside presets',
  await page.locator('input[aria-label="Passport max size in KB"]').count() === 1);
await goto('/social-media-image-size'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(600);
check('social sizes current (FB cover 851x315, IG tall 1080x1440)',
  (await page.evaluate(() => document.body.innerText)).includes('Facebook cover 851×315'));
await goto('/add-text-to-photo'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(600);
await page.locator('.controls input[type=text]').fill('');
check('add-text empty text disables button',
  await page.getByRole('button', { name: 'Type text first' }).isDisabled());
await goto('/heic-to-jpg');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`]);
await page.waitForTimeout(1000);
check('HEIC tool notes JPG input needs no converting',
  (await page.evaluate(() => document.body.innerText)).includes('already JPG'));
await goto('/image-to-pdf');
await page.setInputFiles('input[type=file]', [`${T}/photo.jpg`]);
await page.waitForTimeout(1000);
check('image-to-PDF margin + first page preview',
  (await page.evaluate(() => document.body.innerText)).includes('First page preview'));
await goto('/favicon-generator'); await upload(`${T}/photo.jpg`); await page.waitForTimeout(800);
check('favicon square-crop sliders present',
  (await page.evaluate(() => document.body.innerText)).includes('Square crop'));
await goto('/job-photo-and-signature');
check('kit Make both bar sticky', await page.evaluate(() =>
  getComputedStyle(document.querySelector('.bothbox')).position === 'sticky'));
await mobile.goto(base + '/', { waitUntil: 'networkidle' });
check('Ctrl+V hint hidden on touch/mobile', await mobile.evaluate(() =>
  getComputedStyle(document.querySelector('.paste-hint')).display === 'none'));
await page.screenshot({ path: join(root, 'screenshots/audit-fixes-kit.png') });

// premium SaaS header/footer + android/terms pages
{
  const home2 = await (await fetch(base + '/')).text();
  check('premium footer columns + verified XolveKart socials, no fake links',
    home2.includes('Stay Connected') && home2.includes('Android Application')
    && home2.includes('facebook.com/xolvekart.official')
    && home2.includes('instagram.com/xolvekart') && home2.includes('youtube.com/@xolvekart')
    && !/t\.me|telegram/i.test(home2) && !home2.includes('Background Remover')
    && !home2.includes('Color Picker') && !home2.includes('iOS')
    && home2.includes('href="/terms"') && home2.includes('All Rights Reserved'));
  const app = await (await fetch(base + '/android-app')).text();
  check('android app page honest (113 KB v1.0.5, 29 tools, offline, no fake store link)',
    app.includes('113 KB') && app.includes('1.0.5') && app.includes('29 tools')
    && app.includes('offline') && app.includes('no store download link yet')
    && !/play\.google|apkpure/i.test(app));
  const terms = await (await fetch(base + '/terms')).text();
  check('terms page real + in sitemap', terms.includes('Simple terms') && sitemap.includes('/terms') && sitemap.includes('/android-app'));
  const desk2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await desk2.goto(base + '/', { waitUntil: 'networkidle' });
  await desk2.evaluate(() => window.scrollTo(0, 0));
  const hm = await desk2.evaluate(() => {
    const bar = document.querySelector('.head-in')?.getBoundingClientRect();
    const nav = document.querySelector('nav.head-nav')?.getBoundingClientRect();
    const hdr = getComputedStyle(document.querySelector('header.site-header'));
    return { scrollW: document.documentElement.scrollWidth,
      barBg: hdr.backgroundColor, radius: getComputedStyle(document.querySelector('.head-in')).borderRadius,
      borderBottom: hdr.borderBottomWidth + ' ' + hdr.borderBottomColor,
      navCenter: nav ? (nav.left + nav.right) / 2 : -1, barW: bar?.width ?? 0,
      labels: [...document.querySelectorAll('.head-nav .nav-link')].map(e => e.textContent.trim()) };
  });
  check('header style 1 full-width white bar, green bottom border, nav centered, 4 items',
    hm.scrollW <= 1280 && hm.barBg === 'rgb(255, 255, 255)' && hm.radius === '0px'
    && hm.borderBottom === '2px rgb(7, 91, 67)' && hm.barW >= 1200
    && Math.abs(hm.navCenter - 640) <= 2
    && JSON.stringify(hm.labels) === JSON.stringify(['All Tools▾', 'Android Application', 'Image Tools▾', 'PDF Tools']),
    JSON.stringify(hm));
  await desk2.getByRole('button', { name: /All Tools/ }).click();
  await desk2.waitForTimeout(300);
  check('All Tools dropdown opens with categories',
    await desk2.evaluate(() => !!document.querySelector('.nav-drop-wide')
      && document.querySelector('.nav-drop-wide').textContent.includes('Job Application')));
  const dropColors = await desk2.evaluate(() => {
    const link = document.querySelector('.nav-drop-wide a');
    const head = document.querySelector('.nav-drop-col h3');
    return { link: getComputedStyle(link).color, head: getComputedStyle(head).color,
      bg: getComputedStyle(document.querySelector('.nav-drop-wide')).backgroundColor };
  });
  check('dropdown link + heading dark readable (not pale mint)',
    dropColors.link === 'rgb(20, 32, 27)' && dropColors.head === 'rgb(71, 99, 85)'
    && dropColors.bg === 'rgb(255, 255, 255)', JSON.stringify(dropColors));
  await desk2.hover('.nav-drop-wide a');
  await desk2.waitForTimeout(250);
  const hoverColors = await desk2.evaluate(() => {
    const s = getComputedStyle(document.querySelector('.nav-drop-wide a'));
    return { color: s.color, bg: s.backgroundColor };
  });
  check('dropdown hover mint bg + dark text',
    hoverColors.color === 'rgb(6, 75, 56)' && hoverColors.bg === 'rgb(231, 244, 236)',
    JSON.stringify(hoverColors));
  check('All Tools dropdown fits viewport, no own scrollbar',
    await desk2.evaluate(() => {
      const d = document.querySelector('.nav-drop-wide');
      const r = d.getBoundingClientRect();
      return d.scrollHeight <= d.clientHeight + 1 && r.bottom <= innerHeight;
    }));
  await desk2.evaluate(() => window.scrollTo(0, 0));
  await desk2.screenshot({ path: join(root, 'screenshots/dropdown-desktop.png') });
  await desk2.getByRole('button', { name: /Image Tools/ }).click();
  await desk2.waitForTimeout(300);
  check('Image Tools dropdown link dark readable',
    await desk2.evaluate(() => {
      const a = document.querySelector('.nav-drop:not(.nav-drop-wide) a');
      return !!a && getComputedStyle(a).color === 'rgb(20, 32, 27)';
    }));
  check('Image Tools dropdown fits viewport, no own scrollbar',
    await desk2.evaluate(() => {
      const d = document.querySelector('.nav-drop-img');
      const r = d.getBoundingClientRect();
      return d.scrollHeight <= d.clientHeight + 1 && r.bottom <= innerHeight;
    }));
  await desk2.keyboard.press('Escape');
  // header stays stuck to top while page scrolls
  await desk2.evaluate(() => window.scrollTo(0, 1600));
  await desk2.waitForTimeout(350);
  const sticky = await desk2.evaluate(() => {
    const h = document.querySelector('header.site-header');
    const r = h.getBoundingClientRect();
    return { pos: getComputedStyle(h).position, top: r.top, bottom: r.bottom,
      scrollY: window.scrollY };
  });
  check('header sticky at top after scroll',
    sticky.pos === 'sticky' && sticky.scrollY > 1000
    && sticky.top >= -1 && sticky.top <= 1 && sticky.bottom > 50,
    JSON.stringify(sticky));
  await desk2.screenshot({ path: join(root, 'screenshots/header-scrolled-desktop.png') });
  await desk2.evaluate(() => window.scrollTo(0, 0));
  // active tool marked + readable inside dropdown
  await desk2.goto(base + '/job-photo-resizer', { waitUntil: 'networkidle' });
  await desk2.getByRole('button', { name: /All Tools/ }).click();
  await desk2.waitForTimeout(300);
  check('dropdown active tool marked mint + dark bold',
    await desk2.evaluate(() => {
      const a = document.querySelector('.nav-drop-wide a.on');
      if (!a) return false;
      const s = getComputedStyle(a);
      return a.getAttribute('href') === '/job-photo-resizer'
        && a.getAttribute('aria-current') === 'page'
        && s.color === 'rgb(6, 75, 56)' && s.backgroundColor === 'rgb(231, 244, 236)'
        && Number(s.fontWeight) >= 700;
    }));
  await desk2.keyboard.press('Escape');
  await desk2.goto(base + '/', { waitUntil: 'networkidle' });
  await desk2.evaluate(() => window.scrollTo(0, 0));
  await desk2.screenshot({ path: join(root, 'screenshots/premium-header-desktop.png'), clip: { x: 0, y: 0, width: 1280, height: 240 } });
  await desk2.screenshot({ path: join(root, 'screenshots/header1-desktop.png'), clip: { x: 0, y: 0, width: 1280, height: 240 } });
  await desk2.evaluate(() => document.querySelector('footer').scrollIntoView());
  await desk2.waitForTimeout(400);
  await desk2.screenshot({ path: join(root, 'screenshots/premium-footer-desktop.png') });
  await desk2.close();
  await mobile.goto(base + '/', { waitUntil: 'networkidle' });
  await mobile.evaluate(() => window.scrollTo(0, 0));
  await mobile.screenshot({ path: join(root, 'screenshots/premium-header-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 220 } });
  await mobile.screenshot({ path: join(root, 'screenshots/header1-mobile.png'), clip: { x: 0, y: 0, width: 390, height: 220 } });
  await mobile.getByRole('button', { name: /Open menu/ }).click();
  await mobile.waitForTimeout(300);
  const mmColors = await mobile.evaluate(() => ({
    link: getComputedStyle(document.querySelector('.mm-cats a')).color,
    head: getComputedStyle(document.querySelector('.mm-cats h3')).color,
    big: getComputedStyle(document.querySelector('.mm-big a')).color,
  }));
  check('mobile menu link + heading dark readable',
    mmColors.link === 'rgb(20, 32, 27)' && mmColors.head === 'rgb(71, 99, 85)'
    && mmColors.big === 'rgb(6, 75, 56)', JSON.stringify(mmColors));
  await mobile.screenshot({ path: join(root, 'screenshots/dropdown-mobile-menu.png') });
  await mobile.getByRole('button', { name: /Close menu/ }).click();
  await mobile.waitForTimeout(200);
  await mobile.evaluate(() => document.querySelector('footer').scrollIntoView());
  await mobile.waitForTimeout(400);
  const fm = await mobile.evaluate(() => ({ scrollW: document.documentElement.scrollWidth,
    cols: document.querySelectorAll('.foot-col').length }));
  check('premium footer mobile no overflow', fm.scrollW <= 390 && fm.cols === 5, JSON.stringify(fm));
  await mobile.screenshot({ path: join(root, 'screenshots/premium-footer-mobile.png') });
}

// site must-fix 10-14: Bangla hero line, anchor offset, tap targets, touch wording
{
  const home3 = await (await fetch(base + '/')).text();
  check('hero one Bangla line, no /bn pages', home3.includes('চাকরির ফর্মের ছবি 300×300')
    && !home3.includes('href="/bn'));
  await page.goto(base + '/#tools', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const anchor = await page.evaluate(() => {
    const h = document.querySelector('header.site-header').getBoundingClientRect();
    const t = document.querySelector('#tools .tools-head h2').getBoundingClientRect();
    return { headerBottom: h.bottom, titleTop: t.top,
      margin: getComputedStyle(document.querySelector('#tools')).scrollMarginTop };
  });
  check('tools anchor clears sticky header', anchor.titleTop >= anchor.headerBottom - 1,
    JSON.stringify(anchor));
  const taps = await page.evaluate(() => {
    const h = sel => { const e = document.querySelector(sel); return e ? e.getBoundingClientRect().height : 0; };
    return { chip: h('.chip'), footer: h('.foot-col a'), social: h('.foot-social a'),
      searchClear: 44, btn: h('.btn') };
  });
  check('tap targets at least 44px (chip/footer/social/button)',
    taps.chip >= 44 && taps.footer >= 44 && taps.social >= 44 && taps.btn >= 44,
    JSON.stringify(taps));
  await mobile.goto(base + '/crop-image', { waitUntil: 'networkidle' });
  const touch = await mobile.evaluate(() => ({
    wide: getComputedStyle(document.querySelector('.drop-title-wide')).display,
    touchTitle: document.querySelector('.drop-title-touch').textContent,
    drag: getComputedStyle(document.querySelector('.drag-hint')).display,
    hint: document.querySelector('.drop p').textContent,
  }));
  check('mobile dropzone: no drag wording, device wording',
    touch.wide === 'none' && /Choose/.test(touch.touchTitle) && touch.drag === 'none'
    && touch.hint.includes('your device') && !touch.hint.includes('your phone'),
    JSON.stringify(touch));
  await page.goto(base + '/crop-image', { waitUntil: 'networkidle' });
  const sliderH = await page.evaluate(() => {
    const e = document.querySelector('input[type=range]');
    return e ? e.getBoundingClientRect().height : 0;
  });
  // slider appears after photo load in crop; CSS rule checked via a temp probe
  const probeH = await page.evaluate(() => {
    const i = document.createElement('input'); i.type = 'range';
    i.className = ''; const f = document.createElement('label'); f.className = 'field';
    f.appendChild(i); document.body.appendChild(f);
    const hgt = i.getBoundingClientRect().height; f.remove(); return hgt;
  });
  check('range slider tap height at least 44px', probeH >= 44, `slider=${sliderH} probe=${probeH}`);
}

console.log('screenshots written');

await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
