// Single source of truth for the tool catalogue: homepage search +
// category sections, footer columns and the 404 index all read this.
// Order inside a category = popularity order (most-used first).
export interface ToolEntry {
  name: string;
  desc: string;
  href: string;
  /** Short spec shown at the right of the homepage row (may be empty). */
  tag: string;
  /** Extra search words (Bangla + synonyms) — never shown, only matched. */
  keywords: string;
}

export interface ToolCategory {
  id: string;
  label: string;
  /** Short spec shown at the right of the homepage row. */
  tools: ToolEntry[];
}

export const CATEGORIES: ToolCategory[] = [
  {
    id: 'job', label: 'Job Application',
    tools: [
      { name: 'Photo + Signature', desc: 'Both in one go. One ZIP file.', href: '/job-photo-and-signature', tag: 'ZIP', keywords: 'চাকরি আবেদন ছবি স্বাক্ষর একসাথে teletalk bpsc ntrca form kit' },
      { name: 'Job Photo', desc: '300×300 · less than 100KB. For job forms.', href: '/job-photo-resizer', tag: '300×300', keywords: 'চাকরির ছবি 300x300 আবেদন teletalk bpsc bcs ntrca admission' },
      { name: 'Signature', desc: '300×80 · less than 60KB. White back.', href: '/signature-resizer', tag: '300×80', keywords: 'স্বাক্ষর সই 300x80 signature white background' },
      { name: 'Passport Photo', desc: 'Right size + print sheet.', href: '/passport-size-photo-maker', tag: '45×55 mm', keywords: 'পাসপোর্ট ছবি passport visa print sheet 45x55' },
    ],
  },
  {
    id: 'resize', label: 'Resize & Compress',
    tools: [
      { name: 'Image Compressor', desc: 'Same look, less KB.', href: '/image-compressor', tag: 'batch', keywords: 'compress ছবি ছোট করা quality batch' },
      { name: 'Many Photos at Once', desc: 'Fix many photos together. One ZIP.', href: '/batch-image-resizer', tag: 'ZIP', keywords: 'batch অনেক ছবি একসাথে bulk zip resize compress convert' },
      { name: 'Photo Under 20KB', desc: 'Very small file. For old forms.', href: '/compress-image-to-20kb', tag: 'exact KB', keywords: '20kb ছবি কমপ্রেস exact kb signature' },
      { name: 'Photo Under 50KB', desc: 'For forms with a small limit.', href: '/compress-image-to-50kb', tag: 'exact KB', keywords: '50kb ছবি কমপ্রেস exact kb' },
      { name: 'Photo Under 100KB', desc: 'For job forms. Less than 100KB.', href: '/compress-image-to-100kb', tag: 'exact KB', keywords: '100kb ছবি কমপ্রেস size কমানো exact kb form limit' },
      { name: 'Photo Under 200KB', desc: 'Less than 200KB. Still looks good.', href: '/compress-image-to-200kb', tag: 'exact KB', keywords: '200kb ছবি কমপ্রেস exact kb email' },
      { name: 'Photo Under 500KB', desc: 'Less than 500KB. Looks like new.', href: '/compress-image-to-500kb', tag: 'exact KB', keywords: '500kb ছবি কমপ্রেস exact kb' },
      { name: 'Custom KB', desc: 'Choose your target file size. Compress to any KB you need.', href: '/compress-image-to-custom-kb', tag: 'Flexible size', keywords: 'custom kb যেকোনো kb compress to any kb target size flexible' },
      { name: 'Image Upscaler', desc: 'Make a small photo bigger.', href: '/image-upscaler', tag: '2× · 4×', keywords: 'upscale enlarge bigger ছবি বড় করা 2x 4x increase size resolution' },
    ],
  },
  {
    id: 'convert', label: 'Convert',
    tools: [
      { name: 'Format Converter', desc: 'JPG, PNG or WebP — you pick.', href: '/webp-converter', tag: 'JPG / PNG / WebP', keywords: 'jpg to png png to jpg webp converter convert format change file type' },
      { name: 'HEIC to JPG', desc: 'For iPhone photos.', href: '/heic-to-jpg', tag: 'iPhone', keywords: 'heic iphone ছবি jpg convert' },
      { name: 'Photo to PDF', desc: 'Make one PDF file.', href: '/image-to-pdf', tag: 'A4', keywords: 'pdf বানানো photo document certificate image to pdf' },
      { name: 'PDF to Photo', desc: 'Get photos from a PDF.', href: '/pdf-to-jpg', tag: 'pages', keywords: 'pdf jpg page image convert pdf to photo' },
      { name: 'Compress PDF', desc: 'For email and job forms.', href: '/compress-pdf', tag: 'smaller', keywords: 'pdf ছোট করা compress size mb' },
      { name: 'Merge PDF', desc: 'Many PDFs into one file.', href: '/merge-pdf', tag: 'pages', keywords: 'pdf merge জোড়া combine reorder pages' },
      { name: 'Split PDF', desc: 'Take out the pages you need.', href: '/split-pdf', tag: 'pages', keywords: 'pdf split extract pages আলাদা' },
      { name: 'Rotate PDF', desc: 'Make sideways pages straight.', href: '/rotate-pdf', tag: 'pages', keywords: 'pdf rotate sideways ঘোরানো scan' },
    ],
  },
  {
    id: 'edit', label: 'Edit Photo',
    tools: [
      { name: 'Crop Photo', desc: 'Cut the sides you want.', href: '/crop-image', tag: 'ratio', keywords: 'crop কাটা square circle ratio profile' },
      { name: 'Rotate Photo', desc: 'Make a sideways photo straight.', href: '/rotate-image', tag: '90°', keywords: 'rotate ঘোরানো flip mirror sideways' },
      { name: 'Add Text', desc: 'Name, date, caption or watermark.', href: '/add-text-to-photo', tag: 'text', keywords: 'text caption watermark name on photo write on photo নাম তারিখ লেখা stamp' },
      { name: 'Collage', desc: 'Put photos side by side.', href: '/collage-maker', tag: 'grid', keywords: 'collage জোড়া grid before after' },
      { name: 'Add Border', desc: 'White space or a frame round the photo.', href: '/add-border', tag: 'canvas', keywords: 'border padding frame instagram সাদা কিনারা' },
      { name: 'Blur & Hide', desc: 'Hide a face, plate or NID number.', href: '/blur-image', tag: 'privacy', keywords: 'blur pixelate hide face plate nid ঝাপসা লুকানো' },
      { name: 'Brightness Adjustment', desc: 'Fix dark or dull photos.', href: '/brightness-contrast', tag: 'sliders', keywords: 'brightness contrast saturation dark light edit আলো' },
    ],
  },
  {
    id: 'more', label: 'More Tools',
    tools: [
      { name: 'OCR — Read Text', desc: 'Get words from a photo. English + বাংলা.', href: '/image-to-text', tag: 'EN + বাংলা', keywords: 'ocr লেখা বের করা text screenshot বাংলা' },
      { name: 'QR Code', desc: 'Make a code in seconds.', href: '/qr-code-generator', tag: 'PNG', keywords: 'qr code বানানো link shop' },
      { name: 'EXIF Viewer', desc: 'See place and date in a photo. Remove them.', href: '/image-metadata', tag: 'EXIF', keywords: 'exif metadata gps location remove privacy তথ্য' },
      { name: 'Social Media Size', desc: 'Right size for FB, IG, YouTube.', href: '/social-media-image-size', tag: 'exact px', keywords: 'facebook cover youtube thumbnail instagram size social media' },
      { name: 'DPI & Print Size', desc: 'How big will it print?', href: '/dpi-converter', tag: 'print', keywords: 'dpi print size inch cm 300dpi ছাপা মাপ' },
      { name: 'Favicon Maker', desc: 'Small icon for your website.', href: '/favicon-generator', tag: '.ico', keywords: 'favicon ico website icon logo' },
    ],
  },
];

/**
 * Bangla tool pages. Kept for routes, hreflang, breadcrumbs and
 * structured data — deliberately NOT a homepage category, so no tool
 * is listed twice. The header language switcher links to them.
 */
export const BN_TOOLS: ToolEntry[] = [
  { name: 'ছবি রিসাইজ', desc: 'চাকরির আবেদনের ছবি 300×300, 100KB-এর নিচে।', href: '/bn/job-photo-resizer', tag: '300×300', keywords: 'ছবি রিসাইজ চাকরি' },
  { name: 'স্বাক্ষর রিসাইজ', desc: 'স্বাক্ষর 300×80, 60KB-এর নিচে, সাদা background।', href: '/bn/signature-resizer', tag: '300×80', keywords: 'স্বাক্ষর রিসাইজ' },
  { name: 'ছবি কমপ্রেস 100KB', desc: 'ছবির size 100KB-এর নিচে নামান।', href: '/bn/compress-image-to-100kb', tag: 'exact KB', keywords: 'ছবি কমপ্রেস' },
];

export const ALL_TOOLS: ToolEntry[] = CATEGORIES.flatMap(c => c.tools);

/**
 * SEO alias pages that share one directory entry (unified Format
 * Converter, merged Add Text/Watermark). The URLs keep working with
 * their own titles; they are not listed again on the homepage.
 */
const ALIAS_TOOLS: { tool: ToolEntry; categoryId: string }[] = [
  { categoryId: 'convert', tool: { name: 'JPG to PNG', desc: 'Change the file type.', href: '/jpg-to-png', tag: 'JPG / PNG / WebP', keywords: 'jpg png convert' } },
  { categoryId: 'convert', tool: { name: 'PNG to JPG', desc: 'Smaller file size.', href: '/png-to-jpg', tag: 'JPG / PNG / WebP', keywords: 'png jpg convert' } },
  { categoryId: 'edit', tool: { name: 'Watermark', desc: 'Your name across the photo.', href: '/add-watermark', tag: 'text', keywords: 'watermark' } },
];

/** Search-only: the hero resizer is the homepage top tool, so it has no
 *  duplicate tile — but searching "resize" must still find it. */
const SEARCH_ONLY: ToolEntry[] = [
  { name: 'Image Resize', desc: 'Exact width, height and KB. At the top of this page.', href: '/', tag: 'exact px', keywords: 'resize ছবি মাপ width height pixel exact custom size' },
];

/** Live search: every word of the query must appear somewhere. */
export function searchTools(query: string): ToolEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return ALL_TOOLS;
  return [...SEARCH_ONLY, ...ALL_TOOLS].filter(t => {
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
  const bnTool = BN_TOOLS.find(t => t.href === clean);
  if (bnTool) {
    return [
      { label: 'Home', href: '/' },
      { label: 'বাংলা', href: '/bn' },
      { label: bnTool.name, href: bnTool.href },
    ];
  }
  for (const cat of CATEGORIES) {
    const tool = cat.tools.find(t => t.href === clean);
    if (tool) {
      return [
        { label: 'Home', href: '/' },
        { label: cat.label, href: '/#tools' },
        { label: tool.name, href: tool.href },
      ];
    }
  }
  const alias = ALIAS_TOOLS.find(a => a.tool.href === clean);
  if (alias) {
    const cat = CATEGORIES.find(c => c.id === alias.categoryId)!;
    return [
      { label: 'Home', href: '/' },
      { label: cat.label, href: '/#tools' },
      { label: alias.tool.name, href: alias.tool.href },
    ];
  }
  return [{ label: 'Home', href: '/' }];
}

/** Catalog entry + category for a tool route, or null for non-tool pages. */
export function toolFor(path: string): { tool: ToolEntry; category: ToolCategory } | null {
  const clean = path.length > 1 ? path.replace(/\/$/, '') : path;
  if (clean === '/bn' || clean === '/') return null; // home pages, not a single tool
  const bnTool = BN_TOOLS.find(t => t.href === clean);
  if (bnTool) return { tool: bnTool, category: { id: 'bn', label: 'বাংলা', tools: BN_TOOLS } };
  for (const category of CATEGORIES) {
    const tool = category.tools.find(t => t.href === clean);
    if (tool) return { tool, category };
  }
  const alias = ALIAS_TOOLS.find(a => a.tool.href === clean);
  if (alias) {
    const category = CATEGORIES.find(c => c.id === alias.categoryId)!;
    return { tool: alias.tool, category };
  }
  return null;
}
