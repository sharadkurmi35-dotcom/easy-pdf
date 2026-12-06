import { SITE_CONFIG } from './config.js';
import { getToolById } from './tools-registry.js';
import { initHeaderNav } from './ui/header-nav.js';
import { initHomeView } from './ui/home-view.js';
import { initWorkspaceView } from './ui/workspace-view.js';

const state = {
  lang: localStorage.getItem('easypdf_lang') || SITE_CONFIG.defaultLanguage || 'en',
  theme: localStorage.getItem('easypdf_theme') || 'light',
  activeToolId: null,
  history: [],
};

document.documentElement.setAttribute('data-theme', state.theme);

const homeEl = document.getElementById('home-view');
const workspaceEl = document.getElementById('workspace-view');

const callbacks = {
  onGoHome() {
    state.activeToolId = null;
    if (window.location.hash) {
      history.pushState(null, '', window.location.pathname);
    }
    homeEl.classList.remove('hidden');
    workspaceEl.classList.add('hidden');
    header.render();
    home.render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  async onOpenTool(toolId, preloadedFiles = null) {
    const tool = getToolById(toolId);
    if (!tool) return callbacks.onGoHome();
    state.activeToolId = toolId;
    window.location.hash = `#/tool/${toolId}`;
    homeEl.classList.add('hidden');
    workspaceEl.classList.remove('hidden');
    header.render();
    await workspace.open(toolId, preloadedFiles);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  onToggleLang() {
    state.lang = state.lang === 'en' ? 'hi' : 'en';
    localStorage.setItem('easypdf_lang', state.lang);
    header.render();
    if (state.activeToolId) {
      workspace.open(state.activeToolId);
    } else {
      home.render();
    }
  },

  onToggleTheme() {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('easypdf_theme', state.theme);
    document.documentElement.setAttribute('data-theme', state.theme);
    header.render();
  },

  onRecordHistory(item) {
    state.history.unshift(item);
    if (state.history.length > 20) state.history.pop();
    header.render();
  },
};

const header = initHeaderNav(state, callbacks);
const home = initHomeView(state, callbacks);
const workspace = initWorkspaceView(state, callbacks);

function syncFromHash() {
  const hash = window.location.hash || '';
  const m = hash.match(/^#\/tool\/([a-z0-9-]+)$/i);
  if (m && getToolById(m[1])) {
    state.activeToolId = m[1];
    homeEl.classList.add('hidden');
    workspaceEl.classList.remove('hidden');
    header.render();
    workspace.open(m[1]);
  } else {
    state.activeToolId = null;
    homeEl.classList.remove('hidden');
    workspaceEl.classList.add('hidden');
    header.render();
    home.render();
  }
}

window.addEventListener('hashchange', syncFromHash);
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (state.activeToolId) callbacks.onGoHome();
    setTimeout(() => home.focusSearch(), 40);
  }
});

syncFromHash();
