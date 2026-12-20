// Minimal PDF writer: one JPEG per page, no dependency. Framework-free.
// pageWidth/pageHeight (points) make the image fill that exact page size
// (used by PDF compress to keep the original layout); default is A4-fit.
export async function imagesToPdf(jpegs: { bytes: Uint8Array; width: number; height: number; pageWidth?: number; pageHeight?: number; fit?: boolean; marginPt?: number }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (data: Uint8Array | string) => { const b = typeof data === 'string' ? enc.encode(data) : data; chunks.push(b); length += b.length; };
  const obj = (id: number, body: string | Uint8Array) => { offsets[id] = length; push(`${id} 0 obj\n`); push(body); push('\nendobj\n'); };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const pageIds = jpegs.map((_, i) => 3 + i * 3);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${jpegs.length} >>`);
  jpegs.forEach((img, i) => {
    const pageId = pageIds[i], contentId = pageId + 1, imageId = pageId + 2;
    const pw = img.pageWidth ?? 595.28, ph = img.pageHeight ?? 841.89; // A4 points
    // fit=true: keep the photo's shape inside the chosen page (centred).
    const exact = !img.fit && img.pageWidth !== undefined && img.pageHeight !== undefined;
    const m = exact ? 0 : Math.max(0, img.marginPt ?? 0);
    const scale = Math.min((pw - 2 * m) / img.width, (ph - 2 * m) / img.height);
    const w = exact ? pw : img.width * scale, h = exact ? ph : img.height * scale;
    const x = exact ? 0 : (pw - w) / 2, y = exact ? 0 : (ph - h) / 2;
    obj(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im${i} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    const stream = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im${i} Do Q`;
    obj(contentId, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    offsets[imageId] = length;
    push(`${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
    push(img.bytes); push('\nendstream\nendobj\n');
  });
  const xrefAt = length;
  const count = 3 + jpegs.length * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}
