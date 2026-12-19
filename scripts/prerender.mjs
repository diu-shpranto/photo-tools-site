// Prerender every route to static HTML so title/H1/FAQ are in the raw markup,
// plus per-page SEO: canonical, hreflang, Open Graph/Twitter, JSON-LD
// (BreadcrumbList + FAQPage from the page's real FAQ + SoftwareApplication
// on tool pages), sitemap.xml (with hreflang alternates) and robots.txt.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeOgImage } from './make-og-image.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// TODO: replace with the real domain once Pranto buys it (keep in sync with src/config.ts SITE_ORIGIN).
const ORIGIN = 'https://photoresizex.example';
const BRAND = 'PhotoResizeX';
const template = readFileSync(join(root, 'dist/index.html'), 'utf8');
const { render, ROUTES } = await import(join(root, 'dist-ssr/entry-server.js'));

const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const unesc = s => s.replaceAll('&quot;', '"').replaceAll('&#x27;', "'")
  .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const stripTags = s => unesc(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const abs = p => ORIGIN + (p === '/' ? '/' : p);

/** The page's real FAQ, read back from its rendered <details> markup. */
function faqFromHtml(html) {
  const items = [];
  for (const m of html.matchAll(/<details><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)) {
    items.push([stripTags(m[1]), stripTags(m[2])]);
  }
  return items;
}

/**
 * JSON-LD graph for one route. Honest data only: free offer, no ratings,
 * no reviews, no invented prices. FAQ comes from the rendered page itself.
 */
function structuredData(route, appHtml) {
  const url = abs(route.path);
  const graph = [{
    '@type': 'WebSite',
    '@id': `${ORIGIN}/#website`,
    name: BRAND,
    url: `${ORIGIN}/`,
    inLanguage: ['en', 'bn'],
  }];
  if (route.crumbs.length > 1) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: route.crumbs.map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: c.label,
        item: abs(c.href),
      })),
    });
  }
  if (route.isTool) {
    graph.push({
      '@type': 'SoftwareApplication',
      name: `${route.toolName} — ${BRAND}`,
      url,
      description: route.description,
      applicationCategory: 'UtilitiesApplication',
      applicationSubCategory: route.category,
      operatingSystem: 'Any (web browser)',
      browserRequirements: 'Requires JavaScript. Runs entirely in the browser; files are not uploaded.',
      inLanguage: route.lang ?? 'en',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'BDT' },
      publisher: { '@type': 'Organization', name: BRAND, url: `${ORIGIN}/` },
    });
  }
  const faq = faqFromHtml(appHtml);
  if (faq.length) {
    graph.push({
      '@type': 'FAQPage',
      inLanguage: route.lang ?? 'en',
      mainEntity: faq.map(([q, a]) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    });
  }
  // Escape </script> breakouts; JSON string content stays valid.
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })
    .replaceAll('<', '\\u003c');
  return `<script type="application/ld+json">${json}</script>`;
}

function pageHtml(route, appHtml, robots = 'index, follow') {
  const hreflang = (route.alt ?? []).map(([l, href]) =>
    `<link rel="alternate" hreflang="${l}" href="${abs(href)}">`).join('\n');
  return template
    .replaceAll('<!--LANG-->', route.lang ?? 'en')
    .replaceAll('<!--LOCALE-->', route.lang === 'bn' ? 'bn_BD' : 'en_US')
    .replaceAll('<!--ROBOTS-->', robots)
    .replaceAll('<!--HREFLANG-->', hreflang)
    .replaceAll('<!--TITLE-->', esc(route.title))
    .replaceAll('<!--DESCRIPTION-->', esc(route.description))
    .replaceAll('<!--ORIGIN-->', ORIGIN)
    .replaceAll('<!--PATH-->', route.path === '/' ? '/' : route.path)
    .replaceAll('<!--STRUCTURED_DATA-->', structuredData(route, appHtml))
    .replace('<!--APP-->', appHtml);
}

for (const route of ROUTES) {
  const html = pageHtml(route, render(route.path));
  const out = route.path === '/' ? join(root, 'dist/index.html') : join(root, 'dist', route.path, 'index.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log('prerendered', route.path);
}
// Branded 404 (Vercel serves /404.html automatically for static output).
// noindex, and no structured data beyond the site entity.
writeFileSync(join(root, 'dist/404.html'), pageHtml({
  path: '/404',
  title: 'Page not found — photo tools',
  description: 'This page does not exist. Free photo tools: resize to 300×300, compress under 100KB, passport sizes — in your browser, no upload.',
  crumbs: [{ label: 'Home', href: '/' }],
  isTool: false,
}, render('/404'), 'noindex, follow'));
console.log('prerendered /404.html');

// OG image generated at build time (a PNG cannot ride the snapshot push).
writeOgImage(join(root, 'dist/og-image.png'));
console.log('og-image.png written (1200×630)');

const today = new Date().toISOString().slice(0, 10);
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${ROUTES.map(r => {
  const alts = (r.alt ?? []).map(([l, href]) =>
    `\n    <xhtml:link rel="alternate" hreflang="${l}" href="${abs(href)}"/>`).join('');
  return `  <url><loc>${abs(r.path)}</loc><lastmod>${today}</lastmod>${alts}\n  </url>`;
}).join('\n')}\n</urlset>\n`;
writeFileSync(join(root, 'dist/sitemap.xml'), sitemap);
writeFileSync(join(root, 'dist/robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);
console.log('sitemap.xml + robots.txt written');
