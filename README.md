# photolab. (placeholder name — final name TBD by Pranto)

Deterministic photo tools that run entirely in the browser: exact-KB
resize/compress, job photo 300×300, signature 300×80, passport sizes,
format conversion (incl. HEIC), image↔PDF, crop/rotate/watermark/text/
collage/social sizes. No upload, no sign-up, no limit, no AI.

- Brand name = ONE constant: `src/config.ts` (`BRAND`). Rename = one line.
- React + Vite + TypeScript, every route prerendered to static HTML
  (`scripts/prerender.mjs` also writes sitemap.xml + robots.txt).
- `npm run build` — production build. `npm run verify` — headless-Chrome
  functional checks against `dist/`.
- Not deployed yet. Domain, Search Console and Analytics wait for Pranto.
