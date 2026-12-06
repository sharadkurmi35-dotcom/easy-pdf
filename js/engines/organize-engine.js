import { baseName } from '../utils/dom.js';
import { parseRangeGroups } from '../utils/pdf-helpers.js';

export async function mergePdfs(fileEntries, onProgress = () => {}) {
  const { PDFDocument } = window.PDFLib;
  const merged = await PDFDocument.create();
  const total = fileEntries.length;

  for (let i = 0; i < total; i++) {
    onProgress(Math.round(((i + 0.5) / total) * 90), `Merging ${fileEntries[i].file.name}...`);
    const src = await PDFDocument.load(fileEntries[i].bytes, { ignoreEncryption: true });
    const indices = src.getPageIndices();
    const copied = await merged.copyPages(src, indices);
    for (const page of copied) merged.addPage(page);
  }

  onProgress(95, 'Finalizing merged PDF...');
  const outBytes = await merged.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(fileEntries[0].file.name)}_merged.pdf`,
    mime: 'application/pdf',
    pageCount: merged.getPageCount(),
    sizeBytes: outBytes.byteLength,
  };
}

export async function splitPdf(bytes, filename, { mode, rangesStr, fixedCount }, onProgress = () => {}) {
  const { PDFDocument } = window.PDFLib;
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const totalPages = src.getPageCount();
  let groups = [];

  if (mode === 'all') {
    for (let p = 1; p <= totalPages; p++) groups.push([p]);
  } else if (mode === 'fixed') {
    const step = Math.max(1, parseInt(fixedCount, 10) || 1);
    for (let start = 1; start <= totalPages; start += step) {
      const grp = [];
      for (let p = start; p < start + step && p <= totalPages; p++) grp.push(p);
      groups.push(grp);
    }
  } else {
    groups = parseRangeGroups(rangesStr, totalPages);
    if (!groups.length) throw new Error('Please enter valid page ranges (e.g. 1-2, 3-4).');
  }

  const stem = baseName(filename);
  const outputs = [];
  for (let i = 0; i < groups.length; i++) {
    onProgress(Math.round(((i + 1) / groups.length) * 88), `Creating split part ${i + 1} of ${groups.length}...`);
    const outDoc = await PDFDocument.create();
    const indices = groups[i].map((p) => p - 1);
    const copied = await outDoc.copyPages(src, indices);
    copied.forEach((pg) => outDoc.addPage(pg));
    const partBytes = await outDoc.save({ useObjectStreams: true });
    const label = groups[i].length === 1 ? `page_${groups[i][0]}` : `pages_${groups[i][0]}-${groups[i][groups[i].length - 1]}`;
    outputs.push({
      filename: `${stem}_${label}.pdf`,
      bytes: partBytes,
    });
  }

  if (outputs.length === 1) {
    return {
      blob: new Blob([outputs[0].bytes], { type: 'application/pdf' }),
      filename: outputs[0].filename,
      mime: 'application/pdf',
      summary: `1 PDF file created (${groups[0].length} pages)`,
      sizeBytes: outputs[0].bytes.byteLength,
    };
  }

  onProgress(95, 'Packaging split PDFs into ZIP...');
  const zip = new window.JSZip();
  for (const item of outputs) zip.file(item.filename, item.bytes);
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: `${stem}_split_pdfs.zip`,
    mime: 'application/zip',
    summary: `${outputs.length} PDF files packaged in ZIP`,
    sizeBytes: zipBlob.size,
  };
}

export async function removePages(bytes, filename, pagesToRemoveSet, onProgress = () => {}) {
  const { PDFDocument } = window.PDFLib;
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  const keepIndices = [];
  for (let p = 1; p <= total; p++) {
    if (!pagesToRemoveSet.has(p)) keepIndices.push(p - 1);
  }
  if (!keepIndices.length) {
    throw new Error('You cannot remove every page from the PDF.');
  }

  onProgress(55, 'Removing selected pages...');
  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(src, keepIndices);
  copied.forEach((pg) => outDoc.addPage(pg));
  const outBytes = await outDoc.save({ useObjectStreams: true });

  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_trimmed.pdf`,
    mime: 'application/pdf',
    summary: `Kept ${keepIndices.length} of ${total} pages`,
    sizeBytes: outBytes.byteLength,
  };
}

export async function extractPages(bytes, filename, selectedPages, mergeIntoOne = true, onProgress = () => {}) {
  if (!selectedPages.length) throw new Error('Select at least one page to extract.');
  const { PDFDocument } = window.PDFLib;
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const stem = baseName(filename);

  if (mergeIntoOne || selectedPages.length === 1) {
    onProgress(60, 'Extracting selected pages...');
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(src, selectedPages.map((p) => p - 1));
    copied.forEach((pg) => outDoc.addPage(pg));
    const outBytes = await outDoc.save({ useObjectStreams: true });
    return {
      blob: new Blob([outBytes], { type: 'application/pdf' }),
      filename: `${stem}_extracted.pdf`,
      mime: 'application/pdf',
      summary: `Extracted ${selectedPages.length} page(s) into 1 PDF`,
      sizeBytes: outBytes.byteLength,
    };
  }

  const zip = new window.JSZip();
  for (let i = 0; i < selectedPages.length; i++) {
    const p = selectedPages[i];
    onProgress(Math.round(((i + 1) / selectedPages.length) * 90), `Extracting page ${p}...`);
    const single = await PDFDocument.create();
    const [copied] = await single.copyPages(src, [p - 1]);
    single.addPage(copied);
    zip.file(`${stem}_page_${p}.pdf`, await single.save({ useObjectStreams: true }));
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: `${stem}_extracted_pages.zip`,
    mime: 'application/zip',
    summary: `Extracted ${selectedPages.length} separate PDFs in ZIP`,
    sizeBytes: zipBlob.size,
  };
}

export async function saveOrganizedPages(fileEntries, pageItems, onProgress = () => {}) {
  if (!pageItems.length) throw new Error('At least one page is required.');
  const { PDFDocument, degrees } = window.PDFLib;
  const loadedDocs = new Map();

  for (const entry of fileEntries) {
    loadedDocs.set(entry.id, await PDFDocument.load(entry.bytes, { ignoreEncryption: true }));
  }

  const outDoc = await PDFDocument.create();
  for (let i = 0; i < pageItems.length; i++) {
    const item = pageItems[i];
    onProgress(Math.round(((i + 1) / pageItems.length) * 92), `Assembling page ${i + 1} of ${pageItems.length}...`);
    const src = loadedDocs.get(item.fileId);
    const [copied] = await outDoc.copyPages(src, [item.pageNum - 1]);
    if (item.rotation) {
      const existing = copied.getRotation().angle || 0;
      copied.setRotation(degrees((existing + item.rotation) % 360));
    }
    outDoc.addPage(copied);
  }

  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(fileEntries[0].file.name)}_organized.pdf`,
    mime: 'application/pdf',
    summary: `Organized ${pageItems.length} pages`,
    sizeBytes: outBytes.byteLength,
  };
}

export async function rotatePdfs(fileEntries, rotationsByFile, onProgress = () => {}) {
  const { PDFDocument, degrees } = window.PDFLib;
  const results = [];

  for (let i = 0; i < fileEntries.length; i++) {
    const entry = fileEntries[i];
    onProgress(Math.round(((i + 1) / fileEntries.length) * 90), `Rotating ${entry.file.name}...`);
    const doc = await PDFDocument.load(entry.bytes, { ignoreEncryption: true });
    const angle = rotationsByFile[entry.id] || 0;
    doc.getPages().forEach((pg, idx) => {
      const pageAngle = rotationsByFile[`${entry.id}:${idx + 1}`] ?? angle;
      if (pageAngle) {
        const cur = pg.getRotation().angle || 0;
        pg.setRotation(degrees((cur + pageAngle + 360) % 360));
      }
    });
    const outBytes = await doc.save({ useObjectStreams: true });
    results.push({ filename: `${baseName(entry.file.name)}_rotated.pdf`, bytes: outBytes });
  }

  if (results.length === 1) {
    return {
      blob: new Blob([results[0].bytes], { type: 'application/pdf' }),
      filename: results[0].filename,
      mime: 'application/pdf',
      summary: 'Pages rotated successfully',
      sizeBytes: results[0].bytes.byteLength,
    };
  }

  const zip = new window.JSZip();
  results.forEach((r) => zip.file(r.filename, r.bytes));
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: 'rotated_pdfs.zip',
    mime: 'application/zip',
    summary: `${results.length} rotated PDFs in ZIP`,
    sizeBytes: zipBlob.size,
  };
}

export async function cropPdf(bytes, filename, { leftPct, topPct, rightPct, bottomPct, scope, targetPage }, onProgress = () => {}) {
  const { PDFDocument } = window.PDFLib;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();

  onProgress(60, 'Applying crop margins...');
  pages.forEach((page, idx) => {
    if (scope === 'current' && idx + 1 !== targetPage) return;
    const { width, height } = page.getSize();
    const x = width * (leftPct / 100);
    const y = height * (bottomPct / 100);
    const w = Math.max(20, width * (1 - (leftPct + rightPct) / 100));
    const h = Math.max(20, height * (1 - (topPct + bottomPct) / 100));
    page.setCropBox(x, y, w, h);
    page.setMediaBox(x, y, w, h);
  });

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_cropped.pdf`,
    mime: 'application/pdf',
    summary: scope === 'all' ? `Cropped all ${pages.length} pages` : `Cropped page ${targetPage}`,
    sizeBytes: outBytes.byteLength,
  };
}

export async function repairAndMetadataPdf(bytes, filename, { title, author, subject, keywords, stripMeta }, onProgress = () => {}) {
  const { PDFDocument } = window.PDFLib;
  onProgress(35, 'Parsing & rebuilding PDF object streams...');
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const cleanDoc = await PDFDocument.create();
  const copied = await cleanDoc.copyPages(src, src.getPageIndices());
  copied.forEach((pg) => cleanDoc.addPage(pg));

  onProgress(75, 'Updating document metadata...');
  if (stripMeta) {
    cleanDoc.setTitle('');
    cleanDoc.setAuthor('');
    cleanDoc.setSubject('');
    cleanDoc.setKeywords([]);
    cleanDoc.setProducer('Easy PDF');
    cleanDoc.setCreator('Easy PDF');
  } else {
    if (title !== undefined) cleanDoc.setTitle(title);
    if (author !== undefined) cleanDoc.setAuthor(author);
    if (subject !== undefined) cleanDoc.setSubject(subject);
    if (keywords !== undefined) {
      cleanDoc.setKeywords(keywords.split(',').map((k) => k.trim()).filter(Boolean));
    }
  }

  const outBytes = await cleanDoc.save({ useObjectStreams: true });
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(filename)}_repaired.pdf`,
    mime: 'application/pdf',
    summary: `Rebuilt ${cleanDoc.getPageCount()} pages cleanly`,
    sizeBytes: outBytes.byteLength,
  };
}
