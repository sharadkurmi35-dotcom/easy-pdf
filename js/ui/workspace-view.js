import { I18N, SITE_CONFIG } from '../config.js';
import { getToolById } from '../tools-registry.js';
import {
  baseName,
  createSamplePdfFile,
  escapeHtml,
  formatBytes,
  readFileAsUint8Array,
  showToast,
  triggerDownload,
} from '../utils/dom.js';
import { parsePageRanges } from '../utils/pdf-helpers.js';
import { renderAllThumbnails, renderSingleThumbnail } from '../utils/pdf-render.js';
import { createInteractiveStage } from './interactive-editors.js';
import {
  cropPdf,
  extractPages,
  mergePdfs,
  removePages,
  repairAndMetadataPdf,
  rotatePdfs,
  saveOrganizedPages,
  splitPdf,
} from '../engines/organize-engine.js';
import {
  excelToPdf,
  htmlOrMarkdownToPdf,
  imagesToPdf,
  markdownToSimpleHtml,
  pptToPdf,
  wordToPdf,
} from '../engines/convert-to-pdf.js';
import {
  pdfToExcel,
  pdfToImages,
  pdfToPptx,
  pdfToText,
  pdfToWord,
} from '../engines/convert-from-pdf.js';
import {
  addPageNumbers,
  addWatermark,
  applyAnnotations,
  applySignature,
  compressPdf,
  ocrPdf,
  protectPdf,
  redactPdf,
  unlockPdf,
} from '../engines/edit-security.js';

const INTERACTIVE_TOOLS = new Set(['sign', 'edit-pdf', 'redact', 'crop', 'watermark', 'page-numbers']);

export function initWorkspaceView(globalState, callbacks) {
  const container = document.getElementById('workspace-view');
  let tool = null;
  let stage = 'dropzone'; // 'dropzone' | 'active' | 'processing' | 'result'
  let files = []; // [{ id, file, bytes, numPages, thumbUrl, rotation }]
  let pageItems = []; // used by organize / split / remove / extract
  let interactiveEditor = null;
  let resultData = null;
  let progressPct = 0;
  let progressLabel = 'Processing...';

  // Tool-specific options state
  let toolState = {};

  function resetToolState(t) {
    if (interactiveEditor) {
      interactiveEditor.destroy();
      interactiveEditor = null;
    }
    files = [];
    pageItems = [];
    resultData = null;
    toolState = {
      // split
      splitMode: 'range',
      splitRanges: '1-2, 3-4',
      splitFixed: 1,
      // remove / extract
      selectedPages: new Set(),
      mergeExtracted: true,
      // compress
      compressLevel: 'recommended',
      // repair
      metaTitle: '',
      metaAuthor: '',
      metaSubject: '',
      metaKeywords: '',
      stripMeta: false,
      // jpg-to-pdf
      imgPageSize: 'a4',
      imgOrientation: 'auto',
      imgMargin: '20',
      imgMergeAll: true,
      // excel-to-pdf
      excelSheets: [],
      excelSheetChoice: '__all__',
      excelOrientation: 'landscape',
      // html-to-pdf
      htmlContent:
        '# Welcome to Easy PDF\n\nWrite **Markdown** or paste **HTML** here and click **Convert to PDF**.\n\n- Instant clean vector typography\n- Supports headings, lists, quotes, and tables\n- Zero server uploads\n\n> Tip: You can also upload an .html or .md file from your computer.',
      htmlInputType: 'markdown',
      htmlPageSize: 'a4',
      htmlOrientation: 'portrait',
      htmlMargin: '42',
      // preview html for word/excel/ppt
      docPreviewHtml: '',
      // pdf-to-jpg
      imgOutFormat: 'jpeg',
      imgOutScale: '2.0',
      imgOutPages: '',
      // pdf-to-excel / text
      excelOutFormat: 'xlsx',
      textOutFormat: 'txt',
      // watermark
      watermark: {
        mode: 'text',
        text: 'CONFIDENTIAL',
        fontSize: 44,
        color: '#4F46E5',
        opacity: 0.35,
        rotation: -35,
        position: 'middle-center',
        tile: false,
        pagesStr: '',
        imageDataUrl: null,
        imageScale: 0.35,
      },
      // page numbers
      pageNum: {
        position: 'bottom-center',
        format: 'page-n-of-m',
        startNum: 1,
        skipFirst: false,
        margin: 28,
        fontSize: 11,
        color: '#33333B',
      },
      // sign
      sigMode: 'draw',
      sigTypedText: 'John Doe',
      sigTypedFont: 'cursive',
      sigColor: '#111827',
      sigDataUrl: null,
      sigAllPages: false,
      placements: [],
      // edit
      editMode: 'text',
      editText: 'Approved ✓',
      editColor: '#4F46E5',
      editFontSize: 18,
      annotations: [],
      // redact
      redactions: [],
      // crop
      crop: { topPct: 5, rightPct: 5, bottomPct: 5, leftPct: 5, scope: 'all' },
      // protect / unlock
      userPassword: '',
      ownerPassword: '',
      allowPrinting: true,
      allowCopying: true,
      allowModifying: true,
      allowAnnotating: true,
      unlockPassword: '',
      // ocr
      ocrLang: 'eng',
      ocrOutputMode: 'searchable-pdf',
    };

    if (t.directWorkspace) {
      stage = 'active';
    } else {
      stage = 'dropzone';
    }
  }

  async function open(toolId, preloadedFiles = null) {
    const found = getToolById(toolId);
    if (!found) return;
    tool = found;
    resetToolState(tool);
    if (preloadedFiles && preloadedFiles.length) {
      await handleIncomingFiles(preloadedFiles);
    } else {
      render();
    }
  }

  async function handleIncomingFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;

    if (!tool.multiple) {
      files = [];
      pageItems = [];
    }

    for (const file of incoming) {
      const id = `f_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const entry = { id, file, bytes: null, numPages: 1, thumbUrl: null, rotation: 0 };

      if (file.type.startsWith('image/')) {
        entry.thumbUrl = URL.createObjectURL(file);
        files.push(entry);
      } else if (tool.id === 'html-to-pdf' && /\.(html?|md|txt)$/i.test(file.name)) {
        const txt = await file.text();
        toolState.htmlContent = txt;
        toolState.htmlInputType = /\.html?$/i.test(file.name) ? 'html' : 'markdown';
        files = [entry];
      } else if (tool.id === 'word-to-pdf' || tool.id === 'excel-to-pdf' || tool.id === 'ppt-to-pdf') {
        entry.bytes = await readFileAsUint8Array(file);
        await prepareOfficePreview(file, entry.bytes);
        files = [entry];
      } else if (tool.id === 'unlock') {
        entry.bytes = await readFileAsUint8Array(file);
        files = [entry];
      } else if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        try {
          entry.bytes = await readFileAsUint8Array(file);
          const thumb = await renderSingleThumbnail(entry.bytes, 1, 0.4);
          entry.thumbUrl = thumb.dataUrl;
          entry.numPages = thumb.numPages;
          files.push(entry);
        } catch (err) {
          showToast(`Could not open "${file.name}". If it is encrypted, use Unlock PDF first.`, 'error');
        }
      } else {
        showToast(`Unsupported file format for ${tool.title}: ${file.name}`, 'error');
      }
    }

    if (!files.length && !tool.directWorkspace) return;
    stage = 'active';
    await afterFilesLoaded();
    render();
  }

  async function prepareOfficePreview(file, bytes) {
    try {
      if (tool.id === 'word-to-pdf') {
        if (file.name.toLowerCase().endsWith('.docx')) {
          const res = await window.mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
          toolState.docPreviewHtml = res.value || '<p>(Empty document)</p>';
        } else {
          const txt = await file.text();
          toolState.docPreviewHtml = file.name.toLowerCase().endsWith('.md')
            ? markdownToSimpleHtml(txt)
            : `<pre style="white-space:pre-wrap;font-family:inherit;">${escapeHtml(txt)}</pre>`;
        }
      } else if (tool.id === 'excel-to-pdf') {
        const wb = window.XLSX.read(bytes, { type: 'array' });
        toolState.excelSheets = wb.SheetNames || [];
        toolState.excelSheetChoice = '__all__';
        const first = wb.Sheets[wb.SheetNames[0]];
        toolState.docPreviewHtml = first ? window.XLSX.utils.sheet_to_html(first) : '<p>Empty workbook</p>';
      } else if (tool.id === 'ppt-to-pdf') {
        const zip = await window.JSZip.loadAsync(bytes);
        const slideKeys = Object.keys(zip.files)
          .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
          .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
        const parser = new DOMParser();
        let html = '';
        for (let i = 0; i < slideKeys.length; i++) {
          const xml = parser.parseFromString(await zip.files[slideKeys[i]].async('text'), 'application/xml');
          const paras = Array.from(xml.getElementsByTagNameNS('*', 'p'))
            .map((p) => Array.from(p.getElementsByTagNameNS('*', 't')).map((t) => t.textContent).join('').trim())
            .filter(Boolean);
          html += `<div style="border:1px solid #e5e7eb;border-radius:8px;padding:14px;margin-bottom:12px;"><strong>Slide ${i + 1}</strong><ul>${paras.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul></div>`;
        }
        toolState.docPreviewHtml = html || '<p>No slides found.</p>';
      }
    } catch (err) {
      toolState.docPreviewHtml = `<p style="color:#dc2626;">Preview unavailable: ${escapeHtml(err.message)}</p>`;
    }
  }

  async function afterFilesLoaded() {
    if (!files.length) return;

    if (['split', 'remove-pages', 'extract-pages', 'organize'].includes(tool.id)) {
      pageItems = [];
      for (const entry of files) {
        const { thumbs } = await renderAllThumbnails(entry.bytes, SITE_CONFIG.maxThumbPages, 0.36);
        thumbs.forEach((th) => {
          pageItems.push({
            uid: `${entry.id}_${th.pageNum}_${Math.random().toString(36).slice(2, 6)}`,
            fileId: entry.id,
            fileName: entry.file.name,
            pageNum: th.pageNum,
            dataUrl: th.dataUrl,
            rotation: 0,
          });
        });
      }
      if (tool.id === 'extract-pages' && pageItems.length) {
        toolState.selectedPages = new Set([1]);
      }
    }

    if (tool.id === 'repair') {
      try {
        const doc = await window.PDFLib.PDFDocument.load(files[0].bytes, { ignoreEncryption: true });
        toolState.metaTitle = doc.getTitle() || '';
        toolState.metaAuthor = doc.getAuthor() || '';
        toolState.metaSubject = doc.getSubject() || '';
        toolState.metaKeywords = doc.getKeywords() || '';
      } catch (_) {}
    }

    if (INTERACTIVE_TOOLS.has(tool.id)) {
      if (interactiveEditor) interactiveEditor.destroy();
      interactiveEditor = createInteractiveStage({
        toolId: tool.id,
        pdfBytes: files[0].bytes,
        stateRef: toolState,
        onStatusChange: () => updateSidebarDynamicCounts(),
      });
      await interactiveEditor.init();
    }
  }

  function updateSidebarDynamicCounts() {
    const badge = container.querySelector('#dynamic-status-pill');
    if (!badge) return;
    if (tool.id === 'sign') badge.textContent = `${toolState.placements.length} signature(s) placed`;
    if (tool.id === 'edit-pdf') badge.textContent = `${toolState.annotations.length} annotation(s) added`;
    if (tool.id === 'redact') badge.textContent = `${toolState.redactions.length} redaction box(es) marked`;
  }

  function render() {
    if (!tool) return;
    const t = I18N[globalState.lang] || I18N.en;

    if (stage === 'dropzone') {
      renderDropzone(t);
    } else if (stage === 'active') {
      renderActiveWorkspace(t);
    } else if (stage === 'processing') {
      renderProcessing();
    } else if (stage === 'result') {
      renderResult();
    }
  }

  function renderDropzone(t) {
    const isPdfTool = tool.accept.includes('pdf');
    container.innerHTML = `
      <div class="dropzone-stage">
        <button class="back-to-tools-btn" id="ws-back-home">← ${t.backToTools}</button>
        <div class="tool-icon-tile" style="background:${tool.color};width:58px;height:58px;margin-bottom:14px;">${tool.icon}</div>
        <h1 class="ws-title">${tool.title}</h1>
        <p class="ws-subtitle">${tool.desc}</p>

        <div class="dropzone-box" id="ws-dropzone">
          <input type="file" id="ws-file-input" accept="${tool.accept}" ${tool.multiple ? 'multiple' : ''} class="hidden" />
          <button class="select-files-btn" id="ws-select-btn">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            <span>${tool.selectLabel || t.selectFiles}</span>
          </button>
          <div class="drop-hint">${t.dropHint}</div>
          <div class="drop-actions-row">
            ${
              isPdfTool && tool.id !== 'unlock'
                ? `<button class="sample-btn" id="ws-sample-btn">✨ ${t.trySample}</button>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    container.querySelector('#ws-back-home').addEventListener('click', callbacks.onGoHome);
    const fileInput = container.querySelector('#ws-file-input');
    const dz = container.querySelector('#ws-dropzone');
    container.querySelector('#ws-select-btn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => handleIncomingFiles(e.target.files));

    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('drag-over');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag-over');
      handleIncomingFiles(e.dataTransfer.files);
    });

    const sampleBtn = container.querySelector('#ws-sample-btn');
    if (sampleBtn) {
      sampleBtn.addEventListener('click', async () => {
        if (tool.id === 'merge') {
          const f1 = await createSamplePdfFile('Quarterly_Report_Part1.pdf');
          const f2 = await createSamplePdfFile('Invoice_Appendix_Part2.pdf');
          await handleIncomingFiles([f1, f2]);
        } else {
          const f = await createSamplePdfFile('Sample_Report.pdf');
          await handleIncomingFiles([f]);
        }
      });
    }
  }

  function renderActiveWorkspace(t) {
    const totalBytes = files.reduce((a, f) => a + (f.file?.size || 0), 0);

    container.innerHTML = `
      <div class="active-stage">
        <div class="stage-canvas-area" id="stage-canvas-area">
          <div class="stage-toolbar">
            <div class="stage-stats">
              <button class="icon-btn" id="ws-back-home">← ${t.backToTools}</button>
              <span><strong>${tool.title}</strong></span>
              ${files.length ? `<span>· ${files.length} file(s) · ${formatBytes(totalBytes)}</span>` : ''}
            </div>
            <div class="stage-toolbar-btns" id="stage-toolbar-actions"></div>
          </div>
          <div id="stage-main-content"></div>
        </div>

        <aside class="stage-sidebar">
          <div class="sidebar-scroll">
            <h2 class="sidebar-title">${tool.title}</h2>
            <p class="sidebar-subtitle">${tool.desc}</p>
            <div class="sidebar-divider"></div>
            <div id="sidebar-options"></div>
          </div>
          <div class="sidebar-footer">
            <button class="action-cta-btn" id="ws-run-btn">
              <span>${tool.ctaLabel}</span>
              <span>➔</span>
            </button>
          </div>
        </aside>
      </div>

      ${
        tool.multiple
          ? `
        <input type="file" id="ws-add-more-input" accept="${tool.accept}" multiple class="hidden" />
        <button class="floating-add-btn" id="ws-floating-add" title="Add more files">
          +
          <span class="floating-add-count">${files.length}</span>
        </button>`
          : ''
      }
    `;

    container.querySelector('#ws-back-home').addEventListener('click', callbacks.onGoHome);
    container.querySelector('#ws-run-btn').addEventListener('click', executeTool);

    const floatBtn = container.querySelector('#ws-floating-add');
    if (floatBtn) {
      const addInput = container.querySelector('#ws-add-more-input');
      floatBtn.addEventListener('click', () => addInput.click());
      addInput.addEventListener('change', (e) => handleIncomingFiles(e.target.files));
    }

    renderMainStageContent();
    renderSidebarOptions();
  }

  function renderMainStageContent() {
    const mainEl = container.querySelector('#stage-main-content');
    const toolbarBtns = container.querySelector('#stage-toolbar-actions');
    toolbarBtns.innerHTML = `<button class="icon-btn" id="ws-reset-files">Change file</button>`;
    toolbarBtns.querySelector('#ws-reset-files').addEventListener('click', () => {
      resetToolState(tool);
      stage = 'dropzone';
      render();
    });

    if (tool.id === 'html-to-pdf') {
      toolbarBtns.innerHTML += `<input type="file" id="ws-html-upload" accept=".html,.htm,.md,.txt" class="hidden" /><button class="icon-btn" id="ws-html-upload-btn">Load .html/.md</button>`;
      toolbarBtns.querySelector('#ws-html-upload-btn').addEventListener('click', () => toolbarBtns.querySelector('#ws-html-upload').click());
      toolbarBtns.querySelector('#ws-html-upload').addEventListener('change', (e) => handleIncomingFiles(e.target.files));

      mainEl.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <label class="opt-label">Source (${toolState.htmlInputType.toUpperCase()})</label>
            <textarea id="html-source-ta" class="opt-textarea" style="min-height:460px;font-family:Consolas,monospace;font-size:13px;">${escapeHtml(toolState.htmlContent)}</textarea>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <label class="opt-label">Live Document Preview</label>
            <div class="doc-preview-card" id="html-live-preview" style="min-height:460px;"></div>
          </div>
        </div>
      `;
      const ta = mainEl.querySelector('#html-source-ta');
      const prev = mainEl.querySelector('#html-live-preview');
      const syncPrev = () => {
        toolState.htmlContent = ta.value;
        prev.innerHTML =
          toolState.htmlInputType === 'markdown' ? markdownToSimpleHtml(ta.value) : ta.value;
      };
      syncPrev();
      ta.addEventListener('input', syncPrev);
      return;
    }

    if (['word-to-pdf', 'excel-to-pdf', 'ppt-to-pdf'].includes(tool.id)) {
      mainEl.innerHTML = `
        <div class="doc-preview-card">${toolState.docPreviewHtml || '<p>Ready to convert.</p>'}</div>
      `;
      return;
    }

    if (tool.id === 'unlock') {
      mainEl.innerHTML = `
        <div style="max-width:420px;margin:40px auto;background:var(--bg-surface);border:1px solid var(--border-light);border-radius:14px;padding:32px;text-align:center;">
          <div style="font-size:44px;margin-bottom:10px;">🔒</div>
          <h3 style="margin:0 0 6px;">${escapeHtml(files[0].file.name)}</h3>
          <p style="margin:0;color:var(--text-secondary);font-size:13.5px;">${formatBytes(files[0].file.size)} · Enter the PDF password in the right panel to unlock.</p>
        </div>
      `;
      return;
    }

    if (INTERACTIVE_TOOLS.has(tool.id) && interactiveEditor) {
      mainEl.innerHTML = '';
      mainEl.appendChild(interactiveEditor.element);
      return;
    }

    // Page-grid tools: split, remove-pages, extract-pages, organize
    if (['split', 'remove-pages', 'extract-pages', 'organize'].includes(tool.id)) {
      if (tool.id === 'organize') {
        toolbarBtns.innerHTML += `<button class="icon-btn" id="org-sort-rev">Reverse order</button>`;
        toolbarBtns.querySelector('#org-sort-rev').addEventListener('click', () => {
          pageItems.reverse();
          renderMainStageContent();
        });
      }
      renderPageThumbGrid(mainEl);
      return;
    }

    // File-grid tools: merge, rotate, jpg-to-pdf, compress, repair, pdf-to-*, protect, ocr
    if (tool.id === 'merge') {
      toolbarBtns.innerHTML += `
        <button class="icon-btn" id="sort-az">Sort A-Z</button>
        <button class="icon-btn" id="sort-za">Sort Z-A</button>
      `;
      toolbarBtns.querySelector('#sort-az').addEventListener('click', () => {
        files.sort((a, b) => a.file.name.localeCompare(b.file.name));
        renderMainStageContent();
      });
      toolbarBtns.querySelector('#sort-za').addEventListener('click', () => {
        files.sort((a, b) => b.file.name.localeCompare(a.file.name));
        renderMainStageContent();
      });
    }

    renderFileThumbGrid(mainEl);
  }

  function renderFileThumbGrid(mainEl) {
    const canReorder = tool.id === 'merge' || tool.id === 'jpg-to-pdf';
    mainEl.innerHTML = `
      <div class="thumb-grid" id="file-thumb-grid">
        ${files
          .map(
            (f, idx) => `
          <div class="thumb-card ${canReorder ? 'draggable' : ''}" draggable="${canReorder}" data-file-idx="${idx}">
            <div class="thumb-preview-wrap">
              ${
                f.thumbUrl
                  ? `<img src="${f.thumbUrl}" alt="" style="transform:rotate(${f.rotation || 0}deg);" />`
                  : `<span style="font-size:32px;">📄</span>`
              }
              <div class="thumb-actions-bar">
                ${
                  tool.id === 'rotate'
                    ? `<button class="thumb-mini-btn" data-rot-file="${idx}" title="Rotate 90°">↻</button>`
                    : ''
                }
                ${
                  files.length > 1
                    ? `<button class="thumb-mini-btn" data-del-file="${idx}" title="Remove">✕</button>`
                    : ''
                }
              </div>
            </div>
            <div class="thumb-meta">
              <span class="thumb-name" title="${escapeHtml(f.file.name)}">${escapeHtml(f.file.name)}</span>
              <span class="thumb-sub">${f.file.type.startsWith('image/') ? formatBytes(f.file.size) : `${f.numPages} pg`}</span>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    mainEl.querySelectorAll('[data-del-file]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        files.splice(parseInt(btn.dataset.delFile, 10), 1);
        renderActiveWorkspace(I18N[globalState.lang] || I18N.en);
      });
    });

    mainEl.querySelectorAll('[data-rot-file]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const f = files[parseInt(btn.dataset.rotFile, 10)];
        f.rotation = ((f.rotation || 0) + 90) % 360;
        renderFileThumbGrid(mainEl);
      });
    });

    if (canReorder) {
      wireDragReorder(mainEl.querySelector('#file-thumb-grid'), '.thumb-card', (fromIdx, toIdx) => {
        const [moved] = files.splice(fromIdx, 1);
        files.splice(toIdx, 0, moved);
        renderFileThumbGrid(mainEl);
      });
    }
  }

  function renderPageThumbGrid(mainEl) {
    mainEl.innerHTML = `
      <div class="thumb-grid" id="page-thumb-grid">
        ${pageItems
          .map((pg, idx) => {
            const isRem = tool.id === 'remove-pages' && toolState.selectedPages.has(pg.pageNum);
            const isExt = tool.id === 'extract-pages' && toolState.selectedPages.has(pg.pageNum);
            return `
            <div class="thumb-card ${tool.id === 'organize' ? 'draggable' : ''} ${isRem ? 'marked-remove' : ''} ${isExt ? 'selected' : ''}"
                 draggable="${tool.id === 'organize'}" data-pg-idx="${idx}" data-pg-num="${pg.pageNum}">
              <div class="thumb-preview-wrap">
                <img src="${pg.dataUrl}" alt="Page ${pg.pageNum}" style="transform:rotate(${pg.rotation || 0}deg);" />
                ${isRem ? `<div class="thumb-overlay-badge">✕</div>` : ''}
                ${isExt ? `<div class="thumb-check-pill">✓</div>` : ''}
                ${
                  tool.id === 'organize'
                    ? `
                  <div class="thumb-actions-bar">
                    <button class="thumb-mini-btn" data-org-rot="${idx}" title="Rotate 90°">↻</button>
                    <button class="thumb-mini-btn" data-org-dup="${idx}" title="Duplicate">⧉</button>
                    <button class="thumb-mini-btn" data-org-del="${idx}" title="Delete">✕</button>
                  </div>`
                    : ''
                }
              </div>
              <div class="thumb-meta">
                <span class="thumb-name">Page ${pg.pageNum}</span>
                <span class="thumb-sub">${tool.id === 'organize' ? `#${idx + 1}` : escapeHtml(pg.fileName.slice(0, 12))}</span>
              </div>
            </div>
          `;
          })
          .join('')}
      </div>
    `;

    if (tool.id === 'remove-pages' || tool.id === 'extract-pages') {
      mainEl.querySelectorAll('.thumb-card').forEach((card) => {
        card.style.cursor = 'pointer';
        card.addEventListener('click', () => {
          const p = parseInt(card.dataset.pgNum, 10);
          if (toolState.selectedPages.has(p)) toolState.selectedPages.delete(p);
          else toolState.selectedPages.add(p);
          renderPageThumbGrid(mainEl);
          renderSidebarOptions();
        });
      });
    }

    if (tool.id === 'organize') {
      mainEl.querySelectorAll('[data-org-rot]').forEach((b) =>
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const it = pageItems[parseInt(b.dataset.orgRot, 10)];
          it.rotation = (it.rotation + 90) % 360;
          renderPageThumbGrid(mainEl);
        })
      );
      mainEl.querySelectorAll('[data-org-dup]').forEach((b) =>
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = parseInt(b.dataset.orgDup, 10);
          const clone = { ...pageItems[idx], uid: `${pageItems[idx].uid}_dup_${Date.now()}` };
          pageItems.splice(idx + 1, 0, clone);
          renderPageThumbGrid(mainEl);
        })
      );
      mainEl.querySelectorAll('[data-org-del]').forEach((b) =>
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          if (pageItems.length <= 1) return showToast('Keep at least 1 page.', 'error');
          pageItems.splice(parseInt(b.dataset.orgDel, 10), 1);
          renderPageThumbGrid(mainEl);
        })
      );
      wireDragReorder(mainEl.querySelector('#page-thumb-grid'), '.thumb-card', (fromIdx, toIdx) => {
        const [moved] = pageItems.splice(fromIdx, 1);
        pageItems.splice(toIdx, 0, moved);
        renderPageThumbGrid(mainEl);
      });
    }
  }

  function wireDragReorder(gridEl, selector, onMove) {
    if (!gridEl) return;
    let dragFrom = null;
    gridEl.querySelectorAll(selector).forEach((card, idx) => {
      card.addEventListener('dragstart', () => {
        dragFrom = idx;
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
      card.addEventListener('dragover', (e) => e.preventDefault());
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragFrom !== null && dragFrom !== idx) {
          onMove(dragFrom, idx);
        }
        dragFrom = null;
      });
    });
  }

  function renderSidebarOptions() {
    const sb = container.querySelector('#sidebar-options');
    const maxPages = files[0]?.numPages || pageItems.length || 1;

    switch (tool.id) {
      case 'merge':
        sb.innerHTML = `<p style="font-size:13.5px;color:var(--text-secondary);">Drag and drop PDF cards on the left to adjust their final merge order, or click <strong>+</strong> to add more PDFs.</p>`;
        break;

      case 'split':
        sb.innerHTML = `
          <div class="opt-group">
            <div class="seg-tabs">
              <button class="seg-tab ${toolState.splitMode === 'range' ? 'active' : ''}" data-sm="range">Custom ranges</button>
              <button class="seg-tab ${toolState.splitMode === 'fixed' ? 'active' : ''}" data-sm="fixed">Fixed</button>
              <button class="seg-tab ${toolState.splitMode === 'all' ? 'active' : ''}" data-sm="all">All pages</button>
            </div>
          </div>
          ${
            toolState.splitMode === 'range'
              ? `<div class="opt-group">
                  <label class="opt-label">Page ranges (comma separated PDFs)</label>
                  <input class="opt-input" id="split-range-in" value="${escapeHtml(toolState.splitRanges)}" placeholder="e.g. 1-2, 3-4" />
                  <small style="color:var(--text-muted);display:block;margin-top:6px;">Total pages: ${maxPages}</small>
                </div>`
              : toolState.splitMode === 'fixed'
              ? `<div class="opt-group">
                  <label class="opt-label">Split every N pages</label>
                  <input type="number" min="1" max="${maxPages}" class="opt-input" id="split-fixed-in" value="${toolState.splitFixed}" />
                </div>`
              : `<p style="font-size:13.5px;color:var(--text-secondary);">Every page (1 to ${maxPages}) will be exported as a separate PDF in a ZIP archive.</p>`
          }
        `;
        sb.querySelectorAll('[data-sm]').forEach((b) =>
          b.addEventListener('click', () => {
            toolState.splitMode = b.dataset.sm;
            renderSidebarOptions();
          })
        );
        sb.querySelector('#split-range-in')?.addEventListener('input', (e) => (toolState.splitRanges = e.target.value));
        sb.querySelector('#split-fixed-in')?.addEventListener('input', (e) => (toolState.splitFixed = e.target.value));
        break;

      case 'remove-pages':
      case 'extract-pages': {
        const selArr = Array.from(toolState.selectedPages).sort((a, b) => a - b);
        const isRemove = tool.id === 'remove-pages';
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">${isRemove ? 'Pages to remove' : 'Pages to extract'}</label>
            <input class="opt-input" id="pages-str-in" value="${selArr.join(', ')}" placeholder="e.g. 1, 3-4" />
            <small style="color:var(--text-muted);display:block;margin-top:6px;">Click page cards on the left or type page numbers.</small>
          </div>
          ${
            !isRemove
              ? `<label class="check-row"><input type="checkbox" id="merge-ext-chk" ${toolState.mergeExtracted ? 'checked' : ''}/> Merge extracted pages into one PDF</label>`
              : `<div style="padding:10px 12px;border-radius:8px;background:var(--bg-surface-alt);font-size:13px;">Keeping <strong>${Math.max(0, maxPages - selArr.length)}</strong> of ${maxPages} pages</div>`
          }
        `;
        sb.querySelector('#pages-str-in').addEventListener('change', (e) => {
          toolState.selectedPages = new Set(parsePageRanges(e.target.value, maxPages));
          renderPageThumbGrid(container.querySelector('#stage-main-content'));
          renderSidebarOptions();
        });
        sb.querySelector('#merge-ext-chk')?.addEventListener('change', (e) => (toolState.mergeExtracted = e.target.checked));
        break;
      }

      case 'organize':
        sb.innerHTML = `<p style="font-size:13.5px;color:var(--text-secondary);">Drag pages to reorder, hover a page to rotate/duplicate/delete, or click <strong>+</strong> to insert pages from another PDF.</p>`;
        break;

      case 'rotate':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Rotate all loaded PDFs</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <button class="icon-btn" id="rot-all-right">↻ Right (+90°)</button>
              <button class="icon-btn" id="rot-all-left">↺ Left (-90°)</button>
              <button class="icon-btn" id="rot-all-180">⟳ Flip (180°)</button>
              <button class="icon-btn" id="rot-all-reset">Reset (0°)</button>
            </div>
          </div>
        `;
        sb.querySelector('#rot-all-right').addEventListener('click', () => rotateAllFiles(90));
        sb.querySelector('#rot-all-left').addEventListener('click', () => rotateAllFiles(270));
        sb.querySelector('#rot-all-180').addEventListener('click', () => rotateAllFiles(180));
        sb.querySelector('#rot-all-reset').addEventListener('click', () => {
          files.forEach((f) => (f.rotation = 0));
          renderFileThumbGrid(container.querySelector('#stage-main-content'));
        });
        break;

      case 'compress':
        sb.innerHTML = `
          <div class="radio-card-list">
            ${[
              ['extreme', 'Extreme Compression', 'Smallest file size, lower image resolution (96 DPI).'],
              ['recommended', 'Recommended Compression', 'Best balance of crisp readability and file reduction.'],
              ['less', 'Less Compression', 'High quality (200 DPI), moderate size reduction.'],
              ['lossless', 'Lossless Stream Optimization', 'Keeps 100% vector text; strips unused objects & metadata.'],
            ]
              .map(
                ([val, title, desc]) => `
              <label class="radio-card ${toolState.compressLevel === val ? 'active' : ''}">
                <input type="radio" name="comp-lvl" value="${val}" ${toolState.compressLevel === val ? 'checked' : ''} />
                <div>
                  <div class="radio-card-title">${title}</div>
                  <div class="radio-card-desc">${desc}</div>
                </div>
              </label>
            `
              )
              .join('')}
          </div>
        `;
        sb.querySelectorAll('input[name="comp-lvl"]').forEach((r) =>
          r.addEventListener('change', () => {
            toolState.compressLevel = r.value;
            renderSidebarOptions();
          })
        );
        break;

      case 'repair':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Document Title</label>
            <input class="opt-input" id="meta-title" value="${escapeHtml(toolState.metaTitle)}" />
          </div>
          <div class="opt-group">
            <label class="opt-label">Author</label>
            <input class="opt-input" id="meta-author" value="${escapeHtml(toolState.metaAuthor)}" />
          </div>
          <div class="opt-group">
            <label class="opt-label">Subject</label>
            <input class="opt-input" id="meta-subject" value="${escapeHtml(toolState.metaSubject)}" />
          </div>
          <div class="opt-group">
            <label class="opt-label">Keywords (comma-separated)</label>
            <input class="opt-input" id="meta-keywords" value="${escapeHtml(toolState.metaKeywords)}" />
          </div>
          <label class="check-row"><input type="checkbox" id="meta-strip" ${toolState.stripMeta ? 'checked' : ''}/> Strip all existing metadata</label>
        `;
        sb.querySelector('#meta-title').addEventListener('input', (e) => (toolState.metaTitle = e.target.value));
        sb.querySelector('#meta-author').addEventListener('input', (e) => (toolState.metaAuthor = e.target.value));
        sb.querySelector('#meta-subject').addEventListener('input', (e) => (toolState.metaSubject = e.target.value));
        sb.querySelector('#meta-keywords').addEventListener('input', (e) => (toolState.metaKeywords = e.target.value));
        sb.querySelector('#meta-strip').addEventListener('change', (e) => (toolState.stripMeta = e.target.checked));
        break;

      case 'jpg-to-pdf':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Page size</label>
            <select class="opt-select" id="img-pg-size">
              <option value="a4" ${toolState.imgPageSize === 'a4' ? 'selected' : ''}>A4 (210 × 297 mm)</option>
              <option value="letter" ${toolState.imgPageSize === 'letter' ? 'selected' : ''}>US Letter (8.5 × 11 in)</option>
              <option value="fit" ${toolState.imgPageSize === 'fit' ? 'selected' : ''}>Fit (Same as image)</option>
            </select>
          </div>
          <div class="opt-group">
            <label class="opt-label">Orientation</label>
            <select class="opt-select" id="img-orient">
              <option value="auto" ${toolState.imgOrientation === 'auto' ? 'selected' : ''}>Auto (Match image)</option>
              <option value="portrait" ${toolState.imgOrientation === 'portrait' ? 'selected' : ''}>Portrait</option>
              <option value="landscape" ${toolState.imgOrientation === 'landscape' ? 'selected' : ''}>Landscape</option>
            </select>
          </div>
          <div class="opt-group">
            <label class="opt-label">Margin</label>
            <select class="opt-select" id="img-margin">
              <option value="0" ${toolState.imgMargin === '0' ? 'selected' : ''}>No margin</option>
              <option value="20" ${toolState.imgMargin === '20' ? 'selected' : ''}>Small margin</option>
              <option value="48" ${toolState.imgMargin === '48' ? 'selected' : ''}>Large margin</option>
            </select>
          </div>
          <label class="check-row"><input type="checkbox" id="img-merge-all" ${toolState.imgMergeAll ? 'checked' : ''}/> Merge all images into one PDF</label>
        `;
        sb.querySelector('#img-pg-size').addEventListener('change', (e) => (toolState.imgPageSize = e.target.value));
        sb.querySelector('#img-orient').addEventListener('change', (e) => (toolState.imgOrientation = e.target.value));
        sb.querySelector('#img-margin').addEventListener('change', (e) => (toolState.imgMargin = e.target.value));
        sb.querySelector('#img-merge-all').addEventListener('change', (e) => (toolState.imgMergeAll = e.target.checked));
        break;

      case 'excel-to-pdf':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Sheets to include</label>
            <select class="opt-select" id="xl-sheet">
              <option value="__all__">All sheets (${toolState.excelSheets.length})</option>
              ${toolState.excelSheets.map((s) => `<option value="${escapeHtml(s)}" ${toolState.excelSheetChoice === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
            </select>
          </div>
          <div class="opt-group">
            <label class="opt-label">Page Orientation</label>
            <select class="opt-select" id="xl-orient">
              <option value="landscape" ${toolState.excelOrientation === 'landscape' ? 'selected' : ''}>Landscape (Recommended for tables)</option>
              <option value="portrait" ${toolState.excelOrientation === 'portrait' ? 'selected' : ''}>Portrait</option>
            </select>
          </div>
        `;
        sb.querySelector('#xl-sheet').addEventListener('change', (e) => (toolState.excelSheetChoice = e.target.value));
        sb.querySelector('#xl-orient').addEventListener('change', (e) => (toolState.excelOrientation = e.target.value));
        break;

      case 'html-to-pdf':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Input format</label>
            <div class="seg-tabs">
              <button class="seg-tab ${toolState.htmlInputType === 'markdown' ? 'active' : ''}" data-ht="markdown">Markdown</button>
              <button class="seg-tab ${toolState.htmlInputType === 'html' ? 'active' : ''}" data-ht="html">HTML</button>
            </div>
          </div>
          <div class="opt-group">
            <label class="opt-label">Page size</label>
            <select class="opt-select" id="ht-size">
              <option value="a4" ${toolState.htmlPageSize === 'a4' ? 'selected' : ''}>A4</option>
              <option value="letter" ${toolState.htmlPageSize === 'letter' ? 'selected' : ''}>US Letter</option>
            </select>
          </div>
          <div class="opt-group">
            <label class="opt-label">Orientation</label>
            <select class="opt-select" id="ht-orient">
              <option value="portrait" ${toolState.htmlOrientation === 'portrait' ? 'selected' : ''}>Portrait</option>
              <option value="landscape" ${toolState.htmlOrientation === 'landscape' ? 'selected' : ''}>Landscape</option>
            </select>
          </div>
        `;
        sb.querySelectorAll('[data-ht]').forEach((b) =>
          b.addEventListener('click', () => {
            toolState.htmlInputType = b.dataset.ht;
            renderSidebarOptions();
            renderMainStageContent();
          })
        );
        sb.querySelector('#ht-size').addEventListener('change', (e) => (toolState.htmlPageSize = e.target.value));
        sb.querySelector('#ht-orient').addEventListener('change', (e) => (toolState.htmlOrientation = e.target.value));
        break;

      case 'pdf-to-jpg':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Image format</label>
            <div class="seg-tabs">
              <button class="seg-tab ${toolState.imgOutFormat === 'jpeg' ? 'active' : ''}" data-of="jpeg">JPG</button>
              <button class="seg-tab ${toolState.imgOutFormat === 'png' ? 'active' : ''}" data-of="png">PNG</button>
            </div>
          </div>
          <div class="opt-group">
            <label class="opt-label">Resolution / DPI</label>
            <select class="opt-select" id="pdf-jpg-scale">
              <option value="1.5" ${toolState.imgOutScale === '1.5' ? 'selected' : ''}>Normal (1.5x)</option>
              <option value="2.0" ${toolState.imgOutScale === '2.0' ? 'selected' : ''}>High (2.0x — Recommended)</option>
              <option value="3.0" ${toolState.imgOutScale === '3.0' ? 'selected' : ''}>Ultra Crisp (3.0x)</option>
            </select>
          </div>
          <div class="opt-group">
            <label class="opt-label">Specific pages (optional)</label>
            <input class="opt-input" id="pdf-jpg-pages" value="${escapeHtml(toolState.imgOutPages)}" placeholder="All pages, or e.g. 1-3" />
          </div>
        `;
        sb.querySelectorAll('[data-of]').forEach((b) =>
          b.addEventListener('click', () => {
            toolState.imgOutFormat = b.dataset.of;
            renderSidebarOptions();
          })
        );
        sb.querySelector('#pdf-jpg-scale').addEventListener('change', (e) => (toolState.imgOutScale = e.target.value));
        sb.querySelector('#pdf-jpg-pages').addEventListener('input', (e) => (toolState.imgOutPages = e.target.value));
        break;

      case 'pdf-to-excel':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Export format</label>
            <div class="seg-tabs">
              <button class="seg-tab ${toolState.excelOutFormat === 'xlsx' ? 'active' : ''}" data-xo="xlsx">Excel (.xlsx)</button>
              <button class="seg-tab ${toolState.excelOutFormat === 'csv' ? 'active' : ''}" data-xo="csv">CSV</button>
            </div>
          </div>
          <p style="font-size:13px;color:var(--text-secondary);">Automatically detects columns and rows by text coordinates across all pages.</p>
        `;
        sb.querySelectorAll('[data-xo]').forEach((b) =>
          b.addEventListener('click', () => {
            toolState.excelOutFormat = b.dataset.xo;
            renderSidebarOptions();
          })
        );
        break;

      case 'pdf-to-text':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Output format</label>
            <div class="seg-tabs">
              <button class="seg-tab ${toolState.textOutFormat === 'txt' ? 'active' : ''}" data-to="txt">Plain Text (.txt)</button>
              <button class="seg-tab ${toolState.textOutFormat === 'md' ? 'active' : ''}" data-to="md">Markdown (.md)</button>
            </div>
          </div>
        `;
        sb.querySelectorAll('[data-to]').forEach((b) =>
          b.addEventListener('click', () => {
            toolState.textOutFormat = b.dataset.to;
            renderSidebarOptions();
          })
        );
        break;

      case 'watermark': {
        const wm = toolState.watermark;
        const positions = [
          'top-left', 'top-center', 'top-right',
          'middle-left', 'middle-center', 'middle-right',
          'bottom-left', 'bottom-center', 'bottom-right',
        ];
        sb.innerHTML = `
          <div class="opt-group">
            <div class="seg-tabs">
              <button class="seg-tab ${wm.mode === 'text' ? 'active' : ''}" data-wmm="text">Text</button>
              <button class="seg-tab ${wm.mode === 'image' ? 'active' : ''}" data-wmm="image">Image</button>
            </div>
          </div>
          ${
            wm.mode === 'text'
              ? `
              <div class="opt-group">
                <label class="opt-label">Watermark Text</label>
                <input class="opt-input" id="wm-text" value="${escapeHtml(wm.text)}" />
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;" class="opt-group">
                <div>
                  <label class="opt-label">Font size</label>
                  <input type="number" class="opt-input" id="wm-size" min="10" max="120" value="${wm.fontSize}" />
                </div>
                <div>
                  <label class="opt-label">Color</label>
                  <input type="color" class="opt-input" id="wm-color" value="${wm.color}" style="height:40px;padding:3px;" />
                </div>
              </div>
              <label class="check-row"><input type="checkbox" id="wm-tile" ${wm.tile ? 'checked' : ''}/> Tile across entire page</label>
            `
              : `
              <div class="opt-group">
                <label class="opt-label">Upload Watermark Image</label>
                <input type="file" id="wm-img-file" accept="image/png,image/jpeg" class="opt-input" />
              </div>
              <div class="opt-group">
                <label class="opt-label">Image Width (${Math.round(wm.imageScale * 100)}%)</label>
                <input type="range" min="10" max="80" value="${Math.round(wm.imageScale * 100)}" id="wm-img-scale" style="width:100%;" />
              </div>
            `
          }
          <div class="opt-group">
            <label class="opt-label">Opacity (${Math.round(wm.opacity * 100)}%)</label>
            <input type="range" min="10" max="100" value="${Math.round(wm.opacity * 100)}" id="wm-opacity" style="width:100%;" />
          </div>
          <div class="opt-group">
            <label class="opt-label">Rotation (${wm.rotation}°)</label>
            <input type="range" min="-90" max="90" value="${wm.rotation}" id="wm-rot" style="width:100%;" />
          </div>
          ${
            !wm.tile
              ? `<div class="opt-group">
                  <label class="opt-label">Position</label>
                  <div class="pos-grid">
                    ${positions
                      .map(
                        (pos) => `<button type="button" class="pos-cell ${wm.position === pos ? 'active' : ''}" data-wm-pos="${pos}"><span class="pos-cell-dot"></span></button>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }
          <div class="opt-group">
            <label class="opt-label">Pages (optional)</label>
            <input class="opt-input" id="wm-pages" value="${escapeHtml(wm.pagesStr)}" placeholder="All pages, or e.g. 1-3" />
          </div>
        `;
        sb.querySelectorAll('[data-wmm]').forEach((b) =>
          b.addEventListener('click', () => {
            wm.mode = b.dataset.wmm;
            renderSidebarOptions();
            interactiveEditor?.redrawOverlaysOnly();
          })
        );
        sb.querySelector('#wm-text')?.addEventListener('input', (e) => {
          wm.text = e.target.value;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#wm-size')?.addEventListener('input', (e) => {
          wm.fontSize = parseInt(e.target.value, 10) || 40;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#wm-color')?.addEventListener('input', (e) => {
          wm.color = e.target.value;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#wm-tile')?.addEventListener('change', (e) => {
          wm.tile = e.target.checked;
          renderSidebarOptions();
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#wm-opacity').addEventListener('input', (e) => {
          wm.opacity = parseInt(e.target.value, 10) / 100;
          e.target.previousElementSibling.textContent = `Opacity (${Math.round(wm.opacity * 100)}%)`;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#wm-rot').addEventListener('input', (e) => {
          wm.rotation = parseInt(e.target.value, 10) || 0;
          e.target.previousElementSibling.textContent = `Rotation (${wm.rotation}°)`;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#wm-pages').addEventListener('input', (e) => (wm.pagesStr = e.target.value));
        sb.querySelectorAll('[data-wm-pos]').forEach((c) =>
          c.addEventListener('click', () => {
            wm.position = c.dataset.wmPos;
            renderSidebarOptions();
            interactiveEditor?.redrawOverlaysOnly();
          })
        );
        sb.querySelector('#wm-img-scale')?.addEventListener('input', (e) => {
          wm.imageScale = parseInt(e.target.value, 10) / 100;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#wm-img-file')?.addEventListener('change', (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            wm.imageDataUrl = reader.result;
            interactiveEditor?.redrawOverlaysOnly();
          };
          reader.readAsDataURL(f);
        });
        break;
      }

      case 'page-numbers': {
        const pn = toolState.pageNum;
        const positions = [
          'top-left', 'top-center', 'top-right',
          'bottom-left', 'bottom-center', 'bottom-right',
        ];
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Position</label>
            <div class="pos-grid">
              ${positions
                .map(
                  (pos) => `<button type="button" class="pos-cell ${pn.position === pos ? 'active' : ''}" data-pn-pos="${pos}"><span class="pos-cell-dot"></span></button>`
                )
                .join('')}
            </div>
          </div>
          <div class="opt-group">
            <label class="opt-label">Number format</label>
            <select class="opt-select" id="pn-fmt">
              <option value="n" ${pn.format === 'n' ? 'selected' : ''}>1, 2, 3...</option>
              <option value="page-n" ${pn.format === 'page-n' ? 'selected' : ''}>Page 1, Page 2...</option>
              <option value="n-of-m" ${pn.format === 'n-of-m' ? 'selected' : ''}>1 / ${maxPages}</option>
              <option value="page-n-of-m" ${pn.format === 'page-n-of-m' ? 'selected' : ''}>Page 1 of ${maxPages}</option>
            </select>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;" class="opt-group">
            <div>
              <label class="opt-label">Start number</label>
              <input type="number" class="opt-input" id="pn-start" min="1" value="${pn.startNum}" />
            </div>
            <div>
              <label class="opt-label">Font size</label>
              <input type="number" class="opt-input" id="pn-size" min="8" max="28" value="${pn.fontSize}" />
            </div>
          </div>
          <label class="check-row"><input type="checkbox" id="pn-skip" ${pn.skipFirst ? 'checked' : ''}/> Skip cover / first page</label>
        `;
        sb.querySelectorAll('[data-pn-pos]').forEach((c) =>
          c.addEventListener('click', () => {
            pn.position = c.dataset.pnPos;
            renderSidebarOptions();
            interactiveEditor?.redrawOverlaysOnly();
          })
        );
        sb.querySelector('#pn-fmt').addEventListener('change', (e) => {
          pn.format = e.target.value;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#pn-start').addEventListener('input', (e) => {
          pn.startNum = parseInt(e.target.value, 10) || 1;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#pn-size').addEventListener('input', (e) => {
          pn.fontSize = parseInt(e.target.value, 10) || 11;
          interactiveEditor?.redrawOverlaysOnly();
        });
        sb.querySelector('#pn-skip').addEventListener('change', (e) => {
          pn.skipFirst = e.target.checked;
          interactiveEditor?.redrawOverlaysOnly();
        });
        break;
      }

      case 'sign':
        renderSignSidebar(sb);
        break;

      case 'edit-pdf':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Annotation Tool</label>
            <div class="seg-tabs">
              <button class="seg-tab ${toolState.editMode === 'text' ? 'active' : ''}" data-em="text">Text</button>
              <button class="seg-tab ${toolState.editMode === 'highlight' ? 'active' : ''}" data-em="highlight">Highlight</button>
              <button class="seg-tab ${toolState.editMode === 'rect' ? 'active' : ''}" data-em="rect">Box</button>
              <button class="seg-tab ${toolState.editMode === 'freehand' ? 'active' : ''}" data-em="freehand">Draw</button>
            </div>
          </div>
          ${
            toolState.editMode === 'text'
              ? `
              <div class="opt-group">
                <label class="opt-label">Text to stamp (click on page)</label>
                <input class="opt-input" id="ed-txt-in" value="${escapeHtml(toolState.editText)}" />
              </div>
              <div class="opt-group">
                <label class="opt-label">Font size</label>
                <input type="number" class="opt-input" id="ed-fs-in" min="10" max="48" value="${toolState.editFontSize}" />
              </div>
            `
              : ''
          }
          <div class="opt-group">
            <label class="opt-label">Color</label>
            <input type="color" class="opt-input" id="ed-col-in" value="${toolState.editColor}" style="height:40px;padding:3px;" />
          </div>
          <div style="display:flex;gap:8px;margin-bottom:12px;">
            <button class="icon-btn" id="ed-undo" style="flex:1;">↶ Undo</button>
            <button class="icon-btn" id="ed-clear" style="flex:1;">Clear all</button>
          </div>
          <div id="dynamic-status-pill" style="font-size:13px;color:var(--text-secondary);">${toolState.annotations.length} annotation(s) added</div>
        `;
        sb.querySelectorAll('[data-em]').forEach((b) =>
          b.addEventListener('click', () => {
            toolState.editMode = b.dataset.em;
            renderSidebarOptions();
          })
        );
        sb.querySelector('#ed-txt-in')?.addEventListener('input', (e) => (toolState.editText = e.target.value));
        sb.querySelector('#ed-fs-in')?.addEventListener('input', (e) => (toolState.editFontSize = e.target.value));
        sb.querySelector('#ed-col-in').addEventListener('input', (e) => (toolState.editColor = e.target.value));
        sb.querySelector('#ed-undo').addEventListener('click', () => {
          toolState.annotations.pop();
          interactiveEditor?.redrawOverlaysOnly();
          updateSidebarDynamicCounts();
        });
        sb.querySelector('#ed-clear').addEventListener('click', () => {
          toolState.annotations = [];
          interactiveEditor?.redrawOverlaysOnly();
          updateSidebarDynamicCounts();
        });
        break;

      case 'redact':
        sb.innerHTML = `
          <p style="font-size:13.5px;color:var(--text-secondary);">Drag rectangles over confidential text on the page. Click any black box to remove it.</p>
          <div style="display:flex;gap:8px;margin:14px 0;">
            <button class="icon-btn" id="red-undo" style="flex:1;">↶ Undo</button>
            <button class="icon-btn" id="red-clear" style="flex:1;">Clear all</button>
          </div>
          <div id="dynamic-status-pill" style="font-size:13px;font-weight:700;color:var(--brand-red);">${toolState.redactions.length} redaction box(es) marked</div>
        `;
        sb.querySelector('#red-undo').addEventListener('click', () => {
          toolState.redactions.pop();
          interactiveEditor?.redrawOverlaysOnly();
          updateSidebarDynamicCounts();
        });
        sb.querySelector('#red-clear').addEventListener('click', () => {
          toolState.redactions = [];
          interactiveEditor?.redrawOverlaysOnly();
          updateSidebarDynamicCounts();
        });
        break;

      case 'crop': {
        const c = toolState.crop;
        sb.innerHTML = `
          ${['topPct', 'rightPct', 'bottomPct', 'leftPct']
            .map((key) => {
              const label = key.replace('Pct', '').toUpperCase();
              return `
              <div class="opt-group">
                <label class="opt-label">${label} Margin (${c[key]}%)</label>
                <input type="range" min="0" max="35" value="${c[key]}" data-crop-key="${key}" style="width:100%;" />
              </div>`;
            })
            .join('')}
          <div class="opt-group">
            <label class="opt-label">Apply to</label>
            <select class="opt-select" id="crop-scope">
              <option value="all" ${c.scope === 'all' ? 'selected' : ''}>All pages</option>
              <option value="current" ${c.scope === 'current' ? 'selected' : ''}>Current page only</option>
            </select>
          </div>
        `;
        sb.querySelectorAll('[data-crop-key]').forEach((r) =>
          r.addEventListener('input', () => {
            c[r.dataset.cropKey] = parseInt(r.value, 10) || 0;
            r.previousElementSibling.textContent = `${r.dataset.cropKey.replace('Pct', '').toUpperCase()} Margin (${c[r.dataset.cropKey]}%)`;
            interactiveEditor?.redrawOverlaysOnly();
          })
        );
        sb.querySelector('#crop-scope').addEventListener('change', (e) => (c.scope = e.target.value));
        break;
      }

      case 'protect':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Password to Open PDF</label>
            <input type="password" class="opt-input" id="prot-pass" value="${escapeHtml(toolState.userPassword)}" placeholder="Enter strong password" />
          </div>
          <div class="opt-group">
            <label class="opt-label">Owner Password (optional)</label>
            <input type="password" class="opt-input" id="prot-owner" value="${escapeHtml(toolState.ownerPassword)}" placeholder="Defaults to open password" />
          </div>
          <div class="opt-group">
            <label class="opt-label">Document Permissions</label>
            <label class="check-row"><input type="checkbox" id="perm-print" ${toolState.allowPrinting ? 'checked' : ''}/> Allow Printing</label>
            <label class="check-row"><input type="checkbox" id="perm-copy" ${toolState.allowCopying ? 'checked' : ''}/> Allow Copying Text & Images</label>
            <label class="check-row"><input type="checkbox" id="perm-mod" ${toolState.allowModifying ? 'checked' : ''}/> Allow Modifying</label>
            <label class="check-row"><input type="checkbox" id="perm-ann" ${toolState.allowAnnotating ? 'checked' : ''}/> Allow Annotations</label>
          </div>
        `;
        sb.querySelector('#prot-pass').addEventListener('input', (e) => (toolState.userPassword = e.target.value));
        sb.querySelector('#prot-owner').addEventListener('input', (e) => (toolState.ownerPassword = e.target.value));
        sb.querySelector('#perm-print').addEventListener('change', (e) => (toolState.allowPrinting = e.target.checked));
        sb.querySelector('#perm-copy').addEventListener('change', (e) => (toolState.allowCopying = e.target.checked));
        sb.querySelector('#perm-mod').addEventListener('change', (e) => (toolState.allowModifying = e.target.checked));
        sb.querySelector('#perm-ann').addEventListener('change', (e) => (toolState.allowAnnotating = e.target.checked));
        break;

      case 'unlock':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Current PDF Password</label>
            <input type="password" class="opt-input" id="unl-pass" value="${escapeHtml(toolState.unlockPassword)}" placeholder="Enter password to unlock" />
          </div>
          <p style="font-size:12.5px;color:var(--text-secondary);">Unlocks and saves a clean PDF copy without password prompts.</p>
        `;
        sb.querySelector('#unl-pass').addEventListener('input', (e) => (toolState.unlockPassword = e.target.value));
        break;

      case 'ocr':
        sb.innerHTML = `
          <div class="opt-group">
            <label class="opt-label">Document Language</label>
            <select class="opt-select" id="ocr-lang">
              <option value="eng" ${toolState.ocrLang === 'eng' ? 'selected' : ''}>English (eng)</option>
              <option value="hin" ${toolState.ocrLang === 'hin' ? 'selected' : ''}>Hindi (hin)</option>
              <option value="eng+hin" ${toolState.ocrLang === 'eng+hin' ? 'selected' : ''}>English + Hindi</option>
              <option value="spa" ${toolState.ocrLang === 'spa' ? 'selected' : ''}>Spanish (spa)</option>
              <option value="fra" ${toolState.ocrLang === 'fra' ? 'selected' : ''}>French (fra)</option>
            </select>
          </div>
          <div class="opt-group">
            <label class="opt-label">Output Mode</label>
            <div class="seg-tabs">
              <button class="seg-tab ${toolState.ocrOutputMode === 'searchable-pdf' ? 'active' : ''}" data-om="searchable-pdf">Searchable PDF</button>
              <button class="seg-tab ${toolState.ocrOutputMode === 'txt' ? 'active' : ''}" data-om="txt">Text (.txt)</button>
            </div>
          </div>
          <p style="font-size:12.5px;color:var(--text-secondary);">Note: First OCR run downloads language data (~4-15 MB) from jsDelivr.</p>
        `;
        sb.querySelector('#ocr-lang').addEventListener('change', (e) => (toolState.ocrLang = e.target.value));
        sb.querySelectorAll('[data-om]').forEach((b) =>
          b.addEventListener('click', () => {
            toolState.ocrOutputMode = b.dataset.om;
            renderSidebarOptions();
          })
        );
        break;

      default:
        sb.innerHTML = `<p style="font-size:13.5px;color:var(--text-secondary);">Your document is ready. Click the button below to process and download.</p>`;
    }
  }

  function renderSignSidebar(sb) {
    sb.innerHTML = `
      <div class="opt-group">
        <div class="seg-tabs">
          <button class="seg-tab ${toolState.sigMode === 'draw' ? 'active' : ''}" data-sgm="draw">Draw</button>
          <button class="seg-tab ${toolState.sigMode === 'type' ? 'active' : ''}" data-sgm="type">Type</button>
          <button class="seg-tab ${toolState.sigMode === 'upload' ? 'active' : ''}" data-sgm="upload">Upload</button>
        </div>
      </div>

      ${
        toolState.sigMode === 'draw'
          ? `
          <div class="opt-group">
            <canvas id="sig-draw-pad" class="sig-pad-canvas" width="320" height="140"></canvas>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
              <input type="color" id="sig-color-in" value="${toolState.sigColor}" style="width:36px;height:30px;border:none;background:none;" />
              <button class="icon-btn" id="sig-clear-pad">Clear</button>
            </div>
          </div>`
          : toolState.sigMode === 'type'
          ? `
          <div class="opt-group">
            <label class="opt-label">Your Signature Text</label>
            <input class="opt-input" id="sig-type-in" value="${escapeHtml(toolState.sigTypedText)}" />
          </div>
          <div class="opt-group">
            <label class="opt-label">Style</label>
            <select class="opt-select" id="sig-font-sel">
              <option value="italic 44px Georgia, serif">Classic Serif Italic</option>
              <option value="italic 48px 'Brush Script MT', cursive">Handwritten Script</option>
              <option value="bold 38px 'Segoe UI', sans-serif">Modern Sans</option>
            </select>
          </div>`
          : `
          <div class="opt-group">
            <label class="opt-label">Upload Signature Image (PNG/JPG)</label>
            <input type="file" id="sig-img-upload" accept="image/*" class="opt-input" />
          </div>`
      }

      <label class="check-row"><input type="checkbox" id="sig-all-pages" ${toolState.sigAllPages ? 'checked' : ''}/> Place on all pages</label>
      <button class="icon-btn primary-pill" id="sig-place-btn" style="width:100%;height:42px;margin-bottom:10px;">+ Place Signature on Page</button>
      <div id="dynamic-status-pill" style="font-size:13px;color:var(--text-secondary);text-align:center;">${toolState.placements.length} signature(s) placed</div>
    `;

    sb.querySelectorAll('[data-sgm]').forEach((b) =>
      b.addEventListener('click', () => {
        toolState.sigMode = b.dataset.sgm;
        renderSignSidebar(sb);
      })
    );

    const pad = sb.querySelector('#sig-draw-pad');
    let hasDrawn = false;
    if (pad) {
      const ctx = pad.getContext('2d');
      ctx.lineWidth = 2.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = toolState.sigColor;
      let drawing = false;
      const getPos = (ev) => {
        const r = pad.getBoundingClientRect();
        const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
        const clientY = ev.touches ? ev.touches[0].clientY : ev.clientY;
        return { x: ((clientX - r.left) / r.width) * pad.width, y: ((clientY - r.top) / r.height) * pad.height };
      };
      const start = (ev) => {
        drawing = true;
        hasDrawn = true;
        const pt = getPos(ev);
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
      };
      const move = (ev) => {
        if (!drawing) return;
        const pt = getPos(ev);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      };
      const end = () => (drawing = false);

      pad.addEventListener('mousedown', start);
      pad.addEventListener('mousemove', move);
      window.addEventListener('mouseup', end);
      pad.addEventListener('touchstart', (e) => { e.preventDefault(); start(e); });
      pad.addEventListener('touchmove', (e) => { e.preventDefault(); move(e); });
      pad.addEventListener('touchend', end);

      sb.querySelector('#sig-color-in').addEventListener('input', (e) => {
        toolState.sigColor = e.target.value;
        ctx.strokeStyle = e.target.value;
      });
      sb.querySelector('#sig-clear-pad').addEventListener('click', () => {
        ctx.clearRect(0, 0, pad.width, pad.height);
        hasDrawn = false;
      });
    }

    sb.querySelector('#sig-type-in')?.addEventListener('input', (e) => (toolState.sigTypedText = e.target.value));
    sb.querySelector('#sig-font-sel')?.addEventListener('change', (e) => (toolState.sigTypedFont = e.target.value));
    sb.querySelector('#sig-all-pages').addEventListener('change', (e) => (toolState.sigAllPages = e.target.checked));

    sb.querySelector('#sig-img-upload')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => (toolState.sigDataUrl = r.result);
      r.readAsDataURL(f);
    });

    sb.querySelector('#sig-place-btn').addEventListener('click', () => {
      let dataUrl = null;
      if (toolState.sigMode === 'draw') {
        if (!hasDrawn) return showToast('Draw your signature in the white box first.', 'error');
        dataUrl = pad.toDataURL('image/png');
      } else if (toolState.sigMode === 'type') {
        const text = (toolState.sigTypedText || '').trim();
        if (!text) return showToast('Type your signature text first.', 'error');
        const c = document.createElement('canvas');
        c.width = 440;
        c.height = 130;
        const cctx = c.getContext('2d');
        cctx.font = toolState.sigTypedFont || "italic 44px Georgia, serif";
        cctx.fillStyle = toolState.sigColor || '#111827';
        cctx.textAlign = 'center';
        cctx.textBaseline = 'middle';
        cctx.fillText(text, c.width / 2, c.height / 2);
        dataUrl = c.toDataURL('image/png');
      } else {
        dataUrl = toolState.sigDataUrl;
        if (!dataUrl) return showToast('Upload a signature image first.', 'error');
      }

      toolState.placements.push({
        id: Date.now(),
        dataUrl,
        pageNum: interactiveEditor?.getCurrentPage() || 1,
        allPages: toolState.sigAllPages,
        xPct: 0.34,
        yPct: 0.72,
        wPct: 0.3,
        hPct: 0.1,
      });
      interactiveEditor?.redrawOverlaysOnly();
      updateSidebarDynamicCounts();
    });
  }

  function rotateAllFiles(delta) {
    files.forEach((f) => {
      f.rotation = ((f.rotation || 0) + delta) % 360;
    });
    renderFileThumbGrid(container.querySelector('#stage-main-content'));
  }

  async function executeTool() {
    stage = 'processing';
    progressPct = 10;
    progressLabel = 'Starting task...';
    render();

    const onProgress = (pct, msg) => {
      progressPct = pct;
      progressLabel = msg;
      const fill = container.querySelector('#proc-fill');
      const txt = container.querySelector('#proc-label');
      if (fill) fill.style.width = `${pct}%`;
      if (txt) txt.textContent = msg;
    };

    try {
      let res = null;
      const f0 = files[0];

      switch (tool.id) {
        case 'merge':
          if (files.length < 2) throw new Error('Add at least 2 PDF files to merge.');
          res = await mergePdfs(files, onProgress);
          break;
        case 'split':
          res = await splitPdf(f0.bytes, f0.file.name, {
            mode: toolState.splitMode,
            rangesStr: toolState.splitRanges,
            fixedCount: toolState.splitFixed,
          }, onProgress);
          break;
        case 'remove-pages':
          if (!toolState.selectedPages.size) throw new Error('Select at least 1 page to remove.');
          res = await removePages(f0.bytes, f0.file.name, toolState.selectedPages, onProgress);
          break;
        case 'extract-pages':
          res = await extractPages(
            f0.bytes,
            f0.file.name,
            Array.from(toolState.selectedPages).sort((a, b) => a - b),
            toolState.mergeExtracted,
            onProgress
          );
          break;
        case 'organize':
          res = await saveOrganizedPages(files, pageItems, onProgress);
          break;
        case 'rotate': {
          const map = {};
          files.forEach((f) => (map[f.id] = f.rotation || 0));
          res = await rotatePdfs(files, map, onProgress);
          break;
        }
        case 'compress':
          res = await compressPdf(f0.bytes, f0.file.name, { level: toolState.compressLevel }, onProgress);
          break;
        case 'repair':
          res = await repairAndMetadataPdf(f0.bytes, f0.file.name, {
            title: toolState.metaTitle,
            author: toolState.metaAuthor,
            subject: toolState.metaSubject,
            keywords: toolState.metaKeywords,
            stripMeta: toolState.stripMeta,
          }, onProgress);
          break;
        case 'jpg-to-pdf':
          res = await imagesToPdf(files, {
            pageSize: toolState.imgPageSize,
            orientation: toolState.imgOrientation,
            margin: toolState.imgMargin,
            mergeAll: toolState.imgMergeAll,
          }, onProgress);
          break;
        case 'word-to-pdf':
          res = await wordToPdf(f0.file, onProgress);
          break;
        case 'excel-to-pdf':
          res = await excelToPdf(f0.file, {
            orientation: toolState.excelOrientation,
            sheetChoice: toolState.excelSheetChoice,
          }, onProgress);
          break;
        case 'ppt-to-pdf':
          res = await pptToPdf(f0.file, onProgress);
          break;
        case 'html-to-pdf':
          res = await htmlOrMarkdownToPdf(toolState.htmlContent, {
            inputType: toolState.htmlInputType,
            pageSize: toolState.htmlPageSize,
            orientation: toolState.htmlOrientation,
            margin: toolState.htmlMargin,
          }, onProgress);
          break;
        case 'pdf-to-jpg':
          res = await pdfToImages(f0.bytes, f0.file.name, {
            format: toolState.imgOutFormat,
            scale: parseFloat(toolState.imgOutScale) || 2.0,
            pagesStr: toolState.imgOutPages,
          }, onProgress);
          break;
        case 'pdf-to-word':
          res = await pdfToWord(f0.bytes, f0.file.name, onProgress);
          break;
        case 'pdf-to-excel':
          res = await pdfToExcel(f0.bytes, f0.file.name, { format: toolState.excelOutFormat }, onProgress);
          break;
        case 'pdf-to-pptx':
          res = await pdfToPptx(f0.bytes, f0.file.name, onProgress);
          break;
        case 'pdf-to-text':
          res = await pdfToText(f0.bytes, f0.file.name, { format: toolState.textOutFormat }, onProgress);
          break;
        case 'sign':
          res = await applySignature(f0.bytes, f0.file.name, toolState.placements, onProgress);
          break;
        case 'watermark':
          res = await addWatermark(f0.bytes, f0.file.name, toolState.watermark, onProgress);
          break;
        case 'page-numbers':
          res = await addPageNumbers(f0.bytes, f0.file.name, toolState.pageNum, onProgress);
          break;
        case 'edit-pdf':
          res = await applyAnnotations(f0.bytes, f0.file.name, toolState.annotations, onProgress);
          break;
        case 'crop':
          res = await cropPdf(f0.bytes, f0.file.name, {
            ...toolState.crop,
            targetPage: interactiveEditor?.getCurrentPage() || 1,
          }, onProgress);
          break;
        case 'redact':
          res = await redactPdf(f0.bytes, f0.file.name, toolState.redactions, onProgress);
          break;
        case 'protect':
          res = await protectPdf(f0.bytes, f0.file.name, {
            userPassword: toolState.userPassword,
            ownerPassword: toolState.ownerPassword,
            permissions: {
              allowPrinting: toolState.allowPrinting,
              allowCopying: toolState.allowCopying,
              allowModifying: toolState.allowModifying,
              allowAnnotating: toolState.allowAnnotating,
            },
          }, onProgress);
          break;
        case 'unlock':
          res = await unlockPdf(f0.bytes, f0.file.name, toolState.unlockPassword, onProgress);
          break;
        case 'ocr':
          res = await ocrPdf(f0.bytes, f0.file.name, {
            lang: toolState.ocrLang,
            outputMode: toolState.ocrOutputMode,
          }, onProgress);
          break;
      }

      resultData = res;
      callbacks.onRecordHistory({
        toolId: tool.id,
        toolTitle: tool.title,
        filename: res.filename,
        blob: res.blob,
        mime: res.mime,
        sizeBytes: res.sizeBytes,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      stage = 'result';
      render();
      triggerDownload(res.blob, res.filename, res.mime);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Processing failed.', 'error', 4800);
      stage = 'active';
      render();
    }
  }

  function renderProcessing() {
    container.innerHTML = `
      <div class="result-stage">
        <div class="progress-box">
          <div class="tool-icon-tile" style="background:${tool.color};margin:0 auto 14px;">${tool.icon}</div>
          <h2 style="margin:0 0 6px;">Processing ${tool.title}...</h2>
          <div class="progress-bar-track">
            <div class="progress-bar-fill" id="proc-fill" style="width:${progressPct}%"></div>
          </div>
          <p id="proc-label" style="margin:0;color:var(--text-secondary);font-size:14px;">${escapeHtml(progressLabel)}</p>
        </div>
      </div>
    `;
  }

  function renderResult() {
    const chainList = (tool.chainTo || []).map(getToolById).filter(Boolean);
    const canChain = resultData.mime === 'application/pdf' && chainList.length > 0;

    container.innerHTML = `
      <div class="result-stage">
        <div class="result-card">
          <div class="result-icon-circle">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <h1 class="result-title">Your file is ready!</h1>
          <div class="result-stats">
            <span>✓ ${escapeHtml(resultData.summary || 'Completed successfully')}</span>
            <span>· ${formatBytes(resultData.sizeBytes)}</span>
          </div>
          <div>
            <button class="download-main-btn" id="res-download-btn">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              <span>Download ${escapeHtml(resultData.filename)}</span>
            </button>
          </div>

          ${
            resultData.textPreview
              ? `<div style="margin-top:22px;text-align:left;">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                    <strong style="font-size:13.5px;">Extracted Text Preview</strong>
                    <button class="icon-btn" id="copy-text-btn">Copy text</button>
                  </div>
                  <textarea class="opt-textarea" readonly style="min-height:190px;font-size:12.5px;">${escapeHtml(resultData.textPreview)}</textarea>
                </div>`
              : ''
          }

          ${
            resultData.gallery && resultData.gallery.length > 1
              ? `<div style="margin-top:22px;text-align:left;">
                  <strong style="font-size:13.5px;display:block;margin-bottom:10px;">Converted Pages Preview</strong>
                  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:10px;max-height:240px;overflow:auto;">
                    ${resultData.gallery
                      .map(
                        (g, gi) => `
                      <div style="border:1px solid var(--border-light);border-radius:8px;padding:6px;text-align:center;">
                        <img src="${g.dataUrl}" style="width:100%;height:96px;object-fit:contain;border-radius:4px;" />
                        <button class="icon-btn" style="width:100%;height:26px;font-size:11px;margin-top:4px;" data-gal-dl="${gi}">Pg ${g.pageNum}</button>
                      </div>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }

          ${
            canChain
              ? `<div class="chain-tools-section">
                  <div class="chain-tools-label">Continue working with this PDF</div>
                  <div class="chain-tools-row">
                    ${chainList
                      .map(
                        (ct) => `<button class="chain-btn" data-chain-id="${ct.id}">➔ ${ct.title}</button>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }

          <div style="margin-top:24px;display:flex;justify-content:center;gap:12px;">
            <button class="icon-btn" id="res-again-btn">↻ Process another file</button>
            <button class="icon-btn" id="res-home-btn">All PDF Tools</button>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#res-download-btn').addEventListener('click', () => {
      triggerDownload(resultData.blob, resultData.filename, resultData.mime);
    });

    container.querySelector('#copy-text-btn')?.addEventListener('click', async () => {
      await navigator.clipboard.writeText(resultData.textPreview);
      showToast('Extracted text copied to clipboard!', 'success');
    });

    container.querySelectorAll('[data-gal-dl]').forEach((b) =>
      b.addEventListener('click', () => {
        const g = resultData.gallery[parseInt(b.dataset.galDl, 10)];
        triggerDownload(g.blob, g.filename, g.blob.type);
      })
    );

    container.querySelectorAll('[data-chain-id]').forEach((b) =>
      b.addEventListener('click', () => {
        const nextFile = new File([resultData.blob], resultData.filename, { type: 'application/pdf' });
        callbacks.onOpenTool(b.dataset.chainId, [nextFile]);
      })
    );

    container.querySelector('#res-again-btn').addEventListener('click', () => {
      resetToolState(tool);
      render();
    });
    container.querySelector('#res-home-btn').addEventListener('click', callbacks.onGoHome);
  }

  return { open };
}
