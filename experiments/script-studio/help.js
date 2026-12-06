// EEVL Script Studio · página de ajuda (experimental). Monta tudo no navegador a partir do Function Registry
// (via help-core.js), de help-forms.js e de help-content/*: nenhuma lista de funções é mantida à mão aqui.
// A página não executa código do usuário. Sem scripts nem estilos inline (CSP).
import { allEntries, helpEntry, loadHelpLang, isHelpLangLoaded, searchText, matchesQuery, fold, CATEGORIES, HELP_PRELUDE } from './help-core.js';
import { localizedSections } from './help-content/index.js';

const LANGS = ['pt-BR', 'en', 'es'];
const $ = (id) => document.getElementById(id);

// ---- Idioma e tema (mesma chave do site e do Studio) -------------------------------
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
{
  const saved = store.get('eevl-theme');
  const dark = saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
let lang = pickLanguage();
let locales = {};
let outputsBase = {};
let outputsLang = {}; // en/es: só o que difere do pt-BR (mensagens de erro no idioma da página)
function tr(key, params = {}) {
  const raw = locales[lang]?.[key] ?? locales.en?.[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (m, p) => (p in params ? String(params[p]) : m));
}

// ---- Construção de DOM (sempre textContent, nunca HTML dinâmico) ----------------------
function el(tag, props = {}, ...children) {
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
function rich(text) {
  const frag = document.createDocumentFragment();
  for (const part of text.split(/(`[^`]+`|\*\*[^*]+\*\*)/)) {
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

// ---- Copiar --------------------------------------------------------------------------
let copyTimer = 0;
function selectContents(node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}
async function copyText(text, codeNode) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* tenta a seleção de texto */ }
  const ta = el('textarea', { className: 'h-offscreen', 'aria-hidden': 'true', tabindex: '-1', readonly: true });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  if (!ok) selectContents(codeNode); // deixa o texto selecionado para Ctrl+C
  return ok;
}
function announce(text) {
  const live = $('h-copy-status');
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 30);
}
function codeBlock(text, extraClass = '') {
  const code = el('code', { text });
  const pre = el('pre', { className: 'h-pre', tabindex: text.includes('\n') ? '0' : false }, code);
  const label = el('span', { className: 'h-copied-label', 'aria-hidden': 'true', text: tr('helpCopied') });
  const btn = el('button', { type: 'button', className: 'h-copy', 'aria-label': tr('helpCopy'), title: tr('helpCopy') }, copyIcon(), label);
  btn.addEventListener('click', async () => {
    const ok = await copyText(text, code);
    clearTimeout(copyTimer);
    for (const b of document.querySelectorAll('.h-copy.is-copied')) b.classList.remove('is-copied');
    if (ok) btn.classList.add('is-copied');
    announce(tr(ok ? 'helpCopied' : 'helpCopyFail'));
    copyTimer = setTimeout(() => btn.classList.remove('is-copied'), 1800);
  });
  return el('div', { className: `h-code ${extraClass}`.trim() }, pre, btn);
}

// ---- Conteúdo: linguagem e tutoriais -------------------------------------------------
function renderBlock(b) {
  if (b.k === 'p') return el('p', {}, rich(b.t));
  if (b.k === 'ul') return el('ul', { className: 'h-list' }, ...b.items.map((t) => el('li', {}, rich(t))));
  if (b.k === 'table') {
    const thead = el('thead', {}, el('tr', {}, ...b.head.map((h) => el('th', { scope: 'col', text: h }))));
    const tbody = el('tbody', {}, ...b.rows.map((r) => el('tr', {}, ...r.map((c, i) => (i === 0 ? el('th', { scope: 'row' }, rich(c)) : el('td', {}, rich(c)))))));
    return el('div', { className: 'h-table', tabindex: '0', role: 'region', 'aria-label': b.head[0] }, el('table', {}, thead, tbody));
  }
  if (b.k === 'code') {
    const wrap = el('div', { className: 'h-example' }, codeBlock(b.code));
    const o = outputsLang[b.id] ?? outputsBase[b.id];
    if (o) {
      if (o.out.trim()) wrap.append(el('div', { className: 'h-out' }, el('span', { className: 'h-out-label', text: tr('helpOutput') }), el('pre', { className: 'h-output', text: o.out.replace(/\n+$/, '') })));
      if (o.error) wrap.append(el('p', { className: 'h-err' }, `${tr('helpErrorLabel')} (${tr('helpErrorLine', { line: o.error.line ?? '?' })}): ${o.error.message}`));
      if (b.mode === 'debug') wrap.append(el('p', { className: 'h-note', text: tr('helpRunNote') }));
    }
    return wrap;
  }
  return null;
}
function topicArticle(topic) {
  const art = el('article', { className: 'h-topic', id: topic.id }, el('h3', {}, el('a', { className: 'h-anchor', href: `#${topic.id}`, text: topic.title })));
  for (const b of topic.blocks) art.append(renderBlock(b));
  return art;
}
const blockText = (b) => (b.k === 'p' ? b.t : b.k === 'ul' ? b.items.join(' ') : b.k === 'table' ? [...b.head, ...b.rows.flat()].join(' ') : b.code);

// ---- Funções ---------------------------------------------------------------------------
function fnArticle(e) {
  const h3 = el('h3', {}, ...e.aliases.map((a) => el('span', { id: a, className: 'h-alias-anchor' })), el('a', { className: 'h-anchor', href: `#${encodeURIComponent(e.name)}`, text: e.name }));
  if (e.aliases.length) h3.append(' ', el('span', { className: 'h-aliases', text: `${tr('helpOthers')}: ${e.aliases.join(', ')}` }));
  const art = el('article', { className: 'h-fn', id: e.name }, h3, el('p', { className: 'h-doc', text: e.doc }));
  const list = el('ul', { className: 'h-forms', 'aria-label': tr('helpForms') });
  for (const f of e.forms) list.append(el('li', {}, codeBlock(f.call), el('p', { className: 'h-ftext', text: f.text })));
  art.append(list);
  if (e.related.length) {
    const p = el('p', { className: 'h-related' }, `${tr('helpSee')}: `);
    e.related.forEach((r, i) => { if (i) p.append(', '); p.append(el('a', { href: `#${encodeURIComponent(r)}`, text: r })); });
    art.append(p);
  }
  return art;
}

// ---- Montagem da página ----------------------------------------------------------------
let items = []; // {kind, id, article, li, folded, group}
let groups = []; // {section, headings, toc}
function build() {
  const doc = $('h-doc');
  const toc = $('h-toc');
  doc.replaceChildren();
  toc.replaceChildren();
  items = [];
  groups = [];
  const entries = allEntries(lang);
  const SECTIONS = localizedSections(lang);

  for (const sec of SECTIONS) {
    const section = el('section', { className: 'h-section', id: sec.id, 'aria-labelledby': `${sec.id}-h` }, el('h2', { id: `${sec.id}-h`, text: sec.title }));
    const tocH = el('h2', { className: 'h-toc-h', text: sec.title });
    const ul = el('ul', { className: 'h-toc-list' });
    for (const topic of sec.topics) {
      const art = topicArticle(topic);
      section.append(art);
      const li = el('li', {}, el('a', { href: `#${topic.id}`, text: topic.title }));
      ul.append(li);
      items.push({ kind: 'topic', id: topic.id, article: art, li, folded: fold(`${topic.title} ${topic.blocks.map(blockText).join(' ')}`), group: groups.length });
    }
    toc.append(tocH, ul);
    doc.append(section);
    groups.push({ section, heads: [tocH], lists: [ul] });
  }

  // Funções, por categoria
  const fnSection = el('section', { className: 'h-section', id: 'functions', 'aria-labelledby': 'functions-h' }, el('h2', { id: 'functions-h', text: tr('helpFunctions') }), el('p', { text: tr('helpFnIntro') }));
  const prelude = el('details', { className: 'h-prelude' }, el('summary', { text: tr('helpPreludeTitle') }), el('p', { text: tr('helpPreludeText') }), codeBlock(HELP_PRELUDE.trim()));
  fnSection.append(prelude);
  const fnToc = el('h2', { className: 'h-toc-h', text: tr('helpFunctions') });
  toc.append(fnToc);
  const gi = groups.length;
  groups.push({ section: fnSection, heads: [fnToc], lists: [], details: [] });
  for (const cat of CATEGORIES) {
    const inCat = entries.filter((e) => e.cat === cat);
    if (!inCat.length) continue;
    const catSection = el('section', { className: 'h-cat', id: `cat-${cat}`, 'aria-labelledby': `cat-${cat}-h` }, el('h3', { className: 'h-cat-h', id: `cat-${cat}-h`, text: tr(`helpCat_${cat}`) }));
    const details = el('details', { className: 'h-cat-d' }, el('summary', { text: `${tr(`helpCat_${cat}`)} (${inCat.length})` }));
    const ul = el('ul', { className: 'h-fn-list' });
    for (const e of inCat) {
      const art = fnArticle(e);
      catSection.append(art);
      const li = el('li', {}, el('a', { href: `#${encodeURIComponent(e.name)}`, text: e.name }));
      ul.append(li);
      items.push({ kind: 'fn', id: e.name, article: art, li, folded: searchText(e), group: gi, cat: catSection, details });
    }
    details.append(ul);
    toc.append(details);
    groups[gi].details.push(details);
    fnSection.append(catSection);
  }
  doc.append(fnSection);
}

// ---- Busca ---------------------------------------------------------------------------------
// Escreve `hidden` só quando muda: cada escrita invalida estilo e layout de quem não mudou.
function setHidden(node, hide) { if (node.hidden !== hide) node.hidden = hide; }
function applyFilter() {
  const q = $('h-q').value.trim();
  let shown = 0;
  const visibleCats = new Set();
  const visibleGroups = new Set();
  const visibleDetails = new Set();
  for (const it of items) {
    const on = !q || matchesQuery(it.folded, q);
    setHidden(it.article, !on);
    setHidden(it.li, !on);
    if (on) {
      shown++;
      visibleGroups.add(it.group);
      if (it.cat) visibleCats.add(it.cat);
      if (it.details) visibleDetails.add(it.details);
    }
  }
  for (const it of items) if (it.cat) setHidden(it.cat, !visibleCats.has(it.cat));
  groups.forEach((g, i) => {
    const on = !q || visibleGroups.has(i);
    setHidden(g.section, !on);
    for (const h of g.heads) setHidden(h, !on);
    for (const l of g.lists) setHidden(l, !on);
  });
  for (const g of groups) for (const d of g.details || []) {
    const has = visibleDetails.has(d);
    setHidden(d, !has);
    if (q && d.open !== has) d.open = has;
  }
  $('h-q-status').textContent = q ? (shown === 1 ? tr('helpResultsOne') : tr('helpResults', { n: shown })) : '';
  const empty = $('h-empty');
  setHidden(empty, !(q && shown === 0));
  const text = empty.hidden ? '' : tr('helpNoResults', { q });
  if (empty.textContent !== text) empty.textContent = text;
}
// Digitação: espera 120 ms de pausa antes de filtrar. Limpar a busca filtra na hora.
const SEARCH_DEBOUNCE_MS = 120;
let filterTimer = 0;
function scheduleFilter() {
  clearTimeout(filterTimer);
  filterTimer = 0;
  if (!$('h-q').value.trim()) { applyFilter(); return; }
  filterTimer = setTimeout(() => { filterTimer = 0; applyFilter(); }, SEARCH_DEBOUNCE_MS);
}
function flushFilter() {
  if (!filterTimer) return;
  clearTimeout(filterTimer);
  filterTimer = 0;
  applyFilter();
}

// ---- Navegação por âncora ---------------------------------------------------------------
function currentTarget() {
  let id = location.hash.slice(1);
  try { id = decodeURIComponent(id); } catch { /* mantém o texto */ }
  return id;
}
function syncLocation(scroll) {
  const id = currentTarget();
  for (const a of document.querySelectorAll('#h-toc [aria-current]')) a.removeAttribute('aria-current');
  if (!id) return;
  let node = document.getElementById(id);
  if (!node) {
    // Nome inexistente: tenta como nome alternativo e, por fim, deixa a busca com o nome.
    const e = helpEntry(id, lang);
    if (e) node = document.getElementById(e.name);
  }
  if (!node) return;
  if (node.hidden || node.closest('[hidden]')) { $('h-q').value = ''; applyFilter(); }
  const art = node.closest('.h-fn, .h-topic, .h-section') || node;
  const link = [...document.querySelectorAll('#h-toc a')].find((a) => decodeURIComponent(a.getAttribute('href').slice(1)) === art.id);
  if (link) { link.setAttribute('aria-current', 'location'); const d = link.closest('details'); if (d) d.open = true; }
  if (scroll) alignToTarget(node, id);
  closeMenu();
}
// Com content-visibility, a altura do que está acima do alvo muda quando esses artigos são desenhados pela
// primeira vez: o alvo sai do lugar. Realinha por alguns quadros, enquanto o alvo ainda for o da âncora.
function alignToTarget(node, id, frames = 3) {
  node.scrollIntoView({ block: 'start', behavior: 'instant' });
  if (frames <= 1) return;
  requestAnimationFrame(() => { if (currentTarget() === id) alignToTarget(node, id, frames - 1); });
}
// Mudança de âncora dentro da página (links da lateral, Voltar/Avançar): rola com o mesmo alinhamento da carga.
window.addEventListener('hashchange', () => syncLocation(true));

// ---- Menu (telas estreitas) ------------------------------------------------------------
const menuBtn = $('h-menu-btn');
function closeMenu() { $('h-side').classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }
menuBtn.addEventListener('click', () => {
  const open = !$('h-side').classList.contains('open');
  $('h-side').classList.toggle('open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
  if (open) $('h-q').focus();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('h-side').classList.contains('open')) { closeMenu(); menuBtn.focus(); } });

$('h-q').addEventListener('input', scheduleFilter);
$('h-q').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  flushFilter();
  const first = [...document.querySelectorAll('#h-toc li:not([hidden]) a')][0];
  if (first) { e.preventDefault(); location.hash = first.getAttribute('href'); first.focus(); }
});

// ---- Idioma -------------------------------------------------------------------------------
function applyLanguage() {
  document.documentElement.lang = lang;
  document.title = tr('helpPageTitle');
  for (const n of document.querySelectorAll('[data-m]')) n.textContent = tr(n.dataset.m);
  for (const n of document.querySelectorAll('[data-m-aria]')) n.setAttribute('aria-label', tr(n.dataset.mAria));
  for (const n of document.querySelectorAll('[data-m-placeholder]')) n.setAttribute('placeholder', tr(n.dataset.mPlaceholder));
  for (const n of document.querySelectorAll('[data-m-tip]')) n.setAttribute('title', tr(n.dataset.mTip));
  $('language').value = lang;
  const notice = $('h-notice');
  notice.hidden = lang === 'pt-BR';
  notice.textContent = lang === 'pt-BR' ? '' : tr('helpNotice');
}
async function loadOutputsLang() {
  outputsLang = {};
  if (lang === 'pt-BR') return;
  try { outputsLang = await (await fetch(`help-content/outputs.${lang}.json`)).json(); } catch { outputsLang = {}; }
}
/** Baixa o texto traduzido (en/es) e as saídas do idioma; se demorar, mostra um aviso discreto de carregamento. */
async function loadLangData() {
  const slow = isHelpLangLoaded(lang) ? 0 : setTimeout(() => { const n = $('h-notice'); n.hidden = false; n.textContent = tr('helpLoading'); document.body.setAttribute('aria-busy', 'true'); }, 250);
  try { await Promise.all([loadHelpLang(lang), loadOutputsLang()]); } finally { clearTimeout(slow); document.body.removeAttribute('aria-busy'); }
}
$('language').addEventListener('change', async (e) => {
  lang = e.target.value;
  store.set('eevl-language', lang);
  const y = window.scrollY;
  await loadLangData();
  if (lang !== e.target.value) return; // trocou de novo durante o download: a outra troca refaz a página
  applyLanguage();
  build();
  applyFilter();
  syncLocation(false);
  window.scrollTo(0, y);
});

(async function init() {
  // Tudo em paralelo: textos da interface, saídas dos exemplos e (en/es) o conteúdo traduzido.
  const langData = loadLangData();
  const fetchJson = async (url, fallback) => { try { return await (await fetch(url)).json(); } catch { return fallback; } };
  [locales, outputsBase] = await Promise.all([fetchJson('locales.json', { en: {} }), fetchJson('help-content/outputs.json', {})]);
  await langData;
  applyLanguage();
  build();
  applyFilter();
  syncLocation(true);
})();
