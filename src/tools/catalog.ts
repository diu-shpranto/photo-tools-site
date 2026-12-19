// Single source of truth for the tool catalogue: homepage search +
// category sections, footer columns and the 404 index all read this.
// Order inside a category = popularity order (most-used first).
export interface ToolEntry {
  name: string;
  desc: string;
  href: string;
  /** Extra search words (Bangla + synonyms) — never shown, only matched. */
  keywords: string;
}

export interface ToolCategory {
  id: string;
  label: string;
  jp: string;
  tools: ToolEntry[];
}

export const CATEGORIES: ToolCategory[] = [
  {
    id: 'job', label: 'Job application tools', jp: '申込',
    tools: [
      { name: 'Job photo + signature', desc: 'Both form uploads together — photo and signature, one ZIP.', href: '/job-photo-and-signature', keywords: 'চাকরি আবেদন ছবি স্বাক্ষর একসাথে teletalk bpsc ntrca form' },
      { name: 'Job photo resizer', desc: '300×300 px under 100KB for Teletalk, BPSC and friends.', href: '/job-photo-resizer', keywords: 'চাকরির ছবি 300x300 আবেদন teletalk bpsc bcs ntrca admission' },
      { name: 'Signature resizer', desc: '300×80 px under 60KB, background cleaned to white.', href: '/signature-resizer', keywords: 'স্বাক্ষর সই 300x80 signature white background' },
      { name: 'Compress to 100KB', desc: 'Exact-KB compression that lands under the limit every time.', href: '/compress-image-to-100kb', keywords: '100kb ছবি কমপ্রেস size কমানো exact kb form limit' },
      { name: 'Passport size photo', desc: '45×55 or 35×45 mm with a ready-to-print sheet.', href: '/passport-size-photo-maker', keywords: 'পাসপোর্ট ছবি passport visa print sheet 45x55' },
      { name: 'Compress to 50KB', desc: 'For stricter portals with a 50KB ceiling.', href: '/compress-image-to-50kb', keywords: '50kb ছবি কমপ্রেস exact kb' },
      { name: 'Compress to 20KB', desc: 'Tiny files for the oldest portals.', href: '/compress-image-to-20kb', keywords: '20kb ছবি কমপ্রেস exact kb signature' },
      { name: 'Compress to 200KB', desc: 'Under 200KB with quality to spare — email and portal friendly.', href: '/compress-image-to-200kb', keywords: '200kb ছবি কমপ্রেস exact kb email' },
      { name: 'Compress to 500KB', desc: 'Under 500KB, near-original quality for generous limits.', href: '/compress-image-to-500kb', keywords: '500kb ছবি কমপ্রেস exact kb' },
    ],
  },
  {
    id: 'convert', label: 'Convert & compress', jp: '変換',
    tools: [
      { name: 'Batch image resizer', desc: 'Many photos at once — resize, exact-KB or convert, one ZIP.', href: '/batch-image-resizer', keywords: 'batch অনেক ছবি একসাথে bulk zip resize compress convert' },
      { name: 'Image compressor', desc: 'Batch compress with a quality slider and size readout.', href: '/image-compressor', keywords: 'compress ছবি ছোট করা quality batch' },
      { name: 'HEIC to JPG', desc: 'iPhone photos converted on your device, not a server.', href: '/heic-to-jpg', keywords: 'heic iphone ছবি jpg convert' },
      { name: 'JPG to PNG', desc: 'Bulk format conversion, no queue, no account.', href: '/jpg-to-png', keywords: 'jpg png convert format' },
      { name: 'PNG to JPG', desc: 'Heavy PNGs turned into light JPGs, in batch.', href: '/png-to-jpg', keywords: 'png jpg convert smaller' },
      { name: 'WebP converter', desc: 'To and from WebP for lighter web pages.', href: '/webp-converter', keywords: 'webp jpg png convert website' },
      { name: 'DPI converter', desc: 'Pixels to print inches/cm at 72–600 DPI, DPI written into JPG.', href: '/dpi-converter', keywords: 'dpi print size inch cm 300dpi ছাপা মাপ' },
      { name: 'Favicon generator', desc: 'Logo to favicon.ico plus every PNG size, with HTML snippet.', href: '/favicon-generator', keywords: 'favicon ico website icon logo' },
    ],
  },
  {
    id: 'edit', label: 'Image editing', jp: '編集',
    tools: [
      { name: 'Crop image', desc: 'Square, circle and ratio crops, framed your way.', href: '/crop-image', keywords: 'crop কাটা square circle ratio profile' },
      { name: 'Rotate image', desc: 'Turn sideways photos upright, flip them too.', href: '/rotate-image', keywords: 'rotate ঘোরানো flip mirror sideways' },
      { name: 'Watermark & text', desc: 'Your name or the date on the photo.', href: '/add-watermark', keywords: 'watermark নাম লেখা text stamp' },
      { name: 'Add text to photo', desc: 'Name, date or caption written on the photo.', href: '/add-text-to-photo', keywords: 'text caption নাম তারিখ লেখা' },
      { name: 'Collage maker', desc: 'Side-by-side and grid collages in seconds.', href: '/collage-maker', keywords: 'collage জোড়া grid before after' },
      { name: 'Social media sizes', desc: 'Facebook cover, profile pic, YouTube thumbnail.', href: '/social-media-image-size', keywords: 'facebook cover youtube thumbnail instagram size' },
      { name: 'Add border & padding', desc: 'White padding, thin border, exact canvas sizes.', href: '/add-border', keywords: 'border padding frame instagram সাদা কিনারা' },
      { name: 'Blur & pixelate', desc: 'Hide a face, plate or NID number before sharing.', href: '/blur-image', keywords: 'blur pixelate hide face plate nid ঝাপসা লুকানো' },
      { name: 'Brightness & contrast', desc: 'Fix dark photos and washed-out scans with sliders.', href: '/brightness-contrast', keywords: 'brightness contrast saturation dark light edit আলো' },
      { name: 'Image metadata (EXIF)', desc: 'See camera, date and GPS in your photo — download a cleaned copy.', href: '/image-metadata', keywords: 'exif metadata gps location remove privacy তথ্য' },
    ],
  },
  {
    id: 'pdf', label: 'PDF & documents', jp: '文書',
    tools: [
      { name: 'Image to PDF', desc: 'Arrange your photos, get one tidy PDF.', href: '/image-to-pdf', keywords: 'pdf বানানো photo document certificate' },
      { name: 'PDF to JPG', desc: 'Every page out as a clean, sharp image.', href: '/pdf-to-jpg', keywords: 'pdf jpg page image convert' },
      { name: 'Compress PDF', desc: 'Shrink scanned PDFs for email and form uploads.', href: '/compress-pdf', keywords: 'pdf ছোট করা compress size mb' },
      { name: 'Merge PDF', desc: 'Many PDFs into one file, in your order — page reorder too.', href: '/merge-pdf', keywords: 'pdf merge জোড়া combine reorder pages' },
      { name: 'Split PDF', desc: 'Extract page ranges, or every page as its own PDF.', href: '/split-pdf', keywords: 'pdf split extract pages আলাদা' },
      { name: 'Rotate PDF', desc: 'Turn sideways scanned pages upright, all or selected.', href: '/rotate-pdf', keywords: 'pdf rotate sideways ঘোরানো scan' },
    ],
  },
  {
    id: 'text', label: 'Text & QR', jp: '文字',
    tools: [
      { name: 'Image to text (OCR)', desc: 'Screenshot or photo to copyable text — English and Bangla.', href: '/image-to-text', keywords: 'ocr লেখা বের করা text screenshot বাংলা' },
      { name: 'QR code generator', desc: 'Link or text to a print-ready QR PNG. Reader included.', href: '/qr-code-generator', keywords: 'qr code বানানো link shop' },
    ],
  },
  {
    id: 'bn', label: 'বাংলা version', jp: 'বাং',
    tools: [
      { name: 'সব tool বাংলায়', desc: 'ছবি রিসাইজ, স্বাক্ষর রিসাইজ — মূল tool গুলো বাংলায়।', href: '/bn', keywords: 'বাংলা bangla' },
      { name: 'ছবি রিসাইজ', desc: 'চাকরির আবেদনের ছবি 300×300, 100KB-এর নিচে।', href: '/bn/job-photo-resizer', keywords: 'ছবি রিসাইজ চাকরি' },
      { name: 'স্বাক্ষর রিসাইজ', desc: 'স্বাক্ষর 300×80, 60KB-এর নিচে, সাদা background।', href: '/bn/signature-resizer', keywords: 'স্বাক্ষর রিসাইজ' },
      { name: 'ছবি কমপ্রেস 100KB', desc: 'ছবির size 100KB-এর নিচে নামান।', href: '/bn/compress-image-to-100kb', keywords: 'ছবি কমপ্রেস' },
    ],
  },
];

export const ALL_TOOLS: ToolEntry[] = CATEGORIES.flatMap(c => c.tools);

const KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '二十一', '二十二', '二十三', '二十四', '二十五', '二十六', '二十七', '二十八', '二十九', '三十',
  '三十一', '三十二', '三十三', '三十四', '三十五', '三十六', '三十七', '三十八', '三十九', '四十',
  '四十一', '四十二', '四十三', '四十四', '四十五'];
export const kanji = (i: number) => KANJI[i] ?? String(i + 1);

/** Live search: every word of the query must appear somewhere. */
export function searchTools(query: string): ToolEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return ALL_TOOLS;
  return ALL_TOOLS.filter(t => {
    const hay = `${t.name} ${t.desc} ${t.keywords} ${t.href}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}

export interface Crumb { label: string; href: string }

/**
 * Breadcrumb trail for a route (Home / Category / Tool). The same data
 * drives the visible breadcrumb and the BreadcrumbList JSON-LD, so the
 * two can never disagree. Category crumbs link to the homepage tool
 * finder section (categories have no pages of their own); the Bangla
 * category links to /bn. Home returns a single crumb (no UI shown).
 */
export function breadcrumbFor(path: string): Crumb[] {
  const clean = path.length > 1 ? path.replace(/\/$/, '') : path;
  if (clean === '/') return [{ label: 'Home', href: '/' }];
  if (clean === '/privacy') return [{ label: 'Home', href: '/' }, { label: 'Privacy', href: '/privacy' }];
  if (clean === '/about') return [{ label: 'Home', href: '/' }, { label: 'About & contact', href: '/about' }];
  if (clean === '/bn') return [{ label: 'Home', href: '/' }, { label: 'বাংলা version', href: '/bn' }];
  for (const cat of CATEGORIES) {
    const tool = cat.tools.find(t => t.href === clean);
    if (tool) {
      return [
        { label: 'Home', href: '/' },
        { label: cat.label, href: cat.id === 'bn' ? '/bn' : '/#tools' },
        { label: tool.name, href: tool.href },
      ];
    }
  }
  return [{ label: 'Home', href: '/' }];
}

/** Catalog entry + category for a tool route, or null for non-tool pages. */
export function toolFor(path: string): { tool: ToolEntry; category: ToolCategory } | null {
  const clean = path.length > 1 ? path.replace(/\/$/, '') : path;
  if (clean === '/bn') return null; // Bangla home, not a single tool
  for (const category of CATEGORIES) {
    const tool = category.tools.find(t => t.href === clean);
    if (tool) return { tool, category };
  }
  return null;
}
