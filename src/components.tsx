import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BRAND } from './config';
import { XOLVEKART_LOGO } from './xolvekart-logo';
import { LOGO } from './logo';
import {
  loadImageFile, downloadBlob, drawStretch, drawCover, drawContain, fmtKB,
  cropGeometry, clampCrop, defaultCrop, renderCropCanvas, encodeUnderKB, canvasToBlob,
  type LoadedImage, type CropState,
} from './core/image';
import { CATEGORIES, breadcrumbFor, toolFor } from './tools/catalog';

/* ---------------- custom size (shared by every size tool) ---------------- */

export const MAX_PX = 8000;
export const MAX_KB = 10240;

/** '' when the custom width/height are usable, else a plain-English error. */
export function sizeError(w: number, h: number): string {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 10 || h < 10)
    return 'Custom size: width and height must be at least 10 px.';
  if (w > MAX_PX || h > MAX_PX)
    return `Custom size: width and height can be at most ${MAX_PX} px.`;
  return '';
}

/** '' when the custom KB target is usable, else a plain-English error. */
export function kbError(kb: number): string {
  if (!Number.isFinite(kb) || kb < 5)
    return 'Custom size: KB must be at least 5 KB.';
  if (kb > MAX_KB)
    return `Custom size: KB can be at most ${MAX_KB} KB.`;
  return '';
}

/**
 * "Custom size" input row: Width × Height (px), optional KB target and
 * optional aspect-ratio lock. Presets stay above it; this is the extra
 * facility for any other size a form asks for.
 */
export function CustomSizeFields({ w, h, onW, onH, kb, onKb, kbDisabled,
  lock, onLock }: {
  w?: number; h?: number; onW?: (v: number) => void; onH?: (v: number) => void;
  kb?: number; onKb?: (v: number) => void; kbDisabled?: boolean;
  lock?: boolean; onLock?: (v: boolean) => void;
}) {
  return (
    <div className="customsize">
      <div className="customsize-label">Custom size</div>
      <div className="row">
        {onW && <label className="field">Width (px)
          <input type="number" min={10} max={MAX_PX} value={w || ''} aria-label="Custom width in pixels"
            onChange={e => onW(+e.target.value)} /></label>}
        {onH && <label className="field">Height (px)
          <input type="number" min={10} max={MAX_PX} value={h || ''} aria-label="Custom height in pixels"
            onChange={e => onH(+e.target.value)} /></label>}
        {onKb && <label className="field">Max size (KB)
          <input type="number" min={5} max={MAX_KB} value={kb || ''} disabled={kbDisabled}
            aria-label="Custom max size in KB" onChange={e => onKb(+e.target.value)} /></label>}
      </div>
      {onLock && (
        <label className="check"><input type="checkbox" checked={!!lock}
          onChange={e => onLock(e.target.checked)} />
          Lock aspect ratio (keep shape same)</label>
      )}
    </div>
  );
}

export function Logo() {
  const x = BRAND.endsWith('X');
  return <a className="logo" href="/" aria-label={BRAND}>
    <img className="logo-img" src={LOGO} alt="" width="34" height="34" />
    <span>{x ? BRAND.slice(0, -1) : BRAND}{x && <b>X</b>}</span>
  </a>;
}

const NAV = [
  ['All Tools', '/#tools'], ['Android Application', '/android-app'],
  ['Image Tools', '/#categories'], ['PDF Tools', '/compress-pdf'],
] as const;

const catTools = (id: string) => CATEGORIES.find(c => c.id === id)?.tools ?? [];
const PDF_HREFS = ['/compress-pdf', '/merge-pdf', '/split-pdf', '/rotate-pdf', '/image-to-pdf', '/pdf-to-jpg'];
const IMAGE_HREFS = [...catTools('resize'), ...catTools('edit')].map(t => t.href)
  .concat(['/jpg-to-png', '/png-to-jpg', '/webp-converter', '/heic-to-jpg']);

export interface RecentTool { href: string; name: string }
const RECENT_KEY = 'prx-recent-tools';

/** Remember visited tools (this device only) for the homepage row. */
export function recordRecentTool(path: string) {
  try {
    const found = toolFor(path);
    if (!found) return;
    const prev = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as RecentTool[];
    const next = [{ href: path, name: found.tool.name },
      ...prev.filter(r => r.href !== path)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* private mode etc. — recently used is optional */ }
}

export function readRecentTools(): RecentTool[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as RecentTool[];
    return Array.isArray(list) ? list.filter(r => r && r.href && r.name).slice(0, 6) : [];
  } catch { return []; }
}

/**
 * Remember a tool's last settings on this device. Loads after mount
 * (prerendered HTML stays identical), saves on change, reset clears.
 */
export function useSavedSettings<T extends object>(key: string, defaults: T) {
  const [settings, setSettings] = useState<T>(defaults);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`prx-settings-${key}`);
      if (raw) setSettings({ ...defaults, ...JSON.parse(raw) });
    } catch { /* ignore */ }
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(`prx-settings-${key}`, JSON.stringify(settings)); } catch { /* ignore */ }
  }, [key, settings, loaded]);
  const resetSettings = useCallback(() => {
    setSettings(defaults);
    try { localStorage.removeItem(`prx-settings-${key}`); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { settings, setSettings, resetSettings };
}

export function Breadcrumb({ path }: { path: string }) {
  const crumbs = breadcrumbFor(path);
  if (crumbs.length < 2) return null;
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((c, i) => (
          <li key={c.href + c.label}>
            {i === crumbs.length - 1
              ? <span aria-current="page">{c.label}</span>
              : <a href={c.href}>{c.label}</a>}
            {i < crumbs.length - 1 && <span className="crumb-sep" aria-hidden="true">/</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Layout({ children, path = '/' }: { children: React.ReactNode; path?: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dotsOpen, setDotsOpen] = useState(false);
  const [drop, setDrop] = useState<string | null>(null);
  const dotsRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => { recordRecentTool(path); }, [path]);
  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenuOpen(false); setDotsOpen(false); setDrop(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = ''; window.removeEventListener('keydown', onKey); };
  }, [menuOpen]);
  useEffect(() => {
    if (!dotsOpen && !drop) return;
    const onDown = (e: Event) => {
      if (dotsOpen && dotsRef.current && !dotsRef.current.contains(e.target as Node)) setDotsOpen(false);
      if (drop && navRef.current && !navRef.current.contains(e.target as Node)) setDrop(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [dotsOpen, drop]);

  const active = path === '/android-app' ? 'Android Application'
    : PDF_HREFS.includes(path) ? 'PDF Tools'
    : IMAGE_HREFS.includes(path) ? 'Image Tools'
    : path === '/' ? 'All Tools' : '';
  const dropPanel = (label: string) => label === 'All Tools' ? (
    <div className="nav-drop nav-drop-wide" role="menu" aria-label="All tools by category">
      {CATEGORIES.map(cat => (
        <div key={cat.id} className="nav-drop-col">
          <h3>{cat.label}</h3>
          {cat.tools.map(t => (
            <a key={t.href} role="menuitem" href={t.href} onClick={() => setDrop(null)}
              className={t.href === path ? 'on' : undefined}
              aria-current={t.href === path ? 'page' : undefined}>{t.name}</a>
          ))}
        </div>
      ))}
    </div>
  ) : (
    <div className="nav-drop nav-drop-img" role="menu" aria-label="Image tools">
      {[...catTools('resize'), ...catTools('edit')].map(t => (
        <a key={t.href} role="menuitem" href={t.href} onClick={() => setDrop(null)}
          className={t.href === path ? 'on' : undefined}
          aria-current={t.href === path ? 'page' : undefined}>{t.name}</a>
      ))}
    </div>
  );

  return (<>
    <header className="site-header"><div className="wrap head-wrap"><div className="head-in">
      <Logo />
      <nav className="head-nav" ref={navRef} aria-label="Main">
        {NAV.map(([label, href], i) => {
          const hasDrop = label === 'All Tools' || label === 'Image Tools';
          return (
            <span key={label} className="nav-item">
              {i > 0 && <span className="nav-sep" aria-hidden="true" />}
              {hasDrop ? (
                <button type="button" className={'nav-link' + (active === label ? ' on' : '')}
                  aria-haspopup="menu" aria-expanded={drop === label}
                  aria-current={active === label ? 'page' : undefined}
                  onClick={() => setDrop(d => (d === label ? null : label))}>
                  {label}<span className="nav-caret" aria-hidden="true">▾</span>
                </button>
              ) : (
                <a className={'nav-link' + (active === label ? ' on' : '')} href={href}
                  aria-current={active === label ? 'page' : undefined}>{label}</a>
              )}
              {hasDrop && drop === label && dropPanel(label)}
            </span>
          );
        })}
      </nav>
      <button type="button" className={'menu-btn' + (menuOpen ? ' x' : '')}
        aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen}
        aria-controls="mobile-menu" onClick={() => { setMenuOpen(o => !o); setDotsOpen(false); }}>
        <span /><span /><span />
      </button>
      <div className="dots-wrap" ref={dotsRef}>
        <button type="button" className="dots-btn" aria-label="More options"
          aria-haspopup="menu" aria-expanded={dotsOpen}
          onClick={() => setDotsOpen(o => !o)}>
          <span /><span /><span />
        </button>
        {dotsOpen && (
          <div className="dots-menu" role="menu" aria-label="More options">
            <div className="dots-group" role="group" aria-label="Site">
              <span className="dots-group-label" aria-hidden="true">Site</span>
              <a role="menuitem" href="/#tools" onClick={() => setDotsOpen(false)}>
                <span className="dots-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg></span>
                <span className="dots-label">All Tools</span>
              </a>
              <a role="menuitem" href="/android-app" onClick={() => setDotsOpen(false)}>
                <span className="dots-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="2.8" width="10" height="18.4" rx="2.4"/><path d="M10.8 18.4h2.4"/></svg></span>
                <span className="dots-label">Android Application</span>
              </a>
            </div>
            <div className="dots-group" role="group" aria-label="Company">
              <span className="dots-group-label" aria-hidden="true">Company</span>
              <a role="menuitem" href="/about" onClick={() => setDotsOpen(false)}>
                <span className="dots-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.2"/><circle cx="12" cy="7.8" r=".4" fill="currentColor"/></svg></span>
                <span className="dots-label">About</span>
              </a>
              <a role="menuitem" href="/privacy" onClick={() => setDotsOpen(false)}>
                <span className="dots-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3.2 5 5.8v5.4c0 4.5 2.9 7.6 7 9.6 4.1-2 7-5.1 7-9.6V5.8L12 3.2Z"/><path d="m9.2 11.8 2 2 3.7-3.9"/></svg></span>
                <span className="dots-label">Privacy</span>
              </a>
              <a role="menuitem" href="/terms" onClick={() => setDotsOpen(false)}>
                <span className="dots-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5h8L19 8v12.5H6v-17Z"/><path d="M14 3.5V8h5M9 12.5h6M9 16h6"/></svg></span>
                <span className="dots-label">Terms</span>
              </a>
            </div>
            <div className="dots-group dots-group-external" role="group" aria-label="XolveKart">
              <a role="menuitem" href="https://xolvekart.netlify.app"
                target="_blank" rel="noreferrer" onClick={() => setDotsOpen(false)}>
                <span className="dots-icon dots-icon-brand" aria-hidden="true"><img src={XOLVEKART_LOGO} alt="" width="30" height="30" /></span>
                <span className="dots-label">XolveKart</span>
                <span className="dots-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg></span>
              </a>
            </div>
          </div>
        )}
      </div>
    </div></div>
    {menuOpen && (
      <div className="mobile-menu" id="mobile-menu" ref={el => { if (el) el.scrollTop = 0; }}>
        <div className="wrap mobile-menu-in">
          <nav className="mm-big" aria-label="Menu">
            {NAV.map(([label, href]) => (
              <a key={label} href={href} onClick={() => setMenuOpen(false)}>
                {label}<span aria-hidden="true">→</span></a>
            ))}
          </nav>
          <div className="mm-cats">
            {CATEGORIES.map(cat => (
              <div key={cat.id}>
                <h3>{cat.label}</h3>
                {cat.tools.map(t => (
                  <a key={t.href} href={t.href} onClick={() => setMenuOpen(false)}
                    className={t.href === path ? 'on' : undefined}
                    aria-current={t.href === path ? 'page' : undefined}>{t.name}</a>
                ))}
              </div>
            ))}
          </div>
          <div className="mm-foot">
            <span>Free · No sign up</span>
            <span className="mm-foot-links">
              <a href="/privacy" onClick={() => setMenuOpen(false)}>Privacy</a>
              <a href="/terms" onClick={() => setMenuOpen(false)}>Terms</a>
              <a href="/about" onClick={() => setMenuOpen(false)}>About</a>
            </span>
          </div>
        </div>
      </div>
    )}
    </header>
    <main className="wrap"><Breadcrumb path={path} />{children}</main>
    <footer className="foot-dark"><div className="wrap">
      <div className="foot-cols">
        <div className="foot-brand">
          <Logo />
          <p>Free online photo and image tools. Your one-stop solution for
            resizing, editing and converting images — your photo stays on your phone.</p>
          <div className="foot-social" aria-label="XolveKart on social media">
            <span className="foot-social-brand"><img src={XOLVEKART_LOGO} alt="" width="26" height="26" />XolveKart</span>
            <a href="https://www.facebook.com/xolvekart.official" target="_blank" rel="noreferrer" aria-label="XolveKart on Facebook">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5V11H8.5v3H11v7h2.5Z"/></svg>
            </a>
            <a href="https://www.instagram.com/xolvekart" target="_blank" rel="noreferrer" aria-label="XolveKart on Instagram">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" stroke="none"/></svg>
            </a>
            <a href="https://www.youtube.com/@xolvekart" target="_blank" rel="noreferrer" aria-label="XolveKart on YouTube">
              <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8ZM10 15.2V8.8L15.5 12 10 15.2Z"/></svg>
            </a>
          </div>
        </div>
        <nav className="foot-col" aria-label="More Tools">
          <h2>More Tools</h2>
          <ul>
            <li><a href="/image-to-text">OCR — Read Text</a></li>
            <li><a href="/qr-code-generator">QR Code</a></li>
            <li><a href="/image-metadata">EXIF Viewer</a></li>
            <li><a href="/social-media-image-size">Social Media Size</a></li>
            <li><a href="/dpi-converter">DPI &amp; Print Size</a></li>
            <li><a href="/favicon-generator">Favicon Maker</a></li>
          </ul>
        </nav>
        <nav className="foot-col" aria-label="Android Application">
          <h2>Android Application</h2>
          <ul>
            <li><a href="/android-app">PhotoResizeX App</a></li>
            <li><a href="/job-photo-resizer">Job Photo</a></li>
            <li><a href="/signature-resizer">Signature</a></li>
            <li><a href="/job-photo-and-signature">Photo + Signature</a></li>
            <li><a href="/image-compressor">Image Compressor</a></li>
            <li><a href="/passport-size-photo-maker">Passport Photo</a></li>
            <li><a href="/compress-image-to-100kb">Photo Under 100KB</a></li>
            <li><a href="/compress-image-to-custom-kb">Custom KB</a></li>
            <li><a href="/batch-image-resizer">Many Photos at Once</a></li>
            <li><a href="/heic-to-jpg">HEIC to JPG</a></li>
          </ul>
        </nav>
        <nav className="foot-col" aria-label="Image Tools">
          <h2>Image Tools</h2>
          <ul>
            <li><a href="/crop-image">Image Cropper</a></li>
            <li><a href="/rotate-image">Rotate Photo</a></li>
            <li><a href="/add-text-to-photo">Add Text</a></li>
            <li><a href="/collage-maker">Collage</a></li>
            <li><a href="/add-border">Add Border</a></li>
            <li><a href="/blur-image">Blur &amp; Hide</a></li>
            <li><a href="/brightness-contrast">Brightness Adjustment</a></li>
            <li><a href="/image-upscaler">Image Upscaler</a></li>
            <li><a href="/webp-converter">Format Converter</a></li>
            <li><a href="/compress-image-to-20kb">Photo Under 20KB</a></li>
            <li><a href="/compress-image-to-50kb">Photo Under 50KB</a></li>
            <li><a href="/compress-image-to-200kb">Photo Under 200KB</a></li>
            <li><a href="/compress-image-to-500kb">Photo Under 500KB</a></li>
          </ul>
        </nav>
        <nav className="foot-col" aria-label="PDF Tools">
          <h2>PDF Tools</h2>
          <ul>
            <li><a href="/image-to-pdf">Photo to PDF</a></li>
            <li><a href="/pdf-to-jpg">PDF to Photo</a></li>
            <li><a href="/compress-pdf">Compress PDF</a></li>
            <li><a href="/merge-pdf">Merge PDF</a></li>
            <li><a href="/split-pdf">Split PDF</a></li>
            <li><a href="/rotate-pdf">Rotate PDF</a></li>
          </ul>
        </nav>
        <div className="foot-col foot-connect">
          <h2>Stay Connected</h2>
          <p>Get latest updates &amp; tools from the maker of {BRAND}.</p>
          <a className="foot-connect-link" href="https://xolvekart.netlify.app"
            target="_blank" rel="noreferrer"><img src={XOLVEKART_LOGO} alt="" width="22" height="22" />XolveKart →</a>
        </div>
      </div>
      <div className="foot-bottom">
        <p className="foot-copy"><span>© 2026 {BRAND} by <a href="https://xolvekart.netlify.app"><b>XolveKart</b></a>.</span><span>All Rights Reserved.</span></p>
        <div className="foot-meta">
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/about">About</a>
        </div>
      </div>
    </div></footer>
  </>);
}

const ACCEPT = 'image/*,.heic,.heif';
const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i;

/** Does this file match the dropzone's accept list? HEIC often has no type. */
function fileAccepted(file: File, accept: string): boolean {
  const name = file.name.toLowerCase();
  return accept.split(',').map(s => s.trim()).some(token => {
    if (token === 'image/*') return file.type.startsWith('image/') || IMAGE_EXT.test(name);
    if (token.startsWith('.')) return name.endsWith(token);
    if (token.endsWith('/*')) return file.type.startsWith(token.slice(0, -1));
    return file.type === token;
  });
}

export function Dropzone({ title, hint, multiple, accept, buttonLabel, onFiles, small, noPaste }: {
  title: string; hint: string; multiple?: boolean; accept?: string; buttonLabel?: string;
  onFiles: (files: File[]) => void; small?: string; noPaste?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const dragDepth = useRef(0);
  const [dropError, setDropError] = useState('');
  const acceptList = accept ?? ACCEPT;
  const isPdf = acceptList.includes('pdf');
  const maxBytes = (isPdf ? 100 : 60) * 1024 * 1024;

  const pick = (list: FileList | File[] | null) => {
    const files = list ? [...list] : [];
    if (!files.length) return;
    const good: File[] = [];
    const bad: string[] = [];
    for (const f of files) {
      if (!fileAccepted(f, acceptList)) {
        bad.push(isPdf
          ? `“${f.name}” is not a PDF file. Please choose a PDF.`
          : `“${f.name}” is not a photo. Please choose a JPG, PNG, WebP or HEIC photo.`);
      } else if (f.size > maxBytes) {
        bad.push(`“${f.name}” is ${(f.size / 1024 / 1024).toFixed(0)} MB — too large. Please use a file under ${isPdf ? 100 : 60} MB.`);
      } else good.push(f);
    }
    setDropError(bad[0] ?? '');
    if (good.length) onFiles(multiple ? good : good.slice(0, 1));
  };

  useEffect(() => {
    // Never let the browser open a dropped file and lose the page.
    const prevent = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);
  useEffect(() => {
    if (noPaste) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) pick(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onFiles, noPaste, acceptList]);

  return (
    <div className={'drop' + (drag ? ' drag' : '') + (isPdf ? ' file' : '')}
      onDragEnter={e => { e.preventDefault(); dragDepth.current++; setDrag(true); }}
      onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => { if (--dragDepth.current <= 0) { dragDepth.current = 0; setDrag(false); } }}
      onDrop={e => {
        e.preventDefault(); dragDepth.current = 0; setDrag(false);
        pick(e.dataTransfer.files);
      }}>
      <h2>{drag ? 'Drop your file here' : <>
        <span className="drop-title-wide">{title}</span>
        <span className="drop-title-touch">{title.replace(/^Drop /, 'Choose ').replace(/^Put a QR photo here$/, 'Choose a QR photo')}</span>
      </>}</h2>
      <p>{hint.replace(/your phone/g, 'your device')}</p>
      <button type="button" className="btn drop-btn"
        aria-label={buttonLabel ?? (multiple ? 'Choose photos from your device' : 'Choose a photo from your device')}
        onClick={() => input.current?.click()}>{buttonLabel ?? (multiple ? 'Choose photos' : 'Choose photo')}</button>
      <input ref={input} type="file" accept={acceptList} multiple={multiple} hidden
        onChange={e => { pick(e.target.files); e.target.value = ''; }} />
      <small>{small
        ? <span className="drag-hint">{small}</span>
        : (noPaste ? 'JPG, PNG, WebP or HEIC' : <><span className="drag-hint">or drag &amp; drop</span><span className="paste-hint">, or press Ctrl+V to paste</span></>)}</small>
      {dropError && <div className="err" role="alert">{dropError}</div>}
    </div>
  );
}

/** Single-photo state with honest decode errors (HEIC converted on-device). */
/* After an upload, bring the controls into view — same behaviour in
 * every tool (some tools had their own scroll, others had none). */
function scrollToControls() {
  setTimeout(() => {
    const el = document.querySelector<HTMLElement>(
      'main .controls, main .preview, main .filelist, main .metapreview, main .regionwrap, main .cropstage');
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top > window.innerHeight * 0.65 || r.bottom < 0)
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 90);
}

export function usePhoto() {
  const [photo, setPhoto] = useState<LoadedImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async (files: File[]) => {
    const file = files[0]; if (!file) return;
    setError(''); setBusy('Opening your photo…');
    try {
      const img = await loadImageFile(file, file.name, setBusy);
      setPhoto(prev => { prev?.bitmap.close(); return img; });
      const c = document.createElement('canvas');
      const scale = Math.min(1, 640 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      drawStretch(c.getContext('2d')!, img.bitmap, c.width, c.height);
      setPreviewUrl(c.toDataURL('image/jpeg', 0.85));
      scrollToControls();
    } catch (err) {
      setPhoto(null); setPreviewUrl('');
      setError(err instanceof Error ? err.message : 'Sorry, this photo could not open. Try another photo.');
    } finally { setBusy(''); }
  }, []);
  return { photo, previewUrl, error, busy, load, setError };
}

export interface BatchItem { id: number; file: File; photo?: LoadedImage; thumb?: string; error?: string }

export function usePhotos() {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [busy, setBusy] = useState('');
  const idRef = useRef(0);
  const add = useCallback(async (files: File[]) => {
    setBusy('Opening photos…');
    const fresh: BatchItem[] = [];
    for (const file of files) {
      const id = ++idRef.current;
      try {
        const photo = await loadImageFile(file, file.name, setBusy);
        const c = document.createElement('canvas');
        const scale = Math.min(1, 160 / Math.max(photo.width, photo.height));
        c.width = Math.max(1, Math.round(photo.width * scale)); c.height = Math.max(1, Math.round(photo.height * scale));
        drawStretch(c.getContext('2d')!, photo.bitmap, c.width, c.height);
        fresh.push({ id, file, photo, thumb: c.toDataURL('image/jpeg', 0.8) });
      } catch (err) {
        fresh.push({ id, file, error: err instanceof Error ? err.message : 'Sorry, this photo could not open.' });
      }
    }
    setItems(prev => [...prev, ...fresh]);
    setBusy('');
    if (fresh.length) scrollToControls();
  }, []);
  const remove = useCallback((id: number) => setItems(prev => {
    prev.find(i => i.id === id)?.photo?.bitmap.close();
    return prev.filter(i => i.id !== id);
  }), []);
  const move = useCallback((id: number, dir: -1 | 1) => setItems(prev => {
    const idx = prev.findIndex(i => i.id === id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= prev.length) return prev;
    const next = [...prev]; [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  }), []);
  const clear = useCallback(() => setItems(prev => {
    prev.forEach(i => i.photo?.bitmap.close());
    return [];
  }), []);
  return { items, busy, add, remove, move, clear };
}

export interface Compare {
  origW: number; origH: number; origSize: number;
  outW: number; outH: number;
  /** Small preview of the original (data URL) for side-by-side. */
  beforeUrl?: string;
}

export interface Result { blob: Blob; url: string; filename: string; meta: string; note?: string; compare?: Compare }

export function makeResult(blob: Blob, filename: string, meta: string, note?: string, compare?: Compare): Result {
  return { blob, url: URL.createObjectURL(blob), filename, meta, note, compare };
}

/**
 * Revoke preview object URLs of results that have been replaced or
 * removed (batch/convert lists). Downloads use the Blob, not the URL.
 */
export function useResultUrls(results: Iterable<Result>) {
  const prev = useRef<string[]>([]);
  const urls = [...results].map(r => r.url);
  const key = urls.join('|');
  useEffect(() => {
    const keep = new Set(key ? key.split('|') : []);
    prev.current.forEach(u => { if (!keep.has(u)) URL.revokeObjectURL(u); });
    prev.current = [...keep];
  }, [key]);
  useEffect(() => () => { prev.current.forEach(u => URL.revokeObjectURL(u)); }, []);
}

/** "92% smaller" / "3.2× larger" — honest in both directions. */
export function sizeChange(origSize: number, outSize: number): string {
  if (!origSize || origSize === outSize) return 'same size';
  if (outSize < origSize) return `${Math.round((1 - outSize / origSize) * 100)}% smaller`;
  return `${(outSize / origSize).toFixed(1)}× larger`;
}

/** Before/after: original vs output dimensions, sizes and % change. */
export function BeforeAfter({ compare, outSize, afterUrl, afterLabel }: {
  compare: Compare; outSize: number; afterUrl?: string; afterLabel?: string;
}) {
  return (
    <div className="compare">
      <div className="compare-side">
        {compare.beforeUrl && <img src={compare.beforeUrl} alt="Original" />}
        <span className="compare-tag">Before</span>
        <b>{compare.origW}×{compare.origH} px</b>
        <span>{fmtKB(compare.origSize)}</span>
      </div>
      <div className="compare-arrow" aria-hidden="true">→</div>
      <div className="compare-side">
        {afterUrl && <img src={afterUrl} alt={afterLabel ?? 'Result'} />}
        <span className="compare-tag verm">After</span>
        <b>{compare.outW}×{compare.outH} px</b>
        <span>{fmtKB(outSize)} · <strong className="ok">{sizeChange(compare.origSize, outSize)}</strong></span>
      </div>
    </div>
  );
}

/** "Done ✓ safely under 100 KB · 72.8 KB · 92% smaller" confirmation line. */
export function kbNote(blobSize: number, limitKB: number, originalSize?: number): string {
  const exact = (blobSize / 1000).toFixed(1);
  const saved = originalSize && originalSize > blobSize
    ? ` · ${Math.round((1 - blobSize / originalSize) * 100)}% smaller than before` : '';
  return `Done ✓ Under ${limitKB} KB — size is ${exact} KB${saved}`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Scroll an element into view when `trigger` becomes truthy (upload/result). */
export function useAutoScroll<T extends HTMLElement>(trigger: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (trigger) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [trigger]);
  return ref;
}

/** Zoom + move sliders with explained numbers, shared by crop-style tools. */
export function FocalControls({ fx, fy, zoom, setFx, setFy, setZoom }: {
  fx: number; fy: number; zoom: number;
  setFx: (n: number) => void; setFy: (n: number) => void; setZoom: (n: number) => void;
}) {
  return (<>
    <label className="field">Zoom — {Math.round(zoom * 100)}%
      <input type="range" min={100} max={250} value={zoom * 100} onChange={e => setZoom(+e.target.value / 100)} /></label>
    <label className="field">Move left ↔ right
      <input type="range" min={0} max={100} value={fx * 100} onChange={e => setFx(+e.target.value / 100)} /></label>
    <label className="field">Move up ↔ down
      <input type="range" min={0} max={100} value={fy * 100} onChange={e => setFy(+e.target.value / 100)} /></label>
  </>);
}

/** Live preview of the exact crop that will be output. */
export function CropPreview({ photo, w, h, fx, fy, zoom, contain, cleanWhite }: {
  photo: LoadedImage; w: number; h: number; fx: number; fy: number; zoom: number;
  contain?: boolean; cleanWhite?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    const scale = Math.min(1, 420 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (contain) drawContain(ctx, photo.bitmap, canvas.width, canvas.height, fx, fy, zoom);
    else drawCover(ctx, photo.bitmap, canvas.width, canvas.height, fx, fy, zoom);
    if (cleanWhite) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const v = lum > 200 ? 255 : Math.max(0, Math.min(255, (lum - 40) * 1.15));
        d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }
  }, [photo, w, h, fx, fy, zoom, contain, cleanWhite]);
  return (
    <div className="preview">
      <canvas ref={ref} style={{ maxWidth: '100%', height: 'auto', border: '1px solid var(--ink)' }} />
      <div className="meta">This is your new {w}×{h} photo. Move the sliders to fix it.</div>
    </div>
  );
}

/** Crop state that resets to sensible framing whenever a new photo loads. */
export function useCropState(photo: LoadedImage | null, w: number, h: number, fy = 0.5, contain = false) {
  const [crop, setCrop] = useState<CropState>({ cx: 0.5, cy: 0.5, zoom: 1, rot: 0 });
  const dims = useRef({ w, h, fy, contain });
  dims.current = { w, h, fy, contain };
  useEffect(() => {
    if (photo) {
      const d = dims.current;
      setCrop(defaultCrop(photo.width, photo.height, d.w, d.h, d.fy, d.contain));
    }
  }, [photo]);
  const resetCrop = useCallback(() => {
    if (photo) {
      const d = dims.current;
      setCrop(defaultCrop(photo.width, photo.height, d.w, d.h, d.fy, d.contain));
    }
  }, [photo]);
  return { crop, setCrop, resetCrop };
}

/**
 * Interactive crop stage (prototype-proven): drag to reposition, pinch /
 * wheel / slider zoom (synced), rule-of-thirds grid, centre-face via the
 * browser FaceDetector when available (honest centre-crop fallback),
 * straighten ±5°, reset, before/after, live actual-size output preview
 * with estimated KB and a blur warning when source pixels run out.
 * The same CropState renders the final file — framing = download.
 */
export function CropStage({ photo, w, h, crop, setCrop, resetCrop, contain, cleanWhite, kbLimit, previewUrl, badge }: {
  photo: LoadedImage; w: number; h: number;
  crop: CropState; setCrop: (c: CropState) => void; resetCrop: () => void;
  contain?: boolean; cleanWhite?: boolean; kbLimit?: number | null;
  previewUrl?: string; badge?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLCanvasElement>(null);
  const outRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastPinch = useRef(0);
  const raf = useRef(0);
  const [grid, setGrid] = useState(false);
  const [before, setBefore] = useState(false);
  const [hint, setHint] = useState(true);
  const [faceNote, setFaceNote] = useState('');
  const [estKB, setEstKB] = useState<number | null>(null);

  const apply = useCallback((next: CropState) => {
    setCrop(clampCrop(next, photo.width, photo.height, w, h, contain));
  }, [photo, w, h, contain, setCrop]);

  const animateTo = useCallback((target: CropState) => {
    cancelAnimationFrame(raf.current);
    const from = { ...crop };
    const to = clampCrop(target, photo.width, photo.height, w, h, contain);
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 450);
      const e = 1 - Math.pow(1 - p, 3);
      setCrop({
        cx: from.cx + (to.cx - from.cx) * e,
        cy: from.cy + (to.cy - from.cy) * e,
        zoom: from.zoom + (to.zoom - from.zoom) * e,
        rot: from.rot + (to.rot - from.rot) * e,
      });
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, [crop, photo, w, h, contain, setCrop]);

  // Draw the stage (what you frame) — direct bitmap draw, GPU-friendly.
  useEffect(() => {
    const frame = frameRef.current, canvas = stageRef.current;
    if (!frame || !canvas) return;
    const draw = () => {
      const fw = frame.clientWidth, fh = frame.clientHeight;
      if (!fw || !fh) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(fw * dpr); canvas.height = Math.round(fh * dpr);
      const ctx = canvas.getContext('2d')!;
      const g = cropGeometry(photo.width, photo.height, fw, fh, crop, contain);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.translate(crop.cx * fw, crop.cy * fh);
      ctx.rotate(crop.rot * Math.PI / 180);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(photo.bitmap, -g.dw / 2, -g.dh / 2, g.dw, g.dh);
      ctx.restore();
      if (cleanWhite) {
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const v = lum > 200 ? 255 : Math.max(0, Math.min(255, (lum - 40) * 1.15));
          d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [photo, crop, contain, cleanWhite, w, h]);

  // Live actual-size output + estimated KB (debounced, exact pipeline).
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const out = outRef.current;
      if (!out || w * h > 1600 * 1600) { setEstKB(null); return; }
      const rendered = renderCropCanvas(photo, w, h, crop, { contain, cleanWhite });
      out.width = w; out.height = h;
      out.getContext('2d')!.drawImage(rendered, 0, 0);
      try {
        const blob = kbLimit
          ? (await encodeUnderKB(rendered, kbLimit)).blob
          : await canvasToBlob(rendered, 'image/jpeg', 0.95);
        if (!cancelled) setEstKB(blob.size / 1000);
      } catch { if (!cancelled) setEstKB(null); }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [photo, w, h, crop, contain, cleanWhite, kbLimit]);

  const zoomAt = useCallback((newZoom: number, clientX: number, clientY: number) => {
    const frame = frameRef.current; if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const px = (clientX - rect.left) / rect.width;
    const py = (clientY - rect.top) / rect.height;
    const zoom = Math.min(4, Math.max(1, newZoom));
    const ratio = zoom / crop.zoom;
    apply({ ...crop, zoom, cx: px - (px - crop.cx) * ratio, cy: py - (py - crop.cy) * ratio });
  }, [crop, apply]);

  // Wheel zoom needs a non-passive listener to stop page scroll.
  useEffect(() => {
    const frame = frameRef.current; if (!frame) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setHint(false);
      zoomAt(crop.zoom * (e.deltaY < 0 ? 1.08 : 0.925), e.clientX, e.clientY);
    };
    frame.addEventListener('wheel', onWheel, { passive: false });
    return () => frame.removeEventListener('wheel', onWheel);
  }, [crop, zoomAt]);

  const onPointerDown = (e: React.PointerEvent) => {
    cancelAnimationFrame(raf.current);
    frameRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const p = [...pointers.current.values()];
      lastPinch.current = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    }
    setHint(false);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !frameRef.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = frameRef.current.getBoundingClientRect();
    if (pointers.current.size === 1) {
      apply({ ...crop, cx: crop.cx + (e.clientX - prev.x) / rect.width, cy: crop.cy + (e.clientY - prev.y) / rect.height });
    } else if (pointers.current.size === 2) {
      const p = [...pointers.current.values()];
      const dist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      if (lastPinch.current > 0) {
        zoomAt(crop.zoom * dist / lastPinch.current, (p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2);
      }
      lastPinch.current = dist;
    }
  };
  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    lastPinch.current = 0;
  };

  const centreFace = async () => {
    if (contain) { animateTo(defaultCrop(photo.width, photo.height, w, h, 0.5, true)); return; }
    const FD = (window as unknown as { FaceDetector?: new (o?: object) => { detect: (b: ImageBitmap) => Promise<{ boundingBox: { x: number; y: number; width: number; height: number } }[]> } }).FaceDetector;
    if (FD) {
      try {
        const faces = await new FD({ fastMode: true, maxDetectedFaces: 1 }).detect(photo.bitmap);
        if (faces.length) {
          const b = faces[0].boundingBox;
          const faceCx = (b.x + b.width / 2) / photo.width;
          const faceCy = (b.y + b.height / 2) / photo.height;
          const fit = Math.max(w / photo.width, h / photo.height);
          const zoom = Math.min(2.5, Math.max(1, 0.42 * w / (photo.width * fit * (b.width / photo.width))));
          const g = cropGeometry(photo.width, photo.height, w, h, { ...crop, zoom }, contain);
          animateTo({
            cx: 0.5 - (faceCx - 0.5) * g.dw / w,
            cy: 0.42 - (faceCy - 0.5) * g.dh / h,
            zoom, rot: crop.rot,
          });
          setFaceNote('Face found. We put it in the middle. Drag to fix.');
          return;
        }
        setFaceNote('No face found. We put the photo in the middle. Drag to fix.');
      } catch {
        setFaceNote('This browser cannot find faces. We put the photo in the middle. Drag to fix.');
      }
    } else {
      setFaceNote('This browser cannot find faces. We put the photo in the middle. Drag to fix.');
    }
    animateTo({ ...crop, cx: 0.5, cy: 0.5 });
  };

  const g = cropGeometry(photo.width, photo.height, w, h, crop, contain);
  const blur = !contain && g.srcAcross < w * 1.1;
  const rangeOf = (half: number, frame: number): [number, number] => {
    const a = half / frame, b = 1 - half / frame;
    return [Math.min(a, b), Math.max(a, b)];
  };
  const [lox, hix] = rangeOf(g.ex, w);
  const [loy, hiy] = rangeOf(g.ey, h);
  const sliderVal = (v: number, lo: number, hi: number) =>
    hi - lo < 0.001 ? 0 : Math.round(((v - lo) / (hi - lo)) * 200 - 100);
  const sliderPos = (val: number, lo: number, hi: number) => lo + ((val + 100) / 200) * (hi - lo);

  return (
    <div className="cropstage">
      <div className="cropframe" ref={frameRef} tabIndex={0} role="application"
        aria-label="Crop frame — drag to move, pinch or scroll to zoom"
        data-crop-state={JSON.stringify({ cx: +crop.cx.toFixed(3), cy: +crop.cy.toFixed(3), zoom: +crop.zoom.toFixed(3), rot: +crop.rot.toFixed(2) })}
        style={{ aspectRatio: `${w} / ${h}`, width: `min(100%, ${Math.round(440 * w / h)}px)` }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={endPointer} onPointerCancel={endPointer}
        onKeyDown={e => {
          const step = e.shiftKey ? 0.05 : 0.01;
          if (e.key === 'ArrowLeft') { apply({ ...crop, cx: crop.cx - step }); e.preventDefault(); }
          else if (e.key === 'ArrowRight') { apply({ ...crop, cx: crop.cx + step }); e.preventDefault(); }
          else if (e.key === 'ArrowUp') { apply({ ...crop, cy: crop.cy - step }); e.preventDefault(); }
          else if (e.key === 'ArrowDown') { apply({ ...crop, cy: crop.cy + step }); e.preventDefault(); }
          else if (e.key === '+' || e.key === '=') { apply({ ...crop, zoom: crop.zoom * 1.1 }); e.preventDefault(); }
          else if (e.key === '-') { apply({ ...crop, zoom: crop.zoom / 1.1 }); e.preventDefault(); }
        }}>
        <canvas ref={stageRef} />
        {grid && <div className="cropgrid"><i /><i /><i /><i /></div>}
        <span className="cropbadge">{badge ?? `${w} × ${h}`}</span>
        {hint && <span className="crophint">Drag to move · Pinch to zoom</span>}
      </div>
      <div className="cropbtns">
        <button type="button" className="minibtn" onClick={centreFace}>{contain ? '◎ Put in middle' : '◎ Put face in middle'}</button>
        <button type="button" className={'minibtn plain' + (grid ? ' on' : '')} aria-pressed={grid} onClick={() => setGrid(!grid)}>Grid</button>
        {previewUrl && (
          <button type="button" className={'minibtn plain' + (before ? ' on' : '')} aria-pressed={before} onClick={() => setBefore(!before)}>
            {before ? 'Showing old photo' : 'Old / new'}
          </button>
        )}
        <button type="button" className="minibtn plain" onClick={() => { cancelAnimationFrame(raf.current); resetCrop(); }}>Reset</button>
      </div>
      {faceNote && <p className="note" role="status">{faceNote}</p>}
      <div className="controls">
        <label className="field">Zoom — {Math.round(crop.zoom * 100)}%
          <input type="range" min={100} max={400} value={Math.round(crop.zoom * 100)} aria-label="Zoom"
            onChange={e => {
              const rect = frameRef.current?.getBoundingClientRect();
              if (rect) zoomAt(+e.target.value / 100, rect.left + rect.width / 2, rect.top + rect.height / 2);
              else apply({ ...crop, zoom: +e.target.value / 100 });
            }} /></label>
        <label className="field">Move left ↔ right
          <input type="range" min={-100} max={100} value={sliderVal(crop.cx, lox, hix)} aria-label="Move left right"
            onChange={e => apply({ ...crop, cx: sliderPos(+e.target.value, lox, hix) })} /></label>
        <label className="field">Move up ↔ down
          <input type="range" min={-100} max={100} value={sliderVal(crop.cy, loy, hiy)} aria-label="Move up down"
            onChange={e => apply({ ...crop, cy: sliderPos(+e.target.value, loy, hiy) })} /></label>
        <label className="field">Make straight — {crop.rot.toFixed(1)}°
          <input type="range" min={-5} max={5} step={0.1} value={crop.rot} aria-label="Straighten"
            onChange={e => apply({ ...crop, rot: +e.target.value })} /></label>
      </div>
      <div className="cropout">
        <canvas ref={outRef} style={{ width: `min(180px, 100%)`, aspectRatio: `${w} / ${h}` }} />
        <div className="cropmeta">
          <div><b>{w} × {h} px</b> · JPG{kbLimit ? ` · under ${kbLimit} KB` : ''}</div>
          <div>Size will be about <span className="kb">{estKB !== null ? `≈ ${estKB.toFixed(0)} KB` : '…'}</span></div>
          <div>Photo part used: about {Math.round(g.srcAcross)} px · shown at real size</div>
        </div>
      </div>
      {blur
        ? <div className="cropwarn" role="alert">Too much zoom. The new photo may look blurry. Zoom out a little.</div>
        : !contain && <div className="cropok">✓ Good — this will look clear.</div>}
      {before && previewUrl && (
        <div className="cropbefore">
          <img src={previewUrl} alt="Original photo before cropping" />
          <p>Old photo ({photo.width} × {photo.height})</p>
        </div>
      )}
    </div>
  );
}

export function ResultPreview({ result, label }: { result: Result; label?: string }) {
  // Never display a small result stretched beyond its real pixels — that
  // upscale is what made 300×300 outputs look blurry in the preview even
  // when the file itself was sharp. Cap at natural size and say so.
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [filename, setFilename] = useState(result.filename);
  const [copyNote, setCopyNote] = useState('');
  const boxRef = useAutoScroll<HTMLDivElement>(result.url);
  useEffect(() => { setFilename(result.filename); setCopyNote(''); }, [result.filename, result.url]);
  // Free the preview object URL when this result is replaced/unmounted.
  // (Download uses the Blob directly, so revoking the preview URL is safe.)
  useEffect(() => () => URL.revokeObjectURL(result.url), [result.url]);
  const isImage = result.blob.type.startsWith('image/');
  const safeName = () => {
    const clean = filename.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-');
    return clean || result.filename;
  };
  const copyImage = async () => {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('unsupported');
      }
      // Clipboard image support is PNG-first; convert JPG etc. on device.
      let blob = result.blob;
      if (blob.type !== 'image/png') {
        const bmp = await createImageBitmap(blob);
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d')!.drawImage(bmp, 0, 0);
        bmp.close();
        blob = await new Promise<Blob>((resolve, reject) =>
          c.toBlob(b => (b ? resolve(b) : reject(new Error('convert failed'))), 'image/png'));
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopyNote('Copied ✓ Paste it where you need it.');
    } catch {
      setCopyNote('Copy does not work in this browser. Download the file instead.');
    }
  };
  return (
    <div className="preview" ref={boxRef}>
      {result.note && <div className={'done' + (result.note.startsWith('⚠') ? ' warn-note' : '')} role="status">{result.note}</div>}
      {result.compare?.beforeUrl
        ? <BeforeAfter compare={result.compare} outSize={result.blob.size} afterUrl={result.url} afterLabel={label} />
        : <img src={result.url} alt={label ?? 'Result preview'}
            onLoad={e => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={natural ? { width: `min(100%, ${natural.w}px)`, height: 'auto' } : undefined} />}
      {result.compare && !result.compare.beforeUrl && (
        <BeforeAfter compare={result.compare} outSize={result.blob.size} />
      )}
      {natural && natural.w <= 600 && !result.compare?.beforeUrl && (
        <div className="meta">Shown at real size ({natural.w}×{natural.h} px). Your download will look like this.</div>
      )}
      <div className="meta">{result.meta} · <span className="ok">{fmtKB(result.blob.size)}</span></div>
      <div className="result-actions">
        <label className="field filename-field">File name
          <input type="text" value={filename} aria-label="File name"
            onChange={e => setFilename(e.target.value)} />
        </label>
        <div className="row result-btns">
          <button className="btn" onClick={() => downloadBlob(result.blob, safeName())}>Download {safeName()}</button>
          {isImage && <button className="btn ghost" onClick={copyImage}>Copy image</button>}
        </div>
        {copyNote && <p className="note" role="status">{copyNote}</p>}
      </div>
    </div>
  );
}

export function PhotoMeta({ photo }: { photo: LoadedImage }) {
  return <p className="note">{photo.name} · {photo.width}×{photo.height} px · {fmtKB(photo.size)}</p>;
}

export function ErrorBox({ error }: { error: string }) {
  return error ? <div className="err" role="alert">{error}</div> : null;
}

export function Faq({ items }: { items: [string, string][] }) {
  return (
    <section className="section">
      <h2>Common questions</h2>
      <div className="faq">
        {items.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </div>
    </section>
  );
}

export function Related({ links }: { links: [string, string][] }) {
  return (
    <section className="section">
      <h2>Related tools</h2>
      <div className="related">{links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}</div>
    </section>
  );
}

/** Tool page shell: spec line, H1, lede, then the tool itself. */
export function ToolPage({ spec, title, lede, children, faq, related }: {
  spec: string; title: React.ReactNode; lede: string; children: React.ReactNode;
  faq: [string, string][]; related: [string, string][];
}) {
  return (<>
    <section className="toolpage">
      <span className="spec-line">{spec}</span>
      <h1>{title}</h1>
      <p className="lede">{lede}</p>
      {children}
    </section>
    <Faq items={faq} />
    <Related links={related} />
  </>);
}
