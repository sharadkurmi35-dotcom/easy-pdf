import { openPdfJs, renderPdfPageToCanvas } from '../utils/pdf-render.js';

export function createInteractiveStage({
  toolId,
  pdfBytes,
  stateRef,
  onStatusChange,
}) {
  let pdfDoc = null;
  let totalPages = 1;
  let currentPage = 1;
  let renderWidth = 600;
  let renderHeight = 800;

  const wrapper = document.createElement('div');
  wrapper.className = 'editor-stage-wrap';

  async function init() {
    pdfDoc = await openPdfJs(pdfBytes);
    totalPages = pdfDoc.numPages;
    await renderPage();
  }

  async function renderPage() {
    wrapper.innerHTML = `
      <div class="editor-page-nav">
        <button class="icon-btn" id="ed-prev-pg" ${currentPage <= 1 ? 'disabled' : ''}>◀ Prev</button>
        <span>Page ${currentPage} of ${totalPages}</span>
        <button class="icon-btn" id="ed-next-pg" ${currentPage >= totalPages ? 'disabled' : ''}>Next ▶</button>
      </div>
      <div class="interactive-page-frame" id="ed-frame">
        <canvas class="pdf-base-canvas" id="ed-base-canvas"></canvas>
        <div class="interactive-overlay-layer" id="ed-overlay"></div>
      </div>
      <div style="font-size:12.5px;color:var(--text-muted);" id="ed-hint"></div>
    `;

    wrapper.querySelector('#ed-prev-pg').addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage--;
        renderPage();
      }
    });
    wrapper.querySelector('#ed-next-pg').addEventListener('click', () => {
      if (currentPage < totalPages) {
        currentPage++;
        renderPage();
      }
    });

    const canvas = wrapper.querySelector('#ed-base-canvas');
    const rendered = await renderPdfPageToCanvas(pdfDoc, currentPage, 1.35, canvas);
    renderWidth = rendered.width;
    renderHeight = rendered.height;

    const overlay = wrapper.querySelector('#ed-overlay');
    const hint = wrapper.querySelector('#ed-hint');

    if (toolId === 'sign') {
      hint.textContent = 'Drag the signature box to position it, or drag the bottom-right corner to resize.';
      wireSignOverlay(overlay);
    } else if (toolId === 'edit-pdf') {
      hint.textContent = 'Select a tool in the right panel, then click or drag on the page.';
      wireEditOverlay(overlay);
    } else if (toolId === 'redact') {
      hint.textContent = 'Click and drag rectangles over sensitive text or regions to permanently black them out.';
      wireRedactOverlay(overlay);
    } else if (toolId === 'crop') {
      hint.textContent = 'Adjust Top, Right, Bottom, and Left crop percentages in the right panel.';
      drawCropOverlay(overlay);
    } else if (toolId === 'watermark') {
      hint.textContent = 'Live watermark preview (approximate scale).';
      drawWatermarkPreview(overlay);
    } else if (toolId === 'page-numbers') {
      hint.textContent = 'Live page number preview.';
      drawPageNumPreview(overlay);
    }
  }

  function redrawOverlaysOnly() {
    const overlay = wrapper.querySelector('#ed-overlay');
    if (!overlay) return;
    if (toolId === 'sign') wireSignOverlay(overlay);
    else if (toolId === 'edit-pdf') renderEditItems(overlay);
    else if (toolId === 'redact') renderRedactItems(overlay);
    else if (toolId === 'crop') drawCropOverlay(overlay);
    else if (toolId === 'watermark') drawWatermarkPreview(overlay);
    else if (toolId === 'page-numbers') drawPageNumPreview(overlay);
  }

  function wireSignOverlay(overlay) {
    overlay.innerHTML = '';
    overlay.style.cursor = 'default';
    const items = (stateRef.placements || []).filter((p) => p.allPages || p.pageNum === currentPage);

    items.forEach((p) => {
      const box = document.createElement('div');
      box.className = 'placed-item';
      box.style.left = `${p.xPct * 100}%`;
      box.style.top = `${p.yPct * 100}%`;
      box.style.width = `${p.wPct * 100}%`;
      box.style.height = `${p.hPct * 100}%`;
      box.innerHTML = `
        <img src="${p.dataUrl}" style="width:100%;height:100%;object-fit:contain;pointer-events:none;" />
        <button class="remove-placed" title="Remove">×</button>
        <div class="resize-handle" title="Resize"></div>
      `;

      box.querySelector('.remove-placed').addEventListener('click', (e) => {
        e.stopPropagation();
        stateRef.placements = stateRef.placements.filter((x) => x.id !== p.id);
        wireSignOverlay(overlay);
        onStatusChange?.();
      });

      // Drag move
      box.addEventListener('mousedown', (e) => {
        if (e.target.classList.contains('resize-handle') || e.target.classList.contains('remove-placed')) return;
        e.preventDefault();
        const rect = overlay.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const origX = p.xPct;
        const origY = p.yPct;

        const onMove = (me) => {
          const dx = (me.clientX - startX) / rect.width;
          const dy = (me.clientY - startY) / rect.height;
          p.xPct = Math.max(0, Math.min(1 - p.wPct, origX + dx));
          p.yPct = Math.max(0, Math.min(1 - p.hPct, origY + dy));
          box.style.left = `${p.xPct * 100}%`;
          box.style.top = `${p.yPct * 100}%`;
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      // Resize handle
      box.querySelector('.resize-handle').addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = overlay.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const origW = p.wPct;
        const origH = p.hPct;

        const onMove = (me) => {
          const dw = (me.clientX - startX) / rect.width;
          const dh = (me.clientY - startY) / rect.height;
          p.wPct = Math.max(0.06, Math.min(1 - p.xPct, origW + dw));
          p.hPct = Math.max(0.03, Math.min(1 - p.yPct, origH + dh));
          box.style.width = `${p.wPct * 100}%`;
          box.style.height = `${p.hPct * 100}%`;
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      overlay.appendChild(box);
    });
  }

  function renderEditItems(overlay) {
    overlay.innerHTML = '';
    const pageItems = (stateRef.annotations || []).filter((a) => a.pageNum === currentPage);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';

    pageItems.forEach((ann) => {
      if (ann.type === 'text') {
        const div = document.createElement('div');
        div.style.cssText = `position:absolute;left:${ann.xPct * 100}%;top:${ann.yPct * 100}%;color:${ann.color};font-size:${ann.fontSize}px;font-weight:700;white-space:nowrap;pointer-events:none;line-height:1.1;`;
        div.textContent = ann.text;
        overlay.appendChild(div);
      } else if (ann.type === 'highlight' || ann.type === 'rect') {
        const div = document.createElement('div');
        div.style.cssText = `position:absolute;left:${ann.xPct * 100}%;top:${ann.yPct * 100}%;width:${ann.wPct * 100}%;height:${ann.hPct * 100}%;pointer-events:none;${
          ann.type === 'highlight'
            ? `background:${ann.color};opacity:0.35;`
            : `border:2.5px solid ${ann.color};`
        }`;
        overlay.appendChild(div);
      } else if (ann.type === 'freehand' && ann.points?.length > 1) {
        const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        poly.setAttribute('fill', 'none');
        poly.setAttribute('stroke', ann.color);
        poly.setAttribute('stroke-width', '0.6');
        poly.setAttribute('points', ann.points.map((pt) => `${pt.xPct * 100},${pt.yPct * 100}`).join(' '));
        svg.appendChild(poly);
      }
    });
    overlay.appendChild(svg);
  }

  function wireEditOverlay(overlay) {
    renderEditItems(overlay);
    overlay.onmousedown = (e) => {
      const rect = overlay.getBoundingClientRect();
      const xPct = (e.clientX - rect.left) / rect.width;
      const yPct = (e.clientY - rect.top) / rect.height;
      const mode = stateRef.editMode || 'text';
      const color = stateRef.editColor || '#4F46E5';

      if (mode === 'text') {
        const text = stateRef.editText || 'Sample Note';
        stateRef.annotations.push({
          id: Date.now(),
          type: 'text',
          pageNum: currentPage,
          xPct,
          yPct,
          text,
          color,
          fontSize: parseInt(stateRef.editFontSize, 10) || 18,
        });
        renderEditItems(overlay);
        onStatusChange?.();
        return;
      }

      if (mode === 'freehand') {
        const stroke = {
          id: Date.now(),
          type: 'freehand',
          pageNum: currentPage,
          color,
          strokeWidth: 2.5,
          points: [{ xPct, yPct }],
        };
        stateRef.annotations.push(stroke);
        const onMove = (me) => {
          stroke.points.push({
            xPct: Math.max(0, Math.min(1, (me.clientX - rect.left) / rect.width)),
            yPct: Math.max(0, Math.min(1, (me.clientY - rect.top) / rect.height)),
          });
          renderEditItems(overlay);
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          onStatusChange?.();
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        return;
      }

      // rect or highlight
      const box = {
        id: Date.now(),
        type: mode,
        pageNum: currentPage,
        xPct,
        yPct,
        wPct: 0.01,
        hPct: 0.01,
        color,
      };
      stateRef.annotations.push(box);
      const onMove = (me) => {
        const cx = Math.max(0, Math.min(1, (me.clientX - rect.left) / rect.width));
        const cy = Math.max(0, Math.min(1, (me.clientY - rect.top) / rect.height));
        box.xPct = Math.min(xPct, cx);
        box.yPct = Math.min(yPct, cy);
        box.wPct = Math.abs(cx - xPct);
        box.hPct = Math.abs(cy - yPct);
        renderEditItems(overlay);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (box.wPct < 0.01 || box.hPct < 0.01) {
          stateRef.annotations.pop();
          renderEditItems(overlay);
        }
        onStatusChange?.();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };
  }

  function renderRedactItems(overlay) {
    overlay.innerHTML = '';
    const boxes = (stateRef.redactions || []).filter((r) => r.pageNum === currentPage);
    boxes.forEach((b) => {
      const div = document.createElement('div');
      div.className = 'redact-box';
      div.style.left = `${b.xPct * 100}%`;
      div.style.top = `${b.yPct * 100}%`;
      div.style.width = `${b.wPct * 100}%`;
      div.style.height = `${b.hPct * 100}%`;
      div.title = 'Click to remove redaction box';
      div.style.cursor = 'pointer';
      div.addEventListener('mousedown', (e) => e.stopPropagation());
      div.addEventListener('click', (e) => {
        e.stopPropagation();
        stateRef.redactions = stateRef.redactions.filter((x) => x.id !== b.id);
        renderRedactItems(overlay);
        onStatusChange?.();
      });
      overlay.appendChild(div);
    });
  }

  function wireRedactOverlay(overlay) {
    renderRedactItems(overlay);
    overlay.onmousedown = (e) => {
      const rect = overlay.getBoundingClientRect();
      const sx = (e.clientX - rect.left) / rect.width;
      const sy = (e.clientY - rect.top) / rect.height;
      const box = { id: Date.now(), pageNum: currentPage, xPct: sx, yPct: sy, wPct: 0, hPct: 0 };
      stateRef.redactions.push(box);

      const onMove = (me) => {
        const cx = Math.max(0, Math.min(1, (me.clientX - rect.left) / rect.width));
        const cy = Math.max(0, Math.min(1, (me.clientY - rect.top) / rect.height));
        box.xPct = Math.min(sx, cx);
        box.yPct = Math.min(sy, cy);
        box.wPct = Math.abs(cx - sx);
        box.hPct = Math.abs(cy - sy);
        renderRedactItems(overlay);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (box.wPct < 0.015 || box.hPct < 0.01) {
          stateRef.redactions.pop();
          renderRedactItems(overlay);
        }
        onStatusChange?.();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };
  }

  function drawCropOverlay(overlay) {
    overlay.innerHTML = '';
    overlay.style.cursor = 'default';
    const c = stateRef.crop || { topPct: 5, rightPct: 5, bottomPct: 5, leftPct: 5 };
    const div = document.createElement('div');
    div.className = 'crop-box-overlay';
    div.style.left = `${c.leftPct}%`;
    div.style.top = `${c.topPct}%`;
    div.style.right = `${c.rightPct}%`;
    div.style.bottom = `${c.bottomPct}%`;
    overlay.appendChild(div);
  }

  function drawWatermarkPreview(overlay) {
    overlay.innerHTML = '';
    overlay.style.cursor = 'default';
    const wm = stateRef.watermark || {};
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:absolute;inset:0;display:flex;pointer-events:none;overflow:hidden;padding:24px;';

    const pos = wm.position || 'middle-center';
    const [v, h] = pos.split('-');
    wrap.style.alignItems = v === 'top' ? 'flex-start' : v === 'bottom' ? 'flex-end' : 'center';
    wrap.style.justifyContent = h === 'left' ? 'flex-start' : h === 'right' ? 'flex-end' : 'center';

    if (wm.mode === 'image' && wm.imageDataUrl) {
      const img = document.createElement('img');
      img.src = wm.imageDataUrl;
      img.style.cssText = `width:${(wm.imageScale || 0.35) * 100}%;opacity:${wm.opacity ?? 0.35};transform:rotate(${-(wm.rotation ?? -35)}deg);`;
      wrap.appendChild(img);
    } else if (wm.tile) {
      wrap.style.display = 'grid';
      wrap.style.gridTemplateColumns = 'repeat(3, 1fr)';
      wrap.style.placeItems = 'center';
      for (let i = 0; i < 9; i++) {
        const sp = document.createElement('span');
        sp.textContent = wm.text || 'CONFIDENTIAL';
        sp.style.cssText = `color:${wm.color || '#4F46E5'};opacity:${wm.opacity ?? 0.35};font-size:${Math.max(12, (wm.fontSize || 40) * 0.45)}px;font-weight:800;transform:rotate(${-(wm.rotation ?? -35)}deg);white-space:nowrap;`;
        wrap.appendChild(sp);
      }
    } else {
      const sp = document.createElement('span');
      sp.textContent = wm.text || 'CONFIDENTIAL';
      sp.style.cssText = `color:${wm.color || '#4F46E5'};opacity:${wm.opacity ?? 0.35};font-size:${Math.max(14, (wm.fontSize || 40) * 0.85)}px;font-weight:800;transform:rotate(${-(wm.rotation ?? -35)}deg);white-space:nowrap;`;
      wrap.appendChild(sp);
    }
    overlay.appendChild(wrap);
  }

  function drawPageNumPreview(overlay) {
    overlay.innerHTML = '';
    overlay.style.cursor = 'default';
    const pn = stateRef.pageNum || {};
    if (pn.skipFirst && currentPage === 1) return;

    const start = parseInt(pn.startNum, 10) || 1;
    const n = start + (pn.skipFirst ? currentPage - 2 : currentPage - 1);
    const total = start + (pn.skipFirst ? totalPages - 2 : totalPages - 1);
    let label = `${n}`;
    if (pn.format === 'page-n') label = `Page ${n}`;
    else if (pn.format === 'n-of-m') label = `${n} / ${total}`;
    else if (pn.format === 'page-n-of-m') label = `Page ${n} of ${total}`;

    const [v, h] = (pn.position || 'bottom-center').split('-');
    const badge = document.createElement('div');
    badge.textContent = label;
    badge.style.cssText = `
      position:absolute;
      ${v === 'top' ? 'top:18px;' : 'bottom:18px;'}
      ${h === 'left' ? 'left:22px;' : h === 'right' ? 'right:22px;' : 'left:50%;transform:translateX(-50%);'}
      color:${pn.color || '#33333B'};
      font-size:${pn.fontSize || 12}px;
      font-weight:700;
      pointer-events:none;
    `;
    overlay.appendChild(badge);
  }

  function getCurrentPage() {
    return currentPage;
  }

  function destroy() {
    if (pdfDoc) {
      pdfDoc.destroy().catch(() => {});
      pdfDoc = null;
    }
  }

  return { element: wrapper, init, redrawOverlaysOnly, getCurrentPage, destroy };
}
