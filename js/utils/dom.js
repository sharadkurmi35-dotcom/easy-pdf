export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function baseName(filename = 'document.pdf') {
  return filename.replace(/\.[^/.]+$/, '') || 'document';
}

export function showToast(message, type = 'info', duration = 3400) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const item = document.createElement('div');
  item.className = `toast-item ${type}`;
  item.textContent = message;
  stack.appendChild(item);
  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transition = 'opacity 0.25s ease';
    setTimeout(() => item.remove(), 260);
  }, duration);
}

export function triggerDownload(data, filename, mime = 'application/pdf') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function readFileAsUint8Array(file) {
  const buf = await file.arrayBuffer();
  return new Uint8Array(buf);
}

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function createSamplePdfFile(name = 'Sample_Report.pdf') {
  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);

  const sections = [
    {
      title: 'Quarterly Business & Analytics Report',
      subtitle: 'Prepared with Easy PDF — Sample Document (Page 1)',
      accent: rgb(0.31, 0.27, 0.9),
      rows: [
        ['Region', 'Q1 Revenue', 'Q2 Revenue', 'Growth'],
        ['North America', '$142,500', '$168,200', '+18.0%'],
        ['Europe', '$98,400', '$114,900', '+16.8%'],
        ['Asia Pacific', '$76,200', '$96,450', '+26.5%'],
        ['Latin America', '$34,800', '$41,100', '+18.1%'],
      ],
      body: 'This sample PDF contains rich vector typography, structured tables, and multiple pages so you can immediately test Merging, Splitting, Compressing, Watermarking, Signing, Redacting, and Converting to Word/Excel/JPG.',
    },
    {
      title: 'Product Roadmap & Milestones',
      subtitle: 'Engineering & Design Overview (Page 2)',
      accent: rgb(0.15, 0.39, 0.92),
      rows: [
        ['Milestone', 'Owner', 'Target Date', 'Status'],
        ['PDF Engine v2', 'Core Team', 'Jan 2027', 'Completed'],
        ['OCR Pipeline', 'AI Group', 'Feb 2027', 'In Progress'],
        ['Mobile UI Polish', 'Design Lab', 'Mar 2027', 'Scheduled'],
      ],
      body: 'All document operations execute directly inside your browser using modern WebAssembly and JavaScript engines without uploading private documents to external servers.',
    },
    {
      title: 'Client Invoice #INV-2026-084',
      subtitle: 'Billing Summary & Signature Block (Page 3)',
      accent: rgb(0.09, 0.64, 0.29),
      rows: [
        ['Item Description', 'Qty', 'Unit Price', 'Total'],
        ['Custom PDF Web Platform', '1', '$1,200.00', '$1,200.00'],
        ['UI/UX Brand Customization', '1', '$450.00', '$450.00'],
        ['Client-Side Security Audit', '1', '$300.00', '$300.00'],
      ],
      body: 'Try using Sign PDF or Redact PDF on this page to place your digital signature at the bottom or mask confidential billing totals before sharing externally.',
    },
    {
      title: 'Appendix & Quick Notes',
      subtitle: 'Final Summary Page (Page 4)',
      accent: rgb(0.49, 0.23, 0.93),
      rows: null,
      body: 'Thank you for trying Easy PDF! You can rotate, reorder, extract, or delete this fourth page, add custom page numbers across all pages, or convert the entire deck into JPG images or an editable Word document.',
    },
  ];

  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const page = doc.addPage([595.28, 841.89]);
    const { width, height } = page.getSize();

    // Header band
    page.drawRectangle({ x: 0, y: height - 95, width, height: 95, color: s.accent });
    page.drawText(s.title, { x: 48, y: height - 48, size: 20, font: fontBold, color: rgb(1, 1, 1) });
    page.drawText(s.subtitle, { x: 48, y: height - 72, size: 11, font: fontReg, color: rgb(0.95, 0.95, 0.98) });

    // Body text wrapped manually
    let cursorY = height - 140;
    const words = s.body.split(' ');
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (fontReg.widthOfTextAtSize(test, 12.5) > width - 96) {
        page.drawText(line, { x: 48, y: cursorY, size: 12.5, font: fontReg, color: rgb(0.2, 0.2, 0.24) });
        cursorY -= 20;
        line = w;
      } else {
        line = test;
      }
    }
    if (line) {
      page.drawText(line, { x: 48, y: cursorY, size: 12.5, font: fontReg, color: rgb(0.2, 0.2, 0.24) });
      cursorY -= 32;
    }

    // Table if present
    if (s.rows) {
      const colWidths = [190, 100, 110, 95];
      for (let r = 0; r < s.rows.length; r++) {
        const isHead = r === 0;
        const rowY = cursorY - r * 30;
        page.drawRectangle({
          x: 48,
          y: rowY - 8,
          width: 495,
          height: 28,
          color: isHead ? rgb(0.93, 0.94, 0.97) : r % 2 === 0 ? rgb(0.98, 0.98, 0.99) : rgb(1, 1, 1),
          borderColor: rgb(0.84, 0.85, 0.89),
          borderWidth: 0.75,
        });
        let cx = 56;
        for (let c = 0; c < s.rows[r].length; c++) {
          page.drawText(s.rows[r][c], {
            x: cx,
            y: rowY + 2,
            size: 11,
            font: isHead ? fontBold : fontReg,
            color: rgb(0.15, 0.16, 0.2),
          });
          cx += colWidths[c];
        }
      }
      cursorY -= s.rows.length * 30 + 36;
    }

    // Footer box
    page.drawLine({
      start: { x: 48, y: 74 },
      end: { x: width - 48, y: 74 },
      thickness: 0.8,
      color: rgb(0.85, 0.86, 0.9),
    });
    page.drawText(`Easy PDF Sample Document  |  Page ${i + 1} of ${sections.length}`, {
      x: 48,
      y: 52,
      size: 10,
      font: fontReg,
      color: rgb(0.45, 0.47, 0.54),
    });
  }

  const bytes = await doc.save();
  return new File([bytes], name, { type: 'application/pdf' });
}
