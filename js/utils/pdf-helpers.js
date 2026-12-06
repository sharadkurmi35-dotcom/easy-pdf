export function hexToRgb01(hex = '#4F46E5') {
  const { rgb } = window.PDFLib;
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return rgb(0.31, 0.27, 0.9);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * Parses "1-3, 5, 8-10" into unique sorted 1-based page numbers.
 */
export function parsePageRanges(input, maxPages) {
  const trimmed = (input || '').trim();
  if (!trimmed) return [];
  const result = new Set();
  const parts = trimmed.split(',');
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (part.includes('-')) {
      const [aRaw, bRaw] = part.split('-').map((s) => parseInt(s.trim(), 10));
      if (Number.isNaN(aRaw) || Number.isNaN(bRaw)) continue;
      const start = Math.max(1, Math.min(aRaw, bRaw));
      const end = Math.min(maxPages, Math.max(aRaw, bRaw));
      for (let p = start; p <= end; p++) result.add(p);
    } else {
      const p = parseInt(part, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= maxPages) result.add(p);
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

/**
 * Parses "1-3, 4-6" into distinct groups of 1-based page numbers for Split PDF.
 */
export function parseRangeGroups(input, maxPages) {
  const trimmed = (input || '').trim();
  if (!trimmed) return [];
  const groups = [];
  for (const raw of trimmed.split(',')) {
    const part = raw.trim();
    if (!part) continue;
    if (part.includes('-')) {
      const [aRaw, bRaw] = part.split('-').map((s) => parseInt(s.trim(), 10));
      if (Number.isNaN(aRaw) || Number.isNaN(bRaw)) continue;
      const start = Math.max(1, Math.min(aRaw, bRaw));
      const end = Math.min(maxPages, Math.max(aRaw, bRaw));
      const pages = [];
      for (let p = start; p <= end; p++) pages.push(p);
      if (pages.length) groups.push(pages);
    } else {
      const p = parseInt(part, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= maxPages) groups.push([p]);
    }
  }
  return groups;
}

export async function dataUrlToUint8Array(dataUrl) {
  const res = await fetch(dataUrl);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

export function canvasToBlob(canvas, mime = 'image/jpeg', quality = 0.92) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

export function getPageSizeDims(preset = 'a4', orientation = 'portrait') {
  const sizes = {
    a4: [595.28, 841.89],
    letter: [612, 792],
  };
  const base = sizes[preset] || sizes.a4;
  return orientation === 'landscape' ? [base[1], base[0]] : [base[0], base[1]];
}
