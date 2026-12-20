// Fast Sim · página de ajuda dos componentes. Monta tudo no navegador a partir de
// assets/js/help/components/fastsim/ (index.json e <tipo>.<idioma>.json) e, para unidade, valor padrão e opções, do descritor
// do componente (domains/fastsim.js): o texto escrito só explica. Equações em LaTeX (KaTeX local) e tutoriais das funções do
// aplicativo (assets/js/help/tutorials/fastsim/) entram na mesma página. A casca (busca, idioma, copiar, menu) é a do EEVL Scripts,
// em assets/js/help/shell.js. Não executa código do usuário; sem scripts nem estilos inline (CSP).
import {
  $, store, pickLanguage, applyStoredTheme, makeTranslator, el, rich, createCopyKit, renderBlock, blockText, setHidden,
  currentTarget, alignToTarget, wireMenu, createSearchDebounce, fold, matchesQuery,
} from '../../assets/js/help/shell.js';
import { HELP_LANGS, pageAnchor, tutorialAnchor, parseHelpHash, resolveTarget, bibtex, paramText, paramExample } from '../../assets/js/help/component-help.js';

const CONTENT = '../../assets/js/help/components/fastsim/';
const TUTORIALS = '../../assets/js/help/tutorials/fastsim/';   // funções do aplicativo (Comparar, Análises/FFT…): eevl-help-tutorial/0-draft
const KATEX_MODULE = '../../assets/vendor/katex/katex.mjs';     // KaTeX local (sem CDN); a mesma cópia do editor
const DOMAIN_MODULE = '../../assets/js/editor/domains/fastsim.js?v=1.1.183';   // a mesma URL do editor: um módulo, uma URL

applyStoredTheme();
const params = new URLSearchParams(location.search);
if (params.get('embed') === '1') document.body.classList.add('h-embed');   // dentro do painel lateral do editor (celular)

let lang = pickLanguage();
let ui = {};          // help-locales.json
let editorLocales = {}; // locales.json do editor: rótulos de parâmetros e de tipos, os mesmos do inspetor
let pages = new Map();  // página -> {content, fallback}
let order = [];         // páginas na ordem do índice
let descriptors = null; // fastsimDomain.types, ou null se não carregou
let tutorials = new Map(); // tutorial -> {content, fallback}
let tutOrder = [];         // tutoriais na ordem do índice
let katex = null;          // módulo KaTeX, ou null (as equações aparecem então como código LaTeX)
const tr = makeTranslator(() => ui, () => lang);
const label = (key) => editorLocales[lang]?.[key] ?? editorLocales['pt-BR']?.[key] ?? null;
const { codeBlock, copyButton } = createCopyKit(tr);

const fetchJson = async (url, fallback = null) => { try { const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); return await r.json(); } catch { return fallback; } };

// ---- Rótulos do inspetor ----------------------------------------------------------------------
const typeLabel = (type) => label(`type.${type}`) ?? type;
const paramLabel = (type, name) => label(`param.${type}.${name}`) ?? label(`param.${name}`) ?? name;
const optionLabel = (name, value) => (value === '' ? '—' : label(`opt.${name}.${value}`) ?? label(`opt.${value}`) ?? value);

// ---- Conteúdo -----------------------------------------------------------------------------------
async function loadPages() {
  const index = await fetchJson(`${CONTENT}index.json`, { pages: [] });
  order = index.pages;
  const loaded = await Promise.all(order.map(async (p) => {
    let content = lang === 'pt-BR' ? null : await fetchJson(`${CONTENT}${p}.${lang}.json`);
    const fallback = !content && lang !== 'pt-BR';
    content ||= await fetchJson(`${CONTENT}${p}.pt-BR.json`);
    return [p, content && { content, fallback }];
  }));
  pages = new Map(loaded.filter(([, v]) => v));
  order = order.filter((p) => pages.has(p)).sort((a, b) => fold(pages.get(a).content.title).localeCompare(fold(pages.get(b).content.title), lang));
}
async function loadTutorials() {
  const index = await fetchJson(`${TUTORIALS}index.json`, { pages: [] });
  const loaded = await Promise.all(index.pages.map(async (p) => {
    let content = lang === 'pt-BR' ? null : await fetchJson(`${TUTORIALS}${p}.${lang}.json`);
    const fallback = !content && lang !== 'pt-BR';
    content ||= await fetchJson(`${TUTORIALS}${p}.pt-BR.json`);
    return [p, content && { content, fallback }];
  }));
  tutorials = new Map(loaded.filter(([, v]) => v));
  tutOrder = index.pages.filter((p) => tutorials.has(p));   // ordem didática do índice, não alfabética
}
async function loadKatex() {
  try { katex = (await import(KATEX_MODULE)).default; } catch { katex = null; }   // sem KaTeX: o LaTeX aparece como código
}
async function loadDescriptors() {
  try { descriptors = (await import(DOMAIN_MODULE)).fastsimDomain.types; } catch { descriptors = null; }   // sem o descritor: só o texto explicativo
}
const plain = () => Object.fromEntries([...pages].map(([k, v]) => [k, v.content]));

// ---- Montagem de um componente --------------------------------------------------------------------
function table(head, rows, aria) {
  return el('div', { className: 'h-table h-stack', tabindex: '0', role: 'region', 'aria-label': aria }, el('table', {},
    el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col', text: h })))),
    el('tbody', {}, ...rows.map((cells) => el('tr', {}, ...cells.map((c, i) => (i === 0 ? el('th', { scope: 'row' }, c) : el('td', { 'data-l': head[i] }, c))))))));
}
const cell = (v) => (v instanceof Node ? v : richMath(String(v)));

// ---- Equações (LaTeX do próprio arquivo de ajuda, desenhado pelo KaTeX local) ---------------------
/** Fórmula com o KaTeX (DOM, sem HTML em texto: respeita a CSP); sem KaTeX ou com erro, o LaTeX aparece como código. */
function mathNode(tex, display) {
  const node = el(display ? 'div' : 'span', { className: display ? 'h-math h-math-d' : 'h-math' });
  if (katex) {
    try { katex.render(tex, node, { displayMode: display, throwOnError: true, output: 'htmlAndMathml', strict: 'ignore' }); return node; } catch { node.replaceChildren(); }
  }
  node.append(el('code', { className: 'h-tex', text: tex }));
  return node;
}
/** Texto com `código`, **negrito** e matemática em linha entre cifrões ($R$, $i_L$). */
function richMath(text) {
  const frag = document.createDocumentFragment();
  for (const part of String(text).split(/(\$[^$]+\$)/)) {
    if (!part) continue;
    if (part.length > 2 && part.startsWith('$') && part.endsWith('$')) frag.append(mathNode(part.slice(1, -1), false));
    else frag.append(rich(part));
  }
  return frag;
}
/** Bloco «Equações implementadas»: cada item {tex, text}; o texto explica símbolos e hipóteses. */
function equationsBlock(list, heading = tr('helpEquations')) {
  if (!list?.length) return null;
  const wrap = el('div', { className: 'h-eqs' }, el('h4', { text: heading }));
  for (const e of list) {
    const item = el('div', { className: 'h-eq' }, mathNode(e.tex, true));
    if (e.text) item.append(el('p', { className: 'h-eq-text' }, richMath(e.text)));
    wrap.append(item);
  }
  return wrap;
}
/** Exemplos: {title, text, code}; o código é uma linha (ou mais) da netlist do modelo de texto, com botão de copiar. */
function examplesBlock(list) {
  if (!list?.length) return null;
  const wrap = el('div', { className: 'h-examples' }, el('h4', { text: list.length > 1 ? tr('helpExamples') : tr('helpExample') }));
  for (const x of list) {
    const box = el('div', { className: 'h-example' });
    if (x.title) box.append(el('p', { className: 'h-example-t', text: x.title }));
    if (x.text) box.append(el('p', {}, richMath(x.text)));
    if (x.code) box.append(codeBlock(x.code));
    wrap.append(box);
  }
  return wrap;
}
/** Pontos ainda não confirmados no código (rascunho): ficam visíveis para a revisão. */
/** Mini aplicativos do EEVL que uma página pode indicar (campo `apps` do JSON, lista de chaves); caminhos relativos à página de ajuda. */
const APP_PATHS = { photovoltaic: '../../simulators/renewable-energy/photovoltaic/index.html' };
function appsBlock(keys) {
  const list = (keys || []).filter((k) => APP_PATHS[k]);
  if (!list.length) return null;
  const p = el('p', { className: 'h-related' }, `${tr('helpApps')}: `);
  list.forEach((k, i) => { if (i) p.append(', '); p.append(el('a', { href: APP_PATHS[k], text: tr(`helpApp_${k}`) })); });
  return p;
}
function todoBlock(list) {
  if (!list?.length) return null;
  return el('div', { className: 'h-todo' }, el('h4', { text: tr('helpTodo') }), renderBlock({ k: 'ul', items: list }, {}));
}

/** Linhas da tabela de parâmetros: texto (da ajuda) + fatos do descritor (unidade, padrão, opções). */
function paramRows(type, texts) {
  const d = descriptors?.[type]?.params ?? {};
  const names = [...new Set([...Object.keys(texts), ...(Object.keys(d))])].filter((n) => n in texts);
  return names.map((name) => {
    const spec = d[name];
    const nameCell = el('span', {}, el('span', { className: 'h-pname', text: paramLabel(type, name) }), el('code', { className: 'h-pcode', text: name }));
    const explain = el('span', {}, richMath(paramText(texts[name])));
    const example = paramExample(texts[name]);
    if (example) explain.append(el('p', { className: 'h-opts' }, `${tr('helpExample')}: `, el('code', { text: example })));
    if (spec?.type === 'enum' && Array.isArray(spec.options)) {
      explain.append(el('p', { className: 'h-opts', text: `${tr('helpOptions')}: ${spec.options.map((o) => optionLabel(name, o)).join(' · ')}` }));
    }
    const def = spec && spec.default !== undefined && spec.default !== '' ? String(spec.type === 'enum' ? optionLabel(name, spec.default) : spec.default) : '';
    return [nameCell, spec?.unit ?? '', def, explain];
  });
}
function paramTable(type, texts) {
  const rows = paramRows(type, texts);
  if (!rows.length) return null;
  return table([tr('helpParam'), tr('helpUnit'), tr('helpDefault'), tr('helpExplain')], rows, tr('helpParams'));
}
function notesList(notes) {
  if (!notes?.length) return null;
  return el('div', {}, el('h4', { text: tr('helpNotes') }), el('ul', {}, ...notes.map((n) => el('li', {}, richMath(n)))));
}
/** Tabela de pinos: domínio, tipo de variável, unidade, significado e exemplo (as colunas sem dados em nenhuma linha somem). */
function portsTable(ports) {
  const cols = [
    ['id', tr('helpPin'), (p) => el('code', { text: p.id })],
    ['kind', tr('helpPinKind'), (p) => p.kind || ''],
    ['var', tr('helpVarType'), (p) => p.var || ''],
    ['unit', tr('helpUnit'), (p) => p.unit || ''],
    ['text', tr('helpPinMeaning'), (p) => p.text || ''],
    ['example', tr('helpExample'), (p) => p.example || ''],
  ].filter(([k], i) => i === 0 || ports.some((p) => p[k]));
  return table(cols.map((c) => c[1]), ports.map((p) => cols.map(([, , f]) => cell(f(p)))), tr('helpPorts'));
}

function variationBlock(page, id, v) {
  const d = el('details', { className: 'h-var', id: pageAnchor(page, id) },
    el('summary', {}, v.label || id, el('code', { text: `${tr('helpType')}: ${v.type}` })));
  const body = el('div', { className: 'h-var-body' }, el('p', { className: 'h-doc' }, richMath(v.summary || '')));
  if (v.ports?.length) body.append(el('h4', { text: tr('helpPorts') }), portsTable(v.ports));
  const t = paramTable(v.type, v.params || {});
  if (t) body.append(el('h4', { text: tr('helpParams') }), t);
  for (const node of [equationsBlock(v.equations), examplesBlock(v.examples), notesList(v.notes)]) if (node) body.append(node);
  d.append(body);
  return d;
}

function referencesOf(content) {
  const out = [...(content.references || [])];
  for (const v of Object.values(content.variations || {})) for (const r of v.references || []) if (!out.some((o) => o.id === r.id)) out.push(r);
  return out;
}
function referencesBlock(refs) {
  const wrap = el('section', { className: 'h-refs-box' }, el('h4', { text: tr('helpRefs') }));
  const ol = el('ol', { className: 'h-refs' });
  refs.forEach((r, i) => {
    const li = el('li', { className: 'h-ref' }, el('span', { className: 'h-ref-n', text: `[${i + 1}]` }), r.cite);
    const meta = [tr(`helpRefRole_${r.role}`), r.note].filter(Boolean).join(' · ');
    li.append(el('p', { className: 'h-ref-meta', text: meta }));
    const actions = el('div', { className: 'h-ref-actions' }, copyButton(() => r.cite, tr('helpRefCopyCite')), copyButton(() => bibtex(r), tr('helpRefCopyBib')));
    const href = r.doi ? `https://doi.org/${r.doi}` : r.url;
    if (href) actions.append(el('a', { className: 'h-btn', href, target: '_blank', rel: 'noopener noreferrer', text: tr('helpRefOpen') }));
    li.append(actions);
    ol.append(li);
  });
  wrap.append(ol);
  return wrap;
}

function componentArticle(page) {
  const { content, fallback } = pages.get(page);
  const art = el('article', { className: 'h-comp', id: pageAnchor(page) },
    el('h3', {}, el('a', { className: 'h-anchor', href: `#${pageAnchor(page)}`, text: content.title })));
  if (content.status && content.status.startsWith('draft')) art.append(el('p', { className: 'h-draft', text: tr('helpDraft') }));
  if (fallback) art.append(el('p', { className: 'h-note', text: tr('helpLangFallback') }));
  art.append(el('p', { className: 'h-doc' }, richMath(content.summary || '')));
  if (content.selector?.note) art.append(el('p', { className: 'h-selector', text: content.selector.note }));

  const vars = Object.entries(content.variations || {});
  if (vars.length > 1) {
    art.append(el('h4', { text: tr('helpVariations') }), el('ul', { className: 'h-vars' }, ...vars.map(([id, v]) => el('li', {}, el('a', { href: `#${pageAnchor(page, id)}`, text: v.label || id })))));
  }
  if (content.ports?.length) art.append(el('h4', { text: tr('helpPorts') }), portsTable(content.ports));
  const common = content.common || {};
  const commonType = vars[0]?.[1]?.type ?? content.type;
  const ct = paramTable(commonType, common.params || {});
  if (ct || common.notes?.length) {
    art.append(el('h4', { text: vars.length ? tr('helpCommon') : tr('helpParams') }));
    if (ct) art.append(ct);
    const n = notesList(common.notes);
    if (n) art.append(n);
  }
  const eqs = equationsBlock([...(content.equations || []), ...(common.equations || [])]);
  if (eqs) art.append(eqs);
  for (const [id, v] of vars) art.append(variationBlock(page, id, v));
  const ex = examplesBlock(content.examples);
  if (ex) art.append(ex);
  if (content.seeAlso?.length) {
    const p = el('p', { className: 'h-related' }, `${tr('helpSeeAlso')}: `);
    content.seeAlso.forEach((s, i) => {
      if (i) p.append(', ');
      if (pages.has(s)) p.append(el('a', { href: `#${pageAnchor(s)}`, text: pages.get(s).content.title }));
      else p.append(typeLabel(s));
    });
    art.append(p);
  }
  const apps = appsBlock(content.apps);
  if (apps) art.append(apps);
  const refs = referencesOf(content);
  if (refs.length) art.append(referencesBlock(refs));
  const todo = todoBlock(content.todo);
  if (todo) art.append(todo);
  return art;
}

// ---- Tutorial de uma função do aplicativo (Comparar, Análises/FFT…) ------------------------------------
/** Seções: {title, text, steps[], items[], equations[], code, notes[]}; tudo opcional, na ordem em que aparece no arquivo. */
function tutorialArticle(id) {
  const { content, fallback } = tutorials.get(id);
  const art = el('article', { className: 'h-comp h-tut', id: tutorialAnchor(id) },
    el('h3', {}, el('a', { className: 'h-anchor', href: `#${tutorialAnchor(id)}`, text: content.title })));
  if (content.status && content.status.startsWith('draft')) art.append(el('p', { className: 'h-draft', text: tr('helpDraft') }));
  if (fallback) art.append(el('p', { className: 'h-note', text: tr('helpLangFallback') }));
  art.append(el('p', { className: 'h-doc' }, richMath(content.summary || '')));
  if (content.where) art.append(el('p', { className: 'h-selector' }, el('strong', { text: `${tr('helpWhere')}: ` }), richMath(content.where)));
  for (const sec of content.sections || []) {
    if (sec.title) art.append(el('h4', { text: sec.title }));
    if (sec.text) art.append(el('p', {}, richMath(sec.text)));
    if (sec.steps?.length) art.append(el('ol', { className: 'h-steps' }, ...sec.steps.map((t) => el('li', {}, richMath(t)))));
    if (sec.items?.length) art.append(el('ul', {}, ...sec.items.map((t) => el('li', {}, richMath(t)))));
    const eq = equationsBlock(sec.equations, sec.equationsTitle || tr('helpEquations'));
    if (eq) art.append(eq);
    if (sec.code) art.append(codeBlock(sec.code));
    const n = notesList(sec.notes);
    if (n) art.append(n);
  }
  if (content.seeAlso?.length) {
    const p = el('p', { className: 'h-related' }, `${tr('helpSeeAlso')}: `);
    content.seeAlso.forEach((s, i) => {
      if (i) p.append(', ');
      if (tutorials.has(s)) p.append(el('a', { href: `#${tutorialAnchor(s)}`, text: tutorials.get(s).content.title }));
      else if (pages.has(s)) p.append(el('a', { href: `#${pageAnchor(s)}`, text: pages.get(s).content.title }));
      else p.append(typeLabel(s));
    });
    art.append(p);
  }
  const todo = todoBlock(content.todo);
  if (todo) art.append(todo);
  return art;
}

// ---- Montagem da página ---------------------------------------------------------------------------
let items = []; // {page, article, li, folded}
function build() {
  const doc = $('h-doc');
  const toc = $('h-toc');
  doc.replaceChildren();
  toc.replaceChildren();
  items = [];
  doc.append(el('p', { className: 'h-index', text: tr('helpIntro') }));
  if (tutOrder.length) {
    const tl = el('ul', { className: 'h-toc-list' });
    toc.append(el('h2', { className: 'h-toc-h', text: tr('helpTutorials') }), tl);
    doc.append(el('h2', { className: 'h-part', text: tr('helpTutorials') }));
    for (const id of tutOrder) {
      const art = tutorialArticle(id);
      doc.append(art);
      const li = el('li', {}, el('a', { href: `#${tutorialAnchor(id)}`, text: tutorials.get(id).content.title }));
      tl.append(li);
      items.push({ page: null, article: art, li, folded: tutorialSearchText(id) });
    }
    doc.append(el('h2', { className: 'h-part', text: tr('helpComponents') }));
  }
  const ul = el('ul', { className: 'h-toc-list' });
  toc.append(el('h2', { className: 'h-toc-h', text: tr('helpComponents') }), ul);
  for (const page of order) {
    const art = componentArticle(page);
    doc.append(art);
    const li = el('li', {}, el('a', { href: `#${pageAnchor(page)}`, text: pages.get(page).content.title }));
    ul.append(li);
    items.push({ page, article: art, li, folded: searchText(page) });
  }
}
const paramWords = (params) => Object.entries(params || {}).flatMap(([k, v]) => [k, paramText(v), paramExample(v)]);
const eqWords = (list) => (list || []).map((e) => e.text);
function searchText(page) {
  const c = pages.get(page).content;
  const parts = [c.title, c.type, c.summary, ...(c.seeAlso || []), ...eqWords(c.equations), ...(c.ports || []).flatMap((p) => [p.id, p.text, p.var])];
  for (const v of Object.values(c.variations || {})) parts.push(v.label, v.type, v.summary, ...paramWords(v.params), ...(v.notes || []), ...eqWords(v.equations));
  parts.push(...paramWords(c.common?.params), ...(c.common?.notes || []), ...eqWords(c.common?.equations));
  for (const x of c.examples || []) parts.push(x.title, x.text);
  return fold(parts.filter(Boolean).join(' '));
}
function tutorialSearchText(id) {
  const c = tutorials.get(id).content;
  const parts = [c.title, c.summary, c.where, ...(c.keywords || [])];
  for (const s of c.sections || []) parts.push(s.title, s.text, ...(s.steps || []), ...(s.items || []), ...eqWords(s.equations), ...(s.notes || []));
  return fold(parts.filter(Boolean).join(' '));
}

// ---- Busca ------------------------------------------------------------------------------------------
function applyFilter() {
  const q = $('h-q').value.trim();
  let shown = 0;
  for (const it of items) {
    const on = !q || matchesQuery(it.folded, q);
    setHidden(it.article, !on);
    setHidden(it.li, !on);
    if (on) shown++;
  }
  $('h-q-status').textContent = q ? (shown === 1 ? tr('helpResultsOne') : tr('helpResults', { n: shown })) : '';
  const empty = $('h-empty');
  setHidden(empty, !(q && shown === 0));
  const text = empty.hidden ? '' : tr('helpNoResults', { q });
  if (empty.textContent !== text) empty.textContent = text;
}
const { schedule: scheduleFilter, flush: flushFilter } = createSearchDebounce(applyFilter);

// ---- Navegação por âncora ----------------------------------------------------------------------------
const { closeMenu } = wireMenu();
function showNotice(text) { const n = $('h-notice'); n.hidden = !text; n.textContent = text || ''; }

/** Abre só a variação pedida (as outras ficam recolhidas, mas continuam listadas no topo da página). */
function openVariation(art, node) {
  for (const d of art.querySelectorAll('details.h-var')) d.open = d === node;
}
function syncLocation(scroll) {
  let target = parseHelpHash(location.hash);
  for (const a of document.querySelectorAll('#h-toc [aria-current], .h-vars [aria-current]')) a.removeAttribute('aria-current');
  if (!target) { showNotice(lang === 'pt-BR' || !allFallback() ? '' : tr('helpLangFallback')); return; }
  if (target.kind === 'tutorial') {   // tutorial de uma função do aplicativo
    showNotice('');
    const node = $(tutorialAnchor(target.id));
    if (!node) return;
    if (node.hidden) { $('h-q').value = ''; applyFilter(); }
    const link = [...document.querySelectorAll('#h-toc a')].find((a) => a.getAttribute('href') === `#${tutorialAnchor(target.id)}`);
    if (link) link.setAttribute('aria-current', 'location');
    if (scroll) alignToTarget(node, currentTarget());
    closeMenu();
    return;
  }
  if (target.kind === 'request') {   // pedido do botão Help do inspetor: tipo (e nível do modelo) -> página e variação
    const hit = resolveTarget(plain(), target);
    if (!hit) { showNotice(tr('helpNoPage', { type: target.type })); history.replaceState(null, '', location.pathname + location.search); return; }
    target = { kind: 'anchor', ...hit };
    history.replaceState(null, '', `${location.pathname}${location.search}#${pageAnchor(hit.page, hit.variation)}`);
  }
  showNotice('');
  if (!pages.has(target.page)) return;
  const pageNode = $(pageAnchor(target.page));
  let node = pageNode;
  if (target.variation != null) {
    const v = $(pageAnchor(target.page, target.variation));
    if (v) { node = v; } else { history.replaceState(null, '', `${location.pathname}${location.search}#${pageAnchor(target.page)}`); }   // variação sem seção: cai na página, nunca em erro
  }
  if (pageNode.hidden) { $('h-q').value = ''; applyFilter(); }
  if (node !== pageNode) openVariation(pageNode, node);
  const link = [...document.querySelectorAll('#h-toc a')].find((a) => a.getAttribute('href') === `#${pageAnchor(target.page)}`);
  if (link) link.setAttribute('aria-current', 'location');
  if (node !== pageNode) { const a = [...pageNode.querySelectorAll('.h-vars a')].find((x) => x.getAttribute('href') === `#${node.id}`); if (a) a.setAttribute('aria-current', 'location'); }
  if (scroll) alignToTarget(node, currentTarget());
  closeMenu();
}
const allFallback = () => [...pages.values()].every((p) => p.fallback);
window.addEventListener('hashchange', () => syncLocation(true));

$('h-q').addEventListener('input', scheduleFilter);
$('h-q').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  flushFilter();
  const first = document.querySelector('#h-toc li:not([hidden]) a');
  if (first) { e.preventDefault(); location.hash = first.getAttribute('href'); first.focus(); }
});

// ---- Idioma -------------------------------------------------------------------------------------------
function applyLanguage() {
  document.documentElement.lang = lang;
  document.title = tr('helpPageTitle');
  for (const n of document.querySelectorAll('[data-m]')) n.textContent = tr(n.dataset.m);
  for (const n of document.querySelectorAll('[data-m-aria]')) n.setAttribute('aria-label', tr(n.dataset.mAria));
  for (const n of document.querySelectorAll('[data-m-placeholder]')) n.setAttribute('placeholder', tr(n.dataset.mPlaceholder));
  for (const n of document.querySelectorAll('[data-m-tip]')) n.setAttribute('title', tr(n.dataset.mTip));
  $('language').value = lang;
}
$('language').addEventListener('change', async (e) => {
  lang = e.target.value;
  store.set('eevl-language', lang);
  const y = window.scrollY;
  await Promise.all([loadPages(), loadTutorials()]);
  if (lang !== e.target.value) return;
  applyLanguage();
  build();
  applyFilter();
  syncLocation(false);
  window.scrollTo(0, y);
});

(async function init() {
  const [u, e] = await Promise.all([fetchJson('help-locales.json', { en: {} }), fetchJson('locales.json', {})]);
  ui = u; editorLocales = e;
  applyLanguage();
  if (!HELP_LANGS.includes(lang)) lang = 'pt-BR';
  await Promise.all([loadPages(), loadTutorials(), loadDescriptors(), loadKatex()]);
  if (!pages.size) { showNotice(tr('helpLoadFail')); return; }
  build();
  applyFilter();
  syncLocation(true);
})();
