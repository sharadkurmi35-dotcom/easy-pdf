import { baseName } from '../utils/dom.js';
import { buildDocxBlob, buildPptxBlob } from '../utils/ooxml-builder.js';
import { canvasToBlob, parsePageRanges } from '../utils/pdf-helpers.js';
import { extractStructuredPages, openPdfJs, renderPdfPageToCanvas } from '../utils/pdf-render.js';

export async function pdfToImages(bytes, filename, { format = 'jpeg', scale = 2.0, pagesStr = '' }, onProgress = () => {}) {
  const doc = await openPdfJs(bytes);
  const total = doc.numPages;
  const pageList = pagesStr.trim()
    ? parsePageRanges(pagesStr, total)
    : Array.from({ length: total }, (_, i) => i + 1);

  if (!pageList.length) {
    await doc.destroy();
    throw new Error('No valid pages selected.');
  }

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const ext = format === 'png' ? 'png' : 'jpg';
  const stem = baseName(filename);
  const items = [];

  for (let i = 0; i < pageList.length; i++) {
    const p = pageList[i];
    onProgress(Math.round(((i + 1) / pageList.length) * 88), `Rendering page ${p} of ${total}...`);
    const { canvas } = await renderPdfPageToCanvas(doc, p, scale);
    const blob = await canvasToBlob(canvas, mime, 0.92);
    const dataUrl = canvas.toDataURL(mime, 0.9);
    items.push({
      pageNum: p,
      filename: `${stem}_page_${p}.${ext}`,
      blob,
      dataUrl,
    });
  }
  await doc.destroy();

  if (items.length === 1) {
    return {
      blob: items[0].blob,
      filename: items[0].filename,
      mime,
      summary: `Converted page ${items[0].pageNum} to ${ext.toUpperCase()}`,
      sizeBytes: items[0].blob.size,
      gallery: items,
    };
  }

  onProgress(94, 'Creating ZIP archive of images...');
  const zip = new window.JSZip();
  items.forEach((it) => zip.file(it.filename, it.blob));
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: `${stem}_images.zip`,
    mime: 'application/zip',
    summary: `Converted ${items.length} pages to ${ext.toUpperCase()} (ZIP)`,
    sizeBytes: zipBlob.size,
    gallery: items,
  };
}

export async function pdfToWord(bytes, filename, onProgress = () => {}) {
  const pages = await extractStructuredPages(bytes, (p, total) => {
    onProgress(Math.round((p / total) * 75), `Extracting layout & text (page ${p}/${total})...`);
  });

  onProgress(85, 'Generating Word (.docx) document...');
  const docxBlob = await buildDocxBlob({ title: baseName(filename), pages });
  const totalLines = pages.reduce((acc, pg) => acc + pg.lines.length, 0);

  return {
    blob: docxBlob,
    filename: `${baseName(filename)}.docx`,
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    summary: `Extracted ${totalLines} text blocks across ${pages.length} page(s) into .docx`,
    sizeBytes: docxBlob.size,
  };
}

export async function pdfToExcel(bytes, filename, { format = 'xlsx' } = {}, onProgress = () => {}) {
  const pages = await extractStructuredPages(bytes, (p, total) => {
    onProgress(Math.round((p / total) * 75), `Detecting table rows (page ${p}/${total})...`);
  });

  onProgress(85, 'Building spreadsheet workbook...');
  const wb = window.XLSX.utils.book_new();
  let totalRows = 0;

  pages.forEach((pg) => {
    const aoa = pg.lines.map((ln) => (ln.cells && ln.cells.length ? ln.cells : [ln.text]));
    totalRows += aoa.length;
    const ws = window.XLSX.utils.aoa_to_sheet(aoa.length ? aoa : [['(No selectable text on page)']]);
    window.XLSX.utils.book_append_sheet(wb, ws, `Page_${pg.pageNum}`);
  });

  const stem = baseName(filename);
  if (format === 'csv') {
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const csvText = window.XLSX.utils.sheet_to_csv(firstSheet);
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    return {
      blob,
      filename: `${stem}.csv`,
      mime: 'text/csv',
      summary: `Exported ${totalRows} rows to CSV`,
      sizeBytes: blob.size,
    };
  }

  const outArr = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([outArr], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  return {
    blob,
    filename: `${stem}.xlsx`,
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    summary: `Created ${pages.length}-sheet Excel workbook (${totalRows} rows)`,
    sizeBytes: blob.size,
  };
}

export async function pdfToPptx(bytes, filename, onProgress = () => {}) {
  const doc = await openPdfJs(bytes);
  const total = doc.numPages;
  const slides = [];

  for (let p = 1; p <= total; p++) {
    onProgress(Math.round((p / total) * 80), `Rendering slide ${p} of ${total}...`);
    const { canvas, width, height } = await renderPdfPageToCanvas(doc, p, 2.0);
    const pngBlob = await canvasToBlob(canvas, 'image/png', 1.0);
    slides.push({
      pngBytes: new Uint8Array(await pngBlob.arrayBuffer()),
      width,
      height,
    });
  }
  await doc.destroy();

  onProgress(92, 'Packaging PowerPoint (.pptx) archive...');
  const pptxBlob = await buildPptxBlob({ slides });
  return {
    blob: pptxBlob,
    filename: `${baseName(filename)}.pptx`,
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    summary: `Created ${slides.length}-slide PowerPoint presentation`,
    sizeBytes: pptxBlob.size,
  };
}

export async function pdfToText(bytes, filename, { format = 'txt' } = {}, onProgress = () => {}) {
  const pages = await extractStructuredPages(bytes, (p, total) => {
    onProgress(Math.round((p / total) * 88), `Extracting text (page ${p}/${total})...`);
  });

  const chunks = pages.map((pg) => {
    const header = format === 'md' ? `## Page ${pg.pageNum}\n\n` : `=== Page ${pg.pageNum} ===\n\n`;
    const body = pg.lines
      .map((ln) => {
        if (format === 'md' && ln.maxFont >= 16) return `### ${ln.text}`;
        return ln.text;
      })
      .join('\n');
    return header + (body || '(No selectable text)');
  });

  const fullText = chunks.join('\n\n');
  const ext = format === 'md' ? 'md' : 'txt';
  const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
  const blob = new Blob([fullText], { type: mime });

  return {
    blob,
    filename: `${baseName(filename)}.${ext}`,
    mime,
    summary: `Extracted text from ${pages.length} page(s)`,
    sizeBytes: blob.size,
    textPreview: fullText,
  };
}
