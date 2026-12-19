// Prerender every route to static HTML so title/H1/FAQ are in the raw markup.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// TODO: replace with the real domain once Pranto buys it (keep in sync with src/config.ts SITE_ORIGIN).
const ORIGIN = 'https://photoresizex.example';
const template = readFileSync(join(root, 'dist/index.html'), 'utf8');
const { render, ROUTES } = await import(join(root, 'dist-ssr/entry-server.js'));

for (const route of ROUTES) {
  const hreflang = (route.alt ?? []).map(([l, href]) =>
    `<link rel="alternate" hreflang="${l}" href="${ORIGIN}${href}">`).join('\n');
  const html = template
    .replaceAll('<!--LANG-->', route.lang ?? 'en')
    .replaceAll('<!--HREFLANG-->', hreflang)
    .replaceAll('<!--TITLE-->', route.title)
    .replaceAll('<!--DESCRIPTION-->', route.description)
    .replaceAll('<!--ORIGIN-->', ORIGIN)
    .replaceAll('<!--PATH-->', route.path === '/' ? '/' : route.path)
    .replace('<!--APP-->', render(route.path));
  const out = route.path === '/' ? join(root, 'dist/index.html') : join(root, 'dist', route.path, 'index.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log('prerendered', route.path);
}
// Branded 404 (Vercel serves /404.html automatically for static output).
writeFileSync(join(root, 'dist/404.html'), template
  .replaceAll('<!--LANG-->', 'en')
  .replaceAll('<!--HREFLANG-->', '')
  .replaceAll('<!--TITLE-->', 'Page not found — photo tools')
  .replaceAll('<!--DESCRIPTION-->', 'This page does not exist. Free photo tools: resize to 300×300, compress under 100KB, passport sizes — in your browser, no upload.')
  .replaceAll('<!--ORIGIN-->', ORIGIN)
  .replaceAll('<!--PATH-->', '/404')
  .replace('<!--APP-->', render('/404')));
console.log('prerendered /404.html');
const today = new Date().toISOString().slice(0, 10);
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${ROUTES.map(r =>
  `  <url><loc>${ORIGIN}${r.path === '/' ? '/' : r.path}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`;
writeFileSync(join(root, 'dist/sitemap.xml'), sitemap);
writeFileSync(join(root, 'dist/robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);
console.log('sitemap.xml + robots.txt written');
