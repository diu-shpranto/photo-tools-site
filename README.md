# PhotoResizeX

Photo tools that run entirely in the browser: exact-KB resize/compress,
job photo 300×300 + signature 300×80 (together, with form presets),
passport sizes, format conversion (incl. HEIC), image↔PDF,
crop/rotate/watermark/text/collage/social sizes, image-to-text OCR
(English + Bangla, Tesseract.js) and a QR code generator/reader.
No upload, no sign-up, no limit. The OCR engine + language data download
once from a CDN on first use; images themselves never leave the device.

- Live: https://photo-tools-site.vercel.app (domain still to come)
- Brand name = ONE constant: `src/config.ts` (`BRAND`). Rename = one line.
- React + Vite + TypeScript, every route prerendered to static HTML
  (`scripts/prerender.mjs` also writes sitemap.xml + robots.txt).
- `npm run build` — production build. `npm run verify` — headless-Chrome
  functional checks against `dist/` (fixtures: `scripts/make-fixtures.py`).
