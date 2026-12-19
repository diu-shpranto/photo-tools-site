import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BRAND } from './config';
import { Layout, ToolPage, Faq, readRecentTools, type RecentTool } from './components';
import { HeroResizer, ExactKb, FixedSpec, Compressor } from './tools/resize';
import { FormatConvert, ImageToPdf, PdfToJpg } from './tools/convert';
import { Passport, Crop, Rotate, TextTool, Collage, SocialSize } from './tools/edit';
import { JobPhotoAndSignature } from './tools/jobform';
import { ImageToText, QrCodeGenerator } from './tools/text';
import { CompressPdf, MergePdf, SplitPdf, RotatePdf } from './tools/pdftools';
import { DpiConverter, ImageMetadata, AddBorder, FaviconGenerator, BlurImage, BrightnessContrast, ImageUpscaler } from './tools/phase3';
import { BatchResizer } from './tools/batch';
import { BnHome } from './tools/bangla';
import { CATEGORIES, ALL_TOOLS, searchTools, breadcrumbFor, toolFor, type ToolEntry, type Crumb } from './tools/catalog';

export interface Route {
  path: string; title: string; description: string; lang?: string; alt?: [string, string][];
  /** Breadcrumb trail (visible UI + JSON-LD share this). */
  crumbs: Crumb[];
  /** True for single-tool pages (SoftwareApplication JSON-LD). */
  isTool: boolean;
  toolName?: string;
  category?: string;
}

const PRIVACY_FAQ: [string, string] = ['Do you take my photo?',
  'No. Your photo stays on your phone. We do not take it. All tools work on your phone.'];
const FREE_FAQ: [string, string] = ['Is it free?',
  'Yes, free. No sign up. No limit. No mark on your photo.'];
const HEIC_FAQ: [string, string] = ['My photo is from an iPhone (HEIC). Will it work?',
  'Yes. We change it to JPG on your phone first. It may take a few seconds.'];

const LEAD_HREFS = new Set(['/job-photo-and-signature']);
/** Quick access = the popular section. These 4 are NOT repeated in the
 *  category tiles below, so every tool appears once on the homepage. */
const QUICK_HREFS = ['/job-photo-resizer', '/signature-resizer', '/compress-image-to-100kb', '/passport-size-photo-maker'];

function ToolTiles({ tools, active, lead = false }: { tools: ToolEntry[]; active?: number; lead?: boolean }) {
  return (
    <div className="tiles">
      {tools.map((t, i) => {
        const isLead = lead && LEAD_HREFS.has(t.href);
        return (
          <a className={'ttile' + (isLead ? ' lead' : '') + (active === i ? ' active' : '')} key={t.href} href={t.href}>
            <span className="ttile-top">
              <span className="name">{t.name}</span>
              {isLead && t.href === '/job-photo-and-signature'
                ? <span className="ttile-most">Most used</span>
                : t.tag && <span className="tag">{t.tag}</span>}
            </span>
            <p>{t.desc}</p>
          </a>
        );
      })}
    </div>
  );
}

function ToolFinder() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<RecentTool[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchTools(query), [query]);
  const searching = query.trim().length > 0;
  const quick = QUICK_HREFS
    .map(href => ALL_TOOLS.find(t => t.href === href))
    .filter((t): t is ToolEntry => !!t);

  useEffect(() => { setRecent(readRecentTools()); }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(results.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && results[active]) { window.location.href = results[active].href; }
    else if (e.key === 'Escape') { setQuery(''); setActive(0); }
  };

  return (
    <section className="tools" id="tools">
      <div className="tools-head">
        <h2>All tools</h2>
        <div className="searchbox">
          <input ref={inputRef} type="search" value={query} aria-label="Search tools"
            placeholder="Search tools — try “signature”"
            onChange={e => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
          {searching && (
            <button className="search-clear" aria-label="Clear search"
              onClick={() => { setQuery(''); setActive(0); inputRef.current?.focus(); }}>✕</button>
          )}
        </div>
      </div>
      {searching ? (
        results.length ? (<>
          <p className="note" role="status">{results.length} {results.length === 1 ? 'tool' : 'tools'} found. Press Enter to open.</p>
          <ToolTiles tools={results} active={active} />
        </>) : (
          <p className="note" role="status">No tool found for “{query}”. Try “photo”, “kb” or “pdf”.</p>
        )
      ) : (<>
        {recent.length > 0 && (
          <div className="recent">
            <span className="recent-label">Recently used</span>
            {recent.map(r => <a key={r.href} className="recent-link" href={r.href}>{r.name}</a>)}
          </div>
        )}
        <div className="catblock quickblock">
          <div className="cat-head"><h3>Quick access · Popular tools</h3></div>
          <ToolTiles tools={quick} />
        </div>
        {CATEGORIES.map(cat => {
          const tools = cat.tools.filter(t => !QUICK_HREFS.includes(t.href));
          if (!tools.length) return null;
          const isJob = cat.id === 'job';
          return (
            <div className={'catblock' + (isJob ? ' jobpanel' : '')} key={cat.id}
              id={isJob ? 'job' : cat.id === 'resize' ? 'categories' : undefined}>
              <div className="cat-head"><h3>{cat.label}</h3></div>
              {isJob && <p className="note job-note">Prepare your photo and signature for
                online job applications. Sizes match Teletalk, BPSC and NTRCA forms.</p>}
              <ToolTiles tools={tools} lead />
            </div>
          );
        })}
      </>)}
    </section>
  );
}

function Home() {
  return (<>
    <h1>Free Online Photo &amp; Image Tools</h1>
    <p className="lede">Resize a photo to the exact size and KB — 300×300 job photo,
      300×80 signature, under 100KB. Free, no sign up, and your photo stays on your phone.</p>
    <HeroResizer />
    <ToolFinder />
    <section className="howprivacy">
      <div>
        <h2>How it works</h2>
        <div className="step"><span className="step-n">01</span>
          <span><b>Choose a tool</b><br />Pick from the list, or search in English or বাংলা.</span></div>
        <div className="step"><span className="step-n">02</span>
          <span><b>Add your photo</b><br />Drop it in, paste it, or pick from your phone.</span></div>
        <div className="step"><span className="step-n">03</span>
          <span><b>Download</b><br />Exact size, exact KB — made in your browser.</span></div>
      </div>
      <div className="privacyband">
        <h2>Your photo stays on your phone</h2>
        <p>Every tool runs inside this browser tab — no upload, no account, no watermark,
          nothing kept when you close it. One exception: the OCR tool downloads its
          reading engine the first time you use it; your image still stays here.
          Details on the <a href="/privacy">privacy page</a>.</p>
      </div>
    </section>
    <Faq items={[
      ['Why does the job form reject my photo?', 'Most Bangladeshi job forms want exactly 300×300 pixels and under 100 KB, in JPG. A normal phone photo is ten times bigger than that. The job photo resizer makes it the right size in one step.'],
      ['Do you take my photo?', PRIVACY_FAQ[1]],
      ['Is it free?', FREE_FAQ[1]],
      ['My photo is from an iPhone (HEIC). Will it work?', HEIC_FAQ[1]],
    ]} />
  </>);
}


function Privacy() {
  return (
    <section className="toolpage">
      <span className="spec-line">Privacy</span>
      <h1>Your photo stays on your phone</h1>
      <div className="howto">
        <p>Every tool on this site runs entirely inside your browser, on your own phone or computer.
          When you pick a photo, it is opened and processed locally — it is <strong>not uploaded to any server</strong>,
          not stored anywhere, and not seen by anyone. Close the tab and the photo is gone from the page.</p>
        <p><strong>No account.</strong> There is no sign-up, no login, and nothing to leak.</p>
        <p><strong>No tracking cookies.</strong> This site currently sets no cookies and runs no analytics.
          If that ever changes, this page will say so plainly before it happens.</p>
        <p><strong>What does load:</strong> the page itself and its fonts from Google Fonts, like most websites.
          Your photos are never part of that traffic. One honest exception: the image-to-text (OCR) tool
          downloads its reading engine and language data from a public CDN the first time you use it
          (cached after that) — your image still never leaves the device.</p>
        <p>Questions or something looks wrong? {BRAND} is by
          {' '}<a href="https://xolvekart.netlify.app" style={{ textDecoration: 'underline' }}>XolveKart</a>
          {' '}— reach us through the XolveKart site.</p>
      </div>
    </section>
  );
}

function About() {
  return (
    <section className="toolpage">
      <span className="spec-line">About</span>
      <h1>Photo tools for job forms</h1>
      <div className="howto">
        <p>{BRAND} is by <a href="https://xolvekart.netlify.app" style={{ textDecoration: 'underline' }}>XolveKart</a>.
          It is a small set of photo tools built for the right sizes forms ask for:
          a 300×300 job photo under 100KB, a 300×80 signature, a passport photo at print size,
          a file squeezed under 20KB for an old portal. Pick the preset, drop the photo, download —
          the result matches the spec every time, because it is plain maths, not AI guessing.</p>
        <p>Everything runs in your browser. Photo stays on your phone, no sign-up, no daily limit, no watermark.
          ছবি আপনার ফোনেই থাকে — কোথাও upload হয় না।</p>
        <p><strong>Contact:</strong> {BRAND} is a XolveKart product. For bugs, wrong sizes,
          or a tool you wish existed, reach us through
          {' '}<a href="https://xolvekart.netlify.app" style={{ textDecoration: 'underline' }}>xolvekart.netlify.app</a>.</p>
        <p>See also our <a href="/privacy" style={{ textDecoration: 'underline' }}>privacy page</a> —
          the short version is that your photos never leave your device.</p>
      </div>
    </section>
  );
}

function NotFound() {
  return (
    <section className="toolpage">
      <span className="spec-line">404</span>
      <h1>This page does not exist</h1>
      <p className="lede">The link may be wrong. Pick a tool here:</p>
      <div className="index" style={{ marginTop: 24 }}>
        {ALL_TOOLS.map(t => (
          <a className="irow" key={t.href} href={t.href}>
            <span className="name">{t.name}</span>
            <span className="desc">{t.desc}</span>
          </a>
        ))}
      </div>
      <p className="note" style={{ marginTop: 18 }}><a href="/" style={{ textDecoration: 'underline' }}>← Back to home</a></p>
    </section>
  );
}

interface PageDef extends Omit<Route, 'crumbs' | 'isTool' | 'toolName' | 'category'> { render: () => React.ReactNode }

const exactKbPage = (kb: number, blurb: string, faqExtra: [string, string][]): PageDef => ({
  path: `/compress-image-to-${kb}kb`,
  // The 100KB page has a Bangla twin — hreflang must be reciprocal.
  ...(kb === 100 ? { alt: [['en', '/compress-image-to-100kb'], ['bn', '/bn/compress-image-to-100kb'], ['x-default', '/compress-image-to-100kb']] as [string, string][] } : {}),
  title: `Compress Image to ${kb}KB Online Free — No Upload | ${BRAND}`,
  description: `Compress any JPG, PNG, WebP or HEIC photo to under ${kb}KB, free and unlimited. Runs in your browser — your photo stays on your phone.`,
  render: () => (
    <ToolPage spec={`Under ${kb}KB · Free`}
      title={<>Compress image to <span className="hl">{kb}KB</span></>}
      lede={blurb}
      faq={[...faqExtra, PRIVACY_FAQ, FREE_FAQ, HEIC_FAQ]}
      related={[['Compress to 100KB', '/compress-image-to-100kb'], ['Compress to 50KB', '/compress-image-to-50kb'],
        ['Compress to 20KB', '/compress-image-to-20kb'], ['Compress to 200KB', '/compress-image-to-200kb'],
        ['Compress to 500KB', '/compress-image-to-500kb'], ['Job photo resizer', '/job-photo-resizer'],
        ['Batch image resizer', '/batch-image-resizer'], ['Image compressor', '/image-compressor']]
        .filter(([, h]) => h !== `/compress-image-to-${kb}kb`) as [string, string][]}>
      <ExactKb targetKB={kb} />
    </ToolPage>
  ),
});

export const PAGES: PageDef[] = [
  {
    path: '/',
    alt: [['en', '/'], ['bn', '/bn'], ['x-default', '/']],
    title: `Photo Resizer & Compressor — Exact KB, Free, No Upload | ${BRAND}`,
    description: 'Resize photos to 300×300, signatures to 300×80, compress under 100KB — free, unlimited, in your browser. Your photo stays on your phone.',
    render: () => <Home />,
  },
  exactKbPage(100,
    'Job forms want less than 100KB. Pick your photo. We make it small. It will still look good.',
    [['Will the quality survive?', 'We search for the highest JPG quality that still fits under 100KB, so you keep as much detail as the limit allows. For a normal phone photo the result still looks clean.'],
     ['My photo is 5MB. Can it really get under 100KB?', 'Yes. Quality comes down first; if that is not enough, the dimensions shrink a little too. You always get a file under the limit.']]),
  exactKbPage(50,
    'A tighter limit for stricter portals. Fifty kilobytes is small, but with smart quality search your photo stays readable and recognisable.',
    [['Where is 50KB asked for?', 'Some exam and admission portals, older government forms, and email systems with small attachment limits. If your form says 50KB, this page is built for it.'],
     ['Will faces still be clear?', 'At 50KB a portrait stays recognisable, though fine detail softens. Cropping tighter around the face before compressing helps a lot.']]),
  exactKbPage(20,
    'The extreme limit — tiny files for the oldest portals. Twenty kilobytes means real squeezing, and this tool does it as gently as the maths allows.',
    [['Who still asks for 20KB?', 'A few legacy admission and job portals, mostly for signatures and small ID photos. If the form insists, this is the page.'],
     ['How bad will it look?', 'Honestly: soft. 20KB is very little room. A tight crop and a plain background give the best result — busy backgrounds waste the budget.']]),
  exactKbPage(200,
    'Room to breathe. Two hundred kilobytes keeps a photo looking genuinely good — the limit email attachments, university portals and document uploads tend to set when they are being reasonable.',
    [['Where is 200KB asked for?', 'University admission and scholarship portals, some job circulars for scanned documents, and email systems that cap attachments. It is the “good quality, still polite” size.'],
     ['How good will it look?', 'Very good. At 200KB a normal portrait keeps clean edges and natural skin tones; most people cannot tell it from the original on a phone screen.']]),
  exactKbPage(500,
    'Near-original quality, half a megabyte. For portals that allow it, 500KB is where a photo stops looking compressed at all — good for certificates, detailed scans and portfolio pieces.',
    [['When should I choose 500KB over 100KB?', 'When the form allows it and detail matters: scanned certificates with small text, artwork, product photos. If the limit is 100KB, use the 100KB page instead — oversized uploads get rejected, not resized for you.'],
     ['Will dimensions change?', 'Only if quality alone cannot get under 500KB, which is rare. A typical phone photo fits at full dimensions with high quality to spare.']]),
  {
    path: '/compress-image-to-custom-kb',
    title: `Compress Image to Any KB — Custom KB Compressor Free | ${BRAND}`,
    description: 'Compress a photo to any KB you need — 75KB, 150KB, 300KB or your own number. Free, unlimited, in your browser. Your photo stays on your phone.',
    render: () => (
      <ToolPage spec="Custom KB · Flexible size · Free"
        title={<>Compress image to <span className="hl">any KB</span></>}
        lede="Your form asks 75KB, 150KB or 300KB — a number no preset page has? Type your target, pick the photo, and download it under that size."
        faq={[['What KB can I choose?', 'Any target from 5KB to 10240KB. Common asks are 75KB, 80KB, 150KB and 300KB. We search for the highest JPG quality that fits under your number.'],
          ['What if my target is too small?', 'Quality comes down first, then dimensions shrink a little. If the target still cannot be reached with acceptable quality, the tool says so plainly and shows the smallest size it could make — try a bigger KB target then.'],
          PRIVACY_FAQ, FREE_FAQ, HEIC_FAQ]}
        related={[['Compress to 100KB', '/compress-image-to-100kb'], ['Compress to 50KB', '/compress-image-to-50kb'],
          ['Compress to 200KB', '/compress-image-to-200kb'], ['Compress to 500KB', '/compress-image-to-500kb'],
          ['Job photo resizer', '/job-photo-resizer'], ['Batch image resizer', '/batch-image-resizer'],
          ['Image compressor', '/image-compressor']]}>
        <ExactKb targetKB={100} customFirst />
      </ToolPage>
    ),
  },
  {
    path: '/batch-image-resizer',
    title: `Batch Image Resizer — Resize, Compress & Convert Many Photos | ${BRAND}`,
    description: 'Batch resize many photos to right size, compress each under an right KB limit, or convert JPG/PNG/WebP — then download one ZIP. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="Batch · Exact px / KB · ZIP download"
        title={<>Batch image <span className="hl">resizer</span></>}
        lede="Thirty student photos for the school portal, a folder of product shots for the shop — one target for all of them, right size or right KB, downloaded as a single ZIP. অনেক ছবি একসাথে।"
        faq={[['How many photos can I process at once?', 'As many as your device can hold in memory — dozens of phone photos is fine. Everything runs locally, so there is no queue and no per-file limit from us.'],
          ['Fill, fit or stretch — which framing?', 'Fill crops each photo to the frame (best for uniform job or product photos). Fit keeps the whole photo with white bars. Stretch forces right size and may distort shapes — use it only when a form demands exact dimensions and cropping is not allowed.'],
          ['Can every file land under a KB limit too?', 'Yes. In resize mode, tick the KB ceiling and each result is JPG under that limit; in exact-KB mode the whole batch is squeezed under 20–500KB, or your own number.'],
          PRIVACY_FAQ, FREE_FAQ, HEIC_FAQ]}
        related={[['Job photo + signature', '/job-photo-and-signature'], ['Compress to 100KB', '/compress-image-to-100kb'],
          ['Image compressor', '/image-compressor'], ['JPG to PNG', '/jpg-to-png'], ['Photo resizer', '/']]}>
        <BatchResizer />
      </ToolPage>
    ),
  },
  {
    path: '/job-photo-resizer',
    alt: [['en', '/job-photo-resizer'], ['bn', '/bn/job-photo-resizer'], ['x-default', '/job-photo-resizer']],
    title: `Job Photo Resizer — 300×300 px Under 100KB | ${BRAND}`,
    description: 'Make a 300×300 px JPG under 100KB for Teletalk, BPSC, NTRCA and other job applications. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="300×300 · Under 100KB · JPG"
        title={<>Job photo <span className="hl">resizer</span></>}
        lede="Teletalk, BPSC, NTRCA — the form wants 300×300 pixels, JPG, under 100KB. Drop your photo, download the right size, done. চাকরির আবেদনের ছবি এক ক্লিকে।"
        faq={[['What right size do BD job forms want?', 'Most ask for a colour photo 300×300 px, JPG format, file size under 100KB. That is exactly what this tool produces.'],
          ['My photo is a selfie with stuff behind me. OK?', 'The tool crops to a square around the centre. A plain background and your face filling most of the frame gives the safest result for any form.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Job photo + signature', '/job-photo-and-signature'], ['Signature resizer', '/signature-resizer'], ['Compress to 100KB', '/compress-image-to-100kb'],
          ['Passport size photo', '/passport-size-photo-maker'], ['Photo resizer', '/']]}>
        <FixedSpec w={300} h={300} kb={100} noun="job photo" />
      </ToolPage>
    ),
  },
  {
    path: '/signature-resizer',
    alt: [['en', '/signature-resizer'], ['bn', '/bn/signature-resizer'], ['x-default', '/signature-resizer']],
    title: `Signature Resizer — 300×80 px Under 60KB, White Background | ${BRAND}`,
    description: 'Resize your signature to 300×80 px JPG under 60KB with the paper back made white. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="300×80 · Under 60KB · White bg"
        title={<>Signature <span className="hl">resizer</span></>}
        lede="Sign on white paper, take a photo, drop it here. You get 300×80 pixels, under 60KB, with the grey paper cleaned to pure white and the ink kept dark."
        faq={[['How do I photograph my signature?', 'Sign with a black or blue pen on plain white paper, in good light, and fill the frame. The cleaner the photo, the cleaner the result.'],
          ['How does the white cleanup work?', 'Plain maths: bright pixels become pure white, dark ink stays dark. No AI, so your signature shape is never redrawn or changed.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Job photo + signature', '/job-photo-and-signature'], ['Job photo resizer', '/job-photo-resizer'], ['Compress to 20KB', '/compress-image-to-20kb'],
          ['Crop image', '/crop-image'], ['Photo resizer', '/']]}>
        <FixedSpec w={300} h={80} kb={60} cleanWhite noun="signature" />
      </ToolPage>
    ),
  },
  {
    path: '/job-photo-and-signature',
    title: `Job Photo and Signature Resizer — 300×300 + 300×80 Together | ${BRAND}`,
    description: 'Make your job application photo (300×300 px under 100KB) and signature (300×80 px under 60KB) together for Teletalk, BPSC, NTRCA and admission forms. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="Photo + signature · One ZIP · Photo stays on your phone"
        title={<>Job photo and <span className="hl">signature</span></>}
        lede="Every form asks for both: a 300×300 photo under 100KB and a 300×80 signature under 60KB. Make both here, download them together as one ZIP. ছবি আর স্বাক্ষর একসাথে।"
        faq={[['Which forms use this size?', 'Teletalk job circulars, BPSC/BCS and NTRCA all ask the same standard spec — photo 300×300 px JPG under 100KB, signature 300×80 px JPG under 60KB. Many university admission forms use it too, but universities vary, so always check your own circular.'],
          ['How do I photograph my signature?', 'Sign with a black or blue pen on plain white paper, in good light, filling the frame. The grey paper is cleaned to pure white here; your ink shape is never redrawn.'],
          ['Can I download them separately?', 'Yes — each result has its own download button, and Download both (ZIP) bundles the two JPGs into one file.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Job photo resizer', '/job-photo-resizer'], ['Signature resizer', '/signature-resizer'],
          ['Compress to 100KB', '/compress-image-to-100kb'], ['Passport size photo', '/passport-size-photo-maker']]}>
        <JobPhotoAndSignature />
      </ToolPage>
    ),
  },
  {
    path: '/image-compressor',
    title: `Image Compressor — Batch Compress Photos Free | ${BRAND}`,
    description: 'Batch compress JPG, PNG, WebP and HEIC photos with a quality slider. Free, unlimited, in your browser — photo stays on your phone.',
    render: () => (
      <ToolPage spec="Batch · Quality slider · No limit"
        title={<>Image <span className="hl">compressor</span></>}
        lede="A whole folder of heavy photos? Add them all, pick a quality, and download lighter JPGs. Seventy-five is the sweet spot for most photos."
        faq={[['What quality should I pick?', 'Around 75 keeps photos looking clean at a fraction of the size. For web thumbnails 60 is fine; for print, stay at 90 or above.'],
          ['Does compression change the dimensions?', 'No — pixels stay the same, only the file weight drops. If you also need smaller dimensions, use the photo resizer.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Batch image resizer', '/batch-image-resizer'], ['Compress to 100KB', '/compress-image-to-100kb'],
          ['Photo resizer', '/'], ['WebP converter', '/webp-converter'], ['HEIC to JPG', '/heic-to-jpg']]}>
        <Compressor />
      </ToolPage>
    ),
  },
  {
    path: '/passport-size-photo-maker',
    title: `Passport Size Photo Maker — 45×55mm + Print Sheet | ${BRAND}`,
    description: 'Make 45×55mm, 35×45mm or 2×2 inch passport photos at 300 DPI with a 4×6 print sheet. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="45×55mm · 300 DPI · Print sheet"
        title={<>Passport size <span className="hl">photo maker</span></>}
        lede="Exact passport and visa sizes at print resolution, plus a 4×6 sheet you can take to any studio. Shoot against a plain wall — this tool sizes and crops, it does not fake a background."
        faq={[['Which size do I need?', 'Bangladesh and most EU passports use 45×55mm. UK and Schengen visas use 35×45mm. US passport and visa photos are 2×2 inch. Always check your form — requirements change.'],
          ['Can you make my background white?', 'No, and we will not pretend otherwise. Background replacement needs AI and often looks wrong around hair. A plain light wall behind you beats any fake.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Job photo resizer', '/job-photo-resizer'], ['Crop image', '/crop-image'],
          ['Compress to 100KB', '/compress-image-to-100kb'], ['Photo resizer', '/']]}>
        <Passport />
      </ToolPage>
    ),
  },
  {
    path: '/jpg-to-png',
    title: `JPG to PNG Converter — Batch, Free, No Upload | ${BRAND}`,
    description: 'Convert JPG photos to PNG in batch, free and unlimited. Runs in your browser — your photos never upload.',
    render: () => (
      <ToolPage spec="Batch · Lossless PNG out"
        title={<>JPG to <span className="hl">PNG</span></>}
        lede="Need PNG for a form, a design tool or a transparent-ready workflow? Convert a whole batch at once, right on your phone."
        faq={[['Will PNG make my photo sharper?', 'No. PNG is lossless from here on, but it cannot invent detail the JPG already threw away. The file will usually get bigger, not better.'],
          ['Does the PNG get a transparent background?', 'No — conversion keeps the photo exactly as it is, background included.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['PNG to JPG', '/png-to-jpg'], ['WebP converter', '/webp-converter'],
          ['Image compressor', '/image-compressor'], ['HEIC to JPG', '/heic-to-jpg']]}>
        <FormatConvert fixed="image/png" title="Convert JPG to PNG" hint="Output is lossless PNG at the same dimensions." />
      </ToolPage>
    ),
  },
  {
    path: '/png-to-jpg',
    title: `PNG to JPG Converter — Batch, Free, No Upload | ${BRAND}`,
    description: 'Convert PNG images to JPG in batch to shrink file size. Free, unlimited, in your browser — photo stays on your phone.',
    render: () => (
      <ToolPage spec="Batch · Much smaller files"
        title={<>PNG to <span className="hl">JPG</span></>}
        lede="PNG photos are heavy. Turn them into JPG and watch the megabytes fall off — handy for forms that only accept JPG."
        faq={[['What happens to transparency?', 'JPG has no transparency, so clear areas become white. For logos on white that is usually exactly what you want.'],
          ['How much smaller will it get?', 'For photos, often five to ten times smaller. For flat graphics with text, JPG can look fuzzy — keep those as PNG.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['JPG to PNG', '/jpg-to-png'], ['Compress to 100KB', '/compress-image-to-100kb'],
          ['WebP converter', '/webp-converter'], ['Image compressor', '/image-compressor']]}>
        <FormatConvert fixed="image/jpeg" title="Convert PNG to JPG" hint="Transparent areas become white. Output is high-quality JPG." />
      </ToolPage>
    ),
  },
  {
    path: '/webp-converter',
    title: `WebP Converter — To & From WebP, Free | ${BRAND}`,
    description: 'Convert JPG and PNG to WebP for lighter web pages, or WebP back to JPG/PNG. Batch, free, in your browser.',
    render: () => (
      <ToolPage spec="Batch · Lighter web images"
        title={<>WebP <span className="hl">converter</span></>}
        lede="WebP files are roughly a third lighter than JPG at the same quality — great for websites. Or convert a downloaded WebP back to JPG when a form refuses it."
        faq={[['Why convert to WebP?', 'Smaller pages load faster and rank better. Most modern browsers display WebP without trouble.'],
          ['Why convert WebP back to JPG?', 'Some forms, printers and older apps still reject WebP. JPG works everywhere.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['JPG to PNG', '/jpg-to-png'], ['PNG to JPG', '/png-to-jpg'],
          ['Image compressor', '/image-compressor'], ['HEIC to JPG', '/heic-to-jpg']]}>
        <FormatConvert title="Convert to or from WebP" hint="Pick the output format, add photos, convert the batch." />
      </ToolPage>
    ),
  },
  {
    path: '/heic-to-jpg',
    title: `HEIC to JPG Converter — iPhone Photos, No Upload | ${BRAND}`,
    description: 'Convert iPhone HEIC photos to JPG in batch, on your phone. Free, unlimited, photo stays on your phone.',
    render: () => (
      <ToolPage spec="Batch · On-device conversion"
        title={<>HEIC to <span className="hl">JPG</span></>}
        lede="iPhone photos that Windows and job forms refuse to open? Convert HEIC to JPG right here — the conversion happens on your phone, not on some stranger's server."
        faq={[['What is HEIC?', 'Apple\'s photo format since iOS 11. Great compression, poor compatibility — many forms and older apps cannot open it. JPG fixes that.'],
          ['Is quality lost?', 'A little, as with any JPG save, but at high quality the difference is invisible for normal use.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Compress to 100KB', '/compress-image-to-100kb'], ['Job photo resizer', '/job-photo-resizer'],
          ['PNG to JPG', '/png-to-jpg'], ['Image to PDF', '/image-to-pdf']]}>
        <FormatConvert fixed="image/jpeg" title="Convert HEIC to JPG" hint="Add HEIC photos — each is decoded on your phone and saved as JPG." />
      </ToolPage>
    ),
  },
  {
    path: '/image-to-pdf',
    title: `Image to PDF Converter — Photos to One PDF, Free | ${BRAND}`,
    description: 'Turn JPG, PNG, WebP or HEIC photos into one tidy PDF, in the order you choose. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="Reorder pages · A4 PDF"
        title={<>Image to <span className="hl">PDF</span></>}
        lede="Certificates, documents, homework pages — arrange your photos in order and download one clean PDF, built on your phone."
        faq={[['How many photos can I add?', 'As many as your device can hold in memory. Each photo becomes one A4 page, centred and fitted.'],
          ['Can I reorder pages?', 'Yes — use the up and down arrows before making the PDF.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['PDF to JPG', '/pdf-to-jpg'], ['Compress PDF', '/compress-pdf'], ['Merge PDF', '/merge-pdf'],
          ['HEIC to JPG', '/heic-to-jpg'], ['Image compressor', '/image-compressor']]}>
        <ImageToPdf />
      </ToolPage>
    ),
  },
  {
    path: '/pdf-to-jpg',
    title: `PDF to JPG Converter — Every Page as an Image | ${BRAND}`,
    description: 'Convert PDF pages to sharp JPG or PNG images, free and unlimited. Rendered in your browser — the PDF stays on your phone.',
    render: () => (
      <ToolPage spec="2× sharp rendering · JPG or PNG"
        title={<>PDF to <span className="hl">JPG</span></>}
        lede="Need a page as a picture for a form or a chat? Every page comes out as a clean, sharp image — rendered on your phone."
        faq={[['How sharp are the images?', 'Pages render at twice the PDF\'s nominal size, so text stays crisp when zoomed or printed small.'],
          ['Password-protected PDFs?', 'Those cannot be opened here — remove the password first with the app that created it.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Image to PDF', '/image-to-pdf'], ['Compress PDF', '/compress-pdf'], ['Merge PDF', '/merge-pdf'],
          ['Image to text (OCR)', '/image-to-text'], ['Compress to 100KB', '/compress-image-to-100kb']]}>
        <PdfToJpg />
      </ToolPage>
    ),
  },
  {
    path: '/crop-image',
    title: `Crop Image Online — Square, Circle & Ratio Crops | ${BRAND}`,
    description: 'Crop photos square, circle, 4:3, 16:9, 9:16 and more, with zoom and positioning. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="Square · Circle · Ratios"
        title={<>Crop <span className="hl">image</span></>}
        lede="Profile-pic square, transparent-corner circle, story-tall 9:16 — pick the shape, slide the framing, download."
        faq={[['Does a circle crop keep transparency?', 'Yes — circle crops download as PNG with transparent corners, ready for profile pictures and logos.'],
          ['Is resolution kept?', 'The crop uses your photo\'s real pixels, up to 1600px on the long side, so it stays sharp.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Social media sizes', '/social-media-image-size'], ['Passport size photo', '/passport-size-photo-maker'],
          ['Rotate image', '/rotate-image'], ['Photo resizer', '/']]}>
        <Crop />
      </ToolPage>
    ),
  },
  {
    path: '/rotate-image',
    title: `Rotate Image Online — Turn & Flip Photos Free | ${BRAND}`,
    description: 'Rotate photos 90 degrees or flip them horizontally and vertically, at full resolution. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="90° turns · Mirror flip"
        title={<>Rotate <span className="hl">image</span></>}
        lede="Phone held sideways, document scanned upside down, selfie mirrored the wrong way — fix the orientation in two taps."
        faq={[['Will quality drop?', 'The photo is re-saved as high-quality JPG. Rotating by exact 90-degree steps loses nothing visible.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Crop image', '/crop-image'], ['Photo resizer', '/'],
          ['Image to PDF', '/image-to-pdf'], ['Collage maker', '/collage-maker']]}>
        <Rotate />
      </ToolPage>
    ),
  },
  {
    path: '/add-watermark',
    title: `Add Watermark to Photo — Free, No Upload | ${BRAND}`,
    description: 'Stamp your name or logo text on photos, corner or tiled diagonally. Free, unlimited, in your browser.',
    render: () => (
      <ToolPage spec="Corner or tiled · Your text"
        title={<>Add <span className="hl">watermark</span></>}
        lede="Selling through Facebook or posting your work? Put your name on the photo so reposts still point back to you."
        faq={[['Corner or tiled — which is safer?', 'A corner mark is polite but easy to crop out. A faint diagonal tile across the whole photo is much harder to remove.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Add text to photo', '/add-text-to-photo'], ['QR code generator', '/qr-code-generator'],
          ['Social media sizes', '/social-media-image-size'], ['Image compressor', '/image-compressor']]}>
        <TextTool mode="watermark" />
      </ToolPage>
    ),
  },
  {
    path: '/add-text-to-photo',
    title: `Add Text to Photo Online — Name, Date, Caption | ${BRAND}`,
    description: 'Write a name, date or caption on your photo with a clean label. Free, full resolution, in your browser.',
    render: () => (
      <ToolPage spec="Name · Date · Caption"
        title={<>Add text to <span className="hl">photo</span></>}
        lede="A name and date for a form photo, a caption for a listing, a label for a screenshot — typed once, placed exactly."
        faq={[['Can I write in Bangla?', 'Yes — type or paste Bangla text and it renders with the site\'s Bangla font.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Add watermark', '/add-watermark'], ['Image to text (OCR)', '/image-to-text'],
          ['Collage maker', '/collage-maker'], ['Crop image', '/crop-image']]}>
        <TextTool mode="text" />
      </ToolPage>
    ),
  },
  {
    path: '/collage-maker',
    title: `Collage Maker — Side-by-Side & Grid Photo Collages | ${BRAND}`,
    description: 'Join 2–6 photos side by side or in a grid with your gap and background colour. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="2–6 photos · Grid or row"
        title={<>Collage <span className="hl">maker</span></>}
        lede="Before and after, product angles, a family grid for the timeline — joined into one frame in seconds."
        faq={[['Are photos cropped?', 'Each photo fills its square cell, centre-cropped. For before/after shots taken from the same angle this lines up nicely.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Add text to photo', '/add-text-to-photo'], ['Social media sizes', '/social-media-image-size'],
          ['Image to PDF', '/image-to-pdf'], ['Crop image', '/crop-image']]}>
        <Collage />
      </ToolPage>
    ),
  },
  {
    path: '/social-media-image-size',
    title: `Social Media Image Sizes — FB Cover, YT Thumbnail, IG Post | ${BRAND}`,
    description: 'Resize photos to exact Facebook, YouTube and Instagram dimensions with smart cropping. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="FB · YouTube · Instagram exact px"
        title={<>Social media <span className="hl">image sizes</span></>}
        lede="Facebook cover 820×312, YouTube thumbnail 1280×720, Instagram post 1080×1080 — exact platform pixels, cropped to fill, never stretched."
        faq={[['Why right size matter?', 'Upload the wrong size and the platform crops or stretches for you, usually through someone\'s face. Right size means you choose the framing.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Crop image', '/crop-image'], ['Add watermark', '/add-watermark'],
          ['Collage maker', '/collage-maker'], ['Image compressor', '/image-compressor']]}>
        <SocialSize />
      </ToolPage>
    ),
  },
  {
    path: '/image-to-text',
    title: `Image to Text Converter (OCR) — English & Bangla, No Upload | ${BRAND}`,
    description: 'Extract text from a screenshot or photo with OCR, in English or Bangla (বাংলা). Runs in your browser on your phone — the image stays on your phone. Free, no sign-up.',
    render: () => (
      <ToolPage spec="OCR · English + বাংলা · Photo stays on your phone"
        title={<>Image to <span className="hl">text</span></>}
        lede="A notice photographed, a screenshot you cannot copy from, a page you need typed — drop the image and get the words out, in English or Bangla. ছবি থেকে লেখা বের করুন।"
        faq={[['How accurate is it?', 'Honestly: it depends on the image. Clear, straight, high-contrast printed text reads very well. Blurry, tilted, low-light photos and handwriting read badly or not at all. Always check the result — the confidence score is shown so you know how much to trust it.'],
          ['Does my image upload to a server?', 'No. The OCR engine (Tesseract) runs inside your browser. First use downloads the engine and language data — a few MB — from a public CDN, and your browser caches it after that. Your image itself is never sent anywhere.'],
          ['Why is the first read slow?', 'That first download, plus the engine starting up. Later reads on the same device are much faster. Bangla and English+Bangla download extra language data the first time you pick them.'],
          ['English or Bangla — which do I pick?', 'Whichever language is in the image. Mixed notices read best with English + বাংলা. Picking the wrong language gives garbage, however clear the image.'],
          FREE_FAQ]}
        related={[['QR code generator', '/qr-code-generator'], ['Add text to photo', '/add-text-to-photo'],
          ['PDF to JPG', '/pdf-to-jpg'], ['Crop image', '/crop-image']]}>
        <ImageToText />
      </ToolPage>
    ),
  },
  {
    path: '/qr-code-generator',
    title: `QR Code Generator — Free PNG, No Expiry, No Upload | ${BRAND}`,
    description: 'Make a QR code for a link, phone number or any text and download a print-ready PNG up to 1024×1024. No sign-up, no expiry, no tracking — made in your browser.',
    render: () => (
      <ToolPage spec="PNG up to 1024px · No expiry"
        title={<>QR code <span className="hl">generator</span></>}
        lede="Shop page, menu, Wi-Fi, payment number — type it, download the QR, print it. The code holds exactly your text: no redirect, no expiry date, nobody counting your scans."
        faq={[['Does the QR code expire?', 'No. It is a static code — your text is printed into the pattern itself, not stored on a server that can switch it off. It works as long as the link or number inside it works.'],
          ['What size and error correction for print?', '512px is plenty for a shop counter card; 1024px for a poster. Error correction Q or H survives scratches and a logo placed in the middle. Always test with your own phone camera before printing a batch.'],
          ['Can I read a QR code here too?', 'Yes, if your browser supports it — drop a QR screenshot or photo in the reader section and it shows what is inside, on your phone. Some browsers cannot, and the page will say so plainly.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Image to text (OCR)', '/image-to-text'], ['Add watermark', '/add-watermark'],
          ['Social media sizes', '/social-media-image-size'], ['Collage maker', '/collage-maker']]}>
        <QrCodeGenerator />
      </ToolPage>
    ),
  },

  {
    path: '/compress-pdf',
    title: `Compress PDF Online Free — Shrink PDF Size, No Upload | ${BRAND}`,
    description: 'Compress a PDF to a smaller file size for email and form uploads, free and unlimited. Runs in your browser — your PDF stays on your phone. Best for scanned documents.',
    render: () => (
      <ToolPage spec="Smaller PDF · 3 strengths · Photo stays on your phone"
        title={<>Compress <span className="hl">PDF</span></>}
        lede="Form says the PDF must be under 2MB and yours is 18MB? Pick a strength, drop the file, download a lighter PDF — made on your phone, never uploaded."
        faq={[['How does it shrink the PDF?', 'Each page is re-rendered as a JPEG image at the resolution you pick (100, 150 or 200 DPI) and the PDF is rebuilt at the same page size. Scanned and photo PDFs usually shrink a lot; a PDF that is already lean may barely change, and the page will tell you honestly if so.'],
          ['Can I still copy text from the result?', 'No — and that is the honest trade-off. Pages become images, so text cannot be selected. This tool is for scanned documents, certificates and photo PDFs. If you need copyable text, keep your original file.'],
          ['Which strength should I pick?', 'Balanced (150 DPI) suits most scanned documents. Smallest (100 DPI) when a form has a tight MB limit. Sharper (200 DPI) if you may print it later.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Merge PDF', '/merge-pdf'], ['Split PDF', '/split-pdf'], ['Rotate PDF', '/rotate-pdf'],
          ['Image to PDF', '/image-to-pdf'], ['PDF to JPG', '/pdf-to-jpg']]}>
        <CompressPdf />
      </ToolPage>
    ),
  },
  {
    path: '/merge-pdf',
    title: `Merge PDF Online Free — Combine PDFs, No Upload | ${BRAND}`,
    description: 'Combine two or more PDFs into one file, in the order you choose. Free, unlimited, in your browser — your PDFs never upload and text stays text.',
    render: () => (
      <ToolPage spec="Combine PDFs · Your order · Photo stays on your phone"
        title={<>Merge <span className="hl">PDF</span></>}
        lede="Certificate, transcript, NID copy — three PDFs, one upload slot. Merge them into a single file in exactly your order, on your phone. Need page-level control? Reorder individual pages with thumbnails before merging."
        faq={[['Is quality lost when merging?', 'No. Pages are copied across exactly as they are — text stays selectable, images keep their quality. Only the container changes.'],
          ['How many PDFs can I merge?', 'As many as your device can hold in memory. Reorder them with the arrows before merging; the page count of each file is shown so you can sanity-check the result.'],
          ['Password-protected PDFs?', 'Those cannot be opened here — remove the password first with the app that created it. The page will flag any file it cannot read instead of failing silently.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Split PDF', '/split-pdf'], ['Rotate PDF', '/rotate-pdf'], ['Compress PDF', '/compress-pdf'],
          ['Image to PDF', '/image-to-pdf'], ['PDF to JPG', '/pdf-to-jpg']]}>
        <MergePdf />
      </ToolPage>
    ),
  },

  {
    path: '/split-pdf',
    title: `Split PDF Online Free — Extract Pages, No Upload | ${BRAND}`,
    description: 'Split a PDF by page ranges: extract pages into one PDF, separate PDFs in a ZIP, or every page on its own. Free, in your browser — your PDF stays on your phone.',
    render: () => (
      <ToolPage spec="Page ranges · ZIP option · Photo stays on your phone"
        title={<>Split <span className="hl">PDF</span></>}
        lede="The form wants page 2 only, or the certificate pages without the rest? Type the pages, take them out — text and quality kept exactly, on your phone."
        faq={[['How do I write page ranges?', 'Commas and dashes: 1-3, 5 means pages 1, 2, 3 and 5. Extract them together as one PDF, or each range as its own file in a ZIP.'],
          ['Is quality lost when splitting?', 'No. Pages are copied across exactly as they are — selectable text stays selectable, images keep their quality.'],
          ['Password-protected PDFs?', 'Those cannot be opened here — remove the password first with the app that created it.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Merge PDF', '/merge-pdf'], ['Rotate PDF', '/rotate-pdf'], ['Compress PDF', '/compress-pdf'],
          ['PDF to JPG', '/pdf-to-jpg'], ['Image to PDF', '/image-to-pdf']]}>
        <SplitPdf />
      </ToolPage>
    ),
  },
  {
    path: '/rotate-pdf',
    title: `Rotate PDF Online Free — Fix Sideways Pages, No Upload | ${BRAND}`,
    description: 'Rotate PDF pages 90, 180 or 270 degrees — all pages or only the ones you pick. Free, in your browser, your PDF stays on your phone and text stays text.',
    render: () => (
      <ToolPage spec="90° / 180° / 270° · All or selected"
        title={<>Rotate <span className="hl">PDF</span></>}
        lede="Scanned sideways, photographed upside down — turn the pages upright before you send them. All pages at once, or just the crooked ones."
        faq={[['Does rotating change quality or text?', 'No. Rotation is a page setting, not a re-render — text stays selectable and images keep every pixel.'],
          ['Only some pages are sideways. Can I fix just those?', 'Yes — pick “Selected pages” and type the page numbers, like 2, 4-6. The rest stay untouched.'],
          ['Password-protected PDFs?', 'Those cannot be opened here — remove the password first with the app that created it.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Split PDF', '/split-pdf'], ['Merge PDF', '/merge-pdf'], ['Compress PDF', '/compress-pdf'],
          ['Rotate image', '/rotate-image'], ['PDF to JPG', '/pdf-to-jpg']]}>
        <RotatePdf />
      </ToolPage>
    ),
  },
  {
    path: '/dpi-converter',
    title: `DPI Converter — Pixels to Inches & Print Size, Free | ${BRAND}`,
    description: 'Convert pixels to inches or centimetres at 72, 150, 300 or 600 DPI, calculate print size, and download a JPG with DPI written into the file. Free, photo stays on your phone.',
    render: () => (
      <ToolPage spec="72–600 DPI · Inch & cm · Print size"
        title={<>DPI <span className="hl">converter</span></>}
        lede="“Send it at 300 DPI.” “How big will this print?” Pixels divided by DPI is the whole secret — this page does that maths both ways, and can stamp the DPI into your JPG."
        faq={[['What DPI do I need?', 'Screens: 72 DPI is the old convention and mostly irrelevant now. Home printing: 150 DPI looks decent, 300 DPI is the print standard. Passport and studio prints ask 300 DPI. 600 DPI is for fine art and line work.'],
          ['Does setting 300 DPI make my photo sharper?', 'No — and beware tools that imply it does. DPI is a label saying how densely pixels should be packed when printed. A 600×600 photo at 300 DPI prints 2×2 inches; the label adds no pixels. Sharpness comes from having enough pixels for the print size.'],
          ['What size is A4 at 300 DPI?', '2480×3508 pixels. A 4×6 inch photo print at 300 DPI is 1200×1800 pixels; passport size 45×55mm at 300 DPI is 531×650.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Passport size photo', '/passport-size-photo-maker'], ['Photo resizer', '/'],
          ['Add border & padding', '/add-border'], ['Image compressor', '/image-compressor']]}>
        <DpiConverter />
      </ToolPage>
    ),
  },
  {
    path: '/image-metadata',
    title: `Image Metadata Viewer & EXIF Remover — No Upload | ${BRAND}`,
    description: 'See the EXIF data hidden in your photo — camera, date, GPS location — and download a cleaned copy with metadata removed. Read on your phone, never uploaded.',
    render: () => (
      <ToolPage spec="EXIF · GPS check · Cleaned copy"
        title={<>Image <span className="hl">metadata</span></>}
        lede="Your photo remembers more than you think: which phone took it, when, and often exactly where. Check what yours carries, then download a copy with all of it removed."
        faq={[['What is EXIF metadata?', 'Hidden data cameras and phones write into photo files: camera model, date and time, exposure settings, and — if location was on — GPS coordinates of where the photo was taken.'],
          ['Does Facebook or WhatsApp keep it?', 'Most social apps strip EXIF when you post. But sending the original file — email, Google Drive, a form upload — usually keeps everything, including location. That is when a cleaned copy matters.'],
          ['How does the cleaned copy work?', 'The photo is rebuilt from its pixels alone, at the same dimensions. EXIF and GPS simply are not written into the new file. A JPG re-save may change file size slightly; the picture stays the same.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Blur & pixelate', '/blur-image'], ['Compress to 100KB', '/compress-image-to-100kb'],
          ['Job photo resizer', '/job-photo-resizer'], ['Image compressor', '/image-compressor']]}>
        <ImageMetadata />
      </ToolPage>
    ),
  },
  {
    path: '/add-border',
    title: `Add Border to Photo Online — Padding & Frame, Free | ${BRAND}`,
    description: 'Add white padding or a border frame around your photo, or fit it into a square, Instagram, story or 4×6 print canvas. Free, in your browser, photo stays on your phone.',
    render: () => (
      <ToolPage spec="Padding · Border · Exact canvas"
        title={<>Add <span className="hl">border</span></>}
        lede="The white-frame Instagram look, a thin line for print, or a landscape photo fitted into a square without cropping anyone out — padding does it."
        faq={[['Padding or cropping — which for Instagram?', 'If the photo is wider than square and you do not want the sides cut off, padding keeps the whole photo and fills the rest with your background colour. Cropping fills the frame but loses edges.'],
          ['What sizes can I make?', 'Photo plus padding at natural size, a square canvas, Instagram 1080×1080, story 1080×1920, or a 4×6 inch print canvas at 300 DPI (1200×1800).'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Crop image', '/crop-image'], ['Social media sizes', '/social-media-image-size'],
          ['Collage maker', '/collage-maker'], ['DPI converter', '/dpi-converter']]}>
        <AddBorder />
      </ToolPage>
    ),
  },
  {
    path: '/favicon-generator',
    title: `Favicon Generator — ICO + PNG Sizes, Free, No Upload | ${BRAND}`,
    description: 'Turn a logo or photo into favicon.ico (16, 32, 48) plus PNG favicons and an Apple touch icon, with the HTML snippet to paste. Free, in your browser.',
    render: () => (
      <ToolPage spec="favicon.ico · PNG sizes · HTML snippet"
        title={<>Favicon <span className="hl">generator</span></>}
        lede="The little icon in the browser tab. Drop your logo, download a proper favicon.ico and every PNG size, paste one snippet into your site — done."
        faq={[['Which files do I actually need?', 'favicon.ico in your site root covers browsers that ask for it directly. The 32×32 PNG and 180×180 Apple touch icon cover modern browsers and iPhone home screens. The ZIP has everything; the snippet links the essentials.'],
          ['Why does my favicon look muddy at 16×16?', 'Sixteen pixels is tiny — fine detail and small text simply vanish. A bold letter, a simple shape, high contrast: that is what survives. Check the 16×16 preview before downloading.'],
          ['Square or transparent?', 'Square source works best. Transparency is kept unless you switch on a solid background — a solid background usually reads better in dark browser themes.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Crop image', '/crop-image'], ['JPG to PNG', '/jpg-to-png'],
          ['QR code generator', '/qr-code-generator'], ['Social media sizes', '/social-media-image-size']]}>
        <FaviconGenerator />
      </ToolPage>
    ),
  },
  {
    path: '/blur-image',
    title: `Blur Image Online — Pixelate Faces & Plates, No Upload | ${BRAND}`,
    description: 'Blur or pixelate part of a photo — a face, number plate, NID number or address — by dragging a box over it. Free, in your browser, the photo stays on your phone.',
    render: () => (
      <ToolPage spec="Drag a box · Blur or pixelate"
        title={<>Blur <span className="hl">image</span></>}
        lede="Sharing a screenshot with your number in it? Posting a photo with a stranger's face or a number plate? Cover the sensitive part first — right here, before it leaves your phone."
        faq={[['Blur or pixelate — which is safer?', 'Strong pixelate. Blurred detail can sometimes be partially sharpened back by software, especially light blur. Pixelated blocks have thrown the detail away — there is nothing to recover. For NID numbers and faces, pixelate hard.'],
          ['Can I cover only part of the photo?', 'Yes — switch to “Select area” and drag a box over the face, plate or number. Only that rectangle is covered; the rest stays sharp.'],
          ['Does the original get uploaded?', 'No. The covering happens in your browser and only the covered result downloads. The original never leaves your device.'],
          FREE_FAQ]}
        related={[['Image metadata (EXIF)', '/image-metadata'], ['Add watermark', '/add-watermark'],
          ['Crop image', '/crop-image'], ['Image compressor', '/image-compressor']]}>
        <BlurImage />
      </ToolPage>
    ),
  },
  {
    path: '/brightness-contrast',
    title: `Brightness & Contrast Editor Online — Free, No Upload | ${BRAND}`,
    description: 'Adjust photo brightness, contrast and saturation with a live preview and full-resolution download. Fix dark photos and washed-out scans, free, in your browser.',
    render: () => (
      <ToolPage spec="Live preview · Full resolution"
        title={<>Brightness &amp; <span className="hl">contrast</span></>}
        lede="Dark room, grey scan, dull colours — three sliders and a live preview. The download keeps every pixel your photo started with."
        faq={[['How do I fix a dark photo?', 'Brightness +10 to +25 first, then contrast +10 to make it less flat. If faces start looking washed out, you have gone too far — small steps win.'],
          ['How do I clean up a scanned document?', 'Brightness around +20 and contrast around +30 turns grey paper white and faint text black. For signatures, the signature resizer also cleans the background to pure white automatically.'],
          ['Is resolution kept?', 'Yes — adjustments apply at full resolution and download as high-quality JPG at the original dimensions.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Signature resizer', '/signature-resizer'], ['Image compressor', '/image-compressor'],
          ['Crop image', '/crop-image'], ['Add text to photo', '/add-text-to-photo']]}>
        <BrightnessContrast />
      </ToolPage>
    ),
  },
  {
    path: '/image-upscaler',
    title: `Image Upscaler — Make a Photo Bigger 2x 4x, Free, No Upload | ${BRAND}`,
    description: 'Make a small photo 2x, 3x or 4x bigger, or set your own width. Free, in your browser, no upload. Bigger size, honestly not AI — soft photos stay soft.',
    render: () => (
      <ToolPage spec="2× · 3× · 4× · Custom width"
        title={<>Image <span className="hl">upscaler</span></>}
        lede="Small photo, but the form or print shop wants a bigger one? Make it 2×, 3× or 4× bigger here — free, and your photo stays on your phone."
        faq={[['Will it make my photo sharp and clear?', 'No — and anyone who promises that for free is not being honest. This tool makes more pixels, smoothly, with a little sharpening. It cannot create detail that was never in the photo. A soft photo stays soft, just bigger.'],
          ['When is bigger actually useful?', 'When a form, website or print shop asks for a minimum size, like 600×600 or 1200 px wide, and your photo is smaller. The bigger file passes the size check and prints at the right size.'],
          ['How big can I go?', 'Up to 8000 px each side. Very big outputs can be slow on a phone, so 2× or 3× is usually the sweet spot.'],
          PRIVACY_FAQ, FREE_FAQ]}
        related={[['Image compressor', '/image-compressor'], ['Custom KB compressor', '/compress-image-to-custom-kb'],
          ['Crop image', '/crop-image'], ['DPI & print size', '/dpi-converter']]}>
        <ImageUpscaler />
      </ToolPage>
    ),
  },
  {
    path: '/bn',
    lang: 'bn',
    alt: [['en', '/'], ['bn', '/bn'], ['x-default', '/']],
    title: `ছবি রিসাইজ ও কমপ্রেস — ঠিক মাপ, ঠিক KB, Free | ${BRAND}`,
    description: 'চাকরির আবেদনের ছবি 300×300, স্বাক্ষর 300×80, ছবি 100KB-এর নিচে — সব free, sign-up ছাড়া, ছবি upload হয় না।',
    render: () => <BnHome />,
  },
  {
    path: '/bn/job-photo-resizer',
    lang: 'bn',
    alt: [['en', '/job-photo-resizer'], ['bn', '/bn/job-photo-resizer'], ['x-default', '/job-photo-resizer']],
    title: `ছবি রিসাইজ — চাকরির আবেদনের ছবি 300×300, 100KB-এর নিচে | ${BRAND}`,
    description: 'Teletalk, BPSC, NTRCA চাকরির আবেদনের জন্য 300×300 px JPG ছবি 100KB-এর নিচে তৈরি করুন। Free, ছবি upload হয় না।',
    render: () => (
      <ToolPage spec="300×300 · 100KB-এর নিচে · JPG"
        title={<>ছবি <span className="hl">রিসাইজ</span></>}
        lede="Teletalk, BPSC, NTRCA — form চায় 300×300 pixel ছবি, JPG, 100KB-এর নিচে। ছবি দিন, ঠিক মাপের file download করুন। এক ক্লিকেই চাকরির আবেদনের ছবি।"
        faq={[['চাকরির form-এ ঠিক কোন মাপ লাগে?', 'বেশিরভাগ সরকারি চাকরির আবেদনে রঙিন ছবি 300×300 px, JPG format, file size 100KB-এর নিচে চাওয়া হয়। এই tool ঠিক সেটাই তৈরি করে দেয়।'],
          ['আমার ছবি কি upload হবে?', 'না। সব কাজ আপনার ফোনের browser-এই হয়। ছবি কোনো server-এ যায় না, কেউ দেখতেও পায় না।'],
          ['সত্যিই কি free?', 'হ্যাঁ। Sign-up নেই, daily limit নেই, ছবিতে watermark-ও নেই। যতবার খুশি ব্যবহার করুন।']]}
        related={[['স্বাক্ষর রিসাইজ', '/bn/signature-resizer'], ['ছবি কমপ্রেস 100KB', '/bn/compress-image-to-100kb'],
          ['ছবি আর স্বাক্ষর একসাথে', '/job-photo-and-signature'], ['English version', '/job-photo-resizer']]}>
        <FixedSpec bn w={300} h={300} kb={100} noun="job photo" />
      </ToolPage>
    ),
  },
  {
    path: '/bn/signature-resizer',
    lang: 'bn',
    alt: [['en', '/signature-resizer'], ['bn', '/bn/signature-resizer'], ['x-default', '/signature-resizer']],
    title: `স্বাক্ষর রিসাইজ — 300×80, 60KB-এর নিচে, সাদা background | ${BRAND}`,
    description: 'স্বাক্ষরের ছবি 300×80 px JPG, 60KB-এর নিচে তৈরি করুন, কাগজের পেছনটা সাদা করে দেওয়া হয়। Free, upload হয় না।',
    render: () => (
      <ToolPage spec="300×80 · 60KB-এর নিচে · সাদা background"
        title={<>স্বাক্ষর <span className="hl">রিসাইজ</span></>}
        lede="সাদা কাগজে স্বাক্ষর করে ছবি তুলুন, এখানে দিন। পাবেন 300×80 pixel, 60KB-এর নিচে — ধূসর কাগজ সাদা হয়ে যাবে, কালি থাকবে গাঢ়।"
        faq={[['স্বাক্ষরের ছবি কীভাবে তুলব?', 'সাদা কাগজে কালো বা নীল কলমে স্বাক্ষর করুন, ভালো আলোয়, frame ভরে ছবি তুলুন। ছবি যত পরিষ্কার, result তত পরিষ্কার।'],
          ['সাদা background কীভাবে হয়?', 'সাধারণ হিসাব: উজ্জ্বল অংশ পুরো সাদা হয়, গাঢ় কালি গাঢ়ই থাকে। AI নয়, তাই আপনার স্বাক্ষরের আকৃতি কখনো বদলায় না।'],
          ['আমার ছবি কি upload হবে?', 'না। সব কাজ আপনার ফোনের browser-এই হয়, ছবি কোথাও যায় না।']]}
        related={[['ছবি রিসাইজ', '/bn/job-photo-resizer'], ['ছবি কমপ্রেস 100KB', '/bn/compress-image-to-100kb'],
          ['ছবি আর স্বাক্ষর একসাথে', '/job-photo-and-signature'], ['English version', '/signature-resizer']]}>
        <FixedSpec bn w={300} h={80} kb={60} cleanWhite noun="signature" />
      </ToolPage>
    ),
  },
  {
    path: '/bn/compress-image-to-100kb',
    lang: 'bn',
    alt: [['en', '/compress-image-to-100kb'], ['bn', '/bn/compress-image-to-100kb'], ['x-default', '/compress-image-to-100kb']],
    title: `ছবি কমপ্রেস 100KB — ছবির size কমান, Free | ${BRAND}`,
    description: 'যেকোনো JPG, PNG, WebP বা HEIC ছবি 100KB-এর নিচে নামান। Free, limit নেই, ছবি upload হয় না।',
    render: () => (
      <ToolPage spec="100KB-এর নিচে · Free · Upload হয় না"
        title={<>ছবি কমপ্রেস <span className="hl">100KB</span></>}
        lede="চাকরির আবেদন, পরীক্ষার portal, সরকারি form — সবখানেই 100KB-এর সীমা। এই tool ছবিকে নিরাপদে তার নিচে নামায়, ছবি নষ্ট না করে।"
        faq={[['Quality কি ঠিক থাকবে?', '100KB-এর ভিতরে যতটা বেশি quality রাখা যায়, ততটাই রাখা হয়। সাধারণ phone-এর ছবি পরিষ্কারই থাকে।'],
          ['আমার ছবি 5MB, সত্যিই 100KB-এর নিচে হবে?', 'হ্যাঁ। আগে quality কমানো হয়, তাতে না হলে মাপও একটু কমে। শেষ পর্যন্ত সীমার নিচের file-ই পাবেন।'],
          ['আমার ছবি কি upload হবে?', 'না। সব কাজ আপনার ফোনের browser-এই হয়, ছবি কোথাও যায় না।']]}
        related={[['ছবি রিসাইজ', '/bn/job-photo-resizer'], ['স্বাক্ষর রিসাইজ', '/bn/signature-resizer'],
          ['সব tool বাংলায়', '/bn'], ['English version', '/compress-image-to-100kb']]}>
        <ExactKb bn targetKB={100} />
      </ToolPage>
    ),
  },
  {
    path: '/privacy',
    title: `Privacy — Your Photos Never Leave Your Device | ${BRAND}`,
    description: 'How this site handles your photos: it does not. Every tool runs in your browser, photo stays on your phone, no account, no tracking cookies.',
    render: () => <Privacy />,
  },
  {
    path: '/about',
    title: `About & Contact | ${BRAND}`,
    description: 'Photo tools for the right sizes forms ask for — 300×300 job photos, 300×80 signatures, passport sizes, exact-KB compression. Free, in your browser.',
    render: () => <About />,
  },
];

export const ROUTES: Route[] = PAGES.map(({ path, title, description, lang, alt }) => {
  const found = toolFor(path);
  return {
    path, title, description, lang, alt,
    crumbs: breadcrumbFor(path),
    isTool: !!found,
    toolName: found?.tool.name,
    category: found?.category.label,
  };
});

export function App({ path }: { path: string }) {
  const clean = path.length > 1 ? path.replace(/\/$/, '') : path;
  const page = PAGES.find(p => p.path === clean);
  return <Layout path={clean}>{page ? page.render() : <NotFound />}</Layout>;
}
