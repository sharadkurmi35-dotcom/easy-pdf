import { I18N, SITE_CONFIG } from '../config.js';
import { CATEGORIES, TOOLS, getToolById } from '../tools-registry.js';
import { formatBytes, triggerDownload } from '../utils/dom.js';

export function initHeaderNav(state, callbacks) {
  const header = document.getElementById('site-header');

  function render() {
    const t = I18N[state.lang] || I18N.en;
    const toPdfTools = TOOLS.filter((x) => x.category === 'to-pdf');
    const fromPdfTools = TOOLS.filter((x) => x.category === 'from-pdf');

    const renderMegaBtn = (tool) => `
      <button class="mega-tool-btn" data-nav-tool="${tool.id}">
        <span class="mega-tool-dot" style="background:${tool.color}">${tool.icon}</span>
        <span>${tool.title}</span>
      </button>
    `;

    header.innerHTML = `
      <div class="header-inner">
        <div class="header-left">
          <button class="brand-logo" id="brand-home-btn" aria-label="${SITE_CONFIG.brandName} Home">
            <span class="brand-mark">${SITE_CONFIG.brandLogoSvg}</span>
            <span class="brand-wordmark">
              <span>${SITE_CONFIG.brandFirst}</span>
              <span class="accent">${SITE_CONFIG.brandSecond}</span>
            </span>
          </button>

          <nav class="main-nav" id="main-nav">
            <div class="nav-item">
              <button class="nav-link ${state.activeToolId === 'merge' ? 'active' : ''}" data-nav-tool="merge">${t.navMerge}</button>
            </div>
            <div class="nav-item">
              <button class="nav-link ${state.activeToolId === 'split' ? 'active' : ''}" data-nav-tool="split">${t.navSplit}</button>
            </div>
            <div class="nav-item">
              <button class="nav-link ${state.activeToolId === 'compress' ? 'active' : ''}" data-nav-tool="compress">${t.navCompress}</button>
            </div>

            <div class="nav-item" data-dropdown="convert">
              <button class="nav-link" data-dropdown-toggle="convert">
                ${t.navConvert}
                <svg class="nav-chevron" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd"/></svg>
              </button>
              <div class="mega-menu">
                <div class="mega-grid-2">
                  <div>
                    <div class="mega-col-title">Convert to PDF</div>
                    ${toPdfTools.map(renderMegaBtn).join('')}
                  </div>
                  <div>
                    <div class="mega-col-title">Convert from PDF</div>
                    ${fromPdfTools.map(renderMegaBtn).join('')}
                  </div>
                </div>
              </div>
            </div>

            <div class="nav-item" data-dropdown="all">
              <button class="nav-link" data-dropdown-toggle="all">
                ${t.navAllTools}
                <svg class="nav-chevron" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd"/></svg>
              </button>
              <div class="mega-menu mega-wide">
                <div class="mega-grid-all">
                  ${CATEGORIES.map(
                    (cat) => `
                    <div>
                      <div class="mega-col-title">${state.lang === 'hi' ? cat.labelHi : cat.label}</div>
                      ${TOOLS.filter((x) => x.category === cat.id).map(renderMegaBtn).join('')}
                    </div>
                  `
                  ).join('')}
                </div>
              </div>
            </div>
          </nav>
        </div>

        <div class="header-right">
          <button class="icon-btn" id="history-btn" title="Recent exports">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <span>${t.historyBtn} (${state.history.length})</span>
          </button>
          <button class="icon-btn" id="lang-toggle-btn" title="Switch language">
            ${state.lang === 'en' ? 'EN / हिं' : 'हिं / EN'}
          </button>
          <button class="icon-btn" id="theme-toggle-btn" title="Toggle Light/Dark theme">
            ${state.theme === 'dark' ? '☀️' : '🌙'}
          </button>
          <button class="icon-btn mobile-menu-toggle" id="mobile-menu-btn" aria-label="Menu">☰</button>
        </div>
      </div>
    `;

    header.querySelector('#brand-home-btn').addEventListener('click', () => callbacks.onGoHome());
    header.querySelectorAll('[data-nav-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeDropdowns();
        callbacks.onOpenTool(btn.dataset.navTool);
      });
    });

    header.querySelectorAll('[data-dropdown-toggle]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const item = btn.closest('.nav-item');
        const wasOpen = item.classList.contains('open');
        closeDropdowns();
        if (!wasOpen) item.classList.add('open');
      });
    });

    header.querySelector('#lang-toggle-btn').addEventListener('click', callbacks.onToggleLang);
    header.querySelector('#theme-toggle-btn').addEventListener('click', callbacks.onToggleTheme);
    header.querySelector('#history-btn').addEventListener('click', openHistoryModal);
    header.querySelector('#mobile-menu-btn').addEventListener('click', () => {
      header.querySelector('#main-nav').classList.toggle('mobile-open');
    });
  }

  function closeDropdowns() {
    header.querySelectorAll('.nav-item.open').forEach((el) => el.classList.remove('open'));
    const nav = header.querySelector('#main-nav');
    if (nav) nav.classList.remove('mobile-open');
  }

  function openHistoryModal() {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <h3 style="margin:0;font-size:19px;">Session History (${state.history.length})</h3>
          <button class="icon-btn" id="close-hist-modal">✕</button>
        </div>
        ${
          state.history.length === 0
            ? `<p style="color:var(--text-secondary);margin:20px 0;">No exported files in this session yet. Run any PDF tool to see outputs here.</p>`
            : `<div style="display:flex;flex-direction:column;gap:10px;">
                ${state.history
                  .map(
                    (h, i) => `
                  <div style="padding:12px;border:1px solid var(--border-light);border-radius:10px;background:var(--bg-surface-alt);display:flex;justify-content:space-between;align-items:center;gap:10px;">
                    <div style="min-width:0;">
                      <div style="font-weight:700;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${h.filename}</div>
                      <div style="font-size:12px;color:var(--text-muted);">${h.toolTitle} · ${formatBytes(h.sizeBytes)} · ${h.time}</div>
                    </div>
                    <div style="display:flex;gap:6px;flex-shrink:0;">
                      <button class="icon-btn primary-pill" data-hist-dl="${i}">Download</button>
                      ${
                        h.mime === 'application/pdf'
                          ? `<button class="icon-btn" data-hist-chain="${i}">Compress</button>`
                          : ''
                      }
                    </div>
                  </div>
                `
                  )
                  .join('')}
              </div>`
        }
      </div>
    `;
    document.body.appendChild(backdrop);
    backdrop.querySelector('#close-hist-modal').addEventListener('click', () => backdrop.remove());
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.remove();
    });
    backdrop.querySelectorAll('[data-hist-dl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = state.history[parseInt(btn.dataset.histDl, 10)];
        triggerDownload(entry.blob, entry.filename, entry.mime);
      });
    });
    backdrop.querySelectorAll('[data-hist-chain]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const entry = state.history[parseInt(btn.dataset.histChain, 10)];
        backdrop.remove();
        const file = new File([entry.blob], entry.filename, { type: 'application/pdf' });
        callbacks.onOpenTool('compress', [file]);
      });
    });
  }

  document.addEventListener('click', (e) => {
    if (!header.contains(e.target)) closeDropdowns();
  });

  return { render };
}
