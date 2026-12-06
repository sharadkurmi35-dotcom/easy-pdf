import { I18N, SITE_CONFIG } from '../config.js';
import { CATEGORIES, TOOLS } from '../tools-registry.js';

export function initHomeView(state, callbacks) {
  const container = document.getElementById('home-view');
  let selectedCat = 'all';
  let searchQuery = '';

  function render() {
    const t = I18N[state.lang] || I18N.en;
    const filtered = TOOLS.filter((tool) => {
      const catMatch = selectedCat === 'all' || tool.category === selectedCat;
      const q = searchQuery.trim().toLowerCase();
      const qMatch =
        !q ||
        tool.title.toLowerCase().includes(q) ||
        tool.desc.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q);
      return catMatch && qMatch;
    });

    container.innerHTML = `
      <section class="home-hero">
        <div class="hero-inner">
          <div class="hero-privacy-pill">
            <span class="hero-privacy-dot"></span>
            <span>${t.privacyPill}</span>
          </div>
          <h1 class="hero-title">${t.heroTitle}</h1>
          <p class="hero-subtitle">${t.heroSubtitle}</p>
        </div>
      </section>

      <div class="home-controls">
        <div class="category-pills">
          <button class="cat-pill ${selectedCat === 'all' ? 'active' : ''}" data-cat="all">${t.catAll}</button>
          ${CATEGORIES.map(
            (cat) => `
            <button class="cat-pill ${selectedCat === cat.id ? 'active' : ''}" data-cat="${cat.id}">
              ${state.lang === 'hi' ? cat.labelHi : cat.label}
            </button>
          `
          ).join('')}
        </div>

        <div class="search-box">
          <svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
          </svg>
          <input type="text" id="tool-search-input" placeholder="${t.searchPlaceholder}" value="${searchQuery.replace(/"/g, '&quot;')}" />
          <span class="search-kbd">Ctrl K</span>
        </div>
      </div>

      <section class="tools-container">
        ${
          filtered.length
            ? `<div class="tools-grid">
                ${filtered
                  .map(
                    (tool) => `
                  <button class="tool-card" data-tool-id="${tool.id}">
                    <div class="tool-card-top">
                      <span class="tool-icon-tile" style="background:${tool.color}">${tool.icon}</span>
                      ${
                        tool.badge
                          ? `<span class="tool-badge ${tool.badge === 'New' ? 'new' : ''}">${tool.badge}</span>`
                          : ''
                      }
                    </div>
                    <h3 class="tool-title">${tool.title}</h3>
                    <p class="tool-desc">${tool.desc}</p>
                  </button>
                `
                  )
                  .join('')}
              </div>`
            : `<div style="text-align:center;padding:60px 20px;color:var(--text-secondary);">
                <h3>No matching PDF tools found for "${searchQuery}"</h3>
                <button class="cat-pill active" id="reset-filter-btn">Show all 27 tools</button>
              </div>`
        }
      </section>

      <section class="why-section">
        <div class="why-inner">
          <h2>${t.whyTitle}</h2>
          <p class="why-subtitle">${t.whySubtitle}</p>
          <div class="why-grid">
            <div class="why-card">
              <div class="why-card-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              </div>
              <h3>100% Browser Privacy</h3>
              <p>Every merge, split, compression, OCR, signature, and conversion runs locally on your device. Zero server uploads.</p>
            </div>
            <div class="why-card">
              <div class="why-card-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
              </div>
              <h3>27 Complete PDF Tools</h3>
              <p>From Merge, Split, and Compress to PDF-to-Word (.docx), Excel (.xlsx), PowerPoint (.pptx), Sign, Redact, and 128-bit Encrypt.</p>
            </div>
            <div class="why-card">
              <div class="why-card-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
              </div>
              <h3>Chained Workflows</h3>
              <p>Merge your files, then jump directly into Compress, Watermark, or Protect PDF in one click without downloading twice.</p>
            </div>
          </div>
        </div>
      </section>

      <footer class="site-footer">
        <div class="footer-inner">
          <div>
            <div class="brand-logo" style="margin-bottom:10px;cursor:default;">
              <span class="brand-mark">${SITE_CONFIG.brandLogoSvg}</span>
              <span class="brand-wordmark">
                <span>${SITE_CONFIG.brandFirst}</span>
                <span class="accent">${SITE_CONFIG.brandSecond}</span>
              </span>
            </div>
            <p style="margin:0;color:var(--text-secondary);font-size:13.5px;max-width:300px;">
              ${SITE_CONFIG.tagline}. Built with modern web standards and local client-side PDF processing.
            </p>
          </div>
          <div class="footer-col">
            <h4>Organize & Optimize</h4>
            <ul class="footer-links">
              <li><button data-foot-tool="merge">Merge PDF</button></li>
              <li><button data-foot-tool="split">Split PDF</button></li>
              <li><button data-foot-tool="compress">Compress PDF</button></li>
              <li><button data-foot-tool="organize">Organize PDF</button></li>
            </ul>
          </div>
          <div class="footer-col">
            <h4>Convert PDF</h4>
            <ul class="footer-links">
              <li><button data-foot-tool="jpg-to-pdf">JPG to PDF</button></li>
              <li><button data-foot-tool="word-to-pdf">Word to PDF</button></li>
              <li><button data-foot-tool="pdf-to-word">PDF to Word</button></li>
              <li><button data-foot-tool="pdf-to-jpg">PDF to JPG</button></li>
            </ul>
          </div>
          <div class="footer-col">
            <h4>Edit & Security</h4>
            <ul class="footer-links">
              <li><button data-foot-tool="sign">Sign PDF</button></li>
              <li><button data-foot-tool="watermark">Watermark PDF</button></li>
              <li><button data-foot-tool="protect">Protect PDF</button></li>
              <li><button data-foot-tool="ocr">OCR PDF</button></li>
            </ul>
          </div>
        </div>
        <div class="footer-bottom">
          <span>© ${new Date().getFullYear()} ${SITE_CONFIG.brandName}</span>
          <span>Customize brand &amp; colors anytime in <code>js/config.js</code> &amp; <code>css/theme.css</code></span>
        </div>
      </footer>
    `;

    container.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCat = btn.dataset.cat;
        render();
      });
    });

    const searchInput = container.querySelector('#tool-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const pos = e.target.selectionStart;
        searchQuery = e.target.value;
        render();
        const nextInput = container.querySelector('#tool-search-input');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    const resetBtn = container.querySelector('#reset-filter-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        selectedCat = 'all';
        searchQuery = '';
        render();
      });
    }

    container.querySelectorAll('[data-tool-id], [data-foot-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        callbacks.onOpenTool(btn.dataset.toolId || btn.dataset.footTool);
      });
    });
  }

  function focusSearch() {
    const input = container.querySelector('#tool-search-input');
    if (input) {
      input.focus();
      input.select();
    }
  }

  return { render, focusSearch };
}
