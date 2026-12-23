// Model tab of FastSim: editable tables of constants, parameters and script states (docs/FAST-SIM.md section 3).
// Rows keep the text the person typed; invalid rows stay visible with an error message and are left out of getTables()
// (hasErrors() tells the page, which refuses to run). No innerHTML.
import {NAME_RE, parseValue, parseParam, formatValue} from './model-core.js?v=1.1.183';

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
/** What the text says of a parameter beyond the columns of the table: kept with its row, so an edit of the value does not lose it. */
const extrasOf = ({value, unit, description, ...more} = {}) => more;
/** The choices of a parameter as cell texts ({value, label}); in quotes when its value is a text. */
const choicesOf = (row) => (Array.isArray(row.more?.choices) && row.more.choices.length
  ? [...new Set(row.more.choices.map(String))].map((label) => ({label, value: row.text ? `'${label.replace(/'/g, "''")}'` : label})) : null);
const COL_KEY = {name: 'model.colName', value: 'model.colValue', unit: 'model.colUnit', desc: 'model.colDesc', expr: 'model.colExpr'};

/**
 * `getLock()`: null in a free model, otherwise {param: (name) => whether its value can change}: everything else is read only.
 * `getRelease()`: null, or what the owner may release to the reader: {simulation: boolean, setSimulation(on)}.
 */
export function createModelPanel({host, tr, onChange = () => {}, getLock = () => null, getRelease = () => null}) {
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
  const release = el('details', {class: 'fs-release'}), releaseHead = el('summary'), releaseList = el('div'); release.append(releaseHead, releaseList);
  sec.parameters.table.after(release);
  /** What the reader of the protected model may change (`open=true` in the text): one box per parameter, and one for the run settings. */
  function renderRelease() {
    const r = getRelease(), named = rows.parameters.filter((p) => NAME_RE.test(p.name));
    release.hidden = !r; if (!r) return;
    const count = named.filter((p) => p.more?.open === true).length + (r.simulation ? 1 : 0);
    releaseHead.textContent = tr('lock.release', {n: count});
    const line = (text, on, set) => { const l = el('label', {class: 'fs-release-row'}), b = el('input', {type: 'checkbox'}); b.checked = on; b.addEventListener('change', () => { set(b.checked); onChange(); renderRelease(); }); l.append(b, el('span', {}, text)); return l; };
    releaseList.replaceChildren(el('p', {class: 'ce-hint'}, tr('lock.releaseHint')),
      ...named.map((p) => line(p.desc ? `${p.name} (${p.desc})` : p.name, p.more?.open === true, (on) => { const {open, ...more} = p.more ?? {}; p.more = on ? {...more, open: true} : more; })),
      line(tr('lock.releaseSim'), r.simulation, r.setSimulation));
  }
  const focusLast = (id) => { const inputs = bodies[id].querySelectorAll('input[data-col="name"]'); inputs[inputs.length - 1]?.focus(); };

  // validation of one row of a section: {name?:key, value?:key} (translation keys)
  function rowErrors(id, row, all) {
    const e = {};
    if (!NAME_RE.test(row.name)) e.name = 'model.badName';
    else if (all.filter((r) => r.name === row.name).length > 1) e.name = 'model.dupName';
    if (id === 'states') { if (!row.expr.trim()) e.expr = 'model.badValue'; }
    else { try { (id === 'parameters' ? parseParam : parseValue)(row.value); } catch { e.value = id === 'parameters' ? 'model.badParam' : 'model.badValue'; } }
    return e;
  }
  /** A parameter with choices is a list and one that is true or false is a checkbox, as in the window of a block (param-window.js); null = text field. */
  function choiceControl(row, attrs) {
    if (row.flag) { const box = el('input', {type: 'checkbox', ...attrs}); box.checked = row.value === 'true'; return box; }
    const choices = choicesOf(row);
    if (!choices) return null;
    if (!choices.some((o) => o.value === row.value)) choices.unshift({value: row.value, label: row.value});   // a value out of the list stays visible
    const list = el('select', attrs);
    list.append(...choices.map((o) => el('option', {value: o.value}, o.label)));
    return list;
  }
  function render(id) {
    const body = bodies[id], s = SECTIONS.find((x) => x.id === id), lock = getLock();
    sec[id].add.hidden = !!lock; nameInput.readOnly = !!lock;
    if (id === 'parameters') renderRelease();
    body.replaceChildren();
    if (!rows[id].length) { const r = el('tr'), td = el('td', {colspan: s.cols.length + 1, class: 'fs-none'}, tr('model.empty')); r.append(td); body.append(r); return; }
    rows[id].forEach((row, i) => {
      const r = el('tr');
      for (const c of s.cols) {
        const td = el('td'), eid = `fs-${id}-${i}-${c}`;
        const label = {'data-col': c, 'aria-label': c === 'value' && row.name ? `${tr(COL_KEY[c])} ${i + 1} (${row.name})` : `${tr(COL_KEY[c])} ${i + 1}`};
        const input = (id === 'parameters' && c === 'value' && choiceControl(row, label)) || el('input', {type: 'text', autocomplete: 'off', spellcheck: 'false', ...label});
        if (input.type !== 'checkbox') input.value = row[c];
        input.addEventListener('input', () => { row[c] = input.type === 'checkbox' ? String(input.checked) : input.value; onChange(); });
        input.addEventListener('change', () => paint(id));   // errors are repainted in place: re-rendering would drop the focus
        if (lock && !(id === 'parameters' && c === 'value' && lock.param(row.name))) { if (input.type === 'text') input.readOnly = true; else input.disabled = true; input.title = tr('lock.refused'); }
        td.append(input, el('div', {class: 'fs-err', id: eid, role: 'alert', hidden: true}));
        r.append(td);
      }
      const del = el('button', {type: 'button', class: 'ce-btn fs-del', 'aria-label': tr('model.remove', {name: row.name || String(i + 1)}), title: tr('model.remove', {name: row.name || String(i + 1)})}, '×');
      del.hidden = !!lock;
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
      for (const input of r.querySelectorAll('input, select')) {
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
    rows.parameters = Object.entries(model.parameters ?? {}).map(([name, p]) => ({...blank(), name, value: formatValue(p.value), more: extrasOf(p), flag: typeof p.value === 'boolean', text: /^\s*'/.test(String(p.value)), unit: p.unit ?? '', desc: typeof p.description === 'string' ? p.description : (p.description?.[document.documentElement.lang] ?? p.description?.en ?? '')}));
    rows.states = Object.entries(model.states ?? {}).map(([name, expr]) => ({...blank(), name, expr: String(expr)}));
    renderAll();
  }
  /** Values of rows of the parameters table ({name: value}), as if typed; names that are not there are left out. */
  function setValues(values) {
    for (const row of rows.parameters) if (Object.hasOwn(values, row.name)) row.value = formatValue(values[row.name]);
    render('parameters');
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
        return [r.name, {value: parseParam(r.value), ...r.more, ...(r.unit ? {unit: r.unit} : {}), ...(r.desc || d ? {description: desc} : {})}];
      })),
      states: Object.fromEntries(ok('states').map((r) => [r.name, r.expr.trim()])),
    };
  }
  refreshLabels();
  /** Focuses the value of the row `name` of the section ('constants' | 'parameters' | 'states') and scrolls it into view; false when there is none. */
  function focusRow(section, name) {
    const i = rows[section]?.findIndex((r) => r.name === name) ?? -1;
    const input = i < 0 ? null : bodies[section].children[i]?.querySelector('[data-col="value"], [data-col="expr"]');
    if (!input) return false;
    input.scrollIntoView({block: 'center'}); input.focus(); input.select?.();
    return true;
  }
  return {setModel, setValues, getTables, hasErrors, refreshLabels, focusRow};
}
