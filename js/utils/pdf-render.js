let workerConfigured = false;

function ensurePdfJs() {
  const lib = window.pdfjsLib;
  if (!lib) throw new Error('PDF.js library did not load.');
  if (!workerConfigured) {
    lib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js';
    workerConfigured = true;
  }
  return lib;
}

export async function openPdfJs(bytes, password = undefined) {
  const pdfjs = ensurePdfJs();
  const copy = new Uint8Array(bytes);
  const task = pdfjs.getDocument({
    data: copy,
    password: password || undefined,
  });
  return await task.promise;
}

export async function getPdfPageCount(bytes) {
  const doc = await openPdfJs(bytes);
  const count = doc.numPages;
  await doc.destroy();
  return count;
}

export async function renderPdfPageToCanvas(pdfDoc, pageNum, scale = 1.5, existingCanvas = null) {
  const page = await pdfDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  const canvas = existingCanvas || document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return {
    canvas,
    width: viewport.width,
    height: viewport.height,
    pdfWidth: page.view[2] - page.view[0],
    pdfHeight: page.view[3] - page.view[1],
  };
}

export async function renderSingleThumbnail(bytes, pageNum = 1, scale = 0.45) {
  const doc = await openPdfJs(bytes);
  const { canvas } = await renderPdfPageToCanvas(doc, Math.min(pageNum, doc.numPages), scale);
  const url = canvas.toDataURL('image/jpeg', 0.8);
  const numPages = doc.numPages;
  await doc.destroy();
  return { dataUrl: url, numPages };
}

export async function renderAllThumbnails(bytes, maxPages = 60, scale = 0.42, onItem = null) {
  const doc = await openPdfJs(bytes);
  const total = doc.numPages;
  const limit = Math.min(total, maxPages);
  const thumbs = [];
  for (let p = 1; p <= limit; p++) {
    const { canvas } = await renderPdfPageToCanvas(doc, p, scale);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    const entry = { pageNum: p, dataUrl };
    thumbs.push(entry);
    if (onItem) onItem(entry, p, limit, total);
  }
  await doc.destroy();
  return { totalPages: total, thumbs };
}

/**
 * Extracts text grouped by visual lines and columns per page.
 */
export async function extractStructuredPages(bytes, onProgress = null) {
  const doc = await openPdfJs(bytes);
  const total = doc.numPages;
  const pages = [];

  for (let p = 1; p <= total; p++) {
    if (onProgress) onProgress(p, total);
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items
      .filter((it) => typeof it.str === 'string' && it.str.trim().length > 0)
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        h: Math.abs(it.transform[0]) || Math.abs(it.transform[3]) || 12,
        w: it.width || 0,
      }));

    // Sort top-to-bottom (descending Y in PDF coords), then left-to-right (ascending X)
    items.sort((a, b) => {
      if (Math.abs(a.y - b.y) > 4.5) return b.y - a.y;
      return a.x - b.x;
    });

    const lines = [];
    for (const item of items) {
      const lastLine = lines[lines.length - 1];
      if (lastLine && Math.abs(lastLine.y - item.y) <= Math.max(4.5, item.h * 0.45)) {
        lastLine.items.push(item);
      } else {
        lines.push({ y: item.y, maxFont: item.h, items: [item] });
      }
    }

    for (const ln of lines) {
      ln.items.sort((a, b) => a.x - b.x);
      ln.maxFont = Math.max(...ln.items.map((i) => i.h));
      // Build spaced text + column cells split on large X gaps
      let text = '';
      const cells = [];
      let currentCell = '';
      let prevEnd = null;
      for (const it of ln.items) {
        if (prevEnd !== null) {
          const gap = it.x - prevEnd;
          if (gap > Math.max(18, it.h * 1.4)) {
            cells.push(currentCell.trim());
            currentCell = it.str;
            text += '   ' + it.str;
          } else if (gap > 2.2) {
            currentCell += ' ' + it.str;
            text += ' ' + it.str;
          } else {
            currentCell += it.str;
            text += it.str;
          }
        } else {
          currentCell = it.str;
          text = it.str;
        }
        prevEnd = it.x + it.w;
      }
      if (currentCell.trim()) cells.push(currentCell.trim());
      ln.text = text.trim();
      ln.cells = cells;
    }

    pages.push({ pageNum: p, lines });
  }

  await doc.destroy();
  return pages;
}
