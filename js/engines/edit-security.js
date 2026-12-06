import { baseName, formatBytes } from '../utils/dom.js';
import { canvasToBlob, hexToRgb01, parsePageRanges } from '../utils/pdf-helpers.js';
import { openPdfJs, renderPdfPageToCanvas } from '../utils/pdf-render.js';
import { encryptPDF } from '../../vendor/pdf-encrypt-lite/index.mjs';

export async function compressPdf(bytes, filename, { level = 'recommended' }, onProgress = () => {}) {
  const { PDFDocument } = window.PDFLib;
  const origSize = bytes.byteLength;

  if (level === 'lossless') {
    onProgress(50, 'Optimizing PDF object streams & stripping unused metadata...');
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const clean = await PDFDocument.create();
    const copied = await clean.copyPages(src, src.getPageIndices());
    copied.forEach((pg) => clean.addPage(pg));
    const outBytes = await clean.save({ useObjectStreams: true, addDefaultPage: false });
    const savedPct = Math.max(0, Math.round(((origSize - outBytes.byteLength) / origSize) * 100));
    return {
      blob: new Blob([outBytes], { type: 'application/pdf' }),
      filename: `${baseName(filename)}_compressed.pdf`,
      mime: 'application/pdf',
      summary:
        outBytes.byteLength < origSize
          ? `Saved ${savedPct}% (${formatBytes(origSize)} → ${formatBytes(outBytes.byteLength)})`
          : `Optimized streams (${formatBytes(outBytes.byteLength)})`,
      sizeBytes: outBytes.byteLength,
    };
  }

  const presets = {
    extreme: { scale: 0.95, quality: 0.42 },
    recommended: { scale: 1.35, quality: 0.68 },
    less: { scale: 1.85, quality: 0.85 },
  };
  const cfg = presets[level] || presets.recommended;

  const pdfJsDoc = await openPdfJs(bytes);
  const total = pdfJsDoc.numPages;
  const outDoc = await PDFDocument.create();

  for (let p = 1; p <= total; p++) {
    onProgress(Math.round((p / total) * 88), `Compressing page ${p} of ${total}...`);
    const { canvas, pdfWidth, pdfHeight } = await renderPdfPageToCanvas(pdfJsDoc, p, cfg.scale);
    const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', cfg.quality);
    const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
    const img = await outDoc.embedJpg(jpgBytes);
    const page = outDoc.addPage([pdfWidth, pdfHeight]);
    page.drawImage(img, { x: 0, y: 0, width: pdfWidth, height: pdfHeight });
  }
  await pdfJsDoc.destroy();

  onProgress(95, 'Saving compressed PDF...');
  const compressedBytes = await outDoc.save({ useObjectStreams: true });
  const finalBytes = compressedBytes.byteLength <= origSize ? compressedBytes : bytes;
  const savedPct = Math.max(0, Math.round(((origSize - finalBytes.byteLength) / origSize) * 100));

  return {
    blob: new Blob([finalBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_compressed.pdf`,
    mime: 'application/pdf',
    summary:
      compressedBytes.byteLength <= origSize
        ? `Saved ${savedPct}% (${formatBytes(origSize)} → ${formatBytes(finalBytes.byteLength)})`
        : `Already compact! Kept original smaller file (${formatBytes(origSize)})`,
    sizeBytes: finalBytes.byteLength,
  };
}

export async function addWatermark(bytes, filename, options, onProgress = () => {}) {
  const { PDFDocument, StandardFonts, degrees } = window.PDFLib;
  const {
    mode = 'text',
    text = 'CONFIDENTIAL',
    fontSize = 44,
    color = '#4F46E5',
    opacity = 0.35,
    rotation = -35,
    position = 'middle-center',
    tile = false,
    pagesStr = '',
    imageDataUrl = null,
    imageScale = 0.35,
  } = options;

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const targetPages = pagesStr.trim()
    ? new Set(parsePageRanges(pagesStr, pages.length))
    : new Set(pages.map((_, i) => i + 1));

  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const pdfColor = hexToRgb01(color);

  let embeddedImg = null;
  if (mode === 'image' && imageDataUrl) {
    const imgBytes = new Uint8Array(await (await fetch(imageDataUrl)).arrayBuffer());
    embeddedImg = imageDataUrl.includes('image/png')
      ? await doc.embedPng(imgBytes)
      : await doc.embedJpg(imgBytes);
  }

  for (let i = 0; i < pages.length; i++) {
    if (!targetPages.has(i + 1)) continue;
    onProgress(Math.round(((i + 1) / pages.length) * 90), `Watermarking page ${i + 1} of ${pages.length}...`);
    const page = pages[i];
    const { width, height } = page.getSize();

    if (mode === 'image' && embeddedImg) {
      const dw = width * imageScale;
      const dh = (embeddedImg.height / embeddedImg.width) * dw;
      const coords = computeAnchorCoords(position, width, height, dw, dh, 32);
      page.drawImage(embeddedImg, {
        x: coords.x,
        y: coords.y,
        width: dw,
        height: dh,
        opacity,
        rotate: degrees(rotation),
      });
    } else {
      const sz = parseInt(fontSize, 10) || 40;
      const txtW = font.widthOfTextAtSize(text, sz);
      if (tile) {
        for (let ty = 80; ty < height; ty += 170) {
          for (let tx = 40; tx < width; tx += Math.max(180, txtW + 60)) {
            page.drawText(text, {
              x: tx,
              y: ty,
              size: sz,
              font,
              color: pdfColor,
              opacity,
              rotate: degrees(rotation),
            });
          }
        }
      } else {
        const coords = computeAnchorCoords(position, width, height, txtW, sz, 40);
        page.drawText(text, {
          x: coords.x,
          y: coords.y,
          size: sz,
          font,
          color: pdfColor,
          opacity,
          rotate: degrees(rotation),
        });
      }
    }
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_watermarked.pdf`,
    mime: 'application/pdf',
    summary: `Watermark applied to ${targetPages.size} page(s)`,
    sizeBytes: outBytes.byteLength,
  };
}

function computeAnchorCoords(pos, pageW, pageH, boxW, boxH, pad = 36) {
  const [v, h] = (pos || 'middle-center').split('-');
  let x = (pageW - boxW) / 2;
  let y = (pageH - boxH) / 2;
  if (h === 'left') x = pad;
  if (h === 'right') x = Math.max(pad, pageW - boxW - pad);
  if (v === 'top') y = Math.max(pad, pageH - boxH - pad);
  if (v === 'bottom') y = pad;
  return { x, y };
}

export async function addPageNumbers(bytes, filename, options, onProgress = () => {}) {
  const { PDFDocument, StandardFonts } = window.PDFLib;
  const {
    position = 'bottom-center',
    format = 'n',
    startNum = 1,
    skipFirst = false,
    margin = 28,
    fontSize = 11,
    color = '#33333B',
  } = options;

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const total = pages.length;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pdfColor = hexToRgb01(color);
  const start = parseInt(startNum, 10) || 1;
  const pad = parseInt(margin, 10) || 28;
  const sz = parseInt(fontSize, 10) || 11;

  for (let i = 0; i < total; i++) {
    onProgress(Math.round(((i + 1) / total) * 90), `Numbering page ${i + 1} of ${total}...`);
    if (skipFirst && i === 0) continue;
    const page = pages[i];
    const { width, height } = page.getSize();
    const n = start + (skipFirst ? i - 1 : i);
    const displayTotal = start + (skipFirst ? total - 2 : total - 1);

    let label = `${n}`;
    if (format === 'page-n') label = `Page ${n}`;
    else if (format === 'n-of-m') label = `${n} / ${displayTotal}`;
    else if (format === 'page-n-of-m') label = `Page ${n} of ${displayTotal}`;

    const tw = font.widthOfTextAtSize(label, sz);
    const { x, y } = computeAnchorCoords(position, width, height, tw, sz, pad);
    page.drawText(label, { x, y, size: sz, font, color: pdfColor });
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_numbered.pdf`,
    mime: 'application/pdf',
    summary: `Added page numbers to ${skipFirst ? total - 1 : total} page(s)`,
    sizeBytes: outBytes.byteLength,
  };
}

export async function applySignature(bytes, filename, placements, onProgress = () => {}) {
  if (!placements.length) throw new Error('Place at least one signature on the document first.');
  const { PDFDocument } = window.PDFLib;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    onProgress(Math.round(((i + 1) / placements.length) * 90), `Embedding signature ${i + 1}...`);
    const imgBytes = new Uint8Array(await (await fetch(p.dataUrl)).arrayBuffer());
    const embedded = p.dataUrl.includes('image/png')
      ? await doc.embedPng(imgBytes)
      : await doc.embedJpg(imgBytes);

    const targetList = p.allPages ? pages : [pages[p.pageNum - 1]].filter(Boolean);
    for (const page of targetList) {
      const { width, height } = page.getSize();
      const dw = width * p.wPct;
      const dh = height * p.hPct;
      const dx = width * p.xPct;
      const dy = height * (1 - p.yPct - p.hPct);
      page.drawImage(embedded, { x: dx, y: dy, width: dw, height: dh });
    }
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_signed.pdf`,
    mime: 'application/pdf',
    summary: 'Digital signature embedded into PDF',
    sizeBytes: outBytes.byteLength,
  };
}

export async function applyAnnotations(bytes, filename, annotations, onProgress = () => {}) {
  if (!annotations.length) throw new Error('Add at least one text, highlight, shape, or drawing first.');
  const { PDFDocument, StandardFonts } = window.PDFLib;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);

  for (let i = 0; i < annotations.length; i++) {
    const ann = annotations[i];
    onProgress(Math.round(((i + 1) / annotations.length) * 90), `Applying annotation ${i + 1}...`);
    const page = pages[ann.pageNum - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    const col = hexToRgb01(ann.color || '#4F46E5');

    if (ann.type === 'text') {
      const sz = ann.fontSize || 16;
      const dx = width * ann.xPct;
      const dy = height * (1 - ann.yPct) - sz;
      page.drawText(ann.text || 'Text', { x: dx, y: dy, size: sz, font, color: col });
    } else if (ann.type === 'rect' || ann.type === 'highlight') {
      const dw = width * ann.wPct;
      const dh = height * ann.hPct;
      const dx = width * ann.xPct;
      const dy = height * (1 - ann.yPct - ann.hPct);
      page.drawRectangle({
        x: dx,
        y: dy,
        width: dw,
        height: dh,
        color: ann.type === 'highlight' ? col : undefined,
        opacity: ann.type === 'highlight' ? 0.32 : 1,
        borderColor: ann.type === 'rect' ? col : undefined,
        borderWidth: ann.type === 'rect' ? 2 : 0,
      });
    } else if (ann.type === 'freehand' && ann.points?.length > 1) {
      for (let k = 1; k < ann.points.length; k++) {
        const p1 = ann.points[k - 1];
        const p2 = ann.points[k];
        page.drawLine({
          start: { x: width * p1.xPct, y: height * (1 - p1.yPct) },
          end: { x: width * p2.xPct, y: height * (1 - p2.yPct) },
          thickness: ann.strokeWidth || 2.5,
          color: col,
        });
      }
    }
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_edited.pdf`,
    mime: 'application/pdf',
    summary: `Saved ${annotations.length} annotation(s) onto PDF`,
    sizeBytes: outBytes.byteLength,
  };
}

/**
 * True permanent redaction: rasterizes pages containing redaction boxes and paints
 * solid black rectangles over the image pixels so hidden text cannot be copied.
 */
export async function redactPdf(bytes, filename, redactionBoxes, onProgress = () => {}) {
  if (!redactionBoxes.length) throw new Error('Draw at least one redaction box over sensitive content.');
  const { PDFDocument } = window.PDFLib;
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pdfJsDoc = await openPdfJs(bytes);
  const outDoc = await PDFDocument.create();
  const total = srcDoc.getPageCount();

  const byPage = new Map();
  for (const box of redactionBoxes) {
    if (!byPage.has(box.pageNum)) byPage.set(box.pageNum, []);
    byPage.get(box.pageNum).push(box);
  }

  for (let p = 1; p <= total; p++) {
    onProgress(Math.round((p / total) * 90), `Redacting page ${p} of ${total}...`);
    if (!byPage.has(p)) {
      const [copied] = await outDoc.copyPages(srcDoc, [p - 1]);
      outDoc.addPage(copied);
      continue;
    }

    const { canvas, pdfWidth, pdfHeight } = await renderPdfPageToCanvas(pdfJsDoc, p, 2.0);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000000';
    for (const r of byPage.get(p)) {
      ctx.fillRect(
        r.xPct * canvas.width,
        r.yPct * canvas.height,
        r.wPct * canvas.width,
        r.hPct * canvas.height
      );
    }
    const pngBlob = await canvasToBlob(canvas, 'image/png', 1.0);
    const embedded = await outDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
    const page = outDoc.addPage([pdfWidth, pdfHeight]);
    page.drawImage(embedded, { x: 0, y: 0, width: pdfWidth, height: pdfHeight });
  }

  await pdfJsDoc.destroy();
  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_redacted.pdf`,
    mime: 'application/pdf',
    summary: `Permanently redacted ${redactionBoxes.length} region(s) across ${byPage.size} page(s)`,
    sizeBytes: outBytes.byteLength,
  };
}

export async function protectPdf(bytes, filename, { userPassword, ownerPassword, permissions }, onProgress = () => {}) {
  if (!userPassword) throw new Error('Please enter a password to protect this PDF.');
  onProgress(40, 'Encrypting PDF with RC4 128-bit security handler...');

  const encryptedBytes = await encryptPDF(bytes, userPassword, {
    ownerPassword: ownerPassword || userPassword,
    allowPrinting: permissions.allowPrinting,
    allowCopying: permissions.allowCopying,
    allowModifying: permissions.allowModifying,
    allowAnnotating: permissions.allowAnnotating,
    allowHighQualityPrint: permissions.allowPrinting,
    allowFillingForms: true,
    allowExtraction: permissions.allowCopying,
    allowAssembly: permissions.allowModifying,
  });

  onProgress(95, 'Finalizing encrypted PDF...');
  return {
    blob: new Blob([encryptedBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_protected.pdf`,
    mime: 'application/pdf',
    summary: 'Protected with 128-bit password encryption',
    sizeBytes: encryptedBytes.byteLength,
  };
}

export async function unlockPdf(bytes, filename, password, onProgress = () => {}) {
  if (!password) throw new Error('Enter the current password of the locked PDF.');
  onProgress(25, 'Verifying password & decrypting PDF...');
  let pdfJsDoc;
  try {
    pdfJsDoc = await openPdfJs(bytes, password);
  } catch (err) {
    throw new Error('Incorrect password or unsupported encryption.');
  }

  const { PDFDocument } = window.PDFLib;
  const outDoc = await PDFDocument.create();
  const total = pdfJsDoc.numPages;

  for (let p = 1; p <= total; p++) {
    onProgress(Math.round(25 + (p / total) * 68), `Rebuilding unlocked page ${p} of ${total}...`);
    const { canvas, pdfWidth, pdfHeight } = await renderPdfPageToCanvas(pdfJsDoc, p, 2.0);
    const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
    const embedded = await outDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
    const page = outDoc.addPage([pdfWidth, pdfHeight]);
    page.drawImage(embedded, { x: 0, y: 0, width: pdfWidth, height: pdfHeight });
  }
  await pdfJsDoc.destroy();

  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_unlocked.pdf`,
    mime: 'application/pdf',
    summary: `Password removed across ${total} page(s)`,
    sizeBytes: outBytes.byteLength,
  };
}

async function ensureTesseract() {
  if (window.Tesseract) return window.Tesseract;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Failed to load Tesseract.js OCR engine from CDN.'));
    document.head.appendChild(script);
  });
  return window.Tesseract;
}

export async function ocrPdf(bytes, filename, { lang = 'eng', outputMode = 'searchable-pdf' }, onProgress = () => {}) {
  onProgress(10, 'Loading OCR engine (Tesseract.js)...');
  const Tesseract = await ensureTesseract();
  const pdfJsDoc = await openPdfJs(bytes);
  const total = pdfJsDoc.numPages;
  const worker = await Tesseract.createWorker(lang);

  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const outDoc = await PDFDocument.create();
  const font = await outDoc.embedFont(StandardFonts.Helvetica);
  const extractedPages = [];

  for (let p = 1; p <= total; p++) {
    onProgress(Math.round(15 + ((p - 1) / total) * 75), `Recognizing text on page ${p} of ${total}...`);
    const scale = 2.0;
    const { canvas, pdfWidth, pdfHeight } = await renderPdfPageToCanvas(pdfJsDoc, p, scale);
    const result = await worker.recognize(canvas);
    const pageText = (result.data.text || '').trim();
    extractedPages.push(`=== Page ${p} ===\n${pageText}`);

    if (outputMode === 'searchable-pdf') {
      const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', 0.88);
      const embedded = await outDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
      const page = outDoc.addPage([pdfWidth, pdfHeight]);
      page.drawImage(embedded, { x: 0, y: 0, width: pdfWidth, height: pdfHeight });

      // Invisible selectable text layer aligned by bounding boxes
      const words = result.data.words || [];
      for (const w of words) {
        if (!w.text || !w.bbox) continue;
        const safeText = w.text.replace(/[^\x20-\x7E]/g, ' ').trim();
        if (!safeText) continue;
        const x = (w.bbox.x0 / canvas.width) * pdfWidth;
        const boxH = ((w.bbox.y1 - w.bbox.y0) / canvas.height) * pdfHeight;
        const y = pdfHeight - (w.bbox.y1 / canvas.height) * pdfHeight;
        const sz = Math.max(6, Math.min(42, boxH * 0.85));
        try {
          page.drawText(safeText, { x, y, size: sz, font, color: rgb(0, 0, 0), opacity: 0.001 });
        } catch (_) {
          // Ignore non-WinAnsi glyphs in invisible PDF layer
        }
      }
    }
  }

  await worker.terminate();
  await pdfJsDoc.destroy();

  const fullText = extractedPages.join('\n\n');
  if (outputMode === 'txt') {
    const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
    return {
      blob,
      filename: `${baseName(filename)}_ocr.txt`,
      mime: 'text/plain',
      summary: `OCR extracted text from ${total} page(s)`,
      sizeBytes: blob.size,
      textPreview: fullText,
    };
  }

  onProgress(95, 'Saving searchable PDF...');
  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_ocr_searchable.pdf`,
    mime: 'application/pdf',
    summary: `Created searchable PDF (${total} page(s) recognized)`,
    sizeBytes: outBytes.byteLength,
    textPreview: fullText,
  };
}
