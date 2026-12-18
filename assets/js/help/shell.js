// Casca comum das páginas de ajuda (EEVL Scripts e Fast Sim): construção de DOM segura, idioma e tema, copiar para a
// área de transferência, blocos de conteúdo (parágrafo, lista, tabela, código), menu das telas estreitas e rolagem até a
// âncora. Sem conteúdo de aplicativo e sem HTML dinâmico: tudo vira textContent. As páginas importam daqui e só
// acrescentam o que é delas (lista de funções no Scripts, componentes no Fast Sim). Estilo: assets/css/help.css.

export const LANGS = ['pt-BR', 'en', 'es'];
export const $ = (id) => document.getElementById(id);

// ---- Idioma e tema (mesma chave do site e dos editores) ------------------------------------
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sem persistência */ } },
};
export function pickLanguage() {
  const saved = store.get('eevl-language');
  if (LANGS.includes(saved)) return saved;
  const nav = (navigator.language || 'en').toLowerCase();
  return nav.startsWith('pt') ? 'pt-BR' : nav.startsWith('es') ? 'es' : 'en';
}
/** Aplica o tema salvo ('auto' segue o sistema), como os aplicativos. */
export function applyStoredTheme() {
  const saved = store.get('eevl-theme');
  const dark = saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
/** Função de tradução `tr(chave, params)` sobre `{pt-BR:{}, en:{}, es:{}}`; cai em en e, por fim, na própria chave. */
export function makeTranslator(getLocales, getLang) {
  return (key, params = {}) => {
    const loc = getLocales();
    const raw = loc[getLang()]?.[key] ?? loc.en?.[key] ?? key;
    return raw.replace(/\{(\w+)\}/g, (m, p) => (p in params ? String(params[p]) : m));
  };
}

// ---- Construção de DOM (sempre textContent, nunca HTML dinâmico) ----------------------------
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) node.append(c);
  return node;
}
/** Texto com `código` e **negrito** simples (o conteúdo é nosso, mas nunca vira HTML). */
export function rich(text) {
  const frag = document.createDocumentFragment();
  for (const part of String(text).split(/(`[^`]+`|\*\*[^*]+\*\*)/)) {
    if (!part) continue;
    if (part.startsWith('`')) frag.append(el('code', { text: part.slice(1, -1) }));
    else if (part.startsWith('**')) frag.append(el('strong', { text: part.slice(2, -2) }));
    else frag.append(part);
  }
  return frag;
}
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Ícone de copiar: dois quadrados sobrepostos. */
function copyIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '18', height: '18', 'aria-hidden': 'true', focusable: 'false', class: 'h-copy-icon' })) svg.setAttribute(k, v);
  const back = document.createElementNS(SVG_NS, 'rect');
  for (const [k, v] of Object.entries({ x: '3', y: '3', width: '12', height: '12', rx: '2' })) back.setAttribute(k, v);
  const front = document.createElementNS(SVG_NS, 'rect');
  for (const [k, v] of Object.entries({ x: '9', y: '9', width: '12', height: '12', rx: '2' })) front.setAttribute(k, v);
  svg.append(back, front);
  return svg;
}

// ---- Copiar --------------------------------------------------------------------------------
function selectContents(node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}
export async function copyText(text, codeNode) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* tenta a seleção de texto */ }
  const ta = el('textarea', { className: 'h-offscreen', 'aria-hidden': 'true', tabindex: '-1', readonly: true });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  if (!ok && codeNode) selectContents(codeNode); // deixa o texto selecionado para Ctrl+C
  return ok;
}
/**
 * Blocos de código e botões de copiar de uma página. `tr` traduz (`helpCopy`, `helpCopied`, `helpCopyFail`) e a região
 * `#h-copy-status` (aria-live) anuncia o resultado. Devolve {codeBlock(text, extraClass), copyButton(getText, label)}.
 */
export function createCopyKit(tr) {
  let timer = 0;
  const announce = (text) => {
    const live = $('h-copy-status');
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 30);
  };
  function wire(btn, getText, codeNode) {
    btn.addEventListener('click', async () => {
      const ok = await copyText(getText(), codeNode);
      clearTimeout(timer);
      for (const b of document.querySelectorAll('.h-copy.is-copied')) b.classList.remove('is-copied');
      if (ok) btn.classList.add('is-copied');
      announce(tr(ok ? 'helpCopied' : 'helpCopyFail'));
      timer = setTimeout(() => btn.classList.remove('is-copied'), 1800);
    });
  }
  function codeBlock(text, extraClass = '') {
    const code = el('code', { text });
    const pre = el('pre', { className: 'h-pre', tabindex: text.includes('\n') ? '0' : false }, code);
    const label = el('span', { className: 'h-copied-label', 'aria-hidden': 'true', text: tr('helpCopied') });
    const btn = el('button', { type: 'button', className: 'h-copy', 'aria-label': tr('helpCopy'), title: tr('helpCopy') }, copyIcon(), label);
    wire(btn, () => text, code);
    return el('div', { className: `h-code ${extraClass}`.trim() }, pre, btn);
  }
  /** Botão de copiar com rótulo de texto (por exemplo «Copiar citação»), para conteúdo que não é bloco de código. */
  function copyButton(getText, labelText) {
    const label = el('span', { className: 'h-copied-label', 'aria-hidden': 'true', text: tr('helpCopied') });
    const btn = el('button', { type: 'button', className: 'h-copy h-copy-text', title: labelText }, copyIcon(), el('span', { text: labelText }), label);
    wire(btn, getText, null);
    return btn;
  }
  return { codeBlock, copyButton };
}

// ---- Blocos de conteúdo (p, ul, table, code) ------------------------------------------------
/** `renderCode(b)` (opcional) monta um bloco `code`; sem ele, usa `codeBlock`. */
export function renderBlock(b, { codeBlock, renderCode } = {}) {
  if (b.k === 'p') return el('p', {}, rich(b.t));
  if (b.k === 'ul') return el('ul', { className: 'h-list' }, ...b.items.map((t) => el('li', {}, rich(t))));
  if (b.k === 'table') {
    const thead = el('thead', {}, el('tr', {}, ...b.head.map((h) => el('th', { scope: 'col', text: h }))));
    const tbody = el('tbody', {}, ...b.rows.map((r) => el('tr', {}, ...r.map((c, i) => (i === 0 ? el('th', { scope: 'row' }, rich(c)) : el('td', {}, rich(c)))))));
    return el('div', { className: 'h-table', tabindex: '0', role: 'region', 'aria-label': b.head[0] }, el('table', {}, thead, tbody));
  }
  if (b.k === 'code') return renderCode ? renderCode(b) : el('div', { className: 'h-example' }, codeBlock(b.code));
  return null;
}
export const blockText = (b) => (b.k === 'p' ? b.t : b.k === 'ul' ? b.items.join(' ') : b.k === 'table' ? [...b.head, ...b.rows.flat()].join(' ') : b.code);

// ---- Busca ------------------------------------------------------------------------------------
/** Normaliza para busca: minúsculas e sem acentos. */
export const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Verdadeiro se todos os termos da consulta aparecem no texto (já normalizado com fold). */
export function matchesQuery(folded, query) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  return terms.every((t) => folded.includes(t));
}

// ---- Pequenos utilitários de página -----------------------------------------------------------
/** Escreve `hidden` só quando muda: cada escrita invalida estilo e layout de quem não mudou. */
export function setHidden(node, hide) { if (node.hidden !== hide) node.hidden = hide; }

/** Id da âncora atual (#...), já decodificado. */
export function currentTarget() {
  let id = location.hash.slice(1);
  try { id = decodeURIComponent(id); } catch { /* mantém o texto */ }
  return id;
}
/**
 * Com content-visibility, a altura do que está acima do alvo muda quando esses artigos são desenhados pela primeira vez:
 * o alvo sai do lugar. Realinha por alguns quadros, enquanto o alvo ainda for o da âncora.
 */
export function alignToTarget(node, id, frames = 3) {
  node.scrollIntoView({ block: 'start', behavior: 'instant' });
  if (frames <= 1) return;
  requestAnimationFrame(() => { if (currentTarget() === id) alignToTarget(node, id, frames - 1); });
}

/** Menu lateral das telas estreitas: botão `#h-menu-btn`, painel `#h-side`, campo de busca `#h-q`. Devolve {closeMenu}. */
export function wireMenu() {
  const menuBtn = $('h-menu-btn');
  const closeMenu = () => { $('h-side').classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); };
  menuBtn.addEventListener('click', () => {
    const open = !$('h-side').classList.contains('open');
    $('h-side').classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    if (open) $('h-q').focus();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('h-side').classList.contains('open')) { closeMenu(); menuBtn.focus(); } });
  return { closeMenu };
}

/** Busca com pausa de digitação: `apply` filtra; limpar o campo filtra na hora. Devolve {schedule, flush}. */
export function createSearchDebounce(apply, input = $('h-q'), ms = 120) {
  let timer = 0;
  const schedule = () => {
    clearTimeout(timer);
    timer = 0;
    if (!input.value.trim()) { apply(); return; }
    timer = setTimeout(() => { timer = 0; apply(); }, ms);
  };
  const flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    apply();
  };
  return { schedule, flush };
}
