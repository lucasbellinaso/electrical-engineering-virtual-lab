// Visualizador de tabelas do Workspace (docs/PROPOSTA-SCRIPTS-TABLE.md, etapa E): um <dialog> modal com tamanho, nomes, unidades
// (descrições) e tipos das variáveis, e as linhas numa grade virtual: só a janela visível (mais uma folga) existe no DOM, e a
// rolagem só troca o texto dessas linhas. Clicar num cabeçalho ordena a VISTA (crescente, decrescente, original) sem mudar a
// tabela; a coluna # mostra a linha original, a que T(k, :) lê. Lógica pura em table-view-core.js.
import {
  ROW_HEIGHT, tableSchema, nextSort, viewOrder, visibleRange, columnFormatters, windowRows, workspaceChange,
} from './table-view-core.js';

/**
 * @param {{tr: (key: string, params?: object) => string, getFormat: () => string}} deps
 * @returns {{open(name: string, entry: object, vars?: Map): void, update(vars: Map): void, close(): void, get name(): string|null}}
 */
export function createTableViewer({ tr, getFormat }) {
  const dlg = document.createElement('dialog');
  dlg.className = 's-tv';
  dlg.setAttribute('aria-labelledby', 's-tv-title');
  const head = document.createElement('div'); head.className = 's-tv-top';
  const title = document.createElement('h2'); title.id = 's-tv-title';
  const size = document.createElement('span'); size.className = 's-tv-size';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.className = 's-btn s-tv-close'; closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => dlg.close());
  head.append(title, size, closeBtn);
  const note = document.createElement('p'); note.className = 's-tv-note';
  const scroll = document.createElement('div'); scroll.className = 's-tv-scroll'; scroll.tabIndex = 0;
  scroll.setAttribute('role', 'grid');
  const header = document.createElement('div'); header.className = 's-tv-row s-tv-header'; header.setAttribute('role', 'row');
  const spacer = document.createElement('div'); spacer.className = 's-tv-spacer';
  const body = document.createElement('div'); body.className = 's-tv-body'; body.setAttribute('role', 'rowgroup');
  spacer.append(body);
  scroll.append(header, spacer);
  dlg.append(head, note, scroll);
  document.body.append(dlg);

  let source = null; // o Map de onde a tabela veio (Workspace ou variáveis do quadro); update só segue o mesmo
  let name = null, entry = null, schema = null, sort = null, order = null, formatters = null, format = 'short';
  let rowEls = [], frame = 0;
  dlg.addEventListener('close', () => { name = entry = schema = order = formatters = null; sort = null; body.replaceChildren(); rowEls = []; });

  // Larguras fixas (em ch), iguais no cabeçalho e em todas as linhas: nome, unidade e tipo, e os textos de uma amostra das
  // linhas (as primeiras e as últimas), entre 6 e 40 caracteres; o que passar disso é cortado com reticências.
  let template = '';
  function measureColumns() {
    const widths = schema.vars.map((v) => Math.max(6, v.name.length + 3, v.unit.length + 1, v.type.length + 4));
    const idx = Math.max(4, String(schema.rows).length + 2);
    if (schema.full && schema.rows) {
      const n = schema.rows, sample = [...windowRows(entry.value, null, 0, Math.min(n, 200), formatters), ...windowRows(entry.value, null, Math.max(200, n - 50), n, formatters)];
      for (const row of sample) row.cells.forEach((t, j) => { widths[j] = Math.max(widths[j], t.length + 2); });
    }
    template = `${idx}ch ${widths.map((w) => `${Math.min(40, w)}ch`).join(' ')}`;
  }

  function renderHeader() {
    header.replaceChildren();
    header.style.gridTemplateColumns = template;
    const idx = document.createElement('div'); idx.className = 's-tv-cell s-tv-idx'; idx.setAttribute('role', 'columnheader'); idx.textContent = '#';
    header.append(idx);
    schema.vars.forEach((v, j) => {
      const cell = document.createElement('div'); cell.className = 's-tv-cell'; cell.setAttribute('role', 'columnheader');
      const active = sort && sort.j === j;
      cell.setAttribute('aria-sort', active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none');
      const label = document.createElement(v.sortable && schema.full ? 'button' : 'span');
      label.className = 's-tv-name';
      label.textContent = v.name + (active ? (sort.dir === 1 ? ' ▲' : ' ▼') : '');
      if (label.tagName === 'BUTTON') {
        label.type = 'button';
        label.title = tr(active && sort.dir === 1 ? 'tvSortDesc' : active ? 'tvSortNone' : 'tvSortAsc', { name: v.name });
        label.addEventListener('click', () => setSort(nextSort(sort, j)));
      }
      const meta = document.createElement('span'); meta.className = 's-tv-meta';
      meta.textContent = [v.unit, v.width > 1 ? `${v.width} ${v.type}` : v.type].filter(Boolean).join(' · ');
      cell.append(label, meta);
      header.append(cell);
    });
  }

  function setSort(next) {
    sort = next;
    order = viewOrder(entry.value, sort);
    renderHeader();
    renderWindow(true);
  }

  function renderWindow(force = false) {
    frame = 0;
    if (!schema?.full) return;
    const total = schema.rows;
    const { start, end } = visibleRange({ scrollTop: scroll.scrollTop - header.offsetHeight, viewport: scroll.clientHeight, total });
    if (!force && body.dataset.start === String(start) && body.dataset.end === String(end)) return;
    const rows = windowRows(entry.value, order, start, end, formatters);
    body.style.transform = `translateY(${start * ROW_HEIGHT}px)`;
    body.dataset.start = String(start); body.dataset.end = String(end);
    while (rowEls.length < rows.length) {
      const r = document.createElement('div'); r.className = 's-tv-row'; r.setAttribute('role', 'row');
      body.append(r); rowEls.push(r);
    }
    while (rowEls.length > rows.length) rowEls.pop().remove();
    rows.forEach((row, k) => {
      const el = rowEls[k];
      el.style.gridTemplateColumns = template;
      el.setAttribute('aria-rowindex', String(start + k + 2)); // 1 = cabeçalho
      const texts = [String(row.row), ...row.cells];
      while (el.childElementCount < texts.length) { const c = document.createElement('div'); c.className = 's-tv-cell'; c.setAttribute('role', 'gridcell'); el.append(c); }
      while (el.childElementCount > texts.length) el.lastElementChild.remove();
      texts.forEach((t, i) => {
        const c = el.children[i];
        if (c.textContent !== t) c.textContent = t;
        c.classList.toggle('s-tv-idx', i === 0);
        c.classList.toggle('s-tv-num', i > 0 && (schema.vars[i - 1].type === 'double' || schema.vars[i - 1].type === 'complex'));
      });
    });
  }

  scroll.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(() => renderWindow()); }, { passive: true });

  function load(nextName, nextEntry, keepSort) {
    const prevSort = keepSort ? sort : null;
    name = nextName; entry = nextEntry; schema = tableSchema(entry);
    format = getFormat();
    title.textContent = name;
    size.textContent = tr('tvSize', { rows: schema.rows, cols: schema.cols });
    scroll.setAttribute('aria-rowcount', String(schema.rows + 1));
    scroll.setAttribute('aria-colcount', String(schema.vars.length + 1));
    scroll.setAttribute('aria-label', tr('tvGrid', { name }));
    formatters = schema.full ? columnFormatters(entry.value, format) : null;
    sort = prevSort && schema.full && schema.vars[prevSort.j]?.sortable ? prevSort : null;
    order = schema.full ? viewOrder(entry.value, sort) : null;
    const notes = [];
    if (!schema.full) notes.push(tr('tvNotPublished', { name }));
    else if (schema.rows) notes.push(tr('tvSortHint'));
    if (schema.cols > schema.vars.length) notes.push(tr('tvMoreVars', { n: schema.vars.length, total: schema.cols }));
    note.textContent = notes.join(' ');
    spacer.style.height = `${(schema.full ? schema.rows : 0) * ROW_HEIGHT}px`;
    measureColumns();
    renderHeader();
    body.replaceChildren(); rowEls = []; delete body.dataset.start;
    renderWindow(true);
  }

  return {
    get name() { return name; },
    open(nextName, nextEntry, vars = null) {
      if (!tableSchema(nextEntry)) return;
      source = vars;
      closeBtn.setAttribute('aria-label', tr('tvClose'));
      load(nextName, nextEntry, false);
      if (!dlg.open) dlg.showModal();
      scroll.scrollTop = 0;
      renderWindow(true);
      scroll.focus();
    },
    /** Workspace mudou: redesenha com o valor novo (mantendo a ordenação), ou avisa que a variável sumiu. */
    update(vars) {
      if (!dlg.open || name === null || vars !== source) return;
      const change = workspaceChange(name, entry, vars);
      if (change === 'keep' && format === getFormat()) return;
      if (change === 'gone') {
        note.textContent = tr('tvGone', { name });
        body.replaceChildren(); rowEls = []; spacer.style.height = '0px'; header.replaceChildren();
        entry = null; schema = null; order = null;
        return;
      }
      const top = scroll.scrollTop;
      load(name, vars.get(name), true);
      scroll.scrollTop = top;
      renderWindow(true);
    },
    close() { if (dlg.open) dlg.close(); },
  };
}
