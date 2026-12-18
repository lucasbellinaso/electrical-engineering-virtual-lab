// Model tab of Fast Sim: editable tables of constants, parameters and script states (docs/FAST-SIM.md section 3).
// Rows keep the text the person typed; invalid rows stay visible with an error message and are left out of getTables()
// (hasErrors() tells the page, which refuses to run). No innerHTML.
import {NAME_RE, parseValue, formatValue} from './model-core.js?v=1.1.183';

const el = (tag, attrs = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const SECTIONS = [
  {id: 'constants', cols: ['name', 'value'], hint: 'model.constantsHint'},
  {id: 'parameters', cols: ['name', 'value', 'unit', 'desc'], hint: 'model.parametersHint'},
  {id: 'states', cols: ['name', 'expr'], hint: 'model.statesHint'},
];
const COL_KEY = {name: 'model.colName', value: 'model.colValue', unit: 'model.colUnit', desc: 'model.colDesc', expr: 'model.colExpr'};

export function createModelPanel({host, tr, onChange = () => {}}) {
  const rows = {constants: [], parameters: [], states: []};
  let nameValue = '', extra = {};   // title/description objects are kept as loaded
  const bodies = {};
  host.classList.add('fs-model');
  const nameRow = el('div', {class: 'fs-field'});
  const nameLabel = el('label', {for: 'fs-model-name'}), nameInput = el('input', {id: 'fs-model-name', type: 'text', autocomplete: 'off', spellcheck: 'false'});
  nameRow.append(nameLabel, nameInput);
  host.append(nameRow);
  nameInput.addEventListener('input', () => { nameValue = nameInput.value; onChange(); });
  const sec = {};
  for (const s of SECTIONS) {
    const wrap = el('section', {class: 'fs-sec', 'aria-labelledby': `fs-sec-${s.id}`});
    const h = el('h3', {id: `fs-sec-${s.id}`}), hint = el('p', {class: 'ce-hint'});
    const table = el('table', {class: 'fs-table'}), body = el('tbody'); bodies[s.id] = body;
    const head = el('thead'), tr0 = el('tr'); head.append(tr0);
    for (const c of s.cols) tr0.append(el('th', {scope: 'col', 'data-col': c}));
    tr0.append(el('th', {scope: 'col'}, ''));
    table.append(head, body);
    const add = el('button', {type: 'button', class: 'ce-btn fs-add'});
    add.addEventListener('click', () => { rows[s.id].push(blank(s.id)); render(s.id); focusLast(s.id); onChange(); });
    wrap.append(h, hint, table, add);
    host.append(wrap);
    sec[s.id] = {h, hint, table, add, tr0};
  }
  const blank = (id) => ({name: '', value: '', unit: '', desc: '', expr: ''});
  const focusLast = (id) => { const inputs = bodies[id].querySelectorAll('input[data-col="name"]'); inputs[inputs.length - 1]?.focus(); };

  // validation of one row of a section: {name?:key, value?:key} (translation keys)
  function rowErrors(id, row, all) {
    const e = {};
    if (!NAME_RE.test(row.name)) e.name = 'model.badName';
    else if (all.filter((r) => r.name === row.name).length > 1) e.name = 'model.dupName';
    if (id === 'states') { if (!row.expr.trim()) e.expr = 'model.badValue'; }
    else { try { parseValue(row.value); } catch { e.value = 'model.badValue'; } }
    return e;
  }
  function render(id) {
    const body = bodies[id], s = SECTIONS.find((x) => x.id === id);
    body.replaceChildren();
    if (!rows[id].length) { const r = el('tr'), td = el('td', {colspan: s.cols.length + 1, class: 'fs-none'}, tr('model.empty')); r.append(td); body.append(r); return; }
    rows[id].forEach((row, i) => {
      const r = el('tr');
      for (const c of s.cols) {
        const td = el('td'), eid = `fs-${id}-${i}-${c}`;
        const input = el('input', {type: 'text', autocomplete: 'off', spellcheck: 'false', 'data-col': c, 'aria-label': `${tr(COL_KEY[c])} ${i + 1}`});
        input.value = row[c === 'name' ? 'name' : c];
        input.addEventListener('input', () => { row[c] = input.value; onChange(); });
        input.addEventListener('change', () => paint(id));   // errors are repainted in place: re-rendering would drop the focus
        td.append(input, el('div', {class: 'fs-err', id: eid, role: 'alert', hidden: true}));
        r.append(td);
      }
      const del = el('button', {type: 'button', class: 'ce-btn fs-del', 'aria-label': tr('model.remove', {name: row.name || String(i + 1)}), title: tr('model.remove', {name: row.name || String(i + 1)})}, '×');
      del.addEventListener('click', () => { rows[id].splice(i, 1); render(id); onChange(); });
      const tdDel = el('td'); tdDel.append(del); r.append(tdDel);
      body.append(r);
    });
    paint(id);
  }
  /** Show / hide the error messages of every cell of a section (validation of all rows, e.g. a duplicate name marks both). */
  function paint(id) {
    [...bodies[id].children].forEach((r, i) => {
      const row = rows[id][i]; if (!row) return;
      const errs = rowErrors(id, row, rows[id]);
      for (const input of r.querySelectorAll('input')) {
        const c = input.dataset.col, key = errs[c], box = input.nextElementSibling;
        if (key) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', box.id); box.textContent = tr(key); box.hidden = false; }
        else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); box.textContent = ''; box.hidden = true; }
      }
    });
  }
  const renderAll = () => { for (const s of SECTIONS) render(s.id); };
  function refreshLabels() {
    nameLabel.textContent = tr('model.title');
    for (const s of SECTIONS) {
      sec[s.id].h.textContent = tr('model.' + s.id); sec[s.id].hint.textContent = tr(s.hint); sec[s.id].add.textContent = tr('model.add');
      [...sec[s.id].tr0.children].forEach((th, i) => { const c = s.cols[i]; th.textContent = c ? tr(COL_KEY[c]) : ''; if (!c) th.setAttribute('aria-hidden', 'true'); });
    }
    renderAll();
  }
  /** Replace the contents with the tables of a model (constants {name: number|number[][]}, parameters {name:{value,unit,description}}, states {name: expr}). */
  function setModel(model) {
    nameValue = model.name ?? ''; nameInput.value = nameValue; extra = {title: model.title ?? {}, description: model.description ?? {}};
    rows.constants = Object.entries(model.constants ?? {}).map(([name, v]) => ({...blank(), name, value: formatValue(v)}));
    rows.parameters = Object.entries(model.parameters ?? {}).map(([name, p]) => ({...blank(), name, value: formatValue(p.value), unit: p.unit ?? '', desc: typeof p.description === 'string' ? p.description : (p.description?.[document.documentElement.lang] ?? p.description?.en ?? '')}));
    rows.states = Object.entries(model.states ?? {}).map(([name, expr]) => ({...blank(), name, expr: String(expr)}));
    renderAll();
  }
  const hasErrors = () => SECTIONS.some((s) => rows[s.id].some((r) => Object.keys(rowErrors(s.id, r, rows[s.id])).length));
  /** Current model fields: {name, title, description, constants, parameters, states}; invalid rows are left out. */
  function getTables(original = {}) {
    const ok = (id) => rows[id].filter((r) => !Object.keys(rowErrors(id, r, rows[id])).length);
    const keepDesc = (name) => original.parameters?.[name]?.description;
    return {
      name: nameValue.trim() || 'model', title: extra.title, description: extra.description,
      constants: Object.fromEntries(ok('constants').map((r) => [r.name, parseValue(r.value)])),
      parameters: Object.fromEntries(ok('parameters').map((r) => {
        const d = keepDesc(r.name), desc = typeof d === 'object' && d ? {...d, [document.documentElement.lang]: r.desc} : r.desc;
        return [r.name, {value: parseValue(r.value), ...(r.unit ? {unit: r.unit} : {}), ...(r.desc || d ? {description: desc} : {})}];
      })),
      states: Object.fromEntries(ok('states').map((r) => [r.name, r.expr.trim()])),
    };
  }
  /** Focuses the value cell of the row `name` in a section (`constants` | `parameters` | `states`); false when there is none. */
  function focusRow(section, name) {
    const i = rows[section]?.findIndex((r) => r.name === name) ?? -1;
    const tr0 = bodies[section]?.children[i];
    const input = i < 0 ? null : tr0?.querySelector(`input[data-col="${section === 'states' ? 'expr' : 'value'}"]`);
    if (!input) return false;
    input.scrollIntoView?.({block: 'center'}); input.focus(); input.select?.();
    return true;
  }
  refreshLabels();
  return {setModel, getTables, hasErrors, refreshLabels, focusRow};
}
