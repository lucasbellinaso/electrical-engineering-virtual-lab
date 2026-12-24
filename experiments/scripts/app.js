import {guardReload, reloadConfirmed} from '../../assets/js/ui/reload-guard.js?v=1.1.183';
import {createExampleLinks, requestedExample} from '../../assets/js/ui/example-links.js?v=1.1.183';
import { handoffIdFrom, peekScriptsHandoff, dropScriptsHandoff } from '../../assets/js/scripts-handoff.js';
import { parse as parseProjectSource } from '../../assets/js/script/parser.js';
import { createFontPicker, FONT_LABEL } from '../../assets/js/ui/font-preferences.js';
import { setupTheme, registerPWA } from '../../assets/js/common.js';
import { resolveVariableLatex } from '../../assets/js/graphics/figure-text.js';
import { renderLatexSvg } from '../../assets/js/graphics/latex-svg.js';
import { setupOfflineButton } from '../../assets/js/offline.js';
import { setupCiteButton } from '../../assets/js/cite-button.js';
import { createScriptLinks } from './script-links.js';
import { readHeader } from '../../assets/js/script-header.js';
import { READER_FIG, ownership, readerFigures, splitFigures, toReaderSpec } from './research-core.js';
// EEVL Scripts · fase 3: interface mínima (console, workspace, editor).
// Página experimental. O editor é o CodeMirror 6 (editor.js, num ShadowRoot); o <textarea> abaixo é a reserva usada se o
// CodeMirror não carregar. Sem scripts nem estilos inline (CSP).
import { createSession } from '../../assets/js/script/exec/host.js';
import { GREEK_ENTRIES, cap, isConstant, greekQuery } from './greek.js';
import { formatDisp } from '../../assets/js/script/runtime/format.js';
import { parseHelpCommand, helpEntry, loadHelpLang, formatHelpText, formatNotFound, helpUrl } from './help-core.js';
import { createFigurePanel } from '../../assets/js/ui/figures/figures.js?v=1.1.183';
import { initLayout } from './layout.js?v=1.1.60';
import { initPanelControls, renderPanelToggle } from './panel-controls.js?v=1.1.60';
import { FONT_SIZES, FONT_KEY, parseFont } from './layout-core.js';
import { conflictingFile, executableStem, protectedFunctionName } from '../../assets/js/script/translate/protected-names.js';
import { createTabs, validateName, uniqueName, extensionOf, decodeFileBytes, FilesError, LIMITS, DEFAULT_EXTENSION } from './files-core.js';
import { createFilesStore } from './files-store.js';
import { showUndo } from './undo-toast.js';
import {bindAppsMenu, bindHeaderMenu} from '../../assets/js/ui/apps-menu.js';
import { openContextMenu, closeContextMenu, bindContextMenu } from './context-menu.js?v=1.1.57';
import { EXAMPLES } from './examples.js';
import { planOpenExample, exampleMenuItems } from './examples-core.js';
import { keepExtension, baseName, pastThreshold, insertionSlot, targetIndex, autoScrollStep, scrollToReveal } from './tabs-core.js';
import { validateTarget, renameStrategy, folderNameOf, shouldRefresh, copyName, folderView, isDirHandle, restoreAction, canRelink } from './folder-core.js?v=1.1.183';
import { createFolderStore } from './folder-store.js';
import { createTableViewer } from './table-view.js';
import { menuPlan, valueLiteral, validateVarName, plotKind, cmdDisplay, cmdClear, cmdClearAll, cmdPlot, cmdRename } from './ws-core.js';
import { allDiagnostics } from './editor-core.js';
import { needsFiles, prepareRunFiles, createFileWriter, downloadText } from './files-io.js';
import { indexProjectDirectory, projectNameConflict, listVisibleDirectory, imageMime, downloadFile, renameDirectoryEntry, duplicateDirectoryFile, removeDirectoryEntry, createDirectoryActionIcons, validLeaf, createImageViewer } from '../../assets/js/project-directory.js?v=1.1.183';
import { saveProject, createProjectSaveGuard } from '../../assets/js/project-files.js';
import { createPresenterControls } from './presenter-host.js?v=1.1.107';
import { createMirrorCapture } from './presenter-mirror.js?v=1.1.90';
const figures = createFigurePanel(); // painel Figuras (figures.js): recebe as mensagens `fig` do Worker
document.getElementById('col-right').append(figures.panel); // computador: Figuras na coluna direita, abaixo do Workspace (no celular a coluna é transparente)

const LANGS = ['pt-BR', 'en', 'es'];
const MAX_CONSOLE_LINES = 10000;
const MAX_CONSOLE_CHARS = 2 * 1024 * 1024;
const $ = (id) => document.getElementById(id);

// ---- Idioma e tema -----------------------------------------------------------------
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sem persistência */ } },
};
function pickLanguage() {
  const saved = store.get('eevl-language');
  if (LANGS.includes(saved)) return saved;
  const nav = (navigator.language || 'en').toLowerCase();
  return nav.startsWith('pt') ? 'pt-BR' : nav.startsWith('es') ? 'es' : 'en';
}
setupTheme();
// Tamanho da fonte (lista "Fonte"): uma variável CSS no <html> vale para o editor, a Command Window e o Workspace.
const SPLIT_LABEL = { folder: 'splitFolder', right: 'splitRight', console: 'splitConsole', ws: 'splitWs' };
let fontKey = parseFont(store.get(FONT_KEY));
function applyFont() {
  document.documentElement.dataset.font = fontKey;
  document.documentElement.style.setProperty('--s-fs', `${FONT_SIZES[fontKey]}px`);
}
applyFont();

let dict = {};
let lang = pickLanguage();
let locales = {};
// Texto traduzido com {parâmetros}; chave ausente cai para en e depois para a própria chave.
function tr(key, params = {}) {
  const raw = dict[key] ?? locales.en?.[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (m, p) => (p in params ? String(params[p]) : m));
}

// ---- Referências do DOM ------------------------------------------------------------
const editor = $('editor');
const gutter = $('gutter');
const consoleEl = $('console');
const cmd = $('cmd');
const layout = $('layout');
const runBtn = $('run');
const stopBtn = $('stop');
const fastBtn = $('fast-run');
const formatSel = $('format');
const cmHost = $('cm-host');
// Controlador do CodeMirror (editor.js) ou null quando o editor é o <textarea> de reserva.
let cm = null;
let fontPicker = null;
let panes = null; // divisórias e pasta recolhível (layout.js)
let panelControls = null;
const edGet = () => (cm ? cm.getValue() : editor.value);
const edFocus = () => { panelControls?.setMinimized('editor', false); if (cm) cm.focus(); else editor.focus(); };

// ---- Tradução da página ------------------------------------------------------------
function applyLanguage() {
  document.documentElement.lang = lang;
  document.title = tr('pageTitle');
  for (const el of document.querySelectorAll('[data-m]')) el.textContent = tr(el.dataset.m);
  for (const el of document.querySelectorAll('[data-m-aria]')) el.setAttribute('aria-label', tr(el.dataset.mAria));
  for (const el of document.querySelectorAll('[data-m-title]')) el.title = tr(el.dataset.mTitle);
  for (const el of document.querySelectorAll('[data-m-placeholder]')) el.setAttribute('placeholder', tr(el.dataset.mPlaceholder));
  for (const el of document.querySelectorAll('[data-m-tip]')) el.dataset.tip = tr(el.dataset.mTip);
  for (const b of document.querySelectorAll('.s-greek-btn')) b.setAttribute('aria-label', tr('greekButton'));
  $('language').value = lang;
  $('font-size').value = fontKey;
  fontPicker?.setValue(fontKey);
  renderFolderToggle();
  for (const n of ['folder', 'right', 'console', 'ws']) $(`split-${n}`).dataset.tip = tr('splitTip');
  $('tab-hint').textContent = tr(cm ? 'tabHintCm' : 'tabHint');
  // A dica de teclas saiu da barra do editor: fica no texto acessível do editor e na dica do botão "?".
  $('help-cursor').dataset.tip = `${tr('helpCursorTip')}. ${$('tab-hint').textContent}`;
  if (cm) cm.setLanguage(lang, tr);
  scheduleProblems(0);
  buildPalette();
  renderStatus();
  renderWorkspace();
  renderDebug();
  renderFiles();
  panelControls?.refresh();
  document.dispatchEvent(new CustomEvent('languagechange'));
}

// ---- Menus (configurações e arquivos no celular) ------------------------------------------------------
// No celular o botão abre um popover (aria-haspopup/aria-expanded); no computador os controles ficam na própria barra.
const narrowMq = window.matchMedia('(max-width: 820px)');
// Interface de celular = reduzida: sem depuração (breakpoints, passos, painel) nem Run Selection. É o mesmo critério do layout
// compacto (narrowMq); no celular nenhum breakpoint vai ao host, então a execução nunca pausa sem controles para continuar.
const liteUi = () => narrowMq.matches;
const menus = [...document.querySelectorAll('.s-menu')].map((box) => ({ box, btn: box.querySelector('.s-menu-btn'), pop: box.querySelector('.s-menu-pop') }));
const menuItems = (m) => [...m.pop.querySelectorAll('button:not(:disabled), select:not(:disabled), a[href]')].filter((x) => !x.closest('[hidden]') && x.getClientRects().length > 0);
function menuIsOpen(m) { return m.box.classList.contains('is-open'); }
function closeMenu(m, restoreFocus) {
  if (!menuIsOpen(m)) return;
  m.box.classList.remove('is-open');
  m.btn.setAttribute('aria-expanded', 'false');
  if (restoreFocus) m.btn.focus();
}
function openMenu(m) {
  for (const o of menus) if (o !== m) closeMenu(o, false);
  const r = m.btn.getBoundingClientRect();
  m.pop.style.top = `${Math.round(r.bottom + 4)}px`;
  m.pop.style.right = `${Math.max(8, Math.round(document.documentElement.clientWidth - r.right))}px`;
  m.box.classList.add('is-open');
  m.btn.setAttribute('aria-expanded', 'true');
  const first = menuItems(m)[0];
  if (first) first.focus();
}
// Celular: uma única linha de botões na ordem do computador, sem os não aplicáveis (Indentar, Run Selection): ⋯ Arquivo, Salvar, π,
// Run, Fast Run, Run Section, Stop, "?" (ajuda), Configurações. Na tela larga ⋯/Salvar/π/Indentar voltam à barra do editor (à
// esquerda) e o "?" à extremidade direita dela.
function placeLiteControls() {
  const lite = narrowMq.matches;
  const top = document.querySelector('.s-top'), bar = document.querySelector('.s-editor-bar');
  const greek = $('greek-editor'), help = $('help-cursor'), indent = $('fmt-indent'), filesBtn = $('files-menu-btn'), saveBtn = $('file-save');
  const font = $('font-field'), mainBar = $('main-bar'), dbgBar = $('dbg-bar'), topCenter = $('top-center');
  const prefs = top.querySelector('.s-prefs');
  if (font.parentNode !== $('settings-pop')) $('settings-pop').append(font);
  if (lite) {
    if (mainBar.parentNode !== topCenter) topCenter.append(mainBar, dbgBar); // execução e passos na barra superior
    for (const el of [filesBtn, saveBtn, greek]) if (el.parentNode !== topCenter) topCenter.insertBefore(el, mainBar); // ⋯, Salvar, π antes do Run
    const offline = top.querySelector('.offline-button');
    if (help.parentNode !== prefs.parentNode) prefs.parentNode.insertBefore(help, offline || prefs); // ajuda, offline, Configurações
    if (font.parentNode !== $('settings-pop')) $('settings-pop').append(font); // a fonte vai ao menu de configurações
  } else {
    // Computador: barra do editor, à esquerda: ⋯ Arquivo, Salvar, π, Indentar.
    if ([filesBtn, saveBtn, greek].some((el) => el.parentNode !== bar)) bar.append(filesBtn, saveBtn, greek, indent);
    if (help.parentNode !== $('ed-right')) $('ed-right').append(help); // "?" à direita da barra do editor
    // Computador: a execução (Run ... Stop e a depuração) fica no meio da barra do editor.
    if (mainBar.parentNode !== $('ed-center')) $('ed-center').append(mainBar, dbgBar);
  }
}
// display:contents groups do not consistently scroll their focused descendants
// into the toolbar's scrollport. Keep every compact control reachable by keyboard.
document.querySelector('.s-top').addEventListener('focusin', event => {
  if (!narrowMq.matches || !event.target.matches('button')) return;
  const top = event.currentTarget, button = event.target;
  queueMicrotask(() => {
    const bounds = top.getBoundingClientRect(), target = button.getBoundingClientRect();
    if (target.right > bounds.right) top.scrollLeft += target.right - bounds.right + 2;
    else if (target.left < bounds.left) top.scrollLeft -= bounds.left - target.left + 2;
  });
});
function syncMenuRoles() {
  placeLiteControls();
  for (const m of menus) {
    const menuRole = m.btn.getAttribute('aria-haspopup') === 'menu';
    if (narrowMq.matches || m.btn.id === 'settings-btn') { // Configurações é um popover também no computador
      m.pop.setAttribute('role', menuRole ? 'menu' : 'dialog');
      if (menuRole) for (const b of m.pop.querySelectorAll('button')) b.setAttribute('role', 'menuitem');
    } else {
      m.pop.removeAttribute('role');
      for (const b of m.pop.querySelectorAll('button')) b.removeAttribute('role');
      closeMenu(m, false);
    }
  }
}
for (const m of menus) {
  m.btn.addEventListener('click', () => (menuIsOpen(m) ? closeMenu(m, true) : openMenu(m)));
  // Escolher um comando do menu de arquivos fecha o menu (o foco volta ao editor pelo próprio comando).
  m.pop.addEventListener('click', (e) => { if (e.target.closest('button') && m.btn.getAttribute('aria-haspopup') === 'menu') closeMenu(m, false); });
  m.box.addEventListener('keydown', (e) => {
    if (!menuIsOpen(m)) return;
    if (e.target.id === 'font-size-button' && ['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(m, true); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      const items = menuItems(m);
      const i = items.indexOf(document.activeElement);
      if (i < 0 || document.activeElement.tagName === 'SELECT') return;
      e.preventDefault();
      items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    }
  }, true);
  m.box.addEventListener('focusout', (e) => { if (menuIsOpen(m) && e.relatedTarget && !m.box.contains(e.relatedTarget) && !(m.btn.id === 'settings-btn' && e.relatedTarget.closest?.('.s-size-options'))) closeMenu(m, false); });
}
document.addEventListener('pointerdown', (e) => { for (const m of menus) if (menuIsOpen(m) && !m.box.contains(e.target) && !(m.btn.id === 'settings-btn' && e.target.closest?.('.s-size-options'))) closeMenu(m, false); });
window.addEventListener('resize', () => { for (const m of menus) closeMenu(m, false); });
narrowMq.addEventListener('change', syncMenuRoles);
syncMenuRoles();
// Teclado virtual: com interactive-widget=resizes-content o layout já encolhe; sem suporte (iOS), segue a viewport visual.
if (window.visualViewport) {
  const fit = () => {
    const vv = window.visualViewport;
    const shrunk = narrowMq.matches && Math.abs(vv.height - window.innerHeight) > 80;
    document.body.style.height = shrunk ? `${Math.round(vv.height)}px` : '';
    if (shrunk) window.scrollTo(0, 0);
  };
  window.visualViewport.addEventListener('resize', fit);
}

// ---- Tooltip (hover, foco e toque longo) -------------------------------------------
const tooltip = $('tooltip');
let tipTarget = null;
function showTip(el) {
  const text = el.dataset.tip;
  if (!text) return;
  tipTarget = el;
  tooltip.textContent = text;
  tooltip.hidden = false;
  const r = el.getBoundingClientRect();
  const tw = tooltip.offsetWidth;
  const th = tooltip.offsetHeight;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(4, Math.min(left, document.documentElement.clientWidth - tw - 4));
  let top = r.top - th - 6;
  if (top < 4) top = r.bottom + 6;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}
function hideTip() { tooltip.hidden = true; tipTarget = null; }
let longPressTimer = 0;
let longPressShown = false;
document.addEventListener('mouseover', (e) => { const el = e.target.closest?.('[data-tip]'); if (el) showTip(el); });
document.addEventListener('mouseout', (e) => { if (e.target.closest?.('[data-tip]')) hideTip(); });
document.addEventListener('focusin', (e) => { const el = e.target.closest?.('[data-tip]'); if (el) showTip(el); });
document.addEventListener('focusout', hideTip);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !tooltip.hidden) hideTip(); }, true);
document.addEventListener('touchstart', (e) => {
  const el = e.target.closest?.('[data-tip]');
  longPressShown = false;
  if (!el) return;
  clearTimeout(longPressTimer);
  longPressTimer = setTimeout(() => { longPressShown = true; showTip(el); }, 450);
}, { passive: true });
for (const ev of ['touchend', 'touchcancel', 'touchmove']) {
  document.addEventListener(ev, () => {
    clearTimeout(longPressTimer);
    if (longPressShown) setTimeout(hideTip, 1800);
  }, { passive: true });
}
// O toque longo mostra a dica e não deve inserir a letra.
document.addEventListener('click', (e) => {
  if (longPressShown) { e.preventDefault(); e.stopPropagation(); longPressShown = false; }
}, true);

// ---- Editor: gutter, cursor, Tab ---------------------------------------------------
let lineCount = 0;
let currentLine = 0;
let errorLine = 0;
let currentSourceFile = '';
let errorSourceFile = '';
let sourceNavigation = 0;
const sourceTabMatches = (file,tab) => !!tab && (file ? tab.rt.folderOf===dirHandle && tab.rt.folderName===file : tab.id===runTabId);
let currentIsCaller = false; // a linha atual é a da chamada (quadro escolhido que não é o mais interno)
function rebuildGutter() {
  const n = editor.value.split('\n').length;
  if (n === lineCount) return;
  lineCount = n;
  const frag = document.createDocumentFragment();
  for (let i = 1; i <= n; i++) {
    const d = document.createElement('div');
    d.className = 's-ln';
    d.textContent = String(i);
    frag.appendChild(d);
  }
  gutter.replaceChildren(frag);
  markLines();
}
function markLines() {
  const curLine=sourceTabMatches(currentSourceFile,model.active)?currentLine:0;
  const errLine=sourceTabMatches(errorSourceFile,model.active)?errorLine:0;
  if (cm) { cm.setMarks(curLine, errLine, currentIsCaller); return; }
  for (const el of gutter.querySelectorAll('.cur, .err')) el.classList.remove('cur', 'err');
  const cur = gutter.children[curLine - 1];
  if (cur) cur.classList.add('cur');
  const err = gutter.children[errLine - 1];
  if (err) err.classList.add('err');
}
function syncScroll() { gutter.scrollTop = editor.scrollTop; }
editor.addEventListener('scroll', syncScroll);
editor.addEventListener('input', () => { rebuildGutter(); syncScroll(); docChanged(); });

function lineHeightPx() { return parseFloat(getComputedStyle(editor).lineHeight) || 20; }
function revealLine(n) {
  if (cm) { cm.revealLine(n); return; }
  const lh = lineHeightPx();
  const top = (n - 1) * lh;
  if (top < editor.scrollTop) editor.scrollTop = top;
  else if (top + lh > editor.scrollTop + editor.clientHeight) editor.scrollTop = top + lh - editor.clientHeight + 8;
  syncScroll();
}

function cursorInfo() {
  if (cm) return cm.getCursor();
  const before = editor.value.slice(0, editor.selectionStart);
  const line = before.split('\n').length;
  return { line, col: before.length - before.lastIndexOf('\n') };
}
function updateCursor() { $('st-cursor').textContent = tr('statusCursor', cursorInfo()); }
document.addEventListener('selectionchange', () => { if (document.activeElement === editor) updateCursor(); });

// Insere texto no ponto de seleção preservando o desfazer nativo quando possível.
function insertAt(el, text, from = el.selectionStart, to = el.selectionEnd) {
  el.focus();
  el.setSelectionRange(from, to);
  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
  if (!ok || el.value.slice(from, from + text.length) !== text) {
    el.setRangeText(text, from, to, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

let tabEscape = false; // Esc seguido de Tab move o foco (saída da armadilha de teclado)
editor.addEventListener('keydown', (e) => {
  if (handleSuggestKey(e, editor)) return;
  if (e.key === 'Escape') { tabEscape = true; return; }
  if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (tabEscape) { tabEscape = false; return; }
    e.preventDefault();
    insertAt(editor, '    ');
    return;
  }
  tabEscape = false;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); startRun('script'); }
});
editor.addEventListener('blur', () => { tabEscape = false; });

// ---- Sugestão de letras gregas (\nome + Tab) ---------------------------------------
const suggestEl = $('suggest');
let sug = null; // {el, start, items, active}
let dismissedStart = -1;

function updateSuggest(el) {
  const caret = el.selectionStart;
  if (el.selectionEnd !== caret) return closeSuggest();
  const text = el.value;
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  const lineText = text.slice(lineStart, caret);
  const q = greekQuery(lineText);
  if (!q) return closeSuggest();
  const start = caret - (lineText.length - q.start);
  if (start === dismissedStart) return closeSuggest(false);
  const items = q.items;
  const prevActive = sug && sug.el === el && sug.start === start ? sug.active : 0;
  sug = { el, start, items, active: Math.min(prevActive, items.length - 1) };
  renderSuggest();
  return undefined;
}
function renderSuggest() {
  suggestEl.replaceChildren();
  sug.items.forEach((it, i) => {
    const li = document.createElement('li');
    li.id = `sug-${i}`;
    li.className = 's-sug-item';
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(i === sug.active));
    if (i === sug.active) li.classList.add('active');
    const ch = document.createElement('span'); ch.className = 's-sug-ch'; ch.textContent = it.ch;
    const c = document.createElement('code'); c.textContent = it.cmd;
    const nm = document.createElement('span'); nm.className = 's-sug-name'; nm.textContent = tr(`greek_${it.key}`);
    li.append(ch, c, nm);
    if (i === sug.active) { const k = document.createElement('kbd'); k.textContent = 'Tab'; li.append(k); }
    li.dataset.index = String(i);
    suggestEl.appendChild(li);
  });
  suggestEl.hidden = false;
  sug.el.setAttribute('aria-controls', 'suggest');
  sug.el.setAttribute('aria-activedescendant', `sug-${sug.active}`);
  positionSuggest();
}
function positionSuggest() {
  const el = sug.el;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const chw = charWidth(el);
  const caret = sug.start;
  const before = el.value.slice(0, caret);
  const col = before.length - before.lastIndexOf('\n') - 1;
  const padL = parseFloat(cs.paddingLeft) || 0;
  let left = r.left + padL + col * chw - el.scrollLeft;
  const sw = suggestEl.offsetWidth;
  const sh = suggestEl.offsetHeight;
  let top;
  if (el === editor) {
    const row = before.split('\n').length - 1;
    const padT = parseFloat(cs.paddingTop) || 0;
    top = r.top + padT + (row + 1) * lineHeightPx() - el.scrollTop + 2;
    if (top + sh > window.innerHeight - 4) top = top - lineHeightPx() - sh - 4;
  } else {
    top = r.top - sh - 4;
    if (top < 4) top = r.bottom + 4;
  }
  left = Math.max(4, Math.min(left, document.documentElement.clientWidth - sw - 4));
  suggestEl.style.left = `${left}px`;
  suggestEl.style.top = `${Math.max(4, top)}px`;
}
function closeSuggest(resetDismiss = true) {
  if (resetDismiss) dismissedStart = -1;
  if (sug) { sug.el.removeAttribute('aria-activedescendant'); sug.el.removeAttribute('aria-controls'); }
  sug = null;
  suggestEl.hidden = true;
}
function acceptSuggest() {
  const { el, start, items, active } = sug;
  const end = el.selectionStart;
  const ch = items[active].ch;
  closeSuggest();
  insertAt(el, ch, start, end);
}
// Retorna true se a tecla foi consumida pela lista. Enter nunca aceita (A\b + Enter fica A\b).
function handleSuggestKey(e, el) {
  if (!sug || sug.el !== el) return false;
  if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); acceptSuggest(); return true; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = sug.items.length;
    sug.active = (sug.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    renderSuggest();
    return true;
  }
  if (e.key === 'Escape') { e.preventDefault(); dismissedStart = sug.start; closeSuggest(false); return true; }
  if (e.key === 'Enter') { closeSuggest(); return false; }
  return false;
}
suggestEl.addEventListener('mousedown', (e) => e.preventDefault());
suggestEl.addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (!li || !sug) return;
  sug.active = Number(li.dataset.index);
  acceptSuggest();
});
let measureCache = new Map();
function charWidth(el) {
  const cs = getComputedStyle(el);
  const key = `${cs.fontFamily}|${cs.fontSize}`;
  if (!measureCache.has(key)) {
    const s = document.createElement('span');
    s.className = 's-measure';
    s.textContent = 'M'.repeat(40);
    el.parentElement.appendChild(s);
    s.style.font = cs.font;
    measureCache.set(key, s.getBoundingClientRect().width / 40);
    s.remove();
  }
  return measureCache.get(key);
}
for (const el of [editor, cmd]) {
  el.addEventListener('input', () => { dismissedStart = -1; updateSuggest(el); });
  el.addEventListener('click', () => updateSuggest(el));
  el.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) updateSuggest(el); });
  el.addEventListener('blur', () => { if (sug && sug.el === el) closeSuggest(); });
  el.addEventListener('scroll', () => { if (sug && sug.el === el) positionSuggest(); });
}

// ---- Paleta de letras gregas -------------------------------------------------------
const palette = $('greek-palette');
let palTarget = editor;
const focusTarget = (el) => { if (el === editor) edFocus(); else el.focus(); };
const insertTarget = (el, text) => { if (el === editor && cm) cm.insertText(text); else insertAt(el, text); };
let palButton = null;
function buildPalette() {
  const wasOpen = !palette.hidden;
  for (const [rowId, upper] of [['pal-lower', false], ['pal-upper', true]]) {
    const row = $(rowId);
    row.replaceChildren();
    for (const g of GREEK_ENTRIES.filter((x) => x.upper === upper)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 's-letter';
      if (isConstant(g.ch)) b.classList.add('const');
      b.textContent = g.ch;
      b.tabIndex = -1;
      const name = tr(`greek_${g.key}`);
      const label = tr(isConstant(g.ch) ? 'greekTipConst' : 'greekTip', { name: upper ? cap(name) : name, cmd: `\\${g.names[0]}` });
      b.dataset.tip = label;
      b.setAttribute('aria-label', label);
      b.dataset.ch = g.ch;
      row.appendChild(b);
    }
  }
  const first = palette.querySelector('.s-letter');
  if (first) first.tabIndex = 0;
  if (wasOpen) palette.hidden = false;
}
const letters = () => [...palette.querySelectorAll('.s-letter')];
function openPalette(btn, focusFirst) {
  palButton = btn;
  palTarget = btn.dataset.greekFor === 'cmd' ? cmd : editor;
  palette.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect();
  const pw = palette.offsetWidth;
  const ph = palette.offsetHeight;
  let left = Math.min(r.left, document.documentElement.clientWidth - pw - 6);
  let top = r.bottom + 4;
  if (top + ph > window.innerHeight - 4) top = Math.max(4, r.top - ph - 4);
  palette.style.left = `${Math.max(6, left)}px`;
  palette.style.top = `${top}px`;
  if (focusFirst) letters()[0]?.focus(); else focusTarget(palTarget);
}
function closePalette(refocus) {
  if (palette.hidden) return;
  palette.hidden = true;
  hideTip();
  if (palButton) palButton.setAttribute('aria-expanded', 'false');
  if (refocus) focusTarget(palTarget);
}
for (const btn of document.querySelectorAll('.s-greek-btn')) {
  btn.addEventListener('click', (e) => {
    if (!palette.hidden && palButton === btn) closePalette(true);
    else openPalette(btn, e.detail === 0);
  });
}
palette.addEventListener('mousedown', (e) => { if (e.target.closest('.s-letter')) e.preventDefault(); });
palette.addEventListener('click', (e) => {
  const b = e.target.closest('.s-letter');
  if (!b) return;
  closeSuggest();
  insertTarget(palTarget, b.dataset.ch);
  // O painel continua aberto para inserir várias letras seguidas.
});
palette.addEventListener('keydown', (e) => {
  const all = letters();
  const i = all.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(true); return; }
  if (i < 0) return;
  const nLower = $('pal-lower').children.length;
  let j = i;
  if (e.key === 'ArrowRight') j = Math.min(all.length - 1, i + 1);
  else if (e.key === 'ArrowLeft') j = Math.max(0, i - 1);
  else if (e.key === 'Home') j = 0;
  else if (e.key === 'End') j = all.length - 1;
  else if (e.key === 'ArrowDown') j = i < nLower ? Math.min(all.length - 1, nLower + Math.min(i, all.length - nLower - 1)) : i;
  else if (e.key === 'ArrowUp') j = i >= nLower ? Math.min(i - nLower, nLower - 1) : i;
  else return;
  e.preventDefault();
  all[i].tabIndex = -1;
  all[j].tabIndex = 0;
  all[j].focus();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !palette.hidden && !e.defaultPrevented) closePalette(true);
});
document.addEventListener('mousedown', (e) => {
  if (palette.hidden) return;
  if (e.target.closest('#greek-palette') || e.target.closest('.s-greek-btn')) return;
  closePalette(false);
});
document.addEventListener('touchstart', (e) => {
  if (palette.hidden) return;
  if (e.target.closest('#greek-palette') || e.target.closest('.s-greek-btn')) return;
  closePalette(false);
}, { passive: true });

// ---- Console -----------------------------------------------------------------------
const chunks = []; // {node, nl}
let consoleLines = 0;
let consoleChars = 0; // texto no console (limite MAX_CONSOLE_CHARS, além do de linhas)
let endsNewline = true;
let dropNode = null;
function consoleAppend(text, cls) {
  if (!text) return;
  const stick = consoleEl.scrollHeight - consoleEl.scrollTop - consoleEl.clientHeight < 40;
  if (cls && !endsNewline) appendRaw('\n');
  appendRaw(text, cls);
  if (cls && !text.endsWith('\n')) appendRaw('\n');
  while ((consoleLines > MAX_CONSOLE_LINES || consoleChars > MAX_CONSOLE_CHARS) && chunks.length > 1) {
    const c = chunks.shift();
    c.node.remove();
    consoleLines -= c.nl;
    consoleChars -= c.len;
    if (!dropNode) {
      dropNode = document.createElement('div');
      dropNode.className = 's-dropped';
      consoleEl.prepend(dropNode);
    }
    dropNode.textContent = tr('droppedNotice');
  }
  if (stick) consoleEl.scrollTop = consoleEl.scrollHeight;
  markChanged('console');
}
function appendRaw(text, cls) {
  let node;
  if (cls) { node = document.createElement('span'); node.className = cls; node.textContent = text; } else node = document.createTextNode(text);
  consoleEl.appendChild(node);
  const nl = (text.match(/\n/g) || []).length;
  chunks.push({ node, nl, len: text.length });
  consoleLines += nl;
  consoleChars += text.length;
  endsNewline = text.endsWith('\n');
}
// Link para a ajuda no console (nova aba). Conta como um pedaço do console, como o texto.
function consoleAppendLink(href, label) {
  const stick = consoleEl.scrollHeight - consoleEl.scrollTop - consoleEl.clientHeight < 40;
  if (!endsNewline) appendRaw('\n');
  const a = document.createElement('a');
  a.className = 's-link';
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = label;
  consoleEl.appendChild(a);
  consoleEl.appendChild(document.createTextNode('\n'));
  chunks.push({ node: a, nl: 1, len: label.length + 1 });
  consoleLines += 1;
  consoleChars += label.length + 1;
  endsNewline = true;
  if (stick) consoleEl.scrollTop = consoleEl.scrollHeight;
  markChanged('console');
}
function consoleClear() {
  consoleEl.replaceChildren();
  chunks.length = 0;
  consoleLines = 0;
  consoleChars = 0;
  endsNewline = true;
  dropNode = null;
  panelControls?.clearOutput();
}
$('clear').addEventListener('click', consoleClear);
$('copy').addEventListener('click', async () => {
  const text = consoleEl.textContent;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  $('copy-status').textContent = tr(ok ? 'copied' : 'copyFailed');
  setTimeout(() => { $('copy-status').textContent = ''; }, 2500);
});

// ---- Workspace ---------------------------------------------------------------------
const wsVars = new Map(); // name -> {value, summary}
// Visualizador de tabelas (table-view.js): abre pelo botão no valor de uma tabela e acompanha o Workspace (execução, Stop, clear).
const tableViewer = createTableViewer({ tr: (k, p) => tr(k, p), getFormat: () => currentFormat });
const nf = (v, asInt = false) => { try { return formatDisp(v, { format: currentFormat, lang, asInt }).trim(); } catch { return String(v); } };
function describe({ value, summary, decl }) {
  const d = describeBase({ value, summary }, (v) => nf(v, decl === 'int'));
  return decl === 'int' && d.cls === tr('classDouble') ? { ...d, cls: 'int' } : d; // `int` é restrição; class(x) segue 'double'
}
function describeBase({ value, summary }, nf) {
  const times = '×';
  if (value === null || value === undefined) {
    const s = summary || {};
    const size = Array.isArray(s.size) ? s.size.join(times) : String(s.size ?? '?');
    if (s.class === 'table' || s.class === 'cell') return { size, cls: s.class, text: '…' };
    const cls = s.complex ? tr('classComplex') : tr(s.class === 'logical' ? 'classLogical' : s.class === 'struct' ? 'classStruct' : 'classDouble');
    const txt = Number.isFinite(s.min) && Number.isFinite(s.max) ? `${nf(s.min)} … ${nf(s.max)}` : '…';
    return { text: txt, size, cls };
  }
  if (typeof value === 'number') return { text: nf(value), size: `1${times}1`, cls: tr('classDouble') };
  if (typeof value === 'boolean') return { text: nf(value), size: `1${times}1`, cls: tr('classLogical') };
  if (typeof value === 'string') {
    const shown = value.length > 40 ? `${value.slice(0, 40)}…` : value;
    return { text: `'${shown}'`, size: value ? `1${times}${value.length}` : `0${times}0`, cls: tr('classChar') };
  }
  if (value && value.type === 'matrix') {
    const { rows, cols, re, im, logical } = value;
    const n = rows * cols;
    const complex = !!im;
    const cls = complex ? tr('classComplex') : logical ? tr('classLogical') : tr('classDouble');
    let text;
    if (n === 0) text = '[]';
    else if (complex) text = n === 1 ? nf(value) : tr('classComplex');
    else if (n <= 6) {
      const parts = [];
      for (let r = 0; r < rows; r++) {
        const row = [];
        for (let c = 0; c < cols; c++) row.push(nf(re[c * rows + r]));
        parts.push(row.join(' '));
      }
      text = `[${parts.join('; ')}]`;
    } else {
      let lo = Infinity; let hi = -Infinity;
      for (let i = 0; i < n; i++) { const x = re[i]; if (x < lo) lo = x; if (x > hi) hi = x; }
      text = Number.isFinite(lo) ? `${nf(lo)} … ${nf(hi)}` : '…';
    }
    return { text, size: `${rows}${times}${cols}`, cls };
  }
  if (value?.type === 'table' || value?.type === 'cell') {
    // célula: o resumo de cada posição ('abc', 3, 2×3 double); tabela: os nomes das variáveis
    const brief = (x) => typeof x === 'string' ? `'${x.length > 12 ? x.slice(0, 12) + '…' : x}'` : typeof x === 'number' ? nf(x) : typeof x === 'boolean' ? String(+x) : `${x?.rows ?? 1}${times}${x?.cols ?? 1} ${x?.type === 'matrix' ? (x.logical ? 'logical' : 'double') : x?.type ?? typeof x}`;
    const items = value.names ?? value.items.map(brief);
    return { text: items.slice(0, 6).join(', ') + (items.length > 6 ? '…' : ''), size: value.rows + times + value.cols, cls: value.type };
  }
  if (value && value.type === 'struct') return { text: `${value.rows}${times}${value.cols} struct`, size: `${value.rows}${times}${value.cols}`, cls: tr('classStruct') };
  const cls = typeof value === 'function' ? tr('classFunction') : (value && value.type) || typeof value;
  return { text: `[${cls}]`, size: `1${times}1`, cls: String(cls) };
}
// Linhas de variáveis (nome, valor, tamanho, classe); usado pelo Workspace e pelas variáveis do quadro na depuração.
let workspaceNotation={mode:'auto',names:[]};
function workspaceLatex(name,entry){
  return resolveVariableLatex(name,entry.value??entry.summary,workspaceNotation.mode,new Map(workspaceNotation.names).get(name));
}
// Estruturas: um botão abre os campos (1×1) ou os elementos (1×N) em linhas abaixo, só para leitura (sem menu nem foco de linha).
const wsOpen = new Set(); // caminhos abertos, por tabela ("ws-body r.signals")
const WS_CHILDREN = 200;
function structChildren(v) {
  if (v.rows * v.cols === 1) return v.fields.map((f) => [`.${f}`, v.elems[0].get(f)]);
  return v.elems.slice(0, WS_CHILDREN).map((m, k) => [`(${k + 1})`, { type: 'struct', rows: 1, cols: 1, fields: v.fields, elems: [m] }]);
}
function structToggle(body, path, vars) {
  const key = `${body.id} ${path}`;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 's-ws-toggle';
  b.setAttribute('aria-expanded', String(wsOpen.has(key)));
  b.setAttribute('aria-label', tr(wsOpen.has(key) ? 'wsCollapse' : 'wsExpand', { name: path }));
  b.textContent = wsOpen.has(key) ? '▾' : '▸';
  b.addEventListener('click', (e) => { e.stopPropagation(); if (wsOpen.has(key)) wsOpen.delete(key); else wsOpen.add(key); fillVarRows(body, vars); });
  return b;
}
function addStructRows(body, value, path, depth, vars) {
  if (!wsOpen.has(`${body.id} ${path}`) || depth > 12) return;
  const kids = structChildren(value);
  for (const [label, child] of kids) {
    const row = document.createElement('tr');
    row.className = 's-ws-child';
    const th = document.createElement('th'); th.scope = 'row'; th.style.paddingInlineStart = `${8 + depth * 14}px`;
    const childPath = `${path}${label}`;
    const isS = child && child.type === 'struct';
    if (isS) th.append(structToggle(body, childPath, vars));
    th.append(label);
    const d = describe({ value: child });
    const v = document.createElement('td'); v.className = 's-ws-val'; v.textContent = d.text;
    const sz = document.createElement('td'); sz.textContent = d.size;
    const c = document.createElement('td'); c.textContent = d.cls;
    row.append(th, v, sz, c);
    body.appendChild(row);
    if (isS) addStructRows(body, child, childPath, depth + 1, vars);
  }
  if (value.rows * value.cols > WS_CHILDREN && value.rows * value.cols !== 1) {
    const row = document.createElement('tr'); row.className = 's-ws-child';
    const td = document.createElement('td'); td.colSpan = 4; td.textContent = '…'; td.style.paddingInlineStart = `${8 + depth * 14}px`;
    row.append(td); body.appendChild(row);
  }
}
function tableOpenButton(name, vars) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 's-ws-open';
  b.setAttribute('aria-label', tr('tvOpen', { name }));
  b.title = tr('tvOpen', { name });
  b.textContent = '⊞';
  b.addEventListener('click', (e) => { e.stopPropagation(); tableViewer.open(name, vars.get(name), vars); });
  return b;
}
function fillVarRows(body, vars) {
  const hadFocus = body.contains(document.activeElement) && document.activeElement.closest('tr[data-name]');
  const focusName = hadFocus ? hadFocus.dataset.name : null;
  const keepSel = body.dataset.sel;
  body.replaceChildren();
  const names = [...vars.keys()].sort((a, b) => a.localeCompare(b, lang));
  const sel = names.includes(keepSel) ? keepSel : names[0];
  for (const name of names) {
    const d = describe(vars.get(name));
    const tr_ = document.createElement('tr');
    tr_.dataset.name = name; // linha focável (um só tabindex=0, setas navegam) e com menu de contexto (bloco "Workspace: menu")
    tr_.tabIndex = name === sel ? 0 : -1;
    tr_.setAttribute('aria-haspopup', 'menu');
    const th = document.createElement('th'); th.scope = 'row'; th.textContent = name;
    const owner = body.id === 'ws-body' && research?.base ? research.owners.get(name) ?? 'author' : null;
    const latex=workspaceLatex(name,vars.get(name));
    if(latex){th.title=name;renderLatexSvg(latex,{fontSize:13,color:getComputedStyle(body).color}).then(result=>{if(!th.isConnected)return;const svg=new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;th.replaceChildren(document.importNode(svg,true));}).catch(()=>{});}
    const v = document.createElement('td'); v.className = 's-ws-val'; v.textContent = d.text;
    const s = document.createElement('td'); s.textContent = d.size;
    const c = document.createElement('td'); c.textContent = d.cls;
    tr_.append(th, v, s, c);
    if (owner) { tr_.dataset.owner = owner; const mark = document.createElement('span'); mark.className = 's-ws-owner'; mark.textContent = tr(`research.owner.${owner}`); c.append(mark); }
    body.appendChild(tr_);
    const value = vars.get(name).value;
    if (value && value.type === 'struct') { v.prepend(structToggle(body, name, vars)); addStructRows(body, value, name, 1, vars); }
    if (value?.type === 'table' || vars.get(name).summary?.class === 'table') v.prepend(tableOpenButton(name, vars));
    if (name === focusName) tr_.focus({ preventScroll: true });
  }
  body.dataset.sel = sel || '';
  return names.length;
}
function renderWorkspace() {
  if ([...wsVars.keys()].sort().join(',') !== wsSig) { scheduleProblems(300); cm?.relint(); } // o workspace entra nos diagnósticos
  const n = fillVarRows($('ws-body'), wsVars);
  $('ws-empty').hidden = n > 0;
  $('ws-table').hidden = n === 0;
  tableViewer.update(wsVars);
  renderFrameVars();
}

// ---- Execução ----------------------------------------------------------------------
let session = null;
let currentFormat = 'short';
let running = false;
let runTabId = null; // aba (arquivo) da execução em curso ou da última execução
let runKind = 'script'; // 'script' | 'command' | 'section' | 'selection'
let paused = false; // a execução de depuração está parada num breakpoint, passo ou pausa
let pauseInfo = null; // {frames: [{index, name, kind, line}], selected, vars}
let runMode = 'debug'; // 'debug' | 'fast'
let fastPanel = false; // o painel mostra o workspace de um Fast Run (o da sessão de depuração está intacto no Worker)
let t0 = 0;
let longRun = false;
let timer = 0;
let state = { key: 'stateIdle', params: {} };
let statusLine = 0;

function setState(key, params = {}) { state = { key, params }; renderStatus(); }
function renderStatus() {
  const s = running && !paused ? (longRun ? { key: 'stateLongRunning', params: { s: Math.floor((performance.now() - t0) / 1000) } } : { key: 'stateRunning', params: {} }) : state;
  $('st-mode').textContent = tr('statusMode', { mode: tr(runMode === 'fast' ? 'modeFast' : 'modeDebug') });
  const elapsed = running && !paused ? ((performance.now() - t0) / 1000).toFixed(1) : (state.params.secs ?? '0.0');
  $('st-time').textContent = tr('statusTime', { s: elapsed });
  $('st-line').textContent = statusLine ? tr('statusLine', { line: statusLine }) : tr('statusLineNone');
  updateCursor();
  $('st-state').textContent = tr('statusState', { state: tr(s.key, s.params) });
  $('st-state').classList.toggle('is-error', s.key === 'stateError' || s.key === 'stateNoHost');
}
const dbgButtons = { pause: $('pause'), cont: $('continue'), over: $('step-over'), into: $('step-into'), out: $('step-out') };
const DBG_SHOW_MS = 250;
function setRunningUi() {
  if (typeof syncTabButtons === 'function') syncTabButtons();
  runBtn.disabled = running;
  fastBtn.disabled = running;
  $('run-section').disabled = running;
  $('run-selection').disabled = running;
  dbgButtons.pause.disabled = !(running && !paused && runMode === 'debug');
  // Pausar/Continuar/Passos só aparecem com execução de depuração ativa (depois de 250 ms, para não piscar em scripts curtos) ou pausada.
  const dbgShown = paused || (running && runMode === 'debug' && performance.now() - t0 > DBG_SHOW_MS);
  $('dbg-bar').hidden = !dbgShown;
  if (running && !dbgShown && runMode === 'debug') setTimeout(() => { if (running) setRunningUi(); }, DBG_SHOW_MS + 20);
  for (const k of ['cont', 'over', 'into', 'out']) dbgButtons[k].disabled = !paused;
  stopBtn.disabled = !running;
  stopBtn.classList.toggle('hot', running && longRun);
  cmd.disabled = running;
  $('cmd-run').disabled = running;
  cmd.title = running ? tr('cmdBusy') : '';
  layout.setAttribute('aria-busy', String(running));
  figures.refreshBusy();
}
function ensureSession() {
  if (session) return session;
  session = createSession({
    workerUrl: new URL('../../assets/js/script/exec/runtime-worker.js', import.meta.url).href,
    onMessage: handleMessage,
    onLongRun: () => { if (paused) return; longRun = true; setRunningUi(); renderStatus(); $('announce').textContent = tr('stateLongRunning', { s: 10 }); },
  });
  return session;
}
// Abas de figura: fechar = close(n) no runtime (host.js); desativado durante a execução. Desfazer: ver figures.js.
figures.setRuntime({
  isRunning: () => running,
  closeFigures: (ids) => {
    if (!research?.base) return session ? session.closeFigures(ids) : true;
    const { reader } = splitFigures(ids === 'all' ? figures.snapshot().figures.map((f) => f.id) : ids);   // as do autor são só do painel
    return !running && (!reader.length || !session || session.closeFigures(reader));
  },
  restoreFigure: (spec) => {
    if (!research?.base) return session ? session.restoreFigure(spec) : false;
    return spec.id <= READER_FIG ? !running : !!session?.restoreFigure(toReaderSpec(spec));
  },
});
// ---- Script de um link: protegido, com a análise de quem lê à parte (research-core.js) ----
// `research`: {tabId, base: {env, decls} do autor quando ele terminou, owners: de quem é cada variável, then: a análise a rodar depois do original}.
let research = null;
const linkedTab = () => { const t = model?.active; return t?.link ? t : t?.analysisOf ? model.tabs.find((x) => x.id === t.analysisOf && x.link) ?? null : null; };
function newSession() { try { session?.dispose(); } catch { /* já encerrada */ } session = null; return ensureSession(); }
/** O original roda numa sessão nova: sem variáveis, figuras nem semente de quem lê. */
function startOriginal(tab) {
  research = { tabId: tab.id, base: null, owners: new Map(), then: research?.then ?? null };
  newSession(); wsVars.clear(); renderWorkspace(); figures.apply({ type: 'fig', ops: [{ op: 'reset' }], current: 0 });
}
/** O original terminou (também com erro): o Workspace dele fica guardado, e o leitor continua em outra sessão, que começa dele. */
function originalDone() {
  const base = session.getSnapshot() ?? { env: {}, decls: {} }, next = research.then; research.then = null; research.base = base;
  newSession().load(base); syncBreakpointsToHost(); renderResearch();
  if (next && !errorLine) setTimeout(() => { const tab = model.get(next); if (tab && !running) { activateTab(tab.id); startRun('script'); } }, 0);
}
/** Antes de uma execução do leitor: a análise começa sempre do Workspace do original; o script de outro assunto sai da pesquisa. */
function readerRun(tab, kind) {
  if (!research) return;
  if (tab?.analysisOf === research.tabId || tab?.id === research.tabId) { if (kind === 'script') restoreResearch(true); return; }
  if (!research.base) { research = null; return; }
  const now = session?.getSnapshot(); research = null; newSession(); if (now) session.load(now); renderResearch();
}
function restoreResearch(quiet = false) {
  if (!research?.base || running) return;
  closeReaderFigures(); wsVars.clear(); newSession().load(research.base); syncBreakpointsToHost(); research.owners = new Map(); if (!quiet) say('research.restored');
}
function closeReaderFigures() { const ids = figures.snapshot().figures.map((f) => f.id).filter((id) => id > READER_FIG); if (ids.length) figures.apply({ type: 'fig', ops: ids.map((id) => ({ op: 'close', id })), current: 0 }); }
function openAnalysis(of) {
  const mine = model.tabs.find((t) => t.analysisOf === of.id); if (mine) { activateTab(mine.id, true); return mine; }
  syncActive();
  try { const tab = model.add({ name: tr('research.fileName', { name: baseName(of.name) }) + '.m', text: tr('research.start', { name: of.name }) + '\n' }); tab.analysisOf = of.id; loadActive(); persistSoon(); edFocus(); return tab; } catch (e) { say(errorKey(e), e.params || {}, true); return null; }
}
function copyResearch(of) {
  syncActive();
  const origin = `% ${tr('research.copyOf', { url: of.link.url })}${of.link.sha256 ? ` sha256=${of.link.sha256}` : ''}\n`;
  try { model.add({ name: of.name, text: origin + of.text, saved: false }); loadActive(); persistSoon(); edFocus(); say('research.copied', { name: model.active.name }); } catch (e) { say(errorKey(e), e.params || {}, true); }
}
function runBoth() { const of = linkedTab(), tab = model.active; if (!of || running) return; syncActive(); activateTab(of.id); research = { tabId: of.id, base: null, owners: new Map(), then: tab.id }; startRun('script'); }
/** A barra acima do editor: o que está protegido, ou de que original esta análise parte, e o que dá para fazer. */
function renderResearch() {
  const bar = $('research-bar'), of = linkedTab(), tab = model.active; bar.hidden = !of; if (!of) return;
  const button = (key, run, show = true) => { const b = document.createElement('button'); b.type = 'button'; b.className = 's-btn'; b.dataset.act = key; b.textContent = tr(`research.${key}`); b.hidden = !show; b.addEventListener('click', run); return b; };
  const ready = !!research?.base && research.tabId === of.id, text = document.createElement('span');
  text.textContent = tab === of ? tr('research.locked', { from: scriptLinks.source(of.link.url) }) : tr(ready ? 'research.analysisReady' : 'research.analysisFirst', { name: of.name });
  bar.replaceChildren(text, ...(tab === of ? [button('analysis', () => openAnalysis(of)), button('copy', () => copyResearch(of))] : [button('both', runBoth), button('original', () => activateTab(of.id, true))]), button('restore', () => restoreResearch(), ready));
}
function startRun(kind, source, mode = 'debug', extra = {}) {
  if (running) return;
  syncActive();
  if (kind !== 'command' && tabConflict(model.active)) { say(conflictKey(tabConflict(model.active)), {name:model.active.name}, true); return; }
  if (kind === 'script' && model.active?.analysisOf && linkedTab() && !(research?.base && research.tabId === linkedTab().id)) { runBoth(); return; }   // a análise precisa do que o original deixa
  if (source === undefined) source = edGet();
  const locked = kind === 'script' && model.active?.link ? model.active : null; // o script de um link roda sozinho, numa sessão nova
  if (locked) startOriginal(locked); else if (kind !== 'command') readerRun(model.active, kind);
  runTabId = model.activeId; // Run executa só o arquivo da aba ativa (docs/SCRIPT-EXECUTION.md, "Arquivos e abas")
  syncBreakpointsToHost();
  runKind = kind;
  runMode = mode;
  errorLine = 0;
  currentLine = 0;
  currentSourceFile=errorSourceFile='';
  sourceNavigation++;
  currentIsCaller = false;
  statusLine = 0;
  paused = false;
  pauseInfo = null;
  markLines();
  try {
    const s = ensureSession();
    if (mode === 'fast') {
      // Fast Run começa com workspace vazio (docs/SCRIPT-STUDIO.md, decisão 2); o painel mostra só o que ele publicar.
      workspaceNotation={mode:'auto',names:[]};
      wsVars.clear();
      renderWorkspace();
      fastPanel = true;
    } else if (fastPanel) {
      fastPanel = false; // volta ao workspace da sessão de depuração (o Worker de depuração não foi tocado)
      wsVars.clear();
      s.restoreWorkspace();
    }
    running = true;
    longRun = false;
    t0 = performance.now();
    setRunningUi();
    clearInterval(timer);
    timer = setInterval(renderStatus, 250);
    renderStatus();
    const launch = (fx) => s.run(source, { format: currentFormat, lang, kind: runKind, mode, ...extra, ...fx, sourceBreakpoints:liteUi()?[]:model.tabs.filter(t=>t.id!==runTabId&&t.rt.folderOf===dirHandle&&t.rt.folderName).flatMap(t=>t.breakpoints.map(line=>({file:t.rt.folderName,line}))) });
    // Arquivos da pasta aberta (readmatrix, writematrix...): só quando o texto usa essas funções lê a pasta antes de executar; senão
    // a execução começa no mesmo instante, como antes. `folder` vai sempre (o runtime distingue "sem pasta" de "arquivo ausente").
    const dir = locked ? null : dirHandle; // o script de um link não lê nem grava na pasta de quem o abre: o que ele escreve é baixado
    runFiles = createFileWriter({ dirHandle: dir, download: downloadText });
    exportQueue = Promise.resolve();
    const from = linkedTab(), beside = from && (locked || !dir) ? scriptLinks.beside(from.link.url) : null; // sem pasta, a análise de um script de link também lê o que está ao lado dele
    if (!dir && !needsFiles(source) && !(beside && readHeader(source).files.length)) launch({});
    else {
      const token = ++prepSeq;
      prepareRunFiles({ source, dirHandle: dir, knownVariables: [...wsVars.keys()], beside }).then((fx) => {
        if (token !== prepSeq || !running) return; // Stop durante a leitura da pasta
        if (fx.all && fx.sentCount) say('scriptFilesAll', { n: fx.sentCount, mb: (fx.sentBytes / 1048576).toFixed(1) });
        launch({ folder: fx.folder, files: fx.files, ...(fx.fileProblems ? { fileProblems: fx.fileProblems } : {}) });
      }).catch((err) => {
        if (token !== prepSeq || !running) return;
        finishRun({key:'stateError',params:{}});
        consoleAppend(String(err && err.message ? err.message : err), 's-err');
      });
    }
  } catch (err) {
    finishRun({ key: 'stateNoHost', params: {} });
    consoleAppend(String(err && err.message ? err.message : err), 's-err');
  }
}
let exportQueue = Promise.resolve();
let runFiles = null; // gravador dos arquivos que o script escreve (files-io.js), um por execução
let prepSeq = 0; // numera as leituras da pasta; Stop invalida a pendente
// Fim da execução (done ou Stop): grava na pasta (ou baixa, sem pasta) o que o script escreveu e avisa na barra de mensagens.
function finishFiles() {
  const w = runFiles;
  runFiles = null;
  prepSeq++;
  if (!w) return;
  const dir = dirHandle;
  const pendingExports=exportQueue;
  pendingExports.then(()=>w.finish()).then((r) => {
    const list = r.names.length > 3 ? `${r.names.slice(0, 3).join(', ')}…` : r.names.join(', ');
    if (r.errors.length) say('scriptFileWriteErr', { name: r.errors.slice(0, 3).join(', ') }, true);
    else if (r.names.length) say(r.mode === 'folder' ? (r.names.length === 1 ? 'scriptFileSaved' : 'scriptFilesSaved') : (r.names.length === 1 ? 'scriptFileDownloaded' : 'scriptFilesDownloaded'), { name: r.names[0], n: r.names.length, names: list });
    if (r.mode === 'folder' && r.names.length && dir && dir === dirHandle) listFolder();
  }).catch(() => say('scriptFileWriteErr', { name: '' }, true));
}
function finishRun(next) {
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  sourceNavigation++;
  running = false;
  longRun = false;
  paused = false;
  pauseInfo = null;
  clearInterval(timer);
  state = { ...next, params: { ...next.params, secs } };
  setRunningUi();
  renderStatus();
  currentLine = 0;
  currentIsCaller = false;
  markLines();
  renderDebug();
  if (pendingRename) { // renomear pelo menu do Workspace: `novo = x;` não publica (só o que é exibido), então a linha nova vem do valor já conhecido
    const p = pendingRename;
    pendingRename = null;
    if (next.key === 'stateDone' && !wsVars.has(p.to)) { wsVars.set(p.to, p.entry); renderWorkspace(); }
  }
  if (!debugPinned) setDebugPanel(false);
  const a = document.activeElement;
  if (a === document.body || a === stopBtn || Object.values(dbgButtons).includes(a)) (runKind === 'command' ? cmd : runBtn).focus();
}
let pendingLine = 0;
let lineFrame = 0;
let pendingSourceFile='';
function showLine(n,file='') {
  pendingLine = n;
  pendingSourceFile=file;
  if (lineFrame) return;
  lineFrame = requestAnimationFrame(() => {
    lineFrame = 0;
    if (!running || paused || runKind === 'command' || runMode === 'fast') return;
    currentLine = pendingLine;
    currentSourceFile=pendingSourceFile;
    currentIsCaller = false;
    statusLine = pendingLine;
    markLines();
    if(sourceTabMatches(currentSourceFile,model.active))revealLine(currentLine);
    $('st-line').textContent = tr('statusLine', { line: statusLine });
  });
}
function handleMessage(msg) {
  switch (msg.type) {
    case 'out': consoleAppend(msg.text, msg.kind === 'warning' ? 's-warn' : undefined); break; // aviso: classe própria (sem estilo inline, por causa da CSP)
    case 'notation':
      workspaceNotation=msg.notation??{mode:'auto',names:[]};renderWorkspace();renderFrameVars();break;
    case 'ws':
      if (msg.replace) wsVars.clear(); // estado restaurado depois de um Stop
      for (const v of msg.vars || []) wsVars.set(v.name, { value: v.value, summary: v.summary, decl: v.decl });
      renderWorkspace();
      markChanged('workspace');
      break;
    case 'cleared':
      if (msg.all || !msg.names) wsVars.clear(); else for (const n of msg.names) wsVars.delete(n);
      renderWorkspace();
      break;
    case 'fig': figures.apply(research?.base ? readerFigures(msg, figures.snapshot().figures.map((f) => f.id).filter((id) => id > READER_FIG)) : msg); markChanged('figures'); break;
    case 'snapshot': if (research?.base) { research.owners = ownership(research.base.env, msg.env ?? {}); renderWorkspace(); } break;
    case 'fig-export': {
      const writer=runFiles;
      if(writer)for(const request of msg.requests||[])exportQueue=exportQueue.then(async()=>{try{writer.addBinary(request.filename,await figures.exportSnapshot(request));}catch(e){say('scriptFileWriteErr',{name:request.filename},true);consoleAppend(String(e),'s-err');}});
      break;
    }
    case 'clc': consoleClear(); break;
    case 'format':
      if (['short', 'long', 'shortEng', 'longEng'].includes(msg.format)) { currentFormat = msg.format; formatSel.value = msg.format; renderWorkspace(); }
      break;
    case 'line': if (runKind !== 'command' && runMode !== 'fast') showLine(msg.line,msg.file||''); break;
    case 'paused': onPaused(msg); break;
    case 'frame': onFrame(msg); break;
    case 'breakpoints': {
      if(cm&&Array.isArray(msg.sourceBreakpoints)){
        const file=model.activeId===runTabId?'':model.active?.rt.folderName;
        cm.setBreakpointInfo(msg.sourceBreakpoints.filter(b=>b.file===file).map(({file,...b})=>b));
      }else if(cm&&Array.isArray(msg.breakpoints))cm.setBreakpointInfo(msg.breakpoints);
      break;
    }
    case 'error': {
      const e = msg.error || {};
            const withLine = runKind !== 'command' && e.line && !e.file;
      if (withLine || e.file&&e.line) { errorLine = e.line; errorSourceFile=e.file||''; markLines(); if(sourceTabMatches(errorSourceFile,model.active))revealLine(e.line); }
      const shown = (e.file?`${e.file}:${e.line ?? '?'}: `:'')+errorText(e);
      consoleAppend(withLine ? tr(e.func ? 'errorAtIn' : 'errorAt', { line: e.line, func: e.func, message: shown }) : tr('errorPlain', { message: shown }), 's-err');
      if (runKind !== 'command' && Array.isArray(e.stack) && e.stack.length > 1) consoleAppendStack(e.stack);
      if (running) finishRun({ key: 'stateError', params: {} });
      if(e.file&&e.line)gotoSourceFile(e.file,e.line);
      break;
    }
    case 'files-out': if (runFiles) runFiles.add(msg.files); break; // arquivos escritos pelo script (writematrix...): gravados no fim
    case 'stopped': if (research) research.then = null; break; // o botão Stop já encerrou a execução na interface
    case 'done':
      finishFiles();
      if (research && !research.base && runTabId === research.tabId && runMode !== 'fast') originalDone();
      else if (research?.base && runMode !== 'fast') session.restoreWorkspace(); // na pesquisa o painel mostra tudo o que há, também o atribuído com `;`: senão uma variável alterada apareceria com o valor antigo
      if (running) finishRun({ key: 'stateDone', params: { ms: Math.round(msg.stats?.ms ?? performance.now() - t0) } });
      break;
    default: break; // snapshot e outros: sem efeito na interface
  }
}
// Mensagem do erro: os códigos da depuração têm tradução própria (a do Worker já sai no idioma da página, via assets/js/script/messages); os demais usam a do Worker.
function errorText(e) {
  const key = `err_${e.code}`;
  if (dict[key] || locales.en?.[key]) return tr(key, e.params || {});
  return e.message || String(e.code || 'error');
}
runBtn.addEventListener('click', () => startRun('script'));
fastBtn.addEventListener('click', () => startRun('script', undefined, 'fast'));
stopBtn.addEventListener('click', () => {
  if (!running) return;
  try { session?.stop(); } catch { /* o host recria o Worker */ }
  finishFiles(); // o que o Worker já enviou em `files-out` antes do Stop é gravado
  finishRun({ key: 'stateStopped', params: {} });
});
// F5 executa; com a execução parada, continua (como no MATLAB). Os demais atalhos da depuração: ver debugKey.
document.addEventListener('keydown', (e) => { if (!e.defaultPrevented && debugKey(e)) e.preventDefault(); });
guardReload();   // Ctrl+R asks before reloading

// ---- Depuração: Run Section/Selection, passos, pilha e breakpoints ----------------------
// Atalhos (MATLAB, com a exceção de Ctrl+Enter, que sempre foi Run): F5 Run (parado: Continue), Shift+F5 Stop, F10 Step
// Over, F11 Step Into, Shift+F11 Step Out, F9 Run Selection, F12 alterna o breakpoint, Ctrl+Shift+Enter Run Section.
function runSection() { if (!running) startRun('section', undefined, 'debug', { line: cursorInfo().line }); }
function runSelection() {
  if (running || liteUi()) return;
  const sel = cm ? cm.getSelection() : { from: editor.selectionStart, to: editor.selectionEnd };
  startRun('selection', undefined, 'debug', sel);
}
let refocus = null;
function debugAction(kind) {
  if (!paused || !session) return;
  sourceNavigation++;
  const a = document.activeElement;
  refocus = Object.keys(dbgButtons).find((k) => dbgButtons[k] === a) || null;
  paused = false;
  pauseInfo = null;
  setRunningUi();
  renderStatus();
  renderDebug();
  if (kind === 'cont') session.cont();
  else if (kind === 'over') session.stepOver();
  else if (kind === 'out') session.stepOut();
  else session.stepInto();
}
function debugKey(e) {
  if (e.altKey) return false;
  if (liteUi() && (e.key === 'F9' || e.key === 'F10' || e.key === 'F11' || e.key === 'F12')) return false; // celular: sem Run Selection, passos nem breakpoints
  const mod = e.ctrlKey || e.metaKey;
  switch (e.key) {
    case 'F5':
      if (mod) return false;
      if (e.shiftKey) { if (!running) return false; stopBtn.click(); return true; }
      if (paused) debugAction('cont'); else startRun('script');
      return true;
    case 'F10': if (mod || e.shiftKey || !paused) return false; debugAction('over'); return true;
    case 'F11': if (mod || !paused) return false; debugAction(e.shiftKey ? 'out' : 'into'); return true;
    case 'F9': if (mod || e.shiftKey) return false; runSelection(); return true;
    case 'F12': if (mod || e.shiftKey || !cm) return false; cm.toggleBreakpoint(); return true;
    case 'Enter': if (mod && e.shiftKey) { runSection(); return true; } return false;
    default: return false;
  }
}
$('run-section').addEventListener('click', runSection);
$('run-selection').addEventListener('click', runSelection);
// O Worker ignora `pause` até a execução existir (logo depois de Run): repete o pedido até pausar ou terminar.
let pauseTimer = 0;
function stopPauseRetry() { clearInterval(pauseTimer); pauseTimer = 0; }
dbgButtons.pause.addEventListener('click', () => {
  if (!running || paused) return;
  session?.pause();
  stopPauseRetry();
  pauseTimer = setInterval(() => { if (running && !paused) session?.pause(); else stopPauseRetry(); }, 200);
});
dbgButtons.cont.addEventListener('click', () => debugAction('cont'));
dbgButtons.over.addEventListener('click', () => debugAction('over'));
dbgButtons.into.addEventListener('click', () => debugAction('into'));
dbgButtons.out.addEventListener('click', () => debugAction('out'));

function gotoLine(n) {
  if (!Number.isFinite(n) || n < 1) return;
  if (running && runTabId && runTabId !== model.activeId && model.get(runTabId)) activateTab(runTabId); // pilha e erros são do arquivo em execução
  showPanel('editor');
  if (cm) { cm.gotoLine(n); return; }
  const lines = editor.value.split('\n');
  const at = Math.min(n, lines.length) - 1;
  const off = lines.slice(0, at).reduce((a, l) => a + l.length + 1, 0);
  editor.focus();
  editor.setSelectionRange(off, off);
  revealLine(at + 1);
}
async function gotoSourceFile(file,line,token=++sourceNavigation){
  const en=projectIndex?.entries.find(e=>e.path===file&&e.kind==='file');
  if(!en||entryConflict(en))return;
  await openFolderEntry(en,()=>token===sourceNavigation);
  if(token!==sourceNavigation||model.active?.rt.folderName!==file)return;
  markLines();
  showPanel('editor');if(cm)cm.gotoLine(line);else revealLine(line);
}
function consoleAppendStack(stack) {
  const stick = consoleEl.scrollHeight - consoleEl.scrollTop - consoleEl.clientHeight < 40;
  if (!endsNewline) appendRaw('\n');
  for (const f of stack) {
    if (!Number.isFinite(f.line)) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 's-stack-link';
    const label = tr(f.kind === 'script' ? 'stackScript' : 'stackFunc', { name: f.name, line: f.line });
    b.textContent = f.file?`${f.file}: ${label}`:label;
    b.addEventListener('click', () => f.file?gotoSourceFile(f.file,f.line):gotoLine(f.line));
    const nl = document.createTextNode('\n');
    consoleEl.append(b, nl);
    chunks.push({ node: b, nl: 0, len: label.length }, { node: nl, nl: 1, len: 1 });
    consoleLines += 1;
    consoleChars += label.length + 1;
  }
  endsNewline = true;
  if (stick) consoleEl.scrollTop = consoleEl.scrollHeight;
}

const debugPanel = $('panel-debug');
let debugPinned = false; // o painel foi aberto pelo botão (fica depois da execução); senão abre sozinho na pausa e fecha ao terminar
let bpList = [];
let sentBpKey = '';
function setDebugPanel(open) {
  debugPanel.hidden = !open;
  layout.classList.toggle('has-debug', open);
  $('tab-debug').hidden = !open;
  $('debug-toggle').setAttribute('aria-pressed', String(open));
  if (!open && layout.dataset.panel === 'debug') showPanel('editor');
}
$('debug-toggle').addEventListener('click', () => {
  const open = debugPanel.hidden;
  debugPinned = open;
  setDebugPanel(open);
});
$('debug-close').addEventListener('click', () => { debugPinned = false; setDebugPanel(false); edFocus(); });
// Sem botões Breakpoint/Limpar na barra do editor: clique na margem e F12 ligam e desligam; "Limpar todos" fica na lista de
// breakpoints do painel de depuração.
$('bp-clear-all').addEventListener('click', () => { if (cm) cm.clearBreakpoints(); });

function showFrame(lineOverride) {
  if (!pauseInfo) return;
  const f = pauseInfo.frames.find((x) => x.index === pauseInfo.selected);
  const line = lineOverride ?? (f ? f.line : statusLine);
  const token=++sourceNavigation;
  currentSourceFile=f?.file||'';
  currentLine=Number.isFinite(line)?line:0;
  currentIsCaller=pauseInfo.selected>0;
  statusLine=currentLine;
  if(currentSourceFile)gotoSourceFile(currentSourceFile,currentLine,token);
  else if(runTabId&&runTabId!==model.activeId&&model.get(runTabId))activateTab(runTabId);
  markLines();
  if(currentLine&&sourceTabMatches(currentSourceFile,model.active))revealLine(currentLine);
  renderStatus();
}
function onPaused(msg) {
  if (liteUi()) { session?.cont(); return; } // pausa tardia (ex.: rotação durante a execução): sem controles no celular, segue adiante
  paused = true;
  pauseInfo = { frames: msg.frames || [], selected: msg.selected || 0, vars: msg.vars || [] };
  statusLine = msg.line;
  setState('statePaused', { line: msg.line });
  setRunningUi();
  showFrame(msg.line);
  setDebugPanel(true);
  renderDebug();
  markChanged('debug');
  $('announce').textContent = tr('announcePaused', { line: msg.line, reason: tr(`reason_${msg.reason}`) });
  if (refocus) { dbgButtons[refocus].focus(); refocus = null; }
}
function onFrame(msg) {
  if (!paused || !pauseInfo) return;
  pauseInfo.selected = msg.selected;
  pauseInfo.vars = msg.vars || [];
  showFrame(msg.line);
  renderDebug();
}
function renderDebug() { renderStack(); renderFrameVars(); renderBreakpointList(); }
function renderStack() {
  const list = $('stack-list');
  list.replaceChildren();
  const frames = pauseInfo ? pauseInfo.frames : [];
  $('stack-empty').hidden = frames.length > 0;
  for (const f of frames) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    const on = f.index === pauseInfo.selected;
    b.className = `s-frame${on ? ' is-selected' : ''}`;
    b.setAttribute('aria-current', on ? 'true' : 'false');
    b.textContent = (f.file?`${f.file}: `:'')+tr(f.kind === 'script' ? 'stackScript' : 'stackFunc', { name: f.name, line: f.line });
    b.addEventListener('click', () => { if (paused && session) session.selectFrame(f.index); });
    li.appendChild(b);
    list.appendChild(li);
  }
}
function renderFrameVars() {
  const vars = new Map();
  if (pauseInfo) for (const v of pauseInfo.vars) vars.set(v.name, { value: v.value, summary: v.summary, decl: v.decl });
  const n = fillVarRows($('dbg-vars-body'), vars);
  $('dbg-vars-empty').hidden = n > 0;
  $('dbg-vars-table').hidden = n === 0;
}
function renderBreakpointList() {
  const list = $('bp-list');
  list.replaceChildren();
  $('bp-empty').hidden = bpList.length > 0;
  $('bp-clear-all').disabled = bpList.length === 0;
  for (const it of bpList) {
    const li = document.createElement('li');
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 's-bp-go';
    const status = it.resolved === null ? tr('bpNoneShort') : it.resolved !== undefined && it.resolved !== it.line ? tr('bpMovedShort', { to: it.resolved }) : '';
    go.textContent = status ? `${tr('bpLine', { line: it.line })} · ${status}` : tr('bpLine', { line: it.line });
    go.addEventListener('click', () => gotoLine(it.line));
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 's-bp-rm';
    rm.textContent = '×';
    rm.setAttribute('aria-label', tr('bpRemove', { line: it.line }));
    rm.dataset.tip = tr('bpRemove', { line: it.line });
    rm.addEventListener('click', () => { if (cm) cm.toggleBreakpoint(it.line); });
    li.append(go, rm);
    list.appendChild(li);
  }
}
// O editor avisa de toda mudança nos breakpoints (clique, F12, edição do texto, resposta do Worker); o conjunto de linhas
// vai ao host sempre que muda, também durante a pausa.
function onBreakpoints(list) {
  bpList = list.slice().sort((a, b) => a.line - b.line);
  persistSoon();
  if(model.active)model.active.breakpoints=bpList.map(i=>i.line);
  pushBreakpoints(true);
  renderBreakpointList();
}
// No celular o host recebe sempre o conjunto vazio (os breakpoints da aba ficam guardados e voltam a valer no desktop).
function hostBreakpointLines() { const tab=running?model.get(runTabId):model.active;return liteUi()?[]:[...new Set(tab?.breakpoints||[])]; }
function projectBreakpointLines(){return liteUi()?[]:model.tabs.filter(t=>t.id!==runTabId&&t.rt.folderOf===dirHandle&&t.rt.folderName).flatMap(t=>t.breakpoints.map(line=>({file:t.rt.folderName,line})));}
function pushBreakpoints(announce) {
  const lines = hostBreakpointLines();
  const external=running?projectBreakpointLines():[];
  const key=JSON.stringify([lines,external]);
  if(key===sentBpKey)return;
  const was=new Set(sentBpKey?JSON.parse(sentBpKey)[0]:[]);
  sentBpKey=key;
  try { ensureSession().setBreakpoints(lines,external); } catch { /* sem host */ }
  if (!announce || liteUi()) return;
  const added = lines.filter((l) => !was.has(l));
  const removed = [...was].filter((l) => !lines.includes(l));
  if (added.length === 1 && !removed.length) $('announce').textContent = tr('bpAdded', { line: added[0] });
  else if (removed.length === 1 && !added.length) $('announce').textContent = tr('bpRemoved', { line: removed[0] });
}
function syncBreakpointsToHost() { pushBreakpoints(false); }
// Troca de largura (rotação, tablet, janela): a interface e o envio de breakpoints acompanham.
function applyLiteUi() {
  const lite = liteUi();
  if (cm) cm.setBreakpointGutter(!lite);
  if (lite) {
    stopPauseRetry();
    setDebugPanel(false);
    if (layout.dataset.panel === 'debug') showPanel('editor');
  } else if (debugPinned || paused) setDebugPanel(true);
  pushBreakpoints(false);
  if (lite && paused && session) debugAction('cont'); // estava pausado ao encolher: sem controles, continua
}
narrowMq.addEventListener('change', applyLiteUi);

// Formato: equivale a format("..."); o comando aparece no console.
formatSel.addEventListener('change', () => {
  currentFormat = formatSel.value;
  consoleAppend(`>> format("${currentFormat}")\n`);
  try { ensureSession().setFormat(currentFormat); } catch { /* sem host */ }
  renderWorkspace();
});

// ---- Linha de comando --------------------------------------------------------------
const history = [];
let histIndex = 0;
let draft = '';
$('cmd-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const line = cmd.value;
  if (!line.trim() || running) return;
  closeSuggest();
  cmd.value = '';
  runCommandLine(line);
});
// Executa uma linha como se tivesse sido digitada na Command Window (eco, histórico, `help`); usado também pelo menu do Workspace.
function runCommandLine(line) {
  if (!line.trim() || running) return;
  if (history[history.length - 1] !== line) history.push(line);
  histIndex = history.length;
  draft = '';
  consoleAppend(`>> ${line}\n`, 's-echo');
  // `help` é comando só da Command Window (`help` não existe dentro de um script): não passa pelo tradutor
  // nem altera o workspace; uma variável chamada `help` continua tendo precedência quando se digita só `help`.
  const help = parseHelpCommand(line);
  if (help && !(help.name === null && wsVars.has('help'))) { runHelpCommand(help); return; }
  startRun('command', line);
}
const helpLabels = () => ({ forms: tr('helpConsoleForms'), see: tr('helpConsoleSee'), alias: tr('helpConsoleAlias'), others: tr('helpConsoleOthers'), notFound: tr('helpNotFound'), didYouMean: tr('helpDidYouMean') });
async function runHelpCommand({ name, invalid }) {
  if (name === null) {
    window.open(helpUrl(null), '_blank', 'noopener');
    consoleAppend(`${tr('helpOpening')}\n`);
    consoleAppendLink(helpUrl(null), tr('helpOpenLink'));
    return;
  }
  if (invalid) { consoleAppend(`${tr('helpInvalidName', { name })}\n`, 's-err'); return; }
  await loadHelpLang(lang); // en/es: baixa o texto traduzido antes de formatar (primeiro uso)
  const entry = helpEntry(name, lang);
  if (!entry) { consoleAppend(formatNotFound(name, helpLabels()), 's-err'); return; }
  consoleAppend(formatHelpText(entry, helpLabels()));
  if (lang !== 'pt-BR') consoleAppend(`${tr('helpMachineNote')}\n`, 's-dropped');
  consoleAppend(`${tr('helpConsoleFull')}\n`);
  consoleAppendLink(helpUrl(entry.name), `help.html#${entry.name}`);
}
// ---- Workspace: menu por variável ---------------------------------------------------------------------------------
// Linhas das tabelas do Workspace e das variáveis do quadro (depuração) abrem o menu de contexto (context-menu.js);
// regras de ativação e literais em ws-core.js. Os comandos passam pelo mesmo caminho da Command Window (runCommandLine).
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* sem permissão: tenta o método antigo */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}
const WS_TIPS = { busy: 'wsTipBusy', fast: 'wsTipFast', frame: 'wsTipFrame', noPlot: 'wsTipNoPlot', tooLarge: 'wsTipTooLarge', noLiteral: 'wsTipNoLiteral', soon: 'wsSoonTip' };
function varMenuTitle(name, entry) {
  const d = describe(entry);
  const cls = entry.value && entry.value.type === 'sys' ? entry.value.kind : d.cls;
  return `${name} — ${d.size} ${cls}`;
}
function wsCommand(line, panel) {
  if (running) return;
  if (panel && narrowMq.matches && document.querySelector(`.s-tab[data-target="${panel}"]`)) showPanel(panel);
  runCommandLine(line);
}
let pendingRename = null; // {to, entry}: ver finishRun
function renameVar(name) {
  const entry = wsVars.get(name);
  if (!entry || running) return;
  const next = window.prompt(tr('wsRenamePrompt', { name }), name);
  if (next === null) return;
  const v = validateVarName(next, { existing: [...wsVars.keys()], current: name });
  if (!v.ok) { say(`wsRename_${v.code}`, { name: v.name || next }, true); return; }
  pendingRename = { to: v.name, entry };
  wsCommand(cmdRename(name, v.name, entry.decl, tr('wsRename_exists', { name: v.name }))); // o runtime também confere (variáveis ocultas)
  if (!running) pendingRename = null; // a execução não começou
}
function clearAllVars() {
  if (running || !wsVars.size) return;
  if (!window.confirm(tr('wsClearAllConfirm', { n: wsVars.size }))) return;
  wsCommand(cmdClearAll());
}
function varMenu(name, frame) {
  const vars = frame ? new Map((pauseInfo ? pauseInfo.vars : []).map((v) => [v.name, v])) : wsVars;
  const entry = vars.get(name);
  if (!entry) return null;
  const plan = menuPlan(entry, { running, paused, fastPanel, frame });
  const it = (id, label, p, onSelect, extra = {}) => ({ id, label, disabled: !p.enabled, disabledTip: p.enabled ? undefined : tr(WS_TIPS[p.reason]), onSelect, ...extra });
  const kind = plotKind(plan.info);
  const items = [
    it('ws-display', tr('wsMenuDisplay'), plan.display, () => wsCommand(cmdDisplay(name), 'console')),
    it('ws-plot', tr('wsMenuPlot'), plan.plot, () => wsCommand(cmdPlot(name, kind), 'figures')),
    { separator: true },
    it('ws-copy-name', tr('wsMenuCopyName'), plan.copyName, async () => { say(await copyText(name) ? 'wsCopiedName' : 'copyFailed', { name }); }),
    it('ws-copy-value', tr('wsMenuCopyValue'), plan.copyValue, async () => {
      const lit = valueLiteral(entry.value);
      say(lit.ok && await copyText(lit.text) ? 'wsCopiedValue' : 'copyFailed', { name });
    }),
    { separator: true },
    it('ws-rename', tr('wsMenuRename'), plan.rename, () => renameVar(name)),
    it('ws-clear', tr('wsMenuClear'), plan.clear, () => wsCommand(cmdClear(name)), { danger: true }),
    it('ws-clear-all', tr('wsMenuClearAll'), plan.clearAll, clearAllVars, { danger: true }),
    { separator: true },
    it('ws-editor', tr('wsMenuEditor'), plan.editor, () => {}, { hint: tr('wsSoon') }),
  ];
  return { title: varMenuTitle(name, entry), items };
}
for (const [id, frame] of [['ws-body', false], ['dbg-vars-body', true]]) {
  const body = $(id);
  bindContextMenu(body, 'tr[data-name]', (row) => { const m = varMenu(row.dataset.name, frame); return m && { ...m, returnFocus: row }; });
  body.addEventListener('keydown', (e) => {
    const row = e.target.closest && e.target.closest('tr[data-name]');
    if (!row || e.target !== row || e.altKey || e.ctrlKey || e.metaKey) return;
    const rows = [...body.querySelectorAll('tr[data-name]')];
    const i = rows.indexOf(row);
    let to = null;
    if (e.key === 'ArrowDown') to = rows[Math.min(i + 1, rows.length - 1)];
    else if (e.key === 'ArrowUp') to = rows[Math.max(i - 1, 0)];
    else if (e.key === 'Home') to = rows[0];
    else if (e.key === 'End') to = rows[rows.length - 1];
    else if ((e.key === 'Enter' || e.key === ' ') && !e.shiftKey) {
      e.preventDefault();
      const m = varMenu(row.dataset.name, frame);
      if (m) openContextMenu({ ...m, anchor: row, returnFocus: row });
      return;
    }
    if (!to) return;
    e.preventDefault();
    for (const r of rows) r.tabIndex = r === to ? 0 : -1;
    body.dataset.sel = to.dataset.name;
    to.focus();
  });
  body.addEventListener('focusin', (e) => { // o último foco vira a linha com tabindex=0 (sobrevive a novos desenhos da tabela)
    const row = e.target.closest && e.target.closest('tr[data-name]');
    if (!row) return;
    for (const r of body.querySelectorAll('tr[data-name]')) r.tabIndex = r === row ? 0 : -1;
    body.dataset.sel = row.dataset.name;
  });
}

cmd.addEventListener('keydown', (e) => {
  if (handleSuggestKey(e, cmd)) return;
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (histIndex === history.length) draft = cmd.value;
    if (histIndex > 0) histIndex--;
    cmd.value = history[histIndex] ?? '';
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (histIndex < history.length) histIndex++;
    cmd.value = histIndex === history.length ? draft : history[histIndex];
  }
});

// ---- Navegação por painéis (telas estreitas) ---------------------------------------
const tabs = [...document.querySelectorAll('.s-tab')];
function showPanel(name) {
  layout.dataset.panel = name;
  for (const t of tabs) {
    const on = t.dataset.target === name;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on) { t.querySelector('.s-dot').hidden = true; t.removeAttribute('data-changed'); }
  }
  if (name === 'editor') { updateCursor(); if (cm) cm.refresh(); }
}
function markChanged(name) {
  if (name === 'console') panelControls?.noteOutput();
  if (layout.dataset.panel === name) return;
  const t = tabs.find((x) => x.dataset.target === name);
  if (!t || !t.querySelector('.s-dot').hidden) return;
  t.querySelector('.s-dot').hidden = false;
  t.setAttribute('aria-label', `${t.querySelector('span').textContent} ${tr('navChanged')}`);
}
for (const t of tabs) {
  t.addEventListener('click', () => { showPanel(t.dataset.target); t.removeAttribute('aria-label'); });
  t.addEventListener('keydown', (e) => {
    const vis = tabs.filter((x) => !x.hidden);
    const i = vis.indexOf(t);
    let j = -1;
    if (e.key === 'ArrowRight') j = (i + 1) % vis.length;
    else if (e.key === 'ArrowLeft') j = (i + vis.length - 1) % vis.length;
    if (j >= 0) { e.preventDefault(); vis[j].focus(); vis[j].click(); }
  });
}

// ---- Arquivos e abas -----------------------------------------------------------------
// Modelo em files-core.js (sem DOM), persistência em files-store.js (IndexedDB do site). Cada aba guarda o seu EditorState
// (`tab.rt.state`: texto, desfazer, seleção e breakpoints) e, se veio do disco por File System Access, o handle (`tab.rt.handle`,
// só na memória). Run, Fast Run, Run Section/Selection e a linha de comando usam o arquivo da aba ativa.
let model = createTabs();
let filesStore = null;
let persist = 'off'; // 'off' (sem IndexedDB) | 'error' | 'pending' | 'saved'
let persistFail = '';
let persistTimer = 0;
let fileMsg = null; // {key, params, error}
let flashedMsg = null; // última mensagem de arquivo já mostrada como aviso temporário (ver renderFileMsg)
let shown = null; // aba cujo conteúdo está no editor
const problemsCache = new Map(); // id da aba -> {text, items}
const problemsOpenKey = 'eevl-studio-problems-open';
let problemsOpen = store.get(problemsOpenKey) === '1';
const problemsInfoKey = 'eevl-studio-problems-info';
let problemsShowInfo = store.get(problemsInfoKey) !== '0'; // dicas (info) visíveis; guardado
let wsSig = ''; // nomes do workspace, para refazer os diagnósticos estáticos quando mudam

function untitledName() { return uniqueName(`${tr('fileUntitled')}${DEFAULT_EXTENSION}`, model.tabs.map((t) => t.name)); }
function say(key, params = {}, error = false) {
  fileMsg = key ? { key, params, error } : null;
  renderFileMsg();
  if (key) $('announce').textContent = tr(key, params);
}
// Aviso temporário: o texto fica no elemento (região aria-live) e ele só é escondido depois de alguns segundos.
const toastTimers = new WeakMap();
function flashToast(el, ms) {
  clearTimeout(toastTimers.get(el));
  el.classList.remove('is-gone');
  if (el.textContent) toastTimers.set(el, setTimeout(() => el.classList.add('is-gone'), ms));
}
function renderFileMsg() {
  const el = $('files-status');
  el.textContent = fileMsg ? tr(fileMsg.key, fileMsg.params) : '';
  el.classList.toggle('is-error', !!(fileMsg && fileMsg.error));
  if (fileMsg === flashedMsg) return; // renderFiles() chama isto a cada redesenho: só mostrar de novo uma mensagem NOVA (senão a antiga ressurge ao lado do Desfazer)
  flashedMsg = fileMsg;
  flashToast(el, fileMsg && fileMsg.error ? 8000 : 3500);
}
// Mensagem com "Desfazer" por 5 s (undo-toast.js): uma pendente por vez. Menu de contexto: ver context-menu.js (partes 2-5).
function sayUndo(key, params, onUndo) {
  if (fileMsg) { fileMsg = null; renderFileMsg(); } // uma mensagem por vez: a barra de status some enquanto o Desfazer está na tela
  showUndo({ text: tr(key, params), onUndo, undoLabel: tr('undo'), announce: (x) => { $('announce').textContent = x; } });
}
const errorKey = (e) => (e instanceof FilesError ? `fileErr_${e.code}` : 'fileErr_generic');

// Guarda no modelo o que só o editor sabe (texto, estado, cursor, breakpoints) da aba ativa.
function syncActive() {
  const tab = model.active;
  if (!tab || shown !== tab) return;
  tab.text = edGet();
  if (cm) {
    cm.setMarks(0, 0, false); // linha em execução/erro não viajam com o estado da aba
    tab.rt.state = cm.getState();
    tab.cursor = cm.getCursorOffset();
    tab.breakpoints = cm.getBreakpoints();
    markLines(); // devolve a linha em execução/erro ao editor (só o estado guardado fica sem elas)
  }
}
// Carrega a aba ativa no editor (o estado da anterior já foi guardado por syncActive).
function loadActive() {
  const tab = model.active;
  if (!tab) return;
  shown = tab;
  if (cm) {
    if (!tab.rt.state && mountedFor === tab) tab.rt.state = cm.getState(); // o editor acabou de nascer com este texto: não troca o estado (setState na primeira carga deixava o cursor parado)
    if (!tab.rt.state) tab.rt.state = cm.createState(tab.text, { breakpoints: tab.breakpoints, cursor: tab.cursor, readOnly: !!tab.link });
    if (cm.getState() !== tab.rt.state) cm.setState(tab.rt.state);
  } else { editor.value = tab.text; editor.readOnly = !!tab.link; lineCount = 0; rebuildGutter(); }
  markLines();
  renderResearch();
  renderFiles();
  updateCursor();
  scheduleProblems(0);
}
function activateTab(id, focusEditor = false) {
  if (id === model.activeId || !model.get(id)) { if (focusEditor) edFocus(); return; }
  syncActive();
  model.activate(id);
  loadActive();
  persistSoon();
  $('announce').textContent = tr('fileSwitch', { name: model.active.name, i: model.tabs.indexOf(model.active) + 1, n: model.tabs.length });
  if (focusEditor) edFocus();
}

// Mudança de texto no editor: indicador de modificado, problemas e gravação, tudo com atraso curto.
let docTimer = 0;
function docChanged() {
  clearTimeout(docTimer);
  docTimer = setTimeout(() => {
    docTimer = 0;
    const tab = model.active;
    if (!tab || shown !== tab) return;
    tab.text = edGet();
    renderTabs();
    scheduleProblems(0);
    persistSoon();
  }, 150);
}
// Troca o exemplo pelo do novo idioma, nas abas que ainda têm o exemplo intacto.
function replaceSample(prev, next) {
  if (!prev || prev === next) return;
  syncActive();
  for (const tab of model.tabs) {
    if (tab.text !== prev) continue;
    if (tab.savedText === prev) tab.savedText = next;
    tab.text = next;
    tab.rt.state = null;
    tab.cursor = 0;
    if (tab.id === model.activeId) loadActive();
  }
  problemsCache.clear();
  scheduleProblems(0);
  persistSoon();
}

// ---- Abas (DOM) ----------------------------------------------------------------------
function tabLabel(tab) {
  const c = problemCounts(tab.id);
  const n = c.error + c.warning;
  return tab.name + (model.isModified(tab.id) ? ` (${tr('fileModified')})` : '') + (n ? `, ${tr('problemsN', { n })}` : '');
}
const tabRunning = (id) => running && id === runTabId;
function renderTabs() {
  exampleLinks?.select(exampleOrigins.get(model.active));
  const active = model.active;
  $('editor-summary-name').textContent = active?.name || '';
  $('editor-summary-name').title = active?.name || '';
  const modified = !!active && model.isModified(active.id);
  $('editor-summary-modified').hidden = !modified;
  $('editor-summary-modified').textContent = `● ${tr('fileModified')}`;
  const list = $('filetabs');
  const focusId = document.activeElement?.dataset?.fileId;
  const scrollLeft = list.scrollLeft;
  list.replaceChildren();
  const keep = keepExtension(model.tabs.map((t) => t.name));
  model.tabs.forEach((tab, i) => {
    const on = tab.id === model.activeId;
    const wrap = document.createElement('div');
    wrap.className = `s-ftab-wrap${on ? ' is-active' : ''}`;
    wrap.setAttribute('role', 'presentation');
    wrap.dataset.wrapId = String(tab.id);
    const b = document.createElement('button');
    b.type = 'button';
    b.id = `ftab-${tab.id}`;
    b.className = 's-ftab';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(on));
    b.setAttribute('aria-controls', 'editor-box');
    b.setAttribute('aria-label', tabLabel(tab));
    b.tabIndex = on ? 0 : -1;
    b.dataset.fileId = String(tab.id);
    // Selos de erro e alerta à esquerda, depois o nome (a extensão fica à parte: some quando as abas não cabem) e o ● de modificado.
    const pc = problemCounts(tab.id);
    if (pc.error) { const e = document.createElement('i'); e.className = 's-ftab-err'; e.setAttribute('aria-hidden', 'true'); e.textContent = String(pc.error); b.append(e); }
    if (pc.warning) { const e = document.createElement('i'); e.className = 's-ftab-warn'; e.setAttribute('aria-hidden', 'true'); e.textContent = String(pc.warning); b.append(e); }
    const name = document.createElement('span');
    name.className = 's-ftab-name';
    const ext = extensionOf(tab.name);
    name.append(ext ? tab.name.slice(0, -ext.length) : tab.name);
    if (ext) { const x = document.createElement('span'); x.className = `s-ftab-ext${keep[i] ? ' is-kept' : ''}`; x.textContent = tab.name.slice(-ext.length); name.append(x); }
    b.append(name);
    if (model.isModified(tab.id)) { const m = document.createElement('i'); m.className = 's-ftab-mod'; m.setAttribute('aria-hidden', 'true'); m.textContent = '●'; b.append(m); }
    wrap.append(b);
    if (on) {
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 's-ftab-x';
      x.tabIndex = -1;
      x.setAttribute('aria-label', tr('tabClose', { name: tab.name }));
      x.innerHTML = '<svg class="s-ico" aria-hidden="true" focusable="false"><use href="#i-close"/></svg>';
      wrap.append(x);
      $('editor-box').setAttribute('aria-labelledby', b.id);
    }
    list.append(wrap);
  });
  list.scrollLeft = scrollLeft;
  if (focusId) $(`ftab-${focusId}`)?.focus();
  syncTabButtons();
  renderSaveBtn();
  layoutTabs(true); // a aba ativa fica sempre inteira à vista (o ● de modificado e o × alargam a aba depois da última rolagem)
  renderFolder();
}
// × da aba ativa (desativado na aba em execução) e botão +.
function syncTabButtons() {
  const x = $('filetabs')?.querySelector('.s-ftab-x');
  if (x) {
    const id = Number(x.parentElement.dataset.wrapId);
    const busy = tabRunning(id);
    x.setAttribute('aria-disabled', String(busy));
    x.dataset.tip = busy ? tr('fileCloseRunning') : tr('tabCloseTip');
  }
  const add = $('tab-add');
  if (add) {
    const full = model.tabs.length >= LIMITS.maxTabs;
    add.setAttribute('aria-disabled', String(full));
    add.dataset.tip = full ? tr('tabAddMax', { max: LIMITS.maxTabs }) : tr('tabAddTip');
  }
}
// Cabe tudo? Senão: oculta só a extensão (menos nas abas de nome repetido); se ainda não cabe, a faixa rola e aparece o ⌄.
function layoutTabs(reveal = false) {
  const list = $('filetabs');
  const bar = $('tabbar');
  const total = () => [...list.children].reduce((w, c) => w + c.getBoundingClientRect().width, 0);
  const keepScroll = list.scrollLeft; // alternar is-short e o ⌄ estreita/alarga a faixa e o navegador limitaria a rolagem
  list.classList.remove('is-short');
  $('tab-list').hidden = true;
  const avail = bar.clientWidth - $('tab-add').offsetWidth;
  let overflow = false;
  if (avail > 0 && total() > avail + 0.5) {
    list.classList.add('is-short');
    overflow = total() > avail + 0.5;
  }
  $('tab-list').hidden = !overflow;
  list.scrollLeft = keepScroll;
  if (reveal || overflow) ensureTabVisible(reveal);
  updateTabShades();
}
function ensureTabVisible(force = true) {
  const list = $('filetabs');
  const w = list.querySelector('.is-active');
  if (!w || list.scrollWidth <= list.clientWidth) { if (list.scrollLeft) list.scrollLeft = 0; return; }
  if (!force) return;
  const lr = list.getBoundingClientRect();
  const r = w.getBoundingClientRect();
  list.scrollLeft = scrollToReveal(list.scrollLeft, lr.left, lr.right, r.left, r.right, 24);
}
function updateTabShades() {
  const list = $('filetabs');
  const wrap = $('tabwrap');
  wrap.classList.toggle('has-left', list.scrollLeft > 1);
  wrap.classList.toggle('has-right', list.scrollLeft + list.clientWidth < list.scrollWidth - 1);
}
$('filetabs').addEventListener('scroll', updateTabShades, { passive: true });
$('tabwrap').addEventListener('wheel', (e) => {
  const list = $('filetabs');
  if (list.scrollWidth <= list.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || e.ctrlKey) return;
  list.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
  e.preventDefault();
}, { passive: false });
if (typeof ResizeObserver === 'function') new ResizeObserver(() => layoutTabs(true)).observe($('tabbar'));
window.addEventListener('resize', () => layoutTabs(true));

let suppressTabClick = false;
$('filetabs').addEventListener('click', (e) => {
  if (suppressTabClick) { e.preventDefault(); return; }
  const x = e.target.closest('.s-ftab-x');
  if (x) { closeTab(Number(x.parentElement.dataset.wrapId)); return; }
  const b = e.target.closest('.s-ftab');
  if (b) activateTab(Number(b.dataset.fileId), true);
});
$('filetabs').addEventListener('mousedown', (e) => { if (e.button === 1 && e.target.closest('.s-ftab-wrap')) e.preventDefault(); }); // sem a rolagem automática do clique do meio
$('filetabs').addEventListener('auxclick', (e) => { const w = e.target.closest('.s-ftab-wrap'); if (w && e.button === 1) { e.preventDefault(); closeTab(Number(w.dataset.wrapId)); } });
$('filetabs').addEventListener('keydown', (e) => {
  const b = e.target.closest('.s-ftab');
  if (!b) return;
  const id = Number(b.dataset.fileId);
  const i = model.tabs.findIndex((t) => t.id === id);
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); moveTab(id, e.key === 'ArrowLeft' ? -1 : 1); return; }
  let j = -1;
  if (e.key === 'ArrowRight') j = (i + 1) % model.tabs.length;
  else if (e.key === 'ArrowLeft') j = (i + model.tabs.length - 1) % model.tabs.length;
  else if (e.key === 'Home') j = 0;
  else if (e.key === 'End') j = model.tabs.length - 1;
  else if (e.key === 'Delete') { e.preventDefault(); closeTab(id); return; }
  if (j < 0) return;
  e.preventDefault();
  activateTab(model.tabs[j].id);
  $(`ftab-${model.tabs[j].id}`)?.focus();
});
// Mover a aba (Ctrl+Shift+←/→, menu de contexto e arrasto): anuncia a nova posição.
function moveTab(id, delta, to = null) {
  const tab = model.get(id);
  if (!tab) return;
  const i = model.tabs.indexOf(tab);
  if (!model.move(id, to === null ? i + delta : to)) return;
  renderTabs();
  persistSoon();
  $('announce').textContent = tr('tabMoved', { name: tab.name, i: model.tabs.indexOf(tab) + 1, n: model.tabs.length });
}
// Arrasto com o mouse (Pointer Events, limiar de 5 px, indicador de inserção, rolagem automática nas bordas). Não há arrasto no toque.
let tabDrag = null;
function dragSlot(x) { return insertionSlot([...$('filetabs').children].map((c) => c.getBoundingClientRect()), x); }
function dragIndicator() {
  const kids = [...$('filetabs').children];
  const ind = $('tab-drop');
  if (!tabDrag?.active || !kids.length) { ind.hidden = true; return; }
  tabDrag.slot = dragSlot(tabDrag.x);
  const wr = $('tabwrap').getBoundingClientRect();
  const lr = $('filetabs').getBoundingClientRect();
  const edge = tabDrag.slot < kids.length ? kids[tabDrag.slot].getBoundingClientRect().left : kids[kids.length - 1].getBoundingClientRect().right;
  ind.style.left = `${Math.min(Math.max(edge, lr.left), lr.right) - wr.left}px`;
  ind.hidden = false;
}
function dragLoop() {
  if (!tabDrag?.active) return;
  const list = $('filetabs');
  const r = list.getBoundingClientRect();
  const step = autoScrollStep(tabDrag.x, r.left, r.right);
  if (step) { list.scrollLeft += step; updateTabShades(); }
  dragIndicator();
  tabDrag.raf = requestAnimationFrame(dragLoop);
}
function endTabDrag(commit) {
  const d = tabDrag;
  if (!d) return;
  tabDrag = null;
  document.removeEventListener('pointermove', onTabDragMove, true);
  document.removeEventListener('pointerup', onTabDragUp, true);
  document.removeEventListener('pointercancel', onTabDragCancel, true);
  document.removeEventListener('keydown', onTabDragKey, true);
  cancelAnimationFrame(d.raf);
  document.body.classList.remove('s-tab-dragging');
  $('tab-drop').hidden = true;
  $('filetabs').querySelectorAll('.is-dragging').forEach((el) => el.classList.remove('is-dragging'));
  if (!d.active) return;
  suppressTabClick = true; // o clique que vem logo depois de soltar não ativa a aba
  setTimeout(() => { suppressTabClick = false; }, 0);
  if (commit) moveTab(d.id, 0, targetIndex(model.tabs.findIndex((t) => t.id === d.id), d.slot ?? dragSlot(d.x)));
}
function onTabDragMove(e) {
  const d = tabDrag;
  if (!d || e.pointerId !== d.pointerId) return;
  d.x = e.clientX;
  if (!d.active && pastThreshold(e.clientX - d.startX, e.clientY - d.startY)) {
    d.active = true;
    document.body.classList.add('s-tab-dragging');
    $('filetabs').querySelector(`[data-wrap-id="${d.id}"]`)?.classList.add('is-dragging');
    d.raf = requestAnimationFrame(dragLoop);
  }
  if (d.active) { e.preventDefault(); dragIndicator(); }
}
function onTabDragUp(e) { if (tabDrag && e.pointerId === tabDrag.pointerId) endTabDrag(true); }
function onTabDragCancel(e) { if (tabDrag && e.pointerId === tabDrag.pointerId) endTabDrag(false); }
function onTabDragKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTabDrag(false); } }
$('filetabs').addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button !== 0 || tabDrag || model.tabs.length < 2) return;
  const w = e.target.closest('.s-ftab-wrap');
  if (!w || e.target.closest('.s-ftab-x')) return;
  tabDrag = { id: Number(w.dataset.wrapId), pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, active: false, slot: null, raf: 0 };
  document.addEventListener('pointermove', onTabDragMove, true);
  document.addEventListener('pointerup', onTabDragUp, true);
  document.addEventListener('pointercancel', onTabDragCancel, true);
  document.addEventListener('keydown', onTabDragKey, true);
});

// ---- Menu de contexto da aba, lista ⌄ e botão + ----------------------------------------------------------
// scriptTabMenuItems(tabId) devolve os itens do menu de uma aba de script (também usado pela lista "abertos na sessão" da pasta).
function scriptTabMenuItems(tabId) {
  const tab = model.get(tabId);
  if (!tab) return [];
  const i = model.tabs.indexOf(tab);
  const n = model.tabs.length;
  const act = (fn) => () => { activateTab(tabId); fn(); };
  const busy = tabRunning(tabId);
  return [
    { arrows: {
      left: { id: 'tab-move-left', label: tr('tabMoveLeft'), disabled: i <= 0, onSelect: () => moveTab(tabId, -1) },
      right: { id: 'tab-move-right', label: tr('tabMoveRight'), disabled: i >= n - 1, onSelect: () => moveTab(tabId, 1) },
    } },
    { id: 'tab-save', label: tr('tabMenuSave'), onSelect: act(() => saveFile(false)) },
    { id: 'tab-saveas', label: tr('tabMenuSaveAs'), onSelect: act(() => saveFile(true)) },
    { id: 'tab-rename', label: tr('tabMenuRename'), onSelect: act(renameTab) },
    { id: 'tab-duplicate', label: tr('tabMenuDuplicate'), onSelect: () => duplicateTab(tabId) },
    { separator: true },
    { id: 'tab-close', label: tr('tabMenuClose'), hint: tr('tabMiddleClick'), disabled: busy, disabledTip: tr('fileCloseRunning'), onSelect: () => closeTab(tabId) },
    { id: 'tab-close-others', label: tr('tabMenuCloseOthers'), disabled: n < 2 || (running && runTabId !== tabId), disabledTip: n < 2 ? '' : tr('fileCloseRunning'), onSelect: () => closeOtherTabs(tabId) },
  ];
}
export { scriptTabMenuItems };
bindContextMenu($('filetabs'), '.s-ftab-wrap', (wrap) => {
  const id = Number(wrap.dataset.wrapId);
  const tab = model.get(id);
  return tab ? { title: tab.name, items: scriptTabMenuItems(id), returnFocus: wrap.querySelector('.s-ftab') } : null;
});
$('tab-add').addEventListener('click', () => { if (model.tabs.length >= LIMITS.maxTabs) { say('fileErr_tooManyTabs', { max: LIMITS.maxTabs }, true); return; } newFile(); });
$('tab-list').addEventListener('click', () => {
  openContextMenu({
    title: tr('tabListTitle'),
    anchor: $('tab-list'),
    returnFocus: $('tab-list'),
    items: model.tabs.map((tab) => {
      const pc = problemCounts(tab.id);
      const n = pc.error + pc.warning;
      return { id: `tab-go-${tab.id}`, label: tab.name, icon: tab.id === model.activeId ? '✓' : '', hint: [model.isModified(tab.id) ? '●' : '', n ? tr('problemsN', { n }) : ''].filter(Boolean).join(' '), onSelect: () => { activateTab(tab.id); $(`ftab-${tab.id}`)?.focus(); } };
    }),
  });
});
// ---- Pasta (coluna esquerda do computador) ----------------------------------------------
// Como o "Current Folder" do MATLAB: a coluna lista os arquivos de uma pasta do computador (File System Access, só Chromium); as
// abas abertas ficam na faixa de abas. Clique abre numa aba (readFiles, a mesma infraestrutura do Abrir); o arquivo aberto fica
// destacado e ● marca modificado. O handle da última pasta é guardado no IndexedDB (folder-store.js) e reaberto ao recarregar:
// com permissão ainda concedida abre direto; senão o botão vira "Reabrir <nome>" (requestPermission precisa de um gesto).
// Sem File System Access a coluna inteira some. A coluna começa recolhida sem pasta e se expande ao abrir uma.
const canPickDir = typeof window.showDirectoryPicker === 'function';
if (!canPickDir) $('layout').classList.add('no-folder');
let dirHandle = null;
let savedDir = null; // a última pasta guardada (aberta agora ou aguardando "Reabrir")
let dirErrName = '';
let folderStore = null;
const folderDb = () => {
  if (folderStore === null) { try { folderStore = createFolderStore(window.indexedDB, `eevl-studio-folder:${new URL('../../', import.meta.url).pathname}`); } catch { folderStore = false; } }
  return folderStore || null;
};
let dirEntries = [];
let projectIndex = null;
let projectSymbols={projectScripts:[],projectFunctions:[]};
function refreshProjectDiagnostics(){problemsCache.clear();scheduleProblems(0);cm?.relint();}
async function collectProjectSymbols(index){
 const projectScripts=[],projectFunctions=[];let budget=20*1024*1024;
 for(const [name,group] of index.bySymbol){if(group.length!==1||index.conflicts.has(group[0].path))continue;
  try{const file=await group[0].handle.getFile();if(file.size>budget)continue;budget-=file.size;const parsed=parseProjectSource((await file.text()).replace(/^\uFEFF/,''));if(!parsed.ok)continue;
   if(!parsed.ast.body.length&&parsed.ast.functions.length){if(parsed.ast.functions[0].name===name)projectFunctions.push(name);}else projectScripts.push(name);
  }catch{/* unreadable file is not a valid symbol */}
 }return {projectScripts,projectFunctions};
}
const indexPolicy = {symbolOf:executableStem,isReserved:protectedFunctionName};
const conflictKey = conflict => conflict?.kind === 'duplicate' ? 'fileRename_duplicateSource' : 'fileRename_protected';
const entryConflict = en => projectIndex?.conflicts.get(en.path || en.name) || (conflictingFile(en.name)?{kind:'reserved'}:null);
const tabConflict = tab => tab && (conflictingFile(tab.name)?{kind:'reserved'}:tab.rt.folderOf===dirHandle?projectIndex?.conflicts.get(tab.rt.folderName):null);
let treeEntries = [];
const expandedPaths = new Set();
let directoryRevision = 0;
let imageViewer = null;
let dirErr = '';
let pickerOpen = 0; // seletores de arquivo/pasta abertos (a atualização automática da lista espera)
let listing = false;
let lastList = 0;
function renderFolderToggle() {
  const c = panes ? panes.isCollapsed() : false;
  const t = $('folder-toggle');
  t.setAttribute('aria-label', tr(c ? 'folderExpand' : 'folderCollapse'));
  t.dataset.tip = tr(c ? 'folderExpandTip' : 'folderCollapseTip');
}
// Cada linha: <li class="s-frow"> com o botão do item (.s-fitem) e, como irmão (botão dentro de botão é inválido), o grupo de ações
// (.s-fact: lápis, copiar, lixeira ou ×), que aparece somente na linha sob o mouse. As ações ficam com
// tabindex=-1 (não multiplicam as paradas de Tab: o teclado usa Shift+F10/tecla Menu no item, que abre o mesmo menu de contexto).
function folderActions(actions) { return createDirectoryActionIcons(actions,{translate:tr,useSprite:true}); }
function folderItem(name, { tab, mod, current, onClick, actions, conflict = null }) {
  const li = document.createElement('li');
  li.className = 's-frow eevl-directory-row';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 's-fitem';
  if (tab) b.dataset.folderId = String(tab.id);
  b.dataset.name = name;
  b.setAttribute('aria-current', current ? 'true' : 'false');
  b.setAttribute('aria-label', name + (mod ? ` (${tr('fileModified')})` : ''));
  const n = document.createElement('span');
  n.className = 's-fitem-name';
  n.textContent = name;
  b.append(n);
  if (mod) { const m = document.createElement('i'); m.className = 's-fitem-mod'; m.setAttribute('aria-hidden', 'true'); m.textContent = '●'; b.append(m); }
  if (conflict) {
    b.classList.add('s-fitem-conflict');
    b.dataset.tip = tr(conflictKey(conflict), {name});
    b.title = b.dataset.tip;
    b.setAttribute('aria-disabled','true');
    b.addEventListener('click', () => say(conflictKey(conflict), {name}, true));
  } else b.addEventListener('click', onClick);
  li.append(b);
  if (actions && actions.length) li.append(folderActions(actions));
  return li;
}
const folderTab = (name) => model.tabs.find((t) => t.rt.handle && t.rt.folderOf === dirHandle && t.rt.folderName === name);
function renderFolder() {
  const focused = document.activeElement?.closest?.('.s-flist') ? (document.activeElement.closest('.s-frow')?.querySelector('.s-fitem') || document.activeElement).dataset : null;
  const v = folderView({ canPick: canPickDir, dirName: dirHandle ? dirHandle.name : null, savedName: savedDir ? savedDir.name : null });
  const name = dirHandle ? dirHandle.name : savedDir ? savedDir.name : '';
  const title = $('folder-title');
  title.textContent = tr(v.titleKey, { name });
  if (dirHandle) title.dataset.tip = title.textContent; else delete title.dataset.tip; // nome completo em dica se o título for cortado
  const reopen = v.headPick === 'reopen';
  const pick = $('folder-pick');
  pick.setAttribute('aria-label', reopen ? tr('folderReopen', { name }) : tr('folderPickShort'));
  pick.dataset.tip = reopen ? tr('folderReopenTip', { name }) : tr('folderPickTip');
  $('folder-refresh').hidden = !v.showRefresh;
  const big = $('folder-pick-big');
  big.hidden = v.primary === 'none';
  big.dataset.tip = reopen ? tr('folderReopenTip', { name }) : tr('folderPickTip');
  $('folder-pick-big-lbl').textContent = v.primary === 'reopen' ? tr('folderReopen', { name }) : tr('folderPick');
  $('folder-other').hidden = !v.showOther;
  const note = $('folder-disk-note');
  note.textContent = dirErr ? tr(dirErr, { name: dirErrName }) : !dirHandle ? (savedDir ? tr('folderReopenNote', { name }) : tr('folderNoDir')) : !treeEntries.length ? tr('folderEmpty') : '';
  note.classList.toggle('is-error', !!dirErr);
  $('folder-empty').hidden = !note.textContent && big.hidden;
  $('folder-disk').replaceChildren(...treeEntries.map((en) => {
    if(en.kind==='directory' || imageMime(en.name) || en.depth>0 || !en.openable) return renderTreeEntry(en);
    if (!en.openable) {
      const li = document.createElement('li');
      const sp = document.createElement('span');
      sp.className = 's-fitem s-fitem-other';
      sp.textContent = en.name;
      sp.setAttribute('aria-disabled', 'true');
      sp.dataset.tip = tr('folderOtherTip');
      li.append(sp);
      return li;
    }
    const tab = folderTab(en.name);
    return folderItem(en.name, { conflict:entryConflict(en), tab: null, mod: !!tab && model.isModified(tab.id), current: !!tab && tab.id === model.activeId, onClick: () => openFolderEntry(en), actions: [
      { icon: 'i-rename', label: 'folderActRename', tip: 'folderActRenameTip', name: en.name, onClick: () => folderRename(en) },
      { icon: 'i-copy', label: 'folderActDuplicate', tip: 'folderActDuplicateTip', name: en.name, onClick: () => folderDuplicate(en) },
      { icon: 'i-trash', label: 'folderActDelete', tip: 'folderActDeleteTip', name: en.name, danger: true, onClick: () => folderDelete(en) },
    ] });
  }));
  if (focused && focused.path) document.querySelector(`#folder-disk [data-path="${CSS.escape(focused.path)}"]`)?.focus();
  if (focused && focused.name) document.querySelector(`#folder-disk [data-name="${CSS.escape(focused.name)}"]`)?.focus();
}
// Generic tree entries use full relative paths; the script editor retains its root-file tab contract.
function renderTreeEntry(en) {
  const directory=en.kind==='directory', image=!!imageMime(en.name);
  const open=()=>directory?toggleDirectory(en):image?previewImage(en):extensionOf(en.name)?openFolderEntry(en):undefined;
  const actions=[
    {icon:'i-rename',label:'folderActRename',tip:'folderActRenameTip',name:en.name,onClick:()=>renameTreeEntry(en)},
    ...(!directory?[{icon:'i-copy',label:'folderActDuplicate',tip:'folderActDuplicateTip',name:en.name,onClick:()=>duplicateTreeEntry(en)}]:[]),
    {icon:'i-trash',label:'folderActDelete',tip:'folderActDeleteTip',name:en.name,danger:true,onClick:()=>deleteTreeEntry(en)}
  ];
  const tab=directory?null:folderTab(en.path);
  const li=folderItem(en.name,{onClick:open,actions,mod:!!tab&&model.isModified(tab.id),current:!!tab&&tab.id===model.activeId,conflict:directory?null:entryConflict(en)});
  const b=li.querySelector('button');b.dataset.path=en.path;delete b.dataset.name;
  b.style.paddingLeft=(10+en.depth*14)+'px';
  const marker=document.createElement('span');marker.setAttribute('aria-hidden','true');marker.textContent=directory?(expandedPaths.has(en.path)?'▾ 📁':'▸ 📁'):image?'▧':'·';b.prepend(marker);
  if(directory)b.setAttribute('aria-expanded',String(expandedPaths.has(en.path)));
  if(!b.dataset.tip)b.title=en.path;
  return li;
}
function toggleDirectory(en){if(expandedPaths.has(en.path))expandedPaths.delete(en.path);else expandedPaths.add(en.path);listFolder();}
async function previewImage(en){
  try{if(!imageViewer)imageViewer=createImageViewer({closeLabel:tr('directoryClosePreview'),downloadLabel:tr('directoryDownload')});await imageViewer.open(en);}
  catch{say('fileOpenErr_read',{name:en.name},true);}
}
async function downloadEntry(en){try{downloadFile(en.name,await en.handle.getFile());}catch{say('fileOpenErr_read',{name:en.name},true);}}
async function renameTreeEntry(en){
  const raw=window.prompt(tr('folderRenamePrompt'),en.name);if(raw===null)return;
  const ext=imageMime(en.name)?en.name.slice(en.name.lastIndexOf('.')):'';
  const name=ext&&!raw.toLowerCase().endsWith(ext.toLowerCase())?raw+ext:raw;
  if(en.kind !== 'directory'){const conflict=projectNameConflict(projectIndex,name,{...indexPolicy,exceptPath:en.path});if(conflict){say(conflictKey(conflict),{name},true);return;}}
  if(!validLeaf(name)){say('folderRenameErr',{name:en.name},true);return;}
  try{await renameDirectoryEntry(en,name);if(en.kind==='directory'){const next=en.path.slice(0,en.path.length-en.name.length)+name;for(const path of [...expandedPaths])if(path===en.path||path.startsWith(en.path+'/')){expandedPaths.delete(path);expandedPaths.add(next+path.slice(en.path.length));}}await listFolder();say('folderRenamed',{name:en.name,to:name});}catch{say(en.kind==='directory'?'directoryRenameErr':'folderRenameErr',{name:en.name},true);}
}
async function duplicateTreeEntry(en){try{const r=await duplicateDirectoryFile(en,tr('folderCopyWord'));await listFolder();say('folderDuplicated',{name:r.name});}catch{say('folderDuplicateErr',{name:en.name},true);}}
async function deleteTreeEntry(en){
  const directory=en.kind==='directory';
  if(!window.confirm(tr(directory?'directoryDeleteConfirm':'folderDeleteConfirm',{name:en.path})))return;
  try{await removeDirectoryEntry(en,{recursive:directory});if(directory)for(const path of [...expandedPaths])if(path===en.path||path.startsWith(en.path+'/'))expandedPaths.delete(path);await listFolder();say('folderDeleted',{name:en.name});}catch{say('folderDeleteErr',{name:en.name},true);}
}
bindContextMenu($('folder-disk'),'button.s-fitem[data-path]',t=>{
  const en=treeEntries.find(e=>e.path===t.dataset.path);if(!en)return null;
  if(en.kind==='directory')return {title:en.path,returnFocus:t,items:[{id:'toggle',label:tr(expandedPaths.has(en.path)?'directoryCollapse':'directoryExpand'),onSelect:()=>toggleDirectory(en)},{id:'rename',label:tr('folderMenuRename'),onSelect:()=>renameTreeEntry(en)},{id:'delete',label:tr('folderMenuDelete'),danger:true,onSelect:()=>deleteTreeEntry(en)}]};
  return {title:en.path,returnFocus:t,items:[
    ...(imageMime(en.name)?[{id:'preview',label:tr('fileOpen'),onSelect:()=>previewImage(en)}]:extensionOf(en.name)&&!entryConflict(en)?[{id:'open',label:tr('fileOpen'),onSelect:()=>openFolderEntry(en)}]:[]),
    {id:'download',label:tr('directoryDownload'),onSelect:()=>downloadEntry(en)},
    {id:'duplicate',label:tr('folderMenuDuplicate'),onSelect:()=>duplicateTreeEntry(en)},
    {id:'rename',label:tr('folderMenuRename'),onSelect:()=>renameTreeEntry(en)},
    {id:'delete',label:tr('folderMenuDelete'),danger:true,onSelect:()=>deleteTreeEntry(en)}
  ]};
});
async function listFolder() {
  const root=dirHandle,revision=++directoryRevision;
  if(!root)return;
  dirErr='';listing=true;lastList=Date.now();
  try{
    const [entries,index]=await Promise.all([listVisibleDirectory(root,new Set(expandedPaths),lang),indexProjectDirectory(root,indexPolicy)]);
    if(revision!==directoryRevision||root!==dirHandle)return;
    const symbols=await collectProjectSymbols(index);
    if(revision!==directoryRevision||root!==dirHandle)return;
    projectIndex=index;projectSymbols=symbols;
    treeEntries=entries;
    dirEntries=entries.filter(e=>e.depth===0&&e.kind==='file').map(e=>({...e,openable:!!extensionOf(e.name)}));
    // The root editor entries use the existing editor actions.
    treeEntries=treeEntries.map(e=>e.depth===0&&e.kind==='file'?dirEntries.find(x=>x.name===e.name):e);
  }catch{if(revision!==directoryRevision||root!==dirHandle)return;treeEntries=[];dirEntries=[];projectIndex=null;projectSymbols={projectScripts:[],projectFunctions:[]};dirErr='folderReadErr';}
  listing=false;renderFolder();refreshProjectDiagnostics();
}
// Adota `h` como pasta aberta: lista, guarda o handle (substitui o anterior), expande a coluna e religa abas. `key` é a mensagem.
async function openHandle(h, key) {
  if(dirHandle!==h)expandedPaths.clear();
  dirHandle = h;
  dirErrName = h.name;
  await listFolder();
  if (dirErr && key === 'folderReopened') { forgetFolder('folderGone', h.name); return false; } // a pasta guardada não existe mais
  if (dirErr) { dirErrName = h.name; return false; }
  savedDir = h;
  const fs = folderDb();
  if (fs) fs.save(h).catch(() => { fs.clear().catch(() => {}); }); // sem guardar, não deixa uma pasta antiga para trás
  if (panes) panes.setCollapsed(false);
  const n = await relinkTabs();
  renderFolder();
  $('announce').textContent = tr(key, { name: h.name, n: dirEntries.length });
  if (n) say('folderRelinked', { n });
  return true;
}
// Esquece a pasta guardada (some do IndexedDB) e volta ao "Abrir pasta", com a mensagem.
function forgetFolder(key, name) {
  dirHandle = null;
  directoryRevision++;listing=false;expandedPaths.clear();treeEntries=[];projectIndex=null;projectSymbols={projectScripts:[],projectFunctions:[]};refreshProjectDiagnostics();
  dirEntries = [];
  savedDir = null;
  dirErr = key;
  dirErrName = name;
  const fs = folderDb();
  if (fs) fs.clear().catch(() => {});
  say(key, { name }, true);
  renderFolder();
}
async function pickFolder() {
  if (!canPickDir) return;
  pickerOpen++;
  try {
    const h = await window.showDirectoryPicker({ mode: 'readwrite' });
    await openHandle(h, 'folderOpened');
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    dirErr = 'folderPickErr';
    renderFolder();
  } finally { pickerOpen--; }
}
// "Reabrir <nome>": o clique é o gesto que o requestPermission exige. Negado ou pasta sumida: mensagem e volta ao "Abrir pasta".
async function reopenFolder() {
  const h = savedDir;
  if (!h) { pickFolder(); return; }
  pickerOpen++;
  try {
    let state = 'denied';
    try { state = await h.requestPermission({ mode: 'readwrite' }); } catch { /* sem permissão */ }
    if (state === 'denied') { forgetFolder('folderDenied', h.name); return; }
    if (state !== 'granted') return; // fechou o pedido sem responder: continua podendo reabrir
    await openHandle(h, 'folderReopened');
  } finally { pickerOpen--; }
}
// Ao carregar: lê o handle guardado; com permissão já concedida reabre direto, senão a coluna mostra "Reabrir <nome>".
async function restoreFolder() {
  const fs = canPickDir ? folderDb() : null;
  if (!fs) return;
  let h;
  try { h = await fs.load(); } catch { return; }
  if (!h) return;
  if (!isDirHandle(h)) { fs.clear().catch(() => {}); return; }
  savedDir = h;
  let state = 'prompt';
  try { state = await h.queryPermission({ mode: 'readwrite' }); } catch { /* trata como sem permissão */ }
  if (restoreAction(state) === 'open') await openHandle(h, 'folderReopened'); else renderFolder();
}
// Abas restauradas do IndexedDB não guardam o vínculo com o disco. Religa (handle, folderOf, folderName) só as que são cópia
// exata, sem alterações, do arquivo de mesmo nome na pasta reaberta (Salvar gravaria o mesmo conteúdo). Devolve quantas.
async function relinkTabs() {
  syncActive();
  let n = 0;
  for (const tab of model.tabs) {
    if (tab.rt.handle || tab.savedText !== tab.text) continue;
    const en = dirEntries.find((e) => e.openable && e.name === tab.name);
    if (!en) continue;
    try {
      const dec = decodeFileBytes(await (await en.handle.getFile()).arrayBuffer());
      if (dec.ok && canRelink(tab, dec.text)) { tab.rt.handle = en.handle; tab.rt.folderOf = dirHandle; tab.rt.folderName = en.name; n++; }
    } catch { /* ilegível: a aba continua sem vínculo */ }
  }
  return n;
}
async function openFolderEntry(en,isCurrent=()=>true) {
  const conflict=entryConflict(en);if(conflict){say(conflictKey(conflict),{name:en.name},true);return;}
  const open = folderTab(en.path || en.name);
  if (open) { activateTab(open.id, true); return; }
  try {
    const file = await en.handle.getFile();
    if(!isCurrent())return;
    await readFiles([{ file, handle: en.handle }],isCurrent);
    const tab = model.active;
    if (tab && tab.rt.handle === en.handle) { tab.rt.folderOf = dirHandle; tab.rt.folderName = en.path || en.name; renderFolder(); }
  } catch { say('fileOpenErr_read', { name: en.name }, true); }
}
$('folder-pick').addEventListener('click', () => (savedDir && !dirHandle ? reopenFolder() : pickFolder()));
$('folder-pick-big').addEventListener('click', () => (savedDir && !dirHandle ? reopenFolder() : pickFolder()));
$('folder-other').addEventListener('click', pickFolder);
$('folder-refresh').addEventListener('click', () => { if (dirHandle) listFolder(); });

// Depois de Salvar/Salvar como: se o arquivo gravado está na pasta aberta (dirHandle.resolve), liga a aba a ele e relê a lista.
async function linkSavedToFolder(tab, handle, isCurrent = () => true) {
  if (!dirHandle || !handle || typeof dirHandle.resolve !== 'function') return;
  let path = null;
  try { path = await dirHandle.resolve(handle); } catch { /* sem resolve: a lista só muda ao atualizar */ }
  if (!isCurrent()) return;
  const name = Array.isArray(path)&&path.length?path.join('/'):null;
  if (name === null) {
    if (tab.rt.folderOf === dirHandle) { tab.rt.folderOf = null; tab.rt.folderName = null; } // gravou em outro lugar: a aba deixa a pasta
    if (path) await listFolder();
    return;
  }
  tab.rt.folderOf = dirHandle;
  tab.rt.folderName = name;
  await listFolder();
}
// Ao voltar o foco à janela (alterações feitas fora do EEVL Scripts): relê a pasta, no máximo a cada 2 s e sem seletor aberto.
function refreshOnFocus() {
  if (document.visibilityState === 'hidden') return;
  if (shouldRefresh({ hasDir: !!dirHandle, busy: pickerOpen > 0 || listing, now: Date.now(), last: lastList })) listFolder();
}
window.addEventListener('focus', refreshOnFocus);
document.addEventListener('visibilitychange', refreshOnFocus);

// Renomear no disco: move(novoNome) quando o handle tem; senão cria o novo, grava o conteúdo e apaga o original.
async function folderRename(en) {
  const raw = window.prompt(tr('folderRenamePrompt'), en.name);
  if (raw === null) return;
  const r = validateTarget(raw, en.name, dirEntries.map((e) => e.name));
  if (!r.ok) { if (r.error !== 'same') say(r.error === 'exists' ? 'folderRename_exists' : `fileRename_${r.error}`, { name: r.name || raw }, true); return; }
  const conflict=projectNameConflict(projectIndex,r.name,{...indexPolicy,exceptPath:en.path||en.name});
  if(conflict){say(conflictKey(conflict),{name:r.name},true);return;}
  const linked = model.tabs.filter((t) => t.rt.handle && t.rt.folderOf === dirHandle && t.rt.folderName === en.name);
  const how = renameStrategy(en.handle, en.name, r.name);
  let handle = en.handle;
  try {
    if (how === 'unsupported') throw new Error('unsupported');
    if (how === 'move') await en.handle.move(r.name);
    else {
      const file = await en.handle.getFile();
      handle = await dirHandle.getFileHandle(r.name, { create: true });
      try {
        const w = await handle.createWritable();
        try { await w.write(file); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; }
        await dirHandle.removeEntry(en.name);
      } catch (e) { await dirHandle.removeEntry(r.name).catch(() => {}); throw e; } // desfaz a cópia: o original continua
    }
  } catch { say('folderRenameErr', { name: en.name }, true); await listFolder(); return; }
  for (const t of linked) {
    t.rt.handle = handle;
    t.rt.folderName = r.name;
    if (t.name === en.name) model.rename(t.id, r.name); // se outra aba já usa o nome, a aba mantém o dela e só o vínculo muda
  }
  await listFolder();
  renderFiles();
  persistSoon();
  say('folderRenamed', { name: en.name, to: r.name });
}
// Duplicar no disco: grava "<nome> - cópia.<ext>" (número se já existir; nunca sobrescreve: confere com getFileHandle sem create)
// com o conteúdo que está no disco, abre a cópia numa aba e atualiza a lista.
async function folderDuplicate(en) {
  let newName = '';
  try {
    const file = await en.handle.getFile();
    const taken = dirEntries.map((e) => e.name);
    for (let guard = 0; guard < 200; guard++) {
      newName = copyName(en.name, taken, tr('folderCopyWord'));
      try { await dirHandle.getFileHandle(newName); taken.push(newName); } catch (e) { if (e && e.name === 'NotFoundError') break; throw e; }
    }
    const handle = await dirHandle.getFileHandle(newName, { create: true });
    const w = await handle.createWritable();
    try { await w.write(file); await w.close(); } catch (e) { await w.abort().catch(() => {}); await dirHandle.removeEntry(newName).catch(() => {}); throw e; }
  } catch { say('folderDuplicateErr', { name: en.name }, true); await listFolder(); return; }
  await listFolder();
  say('folderDuplicated', { name: newName });
  const made = dirEntries.find((e) => e.name === newName);
  if (made) await openFolderEntry(made);
}
// Excluir do disco (permanente, com confirmação). A aba aberta desse arquivo deixa de apontar para o disco e fica
// marcada como modificada, para o texto não se perder sem aviso.
async function folderDelete(en) {
  if (!window.confirm(tr('folderDeleteConfirm', { name: en.name }))) return;
  try { await dirHandle.removeEntry(en.name); } catch { say('folderDeleteErr', { name: en.name }, true); await listFolder(); return; }
  let detached = 0;
  for (const t of model.tabs) {
    if (!t.rt.handle || t.rt.folderOf !== dirHandle || t.rt.folderName !== en.name) continue;
    t.rt.handle = null; t.rt.folderOf = null; t.rt.folderName = null;
    t.savedText = null; // modificada: o arquivo não existe mais
    detached++;
  }
  await listFolder();
  renderFiles();
  persistSoon();
  say(detached ? 'folderDeletedTab' : 'folderDeleted', { name: en.name });
}
bindContextMenu($('folder-disk'), 'button.s-fitem[data-name]', (t) => {
  const en = dirEntries.find((e) => e.name === t.dataset.name);
  if (!en || !en.openable) return null; // arquivos que o EEVL Scripts não abre: sem menu
  return { title: en.name, returnFocus: t, items: [
    ...(!entryConflict(en) ? [{ id: 'open', label: tr('fileOpen'), onSelect: () => openFolderEntry(en) }] : [{id:'download',label:tr('directoryDownload'),onSelect:()=>downloadEntry(en)}]),
    { id: 'rename', label: tr('folderMenuRename'), onSelect: () => folderRename(en) },
    { id: 'duplicate', label: tr('folderMenuDuplicate'), onSelect: () => folderDuplicate(en) },
    { separator: true },
    { id: 'delete', label: tr('folderMenuDelete'), danger: true, onSelect: () => folderDelete(en) },
  ] };
});

function renderFiles() {
  renderTabs();
  renderFileMsg();
  renderProblems();
  renderPersist();
}

// Duplicar a aba: nova aba com o texto atual, nome "<nome> - cópia.<ext>" único, sem vínculo com o disco e marcada como não salva.
function duplicateTab(id) {
  const src = model.get(id);
  if (!src) return;
  syncActive();
  try {
    model.add({ name: copyName(src.name, model.tabs.map((t) => t.name), tr('folderCopyWord')), text: src.text, saved: false });
  } catch (e) { say(errorKey(e), e.params || {}, true); return; }
  loadActive();
  persistSoon();
  edFocus();
  say('tabDuplicated', { name: model.active.name });
}
// ---- Operações ---------------------------------------------------------------------------
function newFile() {
  syncActive();
  try { model.add({ name: untitledName(), text: '' }); } catch (e) { say(errorKey(e), e.params || {}, true); return; }
  loadActive();
  persistSoon();
  edFocus();
}
// Fechar com "Desfazer" (5 s): guarda texto, nome, texto salvo (estado modificado), cursor, vínculo com o arquivo e a posição.
// Não restaura histórico do editor nem breakpoints.
function tabSnapshot(tab) {
  return { index: model.tabs.indexOf(tab), data: { id: tab.id, name: tab.name, text: tab.text, savedText: tab.savedText, cursor: tab.cursor, link: tab.link ?? null, analysisOf: tab.analysisOf ?? null, rt: { handle: tab.rt.handle, folderOf: tab.rt.folderOf, folderName: tab.rt.folderName } } };
}
function undoClose(snaps, { placeholder = null, restoreActive = null } = {}) {
  syncActive();
  const ph = placeholder && model.get(placeholder);
  const room = LIMITS.maxTabs - model.tabs.length + (ph && ph.text === '' ? 1 : 0);
  if (snaps.length > room) { say('fileErr_tooManyTabs', { max: LIMITS.maxTabs }, true); return; }
  if (ph && ph.text === '') { model.close(ph.id); problemsCache.delete(ph.id); } // a aba vazia criada ao fechar a última
  try {
    for (const sn of [...snaps].sort((x, y) => x.index - y.index)) model.insert(sn.data, sn.index, { activate: sn.data.id === restoreActive });
  } catch (e) { say(errorKey(e), e.params || {}, true); }
  if (restoreActive && model.get(restoreActive)) model.activate(restoreActive);
  shown = null;
  loadActive();
  persistSoon();
}
function closeTab(id = model.activeId, { confirmed = false } = {}) {
  const tab = model.get(id);
  if (!tab) return;
  if (running && id === runTabId) { say('fileCloseRunning', {}, true); return; }
  if (id === model.activeId) syncActive();
  if (!confirmed && model.isModified(id) && !window.confirm(tr('fileCloseConfirm', { name: tab.name }))) return;
  const wasActive = id === model.activeId;
  const snap = tabSnapshot(tab);
  model.close(id);
  problemsCache.delete(id);
  let placeholder = null;
  if (!model.tabs.length) placeholder = model.add({ name: untitledName(), text: '' }).id;
  if (wasActive) { shown = null; loadActive(); } else renderFiles();
  persistSoon();
  if (wasActive) edFocus();
  sayUndo('tabClosed', { name: snap.data.name }, () => undoClose([snap], { placeholder, restoreActive: wasActive ? id : null }));
}
// Fechar outras: uma confirmação (se houver alterações não salvas) e um único "Desfazer" que restaura todas.
function closeOtherTabs(keepId) {
  if (!model.get(keepId)) return;
  if (running && runTabId !== keepId) { say('fileCloseRunning', {}, true); return; }
  syncActive();
  const others = model.tabs.filter((t) => t.id !== keepId);
  if (!others.length) return;
  const mods = others.filter((t) => model.isModified(t.id));
  if (mods.length && !window.confirm(mods.length === 1 ? tr('fileCloseConfirm', { name: mods[0].name }) : tr('tabCloseOthersConfirm', { n: mods.length }))) return;
  const snaps = others.map(tabSnapshot);
  const prevActive = model.activeId;
  for (const t of others) { model.close(t.id); problemsCache.delete(t.id); }
  model.activate(keepId);
  shown = null;
  loadActive();
  persistSoon();
  edFocus();
  sayUndo(snaps.length === 1 ? 'tabClosed' : 'tabsClosed', { name: snaps[0].data.name, n: snaps.length }, () => undoClose(snaps, { restoreActive: prevActive }));
}
function renameTab() {
  const tab = model.active;
  if (!tab) return;
  const next = window.prompt(tr('fileRenamePrompt'), tab.name);
  if (next === null) return;
  const r = model.rename(tab.id, next);
  if (!r.ok) { say(`fileRename_${r.error}`, { name: r.name || next }, true); return; }
  tab.rt.saveGuard?.invalidate();
  tab.rt.handle = null; // o arquivo no disco não é renomeado: o próximo Salvar pergunta onde gravar
  renderFiles();
  persistSoon();
  say('fileRenamed', { name: r.name });
}
const saveTypes = (ext) => {
  const evl = { description: tr('fileTypeEvl'), accept: { 'text/plain': ['.evls', '.evlm'] } };
  const m = { description: tr('fileTypeM'), accept: { 'text/plain': ['.m'] } };
  return ext === '.m' ? [m, evl] : [evl, m];
};
async function saveFile(as) {
  const tab = model.active;
  if (!tab) return;
  syncActive();
  const text = tab.text;
  const guard = tab.rt.saveGuard ??= createProjectSaveGuard();
  const token = guard.begin();
  const current = () => guard.isCurrent(token) && model.get(tab.id) === tab;
  pickerOpen++;
  try {
    const handle = await saveProject(text, tab.name, as ? null : (tab.rt.handle || null), { types: saveTypes(extensionOf(tab.name)), mime: 'text/plain;charset=utf-8' });
    if (!current()) return;
    tab.savedText = text;
    if (handle) {
      tab.rt.handle = handle;
      if (handle.name && handle.name !== tab.name) model.rename(tab.id, handle.name); // nome escolhido no seletor (se válido e único)
    }
    await linkSavedToFolder(tab, handle, current);
    if (!current()) return;
    renderFiles();
    persistSoon();
    say(handle ? 'fileSaved' : 'fileDownloaded', { name: tab.name });
  } catch (e) {
    if (!current()) return;
    if (e && e.name === 'AbortError') return;
    tab.rt.handle = null;
    say('fileSaveError', { name: tab.name }, true);
  } finally { pickerOpen--; }
}
async function readFiles(items,isCurrent=()=>true) {
  syncActive();
  let opened = 0;
  for (const { file, handle } of items) {
    try {
      if (conflictingFile(handle?.name || file.name)) { say('fileRename_protected',{name:handle?.name || file.name},true); continue; }
      const dec = decodeFileBytes(await file.arrayBuffer());
      if(!isCurrent())return;
      if (!dec.ok) { say(`fileOpenErr_${dec.error}`, { name: file.name }, true); continue; }
      const tab = model.open(handle?.name || file.name, dec.text);
      if (handle) tab.rt.handle = handle;
      opened++;
      say('fileOpened', { name: tab.name });
    } catch (e) {
      if (e instanceof FilesError) say(errorKey(e), e.params, true); else say('fileOpenErr_read', { name: file.name }, true);
      break;
    }
  }
  if (opened) { shown = null; loadActive(); persistSoon(); edFocus(); }
}
async function openFiles() {
  if (typeof window.showOpenFilePicker === 'function') {
    pickerOpen++;
    try {
      const handles = await window.showOpenFilePicker({ multiple: true, types: [{ description: tr('fileTypeAll'), accept: { 'text/plain': ['.evls', '.evlm', '.m', '.txt'] } }] });
      await readFiles(await Promise.all(handles.map(async (h) => ({ file: await h.getFile(), handle: h }))));
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      /* sem permissão ou contexto sem seletor: usa o <input> */
    } finally { pickerOpen--; }
  }
  $('file-input').value = '';
  $('file-input').click();
}
$('file-input').addEventListener('change', () => readFiles([...$('file-input').files].map((file) => ({ file, handle: null }))));
// Menu Arquivo (⋯): lista com texto e atalho (context-menu.js), presa ao botão; os atalhos mostrados são os de verdade (ver abaixo).
const filesBtn = $('files-menu-btn');
function fileMenuItems() {
  const items = [
    { id: 'new', label: tr('fileNew'), hint: 'Alt+N', onSelect: newFile },
    { id: 'open', label: tr('fileMenuOpen'), hint: 'Ctrl+O', onSelect: openFiles },
    ...scriptLinks.menuItems(),
    { separator: true },
    { id: 'save', label: tr('fileSave'), hint: 'Ctrl+S', onSelect: () => saveFile(false) },
    { id: 'saveas', label: tr('fileSaveAs'), hint: 'Ctrl+Shift+S', onSelect: () => saveFile(true) },
    { separator: true },
    { id: 'rename', label: tr('fileMenuRename'), onSelect: renameTab },
    { id: 'duplicate', label: tr('folderMenuDuplicate'), onSelect: () => duplicateTab(model.activeId) },
  ];
  if (exampleLinks?.active) items.push({id: 'copy-example-link', label: tr('copyExampleLink'), onSelect: exampleLinks.copy});
  if (EXAMPLES.length) items.push({ separator: true }, { id: 'examples', label: tr('exMenuFile'), icon: '\u25B8', onSelect: () => openExamplesMenu(filesBtn) });
  items.push({ id: 'apps', label: tr('appsMenu'), icon: '\u25B8', onSelect: () => openAppsMenu(filesBtn) });
  items.push({ separator: true }, { id: 'close', label: tr('fileClose'), hint: 'Alt+W', onSelect: () => closeTab() });
  return items;
}
function openFileMenu({ focusFirst = true } = {}) {
  syncActive();
  filesBtn.setAttribute('aria-expanded', 'true');
  openContextMenu({ title: model.active ? model.active.name : '', label: tr('fileMenu'), items: fileMenuItems(), anchor: filesBtn, returnFocus: filesBtn, focusFirst, onClose: () => filesBtn.setAttribute('aria-expanded', 'false') });
}
// ---- Exemplos (examples.js; lógica em examples-core.js) ----
// Computador: botão em #app-strip. Celular: "Exemplos…" no menu ⋯ Arquivo (a faixa fica oculta). O exemplo abre numa aba nova
// com o nome do arquivo, no idioma da interface, sem vínculo com o disco, não modificada; não executa sozinho.
const exampleOrigins = new WeakMap();
let exampleLinks;
function openExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) return;
  syncActive();
  const plan = planOpenExample(model.tabs, ex, lang, LIMITS.maxTabs, {matchSource: true});
  if (plan.action === 'full') { say('fileErr_tooManyTabs', { max: plan.max }, true); return; }
  if (plan.action === 'activate') {
    exampleOrigins.set(model.get(plan.id), id);
    activateTab(plan.id, true);
    exampleLinks?.select(id);
    say('exActivated', { name: model.get(plan.id).name });
    return;
  }
  try { exampleOrigins.set(model.add({ name: plan.name, text: plan.text, saved: true }), id); } catch (e) { say(errorKey(e), e.params || {}, true); return; }
  loadActive();
  persistSoon();
  edFocus();
  say('exOpened', { name: model.active.name });
}
// Código enviado por outro aplicativo do EEVL (assets/js/scripts-handoff.js): abre num arquivo novo, sem executar,
// tira ?import= da URL e só apaga a entrada depois de gravar as abas (um recarregamento no meio não perde o código).
async function openHandoff(id) {
  let h = null, done = null;
  try { h = peekScriptsHandoff(window.localStorage, id); } catch { h = null; }
  try { done = sessionStorage.getItem(`eevl-scripts-handoff-done:${id}`); } catch { done = null; }
  try { const u = new URL(location.href); u.searchParams.delete('import'); window.history.replaceState(window.history.state, '', u.href); } catch { /* mantém a URL */ }   // window.: 'history' é nome local neste módulo
  // Já aberto nesta aba do navegador antes de um recarregamento (o service worker recarrega na primeira visita):
  // só ativa o arquivo gravado.
  const opened = done && model.tabs.find((t) => t.name === done);
  if (opened) { activateTab(opened.id, true); say('importOpened', { name: opened.name }); return; }
  if (!h) { say('importMissing', {}, true); return; }
  syncActive();
  try { model.add({ name: uniqueName(h.name, model.tabs.map((t) => t.name)), text: h.text }); } catch (e) { say(errorKey(e), e.params || {}, true); return; }
  loadActive();
  try { await persistNow(); } catch { /* sem armazenamento: o arquivo fica só nesta aba */ }
  try { sessionStorage.setItem(`eevl-scripts-handoff-done:${id}`, model.active.name); } catch { /* sem sessionStorage */ }
  try { dropScriptsHandoff(window.localStorage, id); } catch { /* sem armazenamento */ }
  edFocus();
  say('importOpened', { name: model.active.name });
}
// Scripts por link e dados do trabalho (script-links.js). Um script de link abre numa aba nova, não modificada, sem vínculo com o disco, e não executa sozinho.
const scriptLinks = createScriptLinks({
  tr, say, announce: (text) => { $('announce').textContent = text; },
  active: () => { syncActive(); const tab = model.active; return tab && { tab, name: tab.name, text: tab.text }; },
  open(name, text, link) {
    syncActive();
    const same = model.tabs.find((t) => t.link?.url === link.url && t.text === text);   // recarregar a página não abre outra cópia
    if (same) { same.link = link; activateTab(same.id, true); return same; }
    try { const tab = model.add({ name, text, saved: true }); tab.link = link; loadActive(); persistSoon(); edFocus(); return tab; } catch (e) { say(errorKey(e), e.params || {}, true); return null; }
  },
  setText(text) { if (cm) cm.editText(text); else { editor.value = text; rebuildGutter(); } docChanged(); persistSoon(); },   // uma edição como as outras: desfaz-se com Ctrl+Z
});
$('app-strip').hidden = false;
const openExamplesMenu = bindHeaderMenu($('examples-btn'),
  () => exampleMenuItems(EXAMPLES, lang).map(it => ({...it, onSelect: () => openExample(it.exampleId)})),
  () => tr('exMenuLabel'));
const openAppsMenu = bindAppsMenu($('apps-btn'), 'script-studio', tr);
let filesWasOpen = false; // o pointerdown fora do menu (inclusive neste botão) já o fechou: o clique seguinte só alterna
document.addEventListener('pointerdown', (e) => { filesWasOpen = !!e.target.closest?.('#files-menu-btn') && filesBtn.getAttribute('aria-expanded') === 'true'; }, true);
filesBtn.addEventListener('click', () => { const was = filesWasOpen; filesWasOpen = false; if (!was) openFileMenu(); });
filesBtn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (filesBtn.getAttribute('aria-expanded') !== 'true') openFileMenu(); } });
$('file-save').addEventListener('click', () => saveFile(false));
// ● sobre o Salvar quando a aba ativa tem alterações não salvas (renderTabs chama isto: ao digitar, trocar de aba e salvar).
function renderSaveBtn() {
  const dirty = !!model.active && model.isModified(model.activeId);
  const b = $('file-save');
  $('save-dot').hidden = !dirty;
  b.classList.toggle('is-dirty', dirty);
  b.setAttribute('aria-label', tr(dirty ? 'fileSaveDirty' : 'fileSave'));
}
$('fmt-indent').addEventListener('click', () => { if (cm) { cm.format(); cm.focus(); } });

function formatDone(r) {
  if (!r.ok) { say('fmtError', {}, true); return; }
  say(r.changedLines ? 'fmtDone' : 'fmtNone', { n: r.changedLines });
}

// Atalhos de arquivo: os que o navegador deixa a página tratar (Ctrl+S, Ctrl+O) e os que ele não captura (Alt+N, Alt+W,
// Alt+PageUp/PageDown). Ctrl+Tab, Ctrl+PageUp/Down, Ctrl+N, Ctrl+T e Ctrl+W são do navegador e não são usados.
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  let handled = true;
  if (mod && !e.altKey && e.code === 'KeyS') saveFile(e.shiftKey);
  else if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyO') openFiles();
  else if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyN') newFile();
  else if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyW') closeTab();
  else if (e.altKey && !mod && !e.shiftKey && (e.code === 'PageDown' || e.code === 'PageUp')) activateTab(model.neighbor(e.code === 'PageDown' ? 1 : -1).id, true);
  else handled = false;
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}, true);

// ---- Problemas -------------------------------------------------------------------------------
// Erros de sintaxe e diagnósticos estáticos do tradutor (avisos e dicas; `allDiagnostics`, o mesmo do lint ao vivo) de todos os
// arquivos abertos. Os nomes do workspace atual entram na análise: `undefinedBeforeUse` não acusa o que já existe nele.
let problemsTimer = 0;
const ICON = { error: '✖', warning: '▲', info: 'ℹ' };
function scheduleProblems(delay = 300) {
  clearTimeout(problemsTimer);
  problemsTimer = setTimeout(() => {
    const knownVariables = [...wsVars.keys()];
    wsSig = knownVariables.sort().join(',');
    for (const tab of model.tabs) {
      const text = tab.id === model.activeId && shown === tab ? edGet() : tab.text;
      const c = problemsCache.get(tab.id);
      if (!c || c.text !== text || c.lang !== lang || c.sig !== wsSig) problemsCache.set(tab.id, { text, lang, sig: wsSig, items: allDiagnostics(text, { lang, knownVariables, ...projectSymbols, limit: 50 }) });
    }
    renderTabs();
    renderProblems();
  }, delay);
}
const visibleItems = (tab) => (problemsCache.get(tab.id)?.items || []).filter((d) => problemsShowInfo || d.severity !== 'info');
function problemCounts(id) {
  const out = { error: 0, warning: 0, info: 0 };
  for (const d of problemsCache.get(id)?.items || []) if (problemsShowInfo || d.severity !== 'info') out[d.severity] += 1;
  return out;
}
function allProblems() {
  const out = [];
  const order = [model.active, ...model.tabs.filter((t) => t.id !== model.activeId)].filter(Boolean);
  for (const tab of order) for (const d of visibleItems(tab)) out.push({ tab, d });
  return out;
}
function renderProblems() {
  const items = allProblems();
  const c = { error: 0, warning: 0, info: 0 };
  for (const { d } of items) c[d.severity] += 1;
  const total = items.length;
  $('problems-count').textContent = String(c.error);
  $('problems-count').setAttribute('aria-label', tr('problemsErrorsN', { n: c.error }));
  $('problems-warn').textContent = String(c.warning);
  $('problems-warn').hidden = c.warning === 0;
  $('problems-warn').setAttribute('aria-label', tr('problemsWarningsN', { n: c.warning }));
  $('problems-info').textContent = String(c.info);
  $('problems-info').hidden = c.info === 0;
  $('problems-info').setAttribute('aria-label', tr('problemsInfosN', { n: c.info }));
  $('problems-total').textContent = String(total); // celular: um único contador, a soma
  $('problems-total').hidden = total === 0;
  $('problems-toggle').setAttribute('aria-expanded', String(problemsOpen));
  $('problems-body').hidden = !problemsOpen;
  $('problems').classList.toggle('is-open', problemsOpen);
  renderPanelToggle($('problems-toggle'), !problemsOpen, tr('problemsTitle'), tr);
  $('problems-toggle').dataset.tip += `. ${tr('problemsSummary', { e: c.error, w: c.warning, i: c.info })}`;
  $('problems').querySelector('.s-problems-head').classList.toggle('has-errors', c.error > 0);
  $('problems').querySelector('.s-problems-head').classList.toggle('has-warnings', c.error === 0 && c.warning > 0);
  $('st-problems').textContent = c.warning ? tr('statusProblemsW', { n: c.error, w: c.warning }) : tr('statusProblems', { n: c.error });
  $('st-problems').classList.toggle('is-error', c.error > 0);
  $('problems-info-toggle').checked = problemsShowInfo;
  const list = $('problems-list');
  list.replaceChildren();
  list.hidden = !problemsOpen || !items.length;
  $('problems-bar').hidden = !problemsOpen;
  $('problems-empty').hidden = !problemsOpen || items.length > 0;
  for (const { tab, d } of items) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `s-problem s-problem-${d.severity}`;
    b.dataset.fileId = String(tab.id);
    b.dataset.line = String(d.line);
    b.dataset.col = String(d.col);
    b.dataset.severity = d.severity;
    b.dataset.code = d.code || '';
    const icon = document.createElement('span');
    icon.className = 's-problem-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = ICON[d.severity] || ICON.error;
    const sr = document.createElement('span');
    sr.className = 's-lbl';
    sr.textContent = `${tr(`severity_${d.severity}`)}: `;
    b.append(icon, sr, document.createTextNode(tr('problemsItem', { file: tab.name, line: d.line, col: d.col, message: d.message })));
    b.addEventListener('click', () => goToProblem(tab.id, d.line));
    li.append(b);
    list.append(li);
  }
}
$('problems-info-toggle').addEventListener('change', (e) => {
  problemsShowInfo = e.target.checked;
  store.set(problemsInfoKey, problemsShowInfo ? '1' : '0');
  renderTabs();
  renderProblems();
  cm?.relint();
});
function goToProblem(id, line) {
  panelControls?.setMinimized('editor', false);
  showPanel('editor');
  activateTab(id);
  if (cm) cm.gotoLine(line); else gotoLine(line);
}
$('problems-toggle').addEventListener('click', () => {
  if (problemsOpen) $('problems').style.setProperty('--s-problems-height', `${$('problems').getBoundingClientRect().height}px`);
  problemsOpen = !problemsOpen;
  store.set(problemsOpenKey, problemsOpen ? '1' : '0');
  renderProblems();
  cm?.refresh();
});

// ---- Persistência (IndexedDB) ------------------------------------------------------------------
function renderPersist() {
  $('filetabs').dataset.persist = persist;
  $('persist-status').textContent = persist === 'off' ? tr('persistOff') : persist === 'error' ? tr(persistFail || 'persistError') : '';
  $('persist-status').classList.toggle('is-error', persist === 'error' || persist === 'off');
  flashToast($('persist-status'), 8000);
}
function persistSoon() {
  if (!filesStore) return;
  if (persist !== 'error') persist = 'pending';
  $('filetabs').dataset.persist = persist;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(persistNow, 400);
}
let persistChain = Promise.resolve();
function persistNow() {
  clearTimeout(persistTimer);
  if (!filesStore) return Promise.resolve();
  const pendingDoc = !!docTimer;
  if (docTimer) { clearTimeout(docTimer); docTimer = 0; }
  syncActive();
  // Saving (including on visibilitychange) can flush the edit before its UI
  // debounce runs. Keep the compact file status and Problems in sync as well.
  if (pendingDoc) { renderTabs(); scheduleProblems(0); }
  persistChain = persistChain.then(async () => {
    try {
      await filesStore.save(model);
      persist = 'saved';
      persistFail = '';
    } catch (e) {
      persist = 'error';
      persistFail = e instanceof FilesError && e.code === 'sessionTooLarge' ? 'persistTooLarge' : 'persistError';
    }
    renderPersist();
  });
  return persistChain;
}
// Ao sair: grava o que estiver pendente (melhor esforço). Se a gravação não funciona e há texto não salvo em arquivo, o
// navegador pergunta antes de fechar; com a sessão guardada, não há o que perder.
window.addEventListener('pagehide', () => { if (filesStore) persistNow(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && filesStore) persistNow(); });
window.addEventListener('beforeunload', (e) => {
  if (!reloadConfirmed() && (persist === 'error' || persist === 'off') && model.modified().length) { e.preventDefault(); e.returnValue = ''; }
});

async function initFiles() {
  const fresh = () => { model = createTabs(); model.add({ name: `${tr('fileSampleName')}${DEFAULT_EXTENSION}`, text: dict.sample || '' }); };
  try {
    filesStore = createFilesStore(window.indexedDB, `eevl-script-studio:${new URL('../../', import.meta.url).pathname}`);
    const r = await filesStore.load();
    persist = 'saved';
    if (r.status === 'ok') { model = r.tabs; say('persistRestored', { n: model.tabs.length }); return; }
    fresh();
    if (r.status === 'invalid') say('persistInvalid', {}, true);
  } catch {
    filesStore = null;
    persist = 'off';
    fresh();
  }
}

// ---- Inicialização -----------------------------------------------------------------
$('font-size').addEventListener('change', (e) => {
  fontKey = parseFont(e.target.value);
  fontPicker?.setValue(fontKey);
  store.set(FONT_KEY, fontKey);
  applyFont();
  if (cm) cm.refresh(); // a altura da linha muda: o CodeMirror remede
  panes?.refresh();
  $('announce').textContent = tr('fontChanged', { size: tr(FONT_LABEL[fontKey]) });
});
fontPicker = createFontPicker({button: $('font-size-button'), select: $('font-size'), value: fontKey, tr});
$('language').addEventListener('change', (e) => {
  const prevSample = dict.sample;
  lang = e.target.value;
  store.set('eevl-language', lang);
  dict = locales[lang];
  loadHelpLang(lang); // pré-carrega a ajuda do idioma (en/es); a Command Window e o F1 também aguardam se preciso
  replaceSample(prevSample, dict.sample);
  applyLanguage();
});
// ---- Editor: CodeMirror 6 com reserva para o <textarea> ------------------------------
const workspaceNames = () => [...wsVars.keys()].sort().map((name) => { const d = describe(wsVars.get(name)); return { name, detail: `${d.size} ${d.cls}` }; });
let lastLintCount = 0;
let mountedFor = null; // aba com que o CodeMirror foi criado
async function mountEditor(tab) {
  const doc = tab.text;
  try {
    const mod = await import('./editor.js');
    cm = mod.createEditor({
      host: cmHost,
      breakpointGutter: !liteUi(),
      doc,
      readOnly: !!tab.link,
      cursor: tab.cursor,
      breakpoints: tab.breakpoints,
      tr,
      lang,
      getWorkspace: workspaceNames,
      getProjectSymbols:()=>projectSymbols,
      getShowInfo: () => problemsShowInfo,
      on: {
        onCursor: () => updateCursor(),
        onChange: () => docChanged(),
        onFormat: (r) => formatDone(r),
        onRun: () => startRun('script'),
        onBreakpoints,
        onEscape: () => { if (palette.hidden) return false; closePalette(true); return true; }, // Esc fecha antes a paleta de letras
        onExit: () => $('greek-editor').focus(), // Esc sai do editor (não prende o foco do teclado)
        onAnnounce: (text) => { $('announce').textContent = text; },
        onOpenHelp: (name) => window.open(helpUrl(name), '_blank', 'noopener'),
        onDiagnostics: (n) => {
          if (n !== lastLintCount) $('announce').textContent = n ? tr('lintCount', { n }) : tr('lintNone');
          lastLintCount = n;
        },
      },
    });
    mountedFor = tab;
    onBreakpoints(cm.getBreakpointList()); // breakpoints restaurados da sessão: o editor nasce com eles e não avisa
    cmHost.hidden = false;
    $('fmt-indent').disabled = false;
    return;
  } catch (err) {
    cm = null;
    console.warn('EEVL Scripts: o CodeMirror não pôde ser carregado; usando o <textarea> de reserva.', err);
  }
  editor.value = doc;
  editor.hidden = false;
  gutter.hidden = false;
  lineCount = 0;
  rebuildGutter();
}
// "?" compartilha a ajuda rápida do F1; repetir abre a documentação da função.
// Devolve o foco ao editor para manter a dica acessível por teclado após o clique.
$('help-cursor').addEventListener('click', () => {
  panelControls?.setMinimized('editor', false);
  if (cm) { cm.focus(); cm.showHelp(); }
  else window.open(helpUrl(null), '_blank', 'noopener');
});
document.querySelector('.skip').addEventListener('click', (e) => { if (cm) { e.preventDefault(); cm.focus(); } });
// setupTheme compartilha a preferência com os outros aplicativos; editor e figuras seguem data-theme.

(async function init() {
  try {
    locales = await (await fetch('locales.json?v=1.1.66', { cache: 'no-cache' })).json();
  } catch { locales = { en: {} }; }
  dict = locales[lang] || locales.en || {};
  loadHelpLang(lang);
  await initFiles();
  await mountEditor(model.active);
  panes = initLayout({ layout, store, startCollapsed: true, onResize: () => { if (cm) cm.refresh(); }, onToggle: renderFolderToggle, announce: (n) => { $('announce').textContent = tr('splitReset', { name: tr(SPLIT_LABEL[n]) }); } });
  panelControls = initPanelControls({ layout, tr, onResize: () => { cm?.refresh(); panes?.refresh(); } });
  loadActive();
  applyLanguage();
  // Código enviado por outro aplicativo: antes do service worker, que pode recarregar a página na primeira visita.
  const handoffId = handoffIdFrom(location.href);
  if (handoffId) await openHandoff(handoffId);
  registerPWA();
  setupOfflineButton({ before: document.querySelector('.s-prefs'), translate: tr });
  setupCiteButton({ parent: document.querySelector('.s-brand'), work: () => scriptLinks.work() }).catch(() => {});
  updateCursor();
  persistSoon();
  await restoreFolder();
  let presenterMirror = null;
  window.__presenterHost = createPresenterControls({
    button: $('presenter-btn'),
    onHover: (point) => { figures.plotView()?.hoverAt(point); },
    announce: (text) => { $('announce').textContent = text; },
    getSource: ({ mirror = false } = {}) => {
      const presentation = cm ? cm.getPresentation() : {
        text: editor.value,
        selections: [{ anchor: editor.selectionStart || 0, head: editor.selectionEnd || 0 }],
        scroll: { anchor: 0, offset: editor.scrollTop / lineHeightPx(), left: editor.scrollLeft / (lineHeightPx() * 0.5) },
      };
      return { document: { id: String(model.activeId), name: model.active?.name || '', ...presentation },
        figure: figures.plotView(), consoleText: consoleEl.textContent,
        lang, theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        mirror: mirror ? (presenterMirror ||= createMirrorCapture()).capture() : null };
    },
  });
  exampleLinks = createExampleLinks({anchor: $('examples-btn'), className: 's-btn', tr, notify: say});
  const linkedExample = requestedExample(location.href, EXAMPLES);
  if (linkedExample) openExample(linkedExample); else await scriptLinks.fromPage();
  document.body.dataset.ready = '1';
})().catch((e) => { document.documentElement.dataset.error = String(e?.message ?? e); console.error(e); });
