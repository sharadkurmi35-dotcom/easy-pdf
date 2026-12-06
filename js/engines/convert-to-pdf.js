import { baseName } from '../utils/dom.js';
import { getPageSizeDims } from '../utils/pdf-helpers.js';

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Unable to decode image: ${file.name}`));
    };
    img.src = url;
  });
}

async function imageToJpegBytes(file) {
  const img = await loadImageElement(file);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: canvas.width,
    height: canvas.height,
  };
}

export async function imagesToPdf(fileEntries, { pageSize = 'a4', orientation = 'auto', margin = 20, mergeAll = true }, onProgress = () => {}) {
  const { PDFDocument } = window.PDFLib;
  const marginPt = parseInt(margin, 10) || 0;

  const buildSingle = async (entries) => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < entries.length; i++) {
      onProgress(Math.round(((i + 1) / entries.length) * 90), `Embedding image ${i + 1} of ${entries.length}...`);
      const { bytes, width, height } = await imageToJpegBytes(entries[i].file);
      const embedded = await doc.embedJpg(bytes);

      let pw, ph;
      if (pageSize === 'fit') {
        pw = width + marginPt * 2;
        ph = height + marginPt * 2;
      } else {
        const autoOrient = orientation === 'auto' ? (width > height ? 'landscape' : 'portrait') : orientation;
        [pw, ph] = getPageSizeDims(pageSize, autoOrient);
      }

      const page = doc.addPage([pw, ph]);
      const availW = Math.max(20, pw - marginPt * 2);
      const availH = Math.max(20, ph - marginPt * 2);
      const scale = Math.min(availW / width, availH / height);
      const dw = width * scale;
      const dh = height * scale;
      page.drawImage(embedded, {
        x: (pw - dw) / 2,
        y: (ph - dh) / 2,
        width: dw,
        height: dh,
      });
    }
    return await doc.save({ useObjectStreams: true });
  };

  if (mergeAll || fileEntries.length === 1) {
    const outBytes = await buildSingle(fileEntries);
    return {
      blob: new Blob([outBytes], { type: 'application/pdf' }),
      filename: `${baseName(fileEntries[0].file.name)}_images.pdf`,
      mime: 'application/pdf',
      summary: `Combined ${fileEntries.length} image(s) into PDF`,
      sizeBytes: outBytes.byteLength,
    };
  }

  const zip = new window.JSZip();
  for (let i = 0; i < fileEntries.length; i++) {
    const outBytes = await buildSingle([fileEntries[i]]);
    zip.file(`${baseName(fileEntries[i].file.name)}.pdf`, outBytes);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: 'images_to_pdf.zip',
    mime: 'application/zip',
    summary: `Created ${fileEntries.length} PDFs in ZIP`,
    sizeBytes: zipBlob.size,
  };
}

/**
 * Clean vector multi-page PDF renderer from HTML string using jsPDF.
 */
export function renderHtmlToJsPdf(htmlString, { pageSize = 'a4', orientation = 'portrait', margin = 42 } = {}) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({
    orientation,
    unit: 'pt',
    format: pageSize === 'letter' ? 'letter' : 'a4',
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const maxW = pageW - margin * 2;
  let y = margin;

  const ensureSpace = (needed = 22) => {
    if (y + needed > pageH - margin) {
      doc.addPage();
      y = margin;
    }
  };

  const parser = new DOMParser();
  const parsed = parser.parseFromString(`<div>${htmlString}</div>`, 'text/html');
  const root = parsed.body.firstChild;

  const drawWrappedText = (text, { size = 11, bold = false, italic = false, color = [35, 38, 46], indent = 0, lineGap = 1.42, spaceAfter = 8 } = {}) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return;
    doc.setFont('helvetica', bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(clean, Math.max(60, maxW - indent));
    const step = size * lineGap;
    for (const ln of lines) {
      ensureSpace(step);
      doc.text(ln, margin + indent, y + size * 0.85);
      y += step;
    }
    y += spaceAfter;
  };

  const walkTable = (tableEl) => {
    const rows = Array.from(tableEl.querySelectorAll('tr'));
    if (!rows.length) return;
    y += 4;
    for (let r = 0; r < rows.length; r++) {
      const cells = Array.from(rows[r].querySelectorAll('th, td'));
      if (!cells.length) continue;
      const isHeader = r === 0 && rows[r].querySelector('th');
      const colW = maxW / cells.length;
      const wrappedCols = cells.map((c) => {
        doc.setFont('helvetica', isHeader ? 'bold' : 'normal');
        doc.setFontSize(9.5);
        return doc.splitTextToSize(c.textContent.replace(/\s+/g, ' ').trim() || ' ', Math.max(24, colW - 10));
      });
      const maxLines = Math.max(1, ...wrappedCols.map((w) => w.length));
      const rowH = maxLines * 13 + 10;
      ensureSpace(rowH);

      for (let c = 0; c < cells.length; c++) {
        const cx = margin + c * colW;
        if (isHeader) {
          doc.setFillColor(240, 242, 247);
          doc.rect(cx, y, colW, rowH, 'FD');
        } else {
          doc.setDrawColor(210, 214, 224);
          doc.rect(cx, y, colW, rowH, 'S');
        }
        doc.setFont('helvetica', isHeader ? 'bold' : 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(31, 35, 45);
        wrappedCols[c].forEach((txt, li) => {
          doc.text(txt, cx + 5, y + 13 + li * 13);
        });
      }
      y += rowH;
    }
    y += 10;
  };

  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent.trim();
      if (t) drawWrappedText(t);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toLowerCase();

    if (tag === 'h1') {
      drawWrappedText(node.textContent, { size: 20, bold: true, color: [22, 24, 34], spaceAfter: 10 });
    } else if (tag === 'h2') {
      drawWrappedText(node.textContent, { size: 16, bold: true, color: [30, 34, 46], spaceAfter: 8 });
    } else if (tag === 'h3' || tag === 'h4') {
      drawWrappedText(node.textContent, { size: 13, bold: true, color: [45, 50, 62], spaceAfter: 6 });
    } else if (tag === 'p') {
      drawWrappedText(node.textContent, { size: 11, spaceAfter: 8 });
    } else if (tag === 'blockquote') {
      drawWrappedText(`"${node.textContent.trim()}"`, { size: 11, italic: true, indent: 16, color: [85, 90, 105], spaceAfter: 10 });
    } else if (tag === 'pre' || tag === 'code') {
      drawWrappedText(node.textContent, { size: 9.5, indent: 10, color: [55, 65, 81], spaceAfter: 8 });
    } else if (tag === 'li') {
      drawWrappedText(`•  ${node.textContent}`, { size: 11, indent: 14, spaceAfter: 4 });
    } else if (tag === 'table') {
      walkTable(node);
    } else if (tag === 'hr') {
      ensureSpace(16);
      doc.setDrawColor(215, 218, 226);
      doc.line(margin, y + 4, pageW - margin, y + 4);
      y += 14;
    } else {
      Array.from(node.childNodes).forEach(walk);
    }
  };

  Array.from(root.childNodes).forEach(walk);
  return doc;
}

export function markdownToSimpleHtml(md = '') {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    if (line.startsWith('### ')) out.push(`<h3>${line.slice(4)}</h3>`);
    else if (line.startsWith('## ')) out.push(`<h2>${line.slice(3)}</h2>`);
    else if (line.startsWith('# ')) out.push(`<h1>${line.slice(2)}</h1>`);
    else if (line.startsWith('- ') || line.startsWith('* ')) out.push(`<li>${line.slice(2)}</li>`);
    else if (line.startsWith('> ')) out.push(`<blockquote>${line.slice(2)}</blockquote>`);
    else if (line === '---') out.push('<hr/>');
    else out.push(`<p>${line}</p>`);
  }
  return out.join('\n');
}

export async function wordToPdf(file, onProgress = () => {}) {
  const name = file.name.toLowerCase();
  let html = '';

  if (name.endsWith('.docx')) {
    onProgress(40, 'Converting Word DOCX structure...');
    const buf = await file.arrayBuffer();
    const res = await window.mammoth.convertToHtml({ arrayBuffer: buf });
    html = res.value || '<p>(Empty document)</p>';
  } else {
    onProgress(40, 'Reading text document...');
    const txt = await file.text();
    html = name.endsWith('.md') ? markdownToSimpleHtml(txt) : txt.split(/\n+/).map((p) => `<p>${p}</p>`).join('');
  }

  onProgress(80, 'Rendering PDF pages...');
  const doc = renderHtmlToJsPdf(html, { pageSize: 'a4', orientation: 'portrait', margin: 44 });
  const outBytes = doc.output('arraybuffer');
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(file.name)}.pdf`,
    mime: 'application/pdf',
    summary: `Converted to ${doc.getNumberOfPages()}-page PDF`,
    sizeBytes: outBytes.byteLength,
    previewHtml: html,
  };
}

export async function excelToPdf(file, { orientation = 'landscape', sheetChoice = '__all__' } = {}, onProgress = () => {}) {
  onProgress(35, 'Parsing spreadsheet workbook...');
  const buf = await file.arrayBuffer();
  const wb = window.XLSX.read(buf, { type: 'array' });
  const names = sheetChoice === '__all__' ? wb.SheetNames : [sheetChoice].filter((n) => wb.SheetNames.includes(n));
  if (!names.length) throw new Error('No sheets found in workbook.');

  let html = '';
  for (const sName of names) {
    const ws = wb.Sheets[sName];
    const rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    html += `<h2>${sName}</h2>`;
    if (!rows.length) {
      html += '<p>(Empty sheet)</p>';
      continue;
    }
    html += '<table>';
    rows.slice(0, 300).forEach((row, rIdx) => {
      const tag = rIdx === 0 ? 'th' : 'td';
      html += '<tr>' + row.slice(0, 14).map((cell) => `<${tag}>${String(cell ?? '')}</${tag}>`).join('') + '</tr>';
    });
    html += '</table>';
  }

  onProgress(80, 'Formatting spreadsheet tables into PDF...');
  const doc = renderHtmlToJsPdf(html, { pageSize: 'a4', orientation, margin: 32 });
  const outBytes = doc.output('arraybuffer');
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(file.name)}.pdf`,
    mime: 'application/pdf',
    summary: `Converted ${names.length} sheet(s) into ${doc.getNumberOfPages()} PDF page(s)`,
    sizeBytes: outBytes.byteLength,
  };
}

export async function pptToPdf(file, onProgress = () => {}) {
  onProgress(30, 'Extracting PowerPoint slides...');
  const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
  const slideKeys = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));

  if (!slideKeys.length) throw new Error('No slides found inside PPTX archive.');

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: [842, 474] }); // 16:9
  const parser = new DOMParser();

  for (let i = 0; i < slideKeys.length; i++) {
    onProgress(Math.round(35 + ((i + 1) / slideKeys.length) * 60), `Rendering slide ${i + 1} of ${slideKeys.length}...`);
    if (i > 0) doc.addPage([842, 474], 'landscape');

    // Slide card styling
    doc.setFillColor(248, 249, 253);
    doc.rect(0, 0, 842, 474, 'F');
    doc.setFillColor(79, 70, 229);
    doc.rect(0, 0, 842, 8, 'F');

    const xmlText = await zip.files[slideKeys[i]].async('text');
    const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
    const paragraphs = Array.from(xmlDoc.getElementsByTagNameNS('*', 'p'));
    const lines = paragraphs
      .map((p) =>
        Array.from(p.getElementsByTagNameNS('*', 't'))
          .map((t) => t.textContent)
          .join('')
          .trim()
      )
      .filter(Boolean);

    let y = 56;
    if (!lines.length) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(16);
      doc.setTextColor(120, 125, 140);
      doc.text(`Slide ${i + 1}`, 48, 80);
    } else {
      lines.forEach((txt, idx) => {
        if (y > 430) return;
        const isTitle = idx === 0;
        doc.setFont('helvetica', isTitle ? 'bold' : 'normal');
        doc.setFontSize(isTitle ? 22 : 14);
        doc.setTextColor(isTitle ? 25 : 55, isTitle ? 28 : 60, isTitle ? 38 : 72);
        const wrapped = doc.splitTextToSize(isTitle ? txt : `•  ${txt}`, 740);
        for (const w of wrapped) {
          if (y > 435) break;
          doc.text(w, isTitle ? 48 : 58, y);
          y += isTitle ? 30 : 21;
        }
        y += isTitle ? 12 : 6;
      });
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(140, 145, 158);
    doc.text(`Slide ${i + 1} / ${slideKeys.length}`, 760, 456);
  }

  const outBytes = doc.output('arraybuffer');
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(file.name)}.pdf`,
    mime: 'application/pdf',
    summary: `Converted ${slideKeys.length} slides to PDF`,
    sizeBytes: outBytes.byteLength,
  };
}

export async function htmlOrMarkdownToPdf(content, { inputType = 'html', pageSize = 'a4', orientation = 'portrait', margin = 40 }, onProgress = () => {}) {
  onProgress(50, 'Formatting document layout...');
  const html = inputType === 'markdown' ? markdownToSimpleHtml(content) : content;
  const doc = renderHtmlToJsPdf(html, { pageSize, orientation, margin: parseInt(margin, 10) || 40 });
  const outBytes = doc.output('arraybuffer');
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: 'document_converted.pdf',
    mime: 'application/pdf',
    summary: `Generated ${doc.getNumberOfPages()}-page PDF`,
    sizeBytes: outBytes.byteLength,
  };
}
