// Parameter inspector generated from a type's parameter schema (domain-agnostic).
// number/integer fields parse through `numbers.parse` (domain formatter, e.g. SPICE suffixes) when provided;
// enum -> <select>; boolean -> checkbox; string -> text. Apply commits all changed fields in ONE undoable transaction.
// Choices (icon grids, lists, checkboxes, "show" boxes, label position, the − / + of integers) apply AT ONCE, one undo step per click, validating only
// the field that changed; typed fields (numbers, expressions, names, text) still wait for OK / Apply.
import {VOLTMETER_STYLE_ROWS} from '../meter-symbols.js?v=1.1.183';
import {EditorError, DISPLAY_TEXT_MAX, checkParamValue, checkLabelName, displayOf, LABEL_POSITIONS, linkedGroup, paramActiveByWhen} from '../document.js?v=1.1.183';
import {measureDisplayLabel, DISPLAY_MAX_WIDTH} from '../domains/display-label-layout.js?v=1.1.183';
import {openHelp} from './help-panel.js?v=1.1.183';

const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c) e.append(c);
  return e;
};

/** Validate raw field text against a schema entry. Returns {ok:true, value} | {ok:false, key, params}. */
export function parseField(schema, raw, numbers) {
  switch (schema.type) {
    case 'number': case 'integer': {
      const text = String(raw).trim();
      if (text === '') return {ok: false, key: 'inspector.required'};
      let v;
      // text that is not a number but reads as an expression over workspace variables (numbers.expressions.looksLike): kept as an expression, evaluated when simulating
      const asExpression = () => (numbers?.expressions?.looksLike?.(text) ? {ok: true, expression: text} : {ok: false, key: 'inspector.invalidNumber'});
      try { v = numbers?.parse ? numbers.parse(text, schema.unit) : Number(text); } catch { return asExpression(); }
      if (typeof v !== 'number' || !Number.isFinite(v)) return asExpression();
      if (schema.type === 'integer' && !Number.isInteger(v)) return {ok: false, key: 'inspector.notInteger'};
      if (schema.min !== undefined && v < schema.min) return {ok: false, key: 'inspector.belowMin', params: {min: fmt(numbers, schema.min, schema.unit)}};
      if (schema.max !== undefined && v > schema.max) return {ok: false, key: 'inspector.aboveMax', params: {max: fmt(numbers, schema.max, schema.unit)}};
      return {ok: true, value: v};
    }
    case 'boolean': return {ok: true, value: raw === true || raw === 'true'};
    case 'string': {
      let value;
      try { value = numbers?.parseExpression ? numbers.parseExpression(String(raw), schema) : String(raw); }
      catch { return {ok: false, key: 'inspector.invalidNumber'}; }
      // range of a number written as text (a submodel's param(min=, max=)): checked when the text is a plain number, an expression is left to the run
      const v = schema.range && /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(String(value)) ? Number(value) : NaN;
      if (Number.isFinite(v) && schema.range.min !== undefined && v < schema.range.min) return {ok: false, key: 'inspector.belowMin', params: {min: fmt(numbers, schema.range.min, schema.unit)}};
      if (Number.isFinite(v) && schema.range.max !== undefined && v > schema.range.max) return {ok: false, key: 'inspector.aboveMax', params: {max: fmt(numbers, schema.range.max, schema.unit)}};
      return {ok: true, value};
    }
    default: return {ok: true, value: String(raw)};
  }
}
function fmt(numbers, v, unit) {
  let s; try { s = numbers?.format ? numbers.format(v) : String(v); } catch { s = String(v); }
  return unit ? `${s} ${unit}` : s;
}

/**
 * createInspector(container, {doc, stack, registry, i18n, numbers?, paramActive?, onMessage?, onRename?})
 * -> {show(componentId), hide(), focus(), destroy(), get componentId, get applying}
 * `helpUrl(component) -> string | null` (optional, given by the app): the address of the component's help page. With it the form gets ONE Help button
 * (no per-field "?") beside OK / Apply / Close; the address is asked at the click, so it follows the variation the form shows by then.
 * Fields: Name (the component id, applied with renameComponent; net labels have no id field: their `name` parameter IS the
 * label text and is listed first), the type's parameters and "Show name" / "Show value" (setDisplay). Apply commits everything
 * in ONE undoable transaction. onRename(from, to) is called right before a rename and onRename(null) when it is over, so the
 * host can keep its selection on the renamed component.
 */
/** Icon grid of a picker: at most ICON_COLS columns and ICON_ROWS rows (2 x 4 = 8 choices); more choices open a list. */
export const ICON_COLS = 4, ICON_ROWS = 2, ICON_ROW_MAX = ICON_COLS * ICON_ROWS;
/** Choices of a picker that go on rows of their own (one family per row, even with fewer than ICON_COLS), by component type. */
const ICON_ROW_GROUPS = {voltmeter: VOLTMETER_STYLE_ROWS, logic: [['and', 'or', 'xor'], ['nand', 'nor']], pwm: [['external', 'triangle', 'sawtooth']]};
/** Rows of a picker's choice ids: the type's families when they cover every choice and fit the grid, else ICON_COLS per row; null: too many, use a list. */
export function iconRowsOf(ids, groups = null) {
  if (groups) {
    const rows = groups.map((g) => g.filter((id) => ids.includes(id))).filter((r) => r.length);
    if (rows.flat().length === ids.length && rows.length <= ICON_ROWS && rows.every((r) => r.length <= ICON_COLS)) return rows;
  }
  if (ids.length > ICON_ROW_MAX) return null;
  const rows = [];
  for (let i = 0; i < ids.length; i += ICON_COLS) rows.push(ids.slice(i, i + ICON_COLS));
  return rows;
}
/** Keep the resistor's primary value, topology choices, and measurement controls together in that order. */
export function inspectorParamOrder(type, names) {
  if (type === 'switch' || type === 'switch_nc') return [...names.filter((n) => n === 'poles'), ...names.filter((n) => n !== 'poles')];   // beside the contact type
  if (type === 'integrator') return ['layout', ...names.filter((n) => n !== 'layout')];   // the kind (icons) first
  if (type === 'lut') return ['dimension', 'domain', ...names.filter((n) => n !== 'dimension' && n !== 'domain')];
  if (type === 'latch') return ['mode', 'domain', ...names.filter((n) => n !== 'mode' && n !== 'domain')];
  if (type === 'sample_hold') return ['domain', 'edge', ...names.filter((n) => n !== 'edge' && n !== 'domain')];
  if (type === 'fsm') return ['nin', 'nout', 'stateNames', 'stateInit', 'stateTrans', 'stateOut', 'domain', ...names.filter((n) => !['nin', 'nout', 'stateNames', 'stateInit', 'stateTrans', 'stateOut', 'domain'].includes(n))];
  if (type === 'counter') return ['mode', 'edge', 'limit', 'domain', ...names.filter((n) => !['mode', 'edge', 'limit', 'domain'].includes(n))];
  if (type === 'edge_detect') return ['kind', 'edge', 'dtype', 'domain', ...names.filter((n) => !['kind', 'edge', 'dtype', 'domain'].includes(n))];
  if (type === 'timer') return ['mode', 'domain', ...names.filter((n) => n !== 'mode' && n !== 'domain')];
  if (type === 'filter' || type === 'pid') return ['kind', 'domain', ...names.filter((n) => n !== 'kind' && n !== 'domain')];   // the kind (icons), then the time domain
  if (names.includes('domain')) return ['domain', ...names.filter((n) => n !== 'domain')];   // the time domain (continuous / discrete) first, as in tf and ss
  if (type !== 'resistor') return names;
  const priority = ['value', 'R', 'symbolStyle', 'modelLevel', 'measure', 'measureV', 'measureI', 'showPolarity'];
  const rank = new Map(priority.map((name, index) => [name, index]));
  return [...names].sort((a, b) => (rank.get(a) ?? priority.length) - (rank.get(b) ?? priority.length));
}
/**
 * Grid of miniatures, one radio button per choice (`choices`: [{id, label, art: () => Element}], laid out by `rows` of ids); the choice `current()` is
 * highlighted. `pick(id)` is called on a click, the arrows, Home or End (radio-group keys: moving is choosing). Returns {row, update}.
 */
function iconRow(choices, groupLabel, current, pick, rows = iconRowsOf(choices.map((c) => c.id)), fieldKey = null) {
  const row = h('div', {class: 'eev-kind-row', role: 'radiogroup', 'aria-label': groupLabel}), opts = [];
  const update = () => { const now = current(); for (const b of opts) { const on = b.dataset.choice === now; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }
    if (opts.length && !opts.some((b) => b.tabIndex === 0)) opts[0].tabIndex = 0; };   // no choice matches: the grid stays reachable by keyboard
  for (const c of choices) {
    const b = h('button', {type: 'button', class: 'eev-kind-opt', role: 'radio', title: c.label, 'aria-label': c.label, 'data-choice': c.id, ...(fieldKey ? {'data-field': `${fieldKey}:${c.id}`} : {})}, c.art());   // data-field: the inspector gives focus back to it when a choice rebuilds the form
    b.addEventListener('click', () => { if (current() !== c.id) pick(c.id); update(); b.focus(); });
    b.addEventListener('keydown', (e) => {
      const i = opts.indexOf(b), n = opts.length;
      const j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
      if (j >= 0) { e.preventDefault(); opts[j].focus(); opts[j].click(); }
    });
    opts.push(b);
  }
  // one line per row, in the order of `rows` (arrow keys follow it)
  const byId = new Map(opts.map((b) => [b.dataset.choice, b])); opts.length = 0;
  for (const r of rows) { const line = h('div', {class: 'eev-kind-line'}); for (const id of r) { opts.push(byId.get(id)); line.append(byId.get(id)); } row.append(line); }
  update();
  return {row, update};
}

export function createInspector(container, {doc, stack, registry, i18n, numbers, paramActive, thumbnail, getFolderDiodeModels, validateFolderDiode, folderModelOf, searchFolder, searchModel, showOpampBode, extraPanel, paramOrigin, helpUrl, onMessage = () => {}, onRename = () => {}, onLabelName = () => {}, onSelect = null}) {
  // text the person typed for a number (e.g. "10u"), by component and parameter: shown again as written while the stored value is still that number
  const typedText = new Map();
  const t = (k, p) => i18n.t(k, p);
  const root = h('section', {class: 'eev-inspector', 'aria-label': t('inspector.title'), hidden: true});
  container.append(root);
  let folderFm = null, current = null, fields = new Map(), nameField = null, showName = null, showValue = null, textField = null, posField = null, applying = false, rendered = null, placeRows = [], groupTitles = [], folderSelect = null, folderRow = null, folderModels = [];

  const signature = (c) => { const g = groupOf(c); return JSON.stringify([c.id, c.type, c.params, displayOf(c), g ? g.members.map((m) => [m.id, m.params, m.rotation, m.mirror]) : null]); };
  /** The coupled components tied to `comp` (descriptor.link.group), seen as the equivalent transformer: {ids, members, vd, vparams, g} or null. */
  function groupOf(comp) {
    const g = registry.getType(comp.type).link?.group;
    if (!g) return null;
    const ids = linkedGroup(doc.state, comp.id, registry);
    if (ids.length < 2) return null;
    const type = g.typeFor(ids.length), vd = type && registry.getType(type);
    if (!vd) return null;
    const members = ids.map((i) => doc.getComponent(i));
    return {g, ids, members, vd, vparams: g.toVirtual(members.map((m) => m.params))};
  }
  function render() {
    root.replaceChildren();
    const fieldHintUpdates = [], originUpdates = [];
    fields = new Map(); nameField = null; showName = null; showValue = null; posField = null; placeRows = []; folderFm = null; folderSelect = null; folderRow = null; folderModels = [];
    const comp = current && doc.getComponent(current);
    if (!comp) { root.hidden = true; current = null; rendered = null; return; }
    rendered = {id: comp.id, sig: signature(comp), disp: displayOf(comp)};
    root.hidden = false;
    const d = registry.getType(comp.type);
    const form = h('form', {class: 'eev-inspector-form', novalidate: true});
    const typeLabel = t('type.' + comp.type) === 'type.' + comp.type ? d.label : t('type.' + comp.type);
    // A net label's id (LBLn) is internal bookkeeping: it is never shown, the label text is its name.
    // Title bar (the host may turn the inspector into a window: the bar is its drag handle) with a close button.
    const x = h('button', {type: 'button', class: 'eev-inspector-x', 'aria-label': t('inspector.close'), title: t('inspector.close'), text: '×'});
    x.addEventListener('click', () => closeInspector());
    form.append(h('div', {class: 'eev-inspector-head'}, h('h2', {class: 'eev-inspector-title', text: titleOf(comp, d, typeLabel)}), x));
    if (numbers?.hintKey && !d.drawing && !d.annotation) form.append(h('p', {class:'ce-hint eev-number-hint', text:t(numbers.hintKey)}));
    if (!d.netLabel && !d.annotation) {
      const nid = `eev-name-${comp.id}`, errId = nid + '-err';
      const input = h('input', {id: nid, type: 'text', autocomplete: 'off', spellcheck: 'false', value: comp.id, 'aria-describedby': errId});
      input.dataset.field = 'designator';
      const err = h('div', {class: 'eev-field-error', id: errId, role: 'alert'});
      const line = h('div', {class: 'eev-input-line'}, input);
      if (!d.fixedLabel && !d.nameHidden?.(comp.params)) {   // the checkbox that shows the name sits beside the name
        showName = h('input', {type: 'checkbox', class: 'eev-show-param', checked: displayOf(comp).name, title: t('inspector.showName'), 'aria-label': t('inspector.showName')});
        showName.dataset.field = 'show-name';
        line.append(showName);
      }
      form.append(h('div', {class: 'eev-field'}, h('label', {for: nid, text: t('inspector.name')}), line, err));
      nameField = {input, err};
      input.addEventListener('input', () => { err.textContent = ''; input.setAttribute('aria-invalid', 'false'); });
    }
    if (!d.netLabel && !d.annotation && !d.fixedLabel && !d.drawing) {   // text drawn beside the symbol in place of the automatic value text; `$...$` is LaTeX
      const tid = `eev-text-${comp.id}`, tin = h('textarea', {id: tid, rows: 3, autocomplete: 'off', spellcheck: 'false', maxlength: String(DISPLAY_TEXT_MAX), placeholder: t('inspector.textAuto'), title: t('inspector.textHint')});
      tin.value = displayOf(comp).text;
      tin.dataset.field = 'display-text';
      textField = tin;
      form.append(h('div', {class: 'eev-field'}, h('label', {for: tid, text: t('inspector.text')}), h('div', {class: 'eev-input-line'}, tin)));
    }
    const grp = groupOf(comp);
    const exprCfg = numbers?.expressions, savedExprs = exprCfg ? exprCfg.read(comp.params[exprCfg.param]) : {};   // fields that hold an expression show its text
    const menu = buildMenu(comp, d, grp);
    if (menu) form.append(menu);
    if (d.levels) form.append(buildLevels(comp, d));
    // Every field is built; visibility follows the CURRENT (unapplied) selector values, so
    // switching e.g. a source mode immediately shows that mode's fields.
    const GROUP_HIDE = new Set(['invert', 'core', 'showDots']), OWN_HIDE = new Set(['value', 'partner', 'k', 'form']);   // a group of coupled inductors edits the fields of the equivalent transformer
    const groupNames = grp ? Object.keys(grp.vd.params).filter((n) => !GROUP_HIDE.has(n) && !/^r\d+$/.test(n)) : [];
    const ownNames = inspectorParamOrder(comp.type, Object.keys(d.params).filter((n) => !d.params[n].hidden && !(d.levels && n === 'level') && !(comp.type === 'diode' && ['libraryFile', 'libraryModel'].includes(n)) && !(d.drawing && comp.params.kind !== 'arrow' && ['arrowStart','arrowEnd'].includes(n)) && !(d.drawing && comp.params.kind !== 'box' && n === 'cornerRadius') && (!grp || !OWN_HIDE.has(n))));
    // the checkbox that shows the value sits beside the main parameter (the value of R/C/L, the DC level of a source, gm, gain...)
    const primary = d.netLabel || d.annotation || d.fixedLabel ? null : grp ? 'l1' : Object.prototype.hasOwnProperty.call(d, 'primaryValueParam') ? d.primaryValueParam : ['value', 'dc', 'gm', 'gain', 'r', 'l1', 'vt', 'w', 'is', 'bv'].find((n) => n in d.params && !['enum', 'boolean'].includes(d.params[n].type)) ?? ownNames.find((n) => !['enum', 'boolean'].includes(d.params[n].type));
    if (!groupNames.length && !ownNames.length) form.append(h('p', {class: 'eev-inspector-empty', text: t('inspector.noParams')}));
    placeRows = [];
    function addField(sd, params, name, isGroup) {
      const s = sd.params[name], id = `eev-p-${comp.id}-${name}`, errId = id + '-err';
      // label: `param.<type>.<name>` when a type names a shared parameter differently (Latch / Flip-flop `kind` = Type, a drawing's = Shape), else `param.<name>`
      const own = `param.${comp.type}.${name}`, label = h('label', {for: id, text: s.label ?? (t(own) !== own ? t(own) : t('param.' + name) === 'param.' + name ? name : t('param.' + name))});   // s.label: given by the host (a submodel's param(label=))
      if (s.unit) label.append(h('span', {class: 'eev-unit', text: ` (${s.unit === "ohm" ? "Ω" : s.unit})`}));
      let input;
      const value = params[name];
      // option text: `opt.<type>.<value>` (a type naming the options of its own symbol, e.g. the voltmeter's circle / amplifier / name / signs),
      // then `opt.<param>.<value>` (a value that needs a label of its own for that parameter, e.g. fn = sin), then `opt.<value>`
      const named = (v) => { if (typeof v !== 'object' || !v) return v; const l = document.documentElement.lang; return v[l] || v.en || v['pt-BR'] || Object.values(v).find(Boolean); };   // a name per language
      const optText = (o) => named(s.optionLabels?.[o]) ?? [`opt.${comp.type}.${o}`, `opt.${name}.${o}`, 'opt.' + o].map((k) => [k, t(k)]).find(([k, v]) => v !== k)?.[1] ?? o;
      // options that draw the same symbol (`sameSymbol: [[a, b]]`, e.g. the diode's automatic and standard styles): one icon per group, the stored one when it belongs to it
      const shownOptions = s.type === 'enum' ? s.options.filter((o) => { const allow = s.optionsFor?.map[params[s.optionsFor.param]]; if (allow && !allow.includes(o)) return false; const g = (s.sameSymbol ?? []).find((x) => x.includes(o)); return !g || (g.includes(value) ? o === value : g[0] === o); }) : null;
      if (s.type === 'enum') {
        input = h('select', {id});
        for (const o of s.options) { if (s.optionsFor && o !== value && !(s.optionsFor.map[params[s.optionsFor.param]] ?? s.options).includes(o)) continue; input.append(h('option', {value: o, text: optText(o), selected: o === value})); }   // the underlying <select> offers only what optionsFor allows (keyboard and assistive technology included)
      } else if (s.type === 'boolean') {
        input = h('input', {id, type: 'checkbox', checked: value === true});
      } else if (s.type === 'string' && s.multiline) {
        input = h('textarea', {id, rows: '10', spellcheck: 'false', class: 'eev-multiline'});
        input.value = value;
      } else {
        input = h('input', {id, type: 'text', autocomplete: 'off', spellcheck: 'false', inputmode: s.type === 'string' ? 'text' : 'text',
          value: s.type === 'string' ? value : (savedExprs[name] ?? (typedText.get(comp.id + '\u0000' + name)?.value === value ? typedText.get(comp.id + '\u0000' + name).text : null) ?? (() => { try { return numbers?.format ? numbers.format(value) : String(value); } catch { return String(value); } })())});
      }
      input.dataset.param = name;
      input.setAttribute('aria-describedby', errId);
      // suggestions of a text parameter (`suggest(state)`, e.g. the signals a controlled source can use): a datalist, typing stays free
      let choices = null;
      if (s.type === 'string' && typeof s.suggest === 'function') {
        const list = (() => { try { return s.suggest(doc.state, comp) ?? []; } catch { return []; } })();
        if (list.length) {
          choices = h('datalist', {id: id + '-choices'});
          for (const o of list) choices.append(h('option', {value: o}));
          input.setAttribute('list', choices.id);
        }
      }
      const err = h('div', {class: 'eev-field-error', id: errId, role: 'alert'});
      let row, showParam = null;
      if (s.type === 'boolean') {
        // same layout as "Show name" / "Show value": checkbox first, text after, aligned with the inputs
        row = h('div', {class: 'eev-field eev-check'}, input, label, err);
      } else {
        // PSIM style: a small checkbox beside each parameter shows it next to the symbol
        const line = h('div', {class: 'eev-input-line'}, input);
        if (s.type === 'integer' || (s.type === 'string' && s.integer === true)) {
          // integer (or a whole number kept as text, which may be an expression): − and + on the sides (as the font size of the drawings), typing stays free; the steps stay inside [min, max]
          const minus = h('button', {type: 'button', class: 'eev-step', 'data-field': `step-down:${name}`, text: '−', 'aria-label': t('inspector.stepDown') + ': ' + label.textContent, title: t('inspector.stepDown')});
          const plus = h('button', {type: 'button', class: 'eev-step', 'data-field': `step-up:${name}`, text: '+', 'aria-label': t('inspector.stepUp') + ': ' + label.textContent, title: t('inspector.stepUp')});
          const stepBy = (dir) => {
            let base;
            if (s.type === 'string') {   // text: steps only from a written whole number; an expression (e.g. np) is left as it is
              if (!/^\s*[+-]?\d+\s*$/.test(input.value)) { input.focus(); return; }
              base = Number(input.value);
            } else { const now = parseField(s, input.value, numbers); base = now.ok && now.value !== undefined ? now.value : Number(value); }
            let next = (Number.isInteger(base) ? base : Math.round(Number(base) || 0)) + dir * (Number.isInteger(s.step) && s.step > 0 ? s.step : 1);
            if (s.min !== undefined) next = Math.max(s.min, next);
            if (s.max !== undefined) next = Math.min(s.max, next);
            input.value = s.type === 'string' ? String(next) : (() => { try { return numbers?.format ? numbers.format(next) : String(next); } catch { return String(next); } })();
            input.dispatchEvent(new Event('input', {bubbles: true}));
            if (!isGroup) applyChoices([name], true);   // a step is a choice: it applies at once (typing in the field still waits for OK / Apply)
          };
          minus.addEventListener('click', () => stepBy(-1)); plus.addEventListener('click', () => stepBy(1));
          input.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); stepBy(e.key === 'ArrowUp' ? 1 : -1); } });
          input.classList.add('eev-step-input');
          line.replaceChildren(h('div', {class: 'eev-stepper'}, minus, input, plus));
        }
        if (name === 'duty' && comp.type === 'carrier') {
          // triangle or sawtooth by icons, above the duty field (which still takes any fraction); each icon is the symbol the canvas draws
          const DUTY = {triangle: '0.5', sawtooth: '1'};
          const shape = () => (/^\s*(0?\.5)\s*$/.test(input.value) ? 'triangle' : /^\s*[01](\.0*)?\s*$/.test(input.value) ? 'sawtooth' : '');
          const art = (id) => {
            const svg = typeof thumbnail === 'function' ? thumbnail(comp.type, 1, null, {...comp.params, duty: DUTY[id]}) : null;
            const span = h('span', {class: svg ? 'eev-kind-art' : 'eev-kind-txt', ...(svg ? {} : {text: t('opt.carrier.' + id)})}); if (svg) span.append(svg); return span;
          };
          const r = iconRow(Object.keys(DUTY).map((id) => ({id, label: t('opt.carrier.' + id), art: () => art(id)})), label.textContent, shape,
            (id) => { input.value = DUTY[id]; input.dispatchEvent(new Event('change', {bubbles: true})); if (!isGroup) applyChoices([name]); }, undefined, 'icon:duty');
          input.addEventListener('input', () => r.update()); input.addEventListener('change', () => r.update());
          line.prepend(h('div', {class: 'eev-kind'}, r.row));
          line.classList.add('eev-input-stack');
        }
        if (name === 'mode' && Array.isArray(d.modeGroups)) {
          // waveform of a source: icon grid (several stored modes may share an icon: small buttons below choose among them); the stored mode is unchanged
          input.hidden = true;
          const wrap = h('div', {class: 'eev-kind'}), subRow = h('div', {class: 'eev-sub-row', role: 'radiogroup', 'aria-label': label.textContent});
          const styleInput = () => form.querySelector('[data-param="style"]');
          const groupNow = () => {
            const st = styleInput()?.value;
            return d.modeGroups.find((g) => g.modes.includes(input.value) && (g.tee ? st === 'tee' : !(st === 'tee' && input.value === 'dc'))) ?? d.modeGroups.find((g) => g.modes.includes(input.value));
          };
          const gLabel = (g) => (g.tee ? t('opt.mode.dcTee') : g.modes.length > 1 ? t('opt.mode.group.' + g.id) : optText(g.modes[0]));
          const art = (g) => {
            const ns = 'http://www.w3.org/2000/svg', span = h('span', {class: 'eev-kind-art'}), svg = document.createElementNS(ns, 'svg');
            svg.setAttribute('viewBox', '6 6 28 28'); svg.setAttribute('aria-hidden', 'true');
            if (!g.tee) { const c = document.createElementNS(ns, 'circle'); for (const [k, v] of Object.entries({cx: 20, cy: 20, r: 13.5, fill: 'none', stroke: 'currentColor'})) c.setAttribute(k, String(v)); svg.append(c); }
            const path = document.createElementNS(ns, 'path'); path.setAttribute('d', g.glyph); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); svg.append(path);
            span.append(svg); return span;
          };
          const setMode = (g, m) => {
            input.value = m;
            const st = styleInput(); if (st) st.value = g.tee ? 'tee' : 'circle';
            input.dispatchEvent(new Event('change', {bubbles: true}));
          };
          let subs = [];
          const updateSub = () => {
            const g = groupNow(); subRow.replaceChildren(); subs = [];
            subRow.hidden = !g || g.modes.length < 2;
            if (subRow.hidden) return;
            for (const m of g.modes) {
              const b = h('button', {type: 'button', class: 'eev-sub-opt', role: 'radio', 'data-mode': m, 'aria-checked': String(m === input.value), text: t('opt.mode.sub.' + g.sub[m])});
              b.addEventListener('click', () => { if (input.value !== m) setMode(g, m); updateSub(); });
              subRow.append(b); subs.push(b);
            }
          };
          const ids = d.modeGroups.map((g) => g.id), byId = new Map(d.modeGroups.map((g) => [g.id, g]));
          const r = iconRow(d.modeGroups.map((g) => ({id: g.id, label: gLabel(g), art: () => art(g)})), label.textContent, () => groupNow()?.id ?? '', (id) => {
            const g = byId.get(id), keep = g.modes.includes(input.value) && !g.tee ? input.value : g.modes[0];
            setMode(g, keep); updateSub();
          }, iconRowsOf(ids) ?? [ids], 'icon:mode');
          input.addEventListener('eev-linked', () => { r.update(); updateSub(); });
          updateSub();
          wrap.append(r.row, subRow); line.append(wrap);
        } else if (s.type === 'enum' && s.pictures && iconRowsOf(shownOptions)) {
          // a submodel's role='topology' or 'symbol': each option as the symbol this instance would have with it (its ports follow the choice), with its
          // name below; when every option draws the same symbol, the names alone. More options than the grid holds: the list stays
          input.hidden = true;
          const pic = (o) => { try { return typeof thumbnail === 'function' ? thumbnail(comp.type, 1, null, {...comp.params, [name]: o}) : null; } catch { return null; } };
          const pics = new Map(shownOptions.map((o) => [o, pic(o)]));
          const same = new Set([...pics.values()].map((x) => x?.outerHTML ?? '')).size < 2;
          const art = (o) => {
            const span = h('span', {class: 'eev-kind-pic'}), svg = same ? null : pics.get(o);
            if (svg) { const box = h('span', {class: 'eev-kind-art'}); box.append(svg); span.append(box); }
            span.append(h('span', {class: 'eev-kind-txt', text: optText(o)}));
            return span;
          };
          const r = iconRow(shownOptions.map((o) => ({id: o, label: optText(o), art: () => art(o)})), label.textContent, () => input.value,
            (o) => { input.value = o; input.dispatchEvent(new Event('change', {bubbles: true})); }, iconRowsOf(shownOptions), 'icon:' + name);
          input.addEventListener('eev-linked', () => r.update());
          const wrap = h('div', {class: 'eev-kind'}); wrap.append(r.row); line.append(wrap);
        } else if (isIconParam(name, comp)) {   // `thermal` stays a list: its options draw the same miniature
          input.hidden = true;
          const wrap = h('div', {class: 'eev-kind'});
          // voltmeter / ammeter: "with signal output" is a symbol of its own in the grid (the stored `output` flag follows it; no separate field)
          const METER_ICONS = {
            voltmeter: {ids: ['circle', 'circle-out', 'name', 'differential', 'differential-out', 'amplifier', 'signs'], rows: [['circle', 'circle-out', 'name'], ['differential', 'differential-out', 'amplifier', 'signs']]},
            ammeter: {ids: ['circle', 'circle-out', 'arrow', 'hall'], rows: [['circle', 'circle-out'], ['arrow', 'hall']]}
          };
          const meterIcons = METER_ICONS[comp.type] ?? null;
          const baseOf = (id) => id.replace(/-out$/, '');
          // the miniature IS the symbol the canvas draws: the type's own renderer with this style (and what the layout implies, descriptor.derive:
          // e.g. the sum layout sets its number of inputs and signs); the hand-written paths below are only the fallback when no renderer answers
          const realArt = (styleId) => {
            if (typeof thumbnail !== 'function') return null;
            try {
              const style = meterIcons ? baseOf(styleId) : styleId;
              let draft = {...comp.params, [name === 'angle' || name === 'poles' || name === 'op' || name === 'carrier' || (name === 'mode' && comp.type === 'unwrap') || (name === 'layout' && comp.type === 'integrator') ? name : 'symbolStyle']: style};
              if (meterIcons) draft.output = styleId.endsWith('-out');
              if (name === 'symbolStyle' && 'poles' in draft) draft.poles = '1';   // one pole shows the command choice; four would shrink it away
              const tdesc = registry.getType(comp.type);
              const dv = typeof tdesc?.derive === 'function' ? tdesc.derive(draft, 'symbolStyle') : null;
              if (dv?.set) draft = {...draft, ...dv.set};
              const svg = thumbnail(comp.type, 1, null, draft);
              if (!svg) return null;
              const span = h('span', {class: 'eev-kind-art'}); span.append(svg); return span;
            } catch { return null; }
          };
          const art = (styleId) => {
            const real = realArt(styleId); if (real) return real;
            const style = meterIcons ? baseOf(styleId) : styleId, withOut = meterIcons && styleId.endsWith('-out');
            const span = h('span', {class: 'eev-kind-art'}), ns = 'http://www.w3.org/2000/svg';
            const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
            svg.setAttribute('viewBox', meterIcons ? '0 0 60 30' : '0 0 60 20'); svg.setAttribute('aria-hidden', 'true');
            const paths = {
              rectangle: 'M0 10H15V3H45V17H15V10M45 10H60',
              zigzag: 'M0 10H10L14 1L19 19L24 1L29 19L34 1L39 19L45 10H60',
              'parallel-plates': 'M0 10H26M26 2V18M34 2V18M34 10H60',
              polarized: 'M0 10H26M26 2V18M34 2Q29 10 34 18M34 10H60M16 2V8M13 5H19',
              'air-core': 'M0 10H10C10 0 18 0 18 10C18 0 26 0 26 10C26 0 34 0 34 10C34 0 42 0 42 10H60',
              'iron-core': 'M0 10H10C10 0 18 0 18 10C18 0 26 0 26 10C26 0 34 0 34 10C34 0 42 0 42 10H60M10 1H42',
              'series-rl': 'M0 10H6C6 2 13 2 13 10C13 2 20 2 20 10C20 2 27 2 27 10C27 2 34 2 34 10H36L38 5L42 15L46 5L50 15L52 10H60',
              'series-rc': 'M0 10H14M14 2V18M22 2V18M22 10H30L33 5L37 15L41 5L45 15L48 10H60',
              'automatic-diode': 'M0 10H20M20 2V18L37 10Z M37 2V18 M37 10H60',
              'standard-diode': 'M0 10H20M20 2V18L37 10Z M37 2V18 M37 10H60',
              schottky: 'M0 10H20M20 2V18L37 10Z M37 2V18 M33 2H37 M37 18H41 M37 10H60',
              zener: 'M0 10H20M20 2V18L37 10Z M34 0L37 2V18L40 20 M37 10H60',
              tvs: 'M0 10H20M20 2V18L37 10Z M34 0L37 2V18L40 20 M37 10H60 M20 2L17 0M20 18L23 20'
              , 'opamp-marked': 'M0 5H16M0 15H16M16 1V19L45 10Z M45 10H60M19 5H25M22 2V8M19 15H25'
              , 'transistor-circle': 'M0 10H21M21 3V17M21 7L38 2M21 13L38 18M38 2V0M38 18V20M30 0A10 10 0 1 0 30 20A10 10 0 1 0 30 0'
              , 'transistor-no-circle': 'M0 10H21M21 3V17M21 7L38 2M21 13L38 18M38 2V0M38 18V20'
              , triangle: 'M0 10H18M18 1V19L42 10ZM42 10H60'                              // Gain (block-symbols.js styles)
              , square: 'M0 10H18M18 1H42V19H18ZM42 10H60'
              , box: 'M0 6H18M0 14H18M18 1H42V19H18ZM42 10H60M35 5H26L31 10L26 15H35'     // Sum: box with Σ
              , circle: 'M0 10H19M21 10A9 9 0 1 1 39 10A9 9 0 1 1 21 10M39 10H60M21 10L16 7.5V12.5Z'   // Sum: summing junction (2 inputs: left and below)
              , 'circle-tb': 'M30 0V3M30 17V20M25 10A5 5 0 1 1 35 10A5 5 0 1 1 25 10M35 10H60M0 10H0'        // Sum: 2 inputs, above and below
              , circle3: 'M0 10H19M30 0V1M30 19V20M21 10A9 9 0 1 1 39 10A9 9 0 1 1 21 10M39 10H60'           // Sum: 3 inputs
              , 'circle-sigma': 'M0 10H19M21 10A9 9 0 1 1 39 10A9 9 0 1 1 21 10M39 10H60M34 6H27L31 10L27 14H34' // Sum (FastSim): one vector input, Σ inside
            };
            const fet = 'M0 10H19M19 3V17M23 3V17M23 5H37V0M23 15H37V20';
            const circle = 'M30 0A10 10 0 1 0 30 20A10 10 0 1 0 30 0';
            // voltmeter (EEVL Spice and FastSim): its own miniatures, the same figures as editor/meter-symbols.js
            // circle: referred to ground (one lead, ground bars under it); differential: o--(V)--o between its two connection points
            const meter = {circle: 'M10 0V3M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M10 17V18M5 18H15M7 20H13', differential: 'M5 10H21M39 10H55M39 10A9 9 0 1 1 21 10A9 9 0 1 1 39 10M5 10A2 2 0 1 1 1 10A2 2 0 1 1 5 10M59 10A2 2 0 1 1 55 10A2 2 0 1 1 59 10', amplifier: 'M0 6H14M0 14H14M14 1L21 4V16L14 19ZM25 5V15L33 10ZM33 10H38',
              name: 'M0 14H24M12 14V13.2', signs: 'M4 4V20M10 3H16M13 0V6M10 17H16'};
            // ammeter (EEVL Spice and FastSim): circle with A, arrow on the wire, Hall oval around the wire with the arrow outside it
            const amm = {circle: 'M0 10H20M40 10H60M40 10A10 10 0 1 1 20 10A10 10 0 1 1 40 10', arrow: 'M0 10H60M26 5L34 10L26 15', hall: 'M0 10H60M30 2A3 8 0 1 1 30 18A3 8 0 1 1 30 2M38 6L44 10L38 14'};
            const d = comp.type === 'ammeter' ? amm[style] ?? '' : comp.type === 'voltmeter' ? meter[style] ?? '' : comp.type.includes('mosfet_transistor') && style.startsWith('transistor-') ? fet + (style === 'transistor-circle' ? circle : '') : paths[style] ?? '';
            path.setAttribute('d', d);
            if (comp.type === 'ammeter' && style !== 'hall') {   // the A of the circle, the italic signal name of the arrow
              const tx = document.createElementNS(ns, 'text');
              for (const [k, v] of Object.entries(style === 'circle' ? {x: 30, y: 14, 'font-size': 11, 'text-anchor': 'middle', fill: 'currentColor', stroke: 'none'} : {x: 38, y: 6, 'font-size': 10, 'font-style': 'italic', fill: 'currentColor', stroke: 'none'})) tx.setAttribute(k, String(v));
              tx.textContent = style === 'circle' ? 'A' : 'i'; svg.append(tx);
            }
            if (comp.type === 'voltmeter' && (style === 'circle' || style === 'differential')) {   // the V of the two circles
              const tx = document.createElementNS(ns, 'text');
              for (const [k, v] of Object.entries(style === 'circle' ? {x: 10, y: 13.5, 'font-size': 9} : {x: 30, y: 14, 'font-size': 11})) tx.setAttribute(k, String(v));
              for (const [k, v] of Object.entries({'text-anchor': 'middle', fill: 'currentColor', stroke: 'none'})) tx.setAttribute(k, v);
              tx.textContent = 'V'; svg.append(tx);
            }
            if (comp.type === 'voltmeter' && (style === 'name' || style === 'signs')) {   // the italic signal name of the two named styles
              const tx = document.createElementNS(ns, 'text');
              for (const [k, v] of Object.entries({x: style === 'name' ? 28 : 22, y: style === 'name' ? 10 : 13, 'font-size': 10, 'font-style': 'italic', fill: 'currentColor', stroke: 'none'})) tx.setAttribute(k, String(v));
              tx.textContent = 'v'; svg.append(tx);
            }
            if (withOut) {   // the signal pin: a stem with a filled square, to the right of the voltmeter circle, under the others
              const stub = document.createElementNS(ns, 'path'), sq = document.createElementNS(ns, 'path');
              const where = comp.type === 'voltmeter' && style === 'circle' ? ['M17 10H26', 'M26 8H30V12H26Z'] : comp.type === 'voltmeter' ? ['M30 19V25', 'M28 25H32V29H28Z'] : ['M30 20V26', 'M28 26H32V30H28Z'];
              stub.setAttribute('d', where[0]); sq.setAttribute('d', where[1]);
              for (const el of [stub, sq]) { el.setAttribute('fill', el === sq ? 'currentColor' : 'none'); el.setAttribute('stroke', 'currentColor'); svg.append(el); }
            }
            if (!d && svg.childNodes.length === 0) { span.append(h('span', {class: 'eev-kind-txt', text: optText(style)})); return span; }   // no miniature: its name
            path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); svg.append(path); span.append(svg); return span;
          };
          const outInput = () => form.querySelector('[data-param="output"]');
          const idNow = () => (meterIcons && outInput()?.checked && ['circle', 'differential'].includes(input.value) ? input.value + '-out' : input.value);
          const iconRows = meterIcons ? meterIcons.rows : iconRowsOf(shownOptions, ICON_ROW_GROUPS[comp.type]);
          if (iconRows) {   // few symbols (grid up to 2 x 4): every miniature visible, no list to open
            const pick = (o) => {
              if (meterIcons) { const ob = outInput(); if (ob) ob.checked = o.endsWith('-out'); }   // no event of its own: the style's change applies both in ONE step
              input.value = meterIcons ? baseOf(o) : o; input.dispatchEvent(new Event('change', {bubbles: true}));
            };
            const r = iconRow((meterIcons ? meterIcons.ids : shownOptions).map((o) => ({id: o, label: meterIcons && o.endsWith('-out') ? optText(baseOf(o)) + ' + ' + t('param.' + comp.type + '.output') : optText(o), art: () => art(o)})), label.textContent, meterIcons ? idNow : () => input.value, pick, iconRows, 'icon:' + name);
            input.addEventListener('eev-linked', () => r.update());   // a linked field set this style (linkFields)
            wrap.append(r.row); line.append(wrap);
          } else {
          const btn = h('button', {type: 'button', class: 'eev-kind-btn', 'aria-label': label.textContent, 'aria-haspopup': 'listbox', 'aria-expanded': 'false'});
          const list = h('ul', {class: 'eev-kind-list', role: 'listbox', 'aria-label': label.textContent, hidden: true});
          input.addEventListener('eev-linked', () => update());   // a linked field set this style (linkFields)
          function update() { btn.replaceChildren(art(input.value), h('span', {class: 'eev-kind-name', text: optText(input.value)})); for (const el of list.children) el.setAttribute('aria-selected', String(el.dataset.choice === input.value)); }
          for (const o of shownOptions) {
            const item = h('li', {class: 'eev-kind-item', role: 'option', tabindex: '-1', 'data-choice': o, 'aria-selected': String(o === input.value)}, art(o), h('span', {class: 'eev-kind-name', text: optText(o)}));
            item.addEventListener('click', () => { input.value = o; input.dispatchEvent(new Event('change', {bubbles: true})); update(); list.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); });
            item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.click(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); list.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (e.key === 'ArrowDown' ? item.nextElementSibling : item.previousElementSibling)?.focus(); } });
            list.append(item);
          }
          btn.addEventListener('click', () => { list.hidden = !list.hidden; btn.setAttribute('aria-expanded', String(!list.hidden)); if (!list.hidden) list.querySelector('[aria-selected="true"]')?.focus(); });
          wrap.addEventListener('focusout', (e) => { if (!wrap.contains(e.relatedTarget)) { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
          update(); wrap.append(btn, list); line.append(wrap);
          }
        }
        if (s.type === 'enum' && s.segmented) {
          // segmented control (e.g. Contínuo | Discreto): the options side by side in one bar, the chosen one filled (pressed); the hidden <select> stays the
          // field, so a click is a choice that applies at once, like the other choices of the inspector
          const bar = h('div', {class: 'eev-segmented', role: 'radiogroup', 'aria-label': label.textContent});
          const btns = shownOptions.map((o) => h('button', {type: 'button', role: 'radio', class: 'eev-seg-opt', 'data-choice': o, 'data-field': `seg:${name}:${o}`, text: optText(o)}));
          const sync = () => { for (const b of btns) { const on = b.dataset.choice === input.value; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; } };
          const pick = (o) => { if (input.value !== o) { input.value = o; input.dispatchEvent(new Event('change', {bubbles: true})); } sync(); };
          btns.forEach((b, i) => {
            b.addEventListener('click', () => pick(b.dataset.choice));
            b.addEventListener('keydown', (e) => {   // radio-group keys: moving is choosing
              const j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : null;
              if (j === null) return;
              e.preventDefault();
              const k = (j + btns.length) % btns.length;
              pick(btns[k].dataset.choice); btns[k].focus?.();
            });
          });
          input.addEventListener('change', sync); input.addEventListener('eev-linked', sync);
          input.hidden = true;
          bar.append(...btns); line.prepend(bar); sync();
        }
        const isValue = name === primary;
        if (!d.netLabel && !d.annotation && !d.drawing && !['symbolStyle', 'modelLevel', 'bjtModel'].includes(name) && !s.unique && s.unit !== 'px' && (!isGroup || isValue)) {
          showParam = h('input', {type: 'checkbox', class: 'eev-show-param', checked: isValue ? displayOf(comp).value : displayOf(comp).params[name] === true, title: t(isValue ? 'inspector.showValue' : 'inspector.showParam'), 'aria-label': t(isValue ? 'inspector.showValue' : 'inspector.showParam') + ': ' + label.textContent});
          showParam.dataset.field = isValue ? 'show-value' : 'show-param-' + name;
          line.append(showParam);
          if (isValue) { showValue = showParam; showParam = null; }
        }
        row = h('div', {class: 'eev-field'}, label, line, err);
      }
      if (name === 'style' && d.modeGroups?.some((g) => g.tee)) row.hidden = true;
      if (name === 'output' && (comp.type === 'voltmeter' || comp.type === 'ammeter')) row.hidden = true;   // the signal output is chosen by the symbol icon   // the T / circle of the grounded source is chosen by its own waveform icon
      form.append(row);
      if (!isGroup && typeof d.fieldHint === 'function') {   // small computed text under the field (e.g. fs and ωs under Ts), redrawn as the field is typed
        const hint = h('p', {class: 'eev-field-hint eev-field-computed', 'aria-live': 'polite'});
        const update = () => { const params = {...comp.params}; for (const [key, field] of fields) params[key] = field.input.value; const text = d.fieldHint(name, input.value, params); hint.textContent = text ?? ''; hint.hidden = !text; };
        fieldHintUpdates.push(update);
        input.addEventListener('input', update); input.addEventListener('change', update); update(); row.append(hint);
      }
      if (!isGroup && typeof paramOrigin === 'function' && !['enum', 'boolean'].includes(s.type)) {   // where the names written in the field are defined, with their value now ("Vdc → 48 V") and a button to the definition
        const origin = h('p', {class: 'eev-field-origin', 'aria-live': 'polite'});
        const update = () => {
          origin.replaceChildren();
          let items = []; try { items = paramOrigin(comp, name, input.value) ?? []; } catch { items = []; }
          for (const it of items) {
            const item = h('span', {class: 'eev-origin-item'}, h('span', {class: 'eev-origin-text', text: it.text}), h('span', {class: 'eev-origin-src', text: ` (${it.source})`}));
            if (it.go) { const b = h('button', {type: 'button', class: 'ce-btn eev-origin-go', title: t('inspector.goToDefinition', {name: it.name}), 'aria-label': t('inspector.goToDefinition', {name: it.name}), text: '↗'}); b.addEventListener('click', () => it.go()); item.append(' ', b); }
            origin.append(item);
          }
          origin.hidden = !items.length;
        };
        originUpdates.push(update);
        input.addEventListener('input', update); input.addEventListener('change', update); update(); row.append(origin);
      }
      if (name === 'symbolStyle' && comp.type === 'diode') row.append(h('p', {class: 'eev-field-hint', text: t('inspector.diodeSymbolHint')}));
      if (name === 'symbolStyle' && (comp.type === 'capacitor' || comp.type === 'inductor')) row.append(h('p', {class: 'eev-field-hint', text: t('inspector.idealSymbolHint')}));
      if (name === 'symbolStyle' && comp.type === 'voltmeter') row.append(h('p', {class: 'eev-field-hint', text: t('inspector.voltmeterSymbolHint')}));
      if (name === 'symbolStyle' && comp.type === 'ammeter') row.append(h('p', {class: 'eev-field-hint', text: t('inspector.ammeterSymbolHint')}));
      if (name === 'symbolStyle' && (comp.type === 'vcontrolled' || comp.type === 'icontrolled')) row.append(h('p', {class: 'eev-field-hint', text: t('inspector.controlledSymbolHint')}));
      if (choices) row.append(choices);
      if (name === 'signHeight' && comp.type === 'voltmeter') row.append(h('p', {class: 'eev-field-hint', text: t('inspector.signHeightHint')}));
      if (name === 'symbolStyle' && d.category) row.append(h('p', {class: 'eev-field-hint', text: t(comp.type === 'math_sum' ? 'inspector.sumSymbolHint' : 'inspector.blockSymbolHint')}));
      if (name === 'modelLevel' && comp.type === 'diode') {
        const hint = h('p', {class:'eev-field-hint', text:t('inspector.simpleDiodeHint')});
        const update = () => { hint.hidden = input.value !== 'simple-diode'; };
        input.addEventListener('change', update); update(); row.append(hint);
      }
      if (name === 'form' && comp.type === 'math_delay') {
        // lag1: monotone first-order lag (gate delay); Padé: warning about the undershoot / feedthrough on edges
        const hint = h('p', {class: 'eev-field-hint'});
        const update = () => { hint.textContent = t(input.value === 'lag1' ? 'inspector.delayLagHint' : 'inspector.delayPadeHint'); };
        input.addEventListener('change', update); update(); row.append(hint);
      }
      if (name === 'kind' && (comp.type === 'logic_latch' || comp.type === 'logic_flipflop')) {
        // transition function of the chosen kind, and what the block is (analog approximation, generated .subckt, Q0 as .nodeset)
        const hint = h('p', {class: 'eev-field-hint'});
        const update = () => { hint.textContent = `${t(`inspector.seqKind.${comp.type}.${input.value}`)} ${t('inspector.seqHint')}`; };
        input.addEventListener('change', update); update(); row.append(hint);   // one paragraph: two hints would take two grid cells
      }
      if (name === 'kind' && comp.type === 'power_controller') {
        // what to wire around the chosen converter stage, and what the block is (averaged model, generated .subckt)
        const hint = h('p', {class: 'eev-field-hint'});
        const update = () => { hint.textContent = `${t(`inspector.pwrKind.${input.value}`)} ${t('inspector.pwrHint')}`; };
        input.addEventListener('change', update); update(); row.append(hint);
      }
      if (name === 'vs' && d.category === 'logic') row.append(h('p', {class: 'eev-field-hint', text: t('inspector.logicVsHint')}));
      if (name === 'bjtModel' || (name === 'modelLevel' && comp.type.includes('mosfet_transistor'))) {
        const bjt = name === 'bjtModel', target = bjt ? 'laboratory' : 'fet-laboratory';
        const hint = h('p', {class: 'eev-field-hint', text: t(bjt ? 'inspector.bjtLabModelHint' : 'inspector.fetLabModelHint')});
        const syncHint = () => { hint.hidden = input.value !== target; };
        input.addEventListener('change', syncHint); syncHint(); row.append(hint);
      }
      const entry = {s, input, err, row, showParam, original: value, active: true, group: isGroup, edited: false, shown: s.type === 'boolean' ? input.checked : input.value};
      fields.set(name, entry);
      input.addEventListener('input', () => { if (s.type !== 'enum' && s.type !== 'boolean') entry.edited = true; if (validateOne(name).ok) linkFields(name); });
      if (name === d.netLabel?.param) label.textContent = t('inspector.name');
      if (s.type === 'enum' || s.type === 'boolean') input.addEventListener('change', () => { updateVisibility(); const linked = linkFields(name); if (!isGroup) applyChoices(linked); });   // a choice applies at once
      else if (controlsWhen(sd, s, name) || conditionUses(sd, name)) input.addEventListener('input', updateVisibility);
    }
    for (const name of groupNames) addField(grp.vd, grp.vparams, name, true);
    if (grp) form.append(buildPlacement(comp, grp));
    // a title before each group of a type that groups its parameters (a submodel's param(group=)); it hides with the last of its fields
    groupTitles = [];
    let lastGroup;
    for (const name of ownNames) {
      const g = d.params[name].group;
      if (g && g !== lastGroup) { const title = h('h4', {class: 'eev-param-group', text: g}); form.append(title); groupTitles.push({title, names: []}); }
      if (g) groupTitles.at(-1).names.push(name);
      lastGroup = g;
      addField(d, comp.params, name, false);
    }
    for (const field of fields.values()) field.input.addEventListener('change', () => fieldHintUpdates.forEach(update => update()));
    fieldHintUpdates.forEach(update => update());
    originUpdates.forEach(update => update());
    if (extraPanel) {   // panel of the host for the type (e.g. the equations and the energy graphs of the FastSim's transistors), redrawn as the fields change
      const get = (n) => { const f = fields.get(n); return f ? rawOf(f) : undefined; };
      const subscribe = (cb) => { for (const f of fields.values()) { f.input.addEventListener('input', cb); f.input.addEventListener('change', cb); } };
      const set = (n, v) => { const f = fields.get(n); if (f) { f.input.value = String(v); f.input.dispatchEvent(new Event('change', {bubbles: true})); } };   // writes a field as if typed (the inspector applies it)
      const fieldLine = (n) => fields.get(n)?.row.querySelector('.eev-input-line');   // the input row of a field (the host may add a button beside it)
      const panel = extraPanel(comp, {h, t, get, set, fieldLine, apply: () => applyAll(), subscribe});
      if (panel) form.append(panel);
    }
    if (comp.type === 'opamp_no_power' && showOpampBode) {
      const button = h('button', {type:'button', class:'eev-btn', text:t('inspector.opampBode')});
      const hint = h('p', {class:'eev-field-hint', text:t('inspector.opampGbwHint')});
      const model = fields.get('modelLevel').input;
      const update = () => { button.hidden = hint.hidden = !['gbw-opamp', 'basic-opamp', 'detailed-opamp'].includes(model.value); };
      model.addEventListener('change', update); update();
      button.addEventListener('click', () => {
        const gain=validateOne('gain'),gbw=validateOne('gbw');
        if (gain.ok && gbw.ok) showOpampBode({gain:gain.value,gbw:gbw.value,name:comp.id});
      });
      form.append(button,hint);
    }
    const fmOf = folderModelOf?.(comp.type) ?? null;   // diode / BJT / MOSFET: a model taken from a file of the folder
    if (fmOf && getFolderDiodeModels && validateFolderDiode) {
      folderFm = fmOf;
      folderModels = (getFolderDiodeModels(fmOf.kind) ?? []).filter((model) => validateFolderDiode(comp.id, model).ok);
      const id = `eev-library-${comp.id}`;
      folderSelect = h('select', {id, 'aria-label': t('inspector.folderDiode')});
      folderSelect.dataset.field = 'folder-diode-selection';
      folderSelect.append(h('option', {value: '', text: t('inspector.folderDiodeChoose')}));
      folderModels.forEach((model, index) => folderSelect.append(h('option', {value: String(index + 1), text: `${model.name} — ${model.path}`, selected: model.name.toLowerCase() === String(comp.params.libraryModel).toLowerCase() && model.path.split('/').pop().toLowerCase() === String(comp.params.libraryFile).toLowerCase()})));
      folderRow = h('div', {class:'eev-field'}, h('label', {for:id, text:t('inspector.folderDiode')}), folderSelect, h('p', {class:'eev-field-hint', text:t('inspector.folderDiodeHint')}));
      if (typeof searchFolder === 'function') {   // "Buscar na pasta…": the folder dialog filtered to diodes; the pick becomes this diode's folder model
        const find = h('button', {type: 'button', class: 'eev-btn', text: t('inspector.folderSearch')});
        find.addEventListener('click', () => searchFolder({kind: fmOf.kind, pick: (item) => {
          const at = folderModels.findIndex((m) => m.name.toLowerCase() === item.name.toLowerCase() && m.path === item.path);
          if (at < 0) return {ok: false, message: t('inspector.folderDiodeRequired')};
          folderSelect.value = String(at + 1);
          const level = fields.get(fmOf.key)?.input; if (level) { level.value = fmOf.level; level.dispatchEvent(new Event('change', {bubbles: true})); }
          folderSelect.dispatchEvent(new Event('change', {bubbles: true}));
          return applyAll() ? {ok: true} : {ok: false, message: t('inspector.folderDiodeRequired')};   // the pick goes into the component at once (no need for Apply)
        }}));
        folderRow.insertBefore(find, folderRow.querySelector('p'));
      }
      form.append(folderRow);
    }
    if (typeof searchModel === 'function' && ['diode', 'igbt', 'mosfet'].includes(comp.type)) {   // FastSim (the only app that passes searchModel): a model file of the folder fills this block's parameters
      const find = h('button', {type: 'button', class: 'eev-btn', text: t('inspector.folderSearch')});
      find.addEventListener('click', () => searchModel(comp.id, comp.type));
      form.append(find, h('p', {class: 'eev-field-hint', text: t('inspector.folderModelHint')}));
    }
    if (['npn_bipolar_transistor', 'pnp_bipolar_transistor', 'n_channel_e_mosfet_transistor', 'p_channel_e_mosfet_transistor'].includes(comp.type)) {
      const lab = comp.type.includes('bipolar') ? 'bjt-lab' : 'fet-lab';
      const href = new URL(`../../../../simulators/analog-electronics/${lab}/index.html`, import.meta.url).href;
      form.append(h('a', {class: 'eev-btn', href, target: '_blank', rel: 'noopener', text: t('inspector.transistorLab')}),
        h('p', {class: 'eev-field-hint', text: t('inspector.transistorLabHint')}));
    }
    if (!d.netLabel && !d.annotation && !d.fixedLabel) {   // where the name / value / shown parameters go
      const pid = `eev-labelpos-${comp.id}`, sel = h('select', {id: pid});
      for (const o of LABEL_POSITIONS) sel.append(h('option', {value: o, text: t('inspector.pos.' + o), selected: o === displayOf(comp).pos}));
      sel.dataset.field = 'label-pos';
      posField = sel;
      form.append(h('div', {class: 'eev-field'}, h('label', {for: pid, text: t('inspector.labelPos')}), sel));
    }
    // "show name / value / parameter" boxes, the label position and the placement of coupled windings are choices too: they apply at once
    for (const el of [showName, showValue, posField, ...[...fields.values()].map((f) => f.showParam), ...placeRows.flatMap((r) => [r.sel, r.mir])]) el?.addEventListener('change', () => applyChoices());
    // OK (and Enter, the form's first submit button) applies and closes when everything was accepted; Apply applies and keeps the form open.
    // With an error both keep the form open on the field to fix.
    const ok = h('button', {type: 'submit', class: 'eev-btn eev-primary', text: t('inspector.ok')});
    ok.dataset.action = 'ok';
    const apply = h('button', {type: 'submit', class: 'eev-btn', text: t('inspector.apply')});
    apply.dataset.action = 'apply';
    const close = h('button', {type: 'button', class: 'eev-btn', text: t('inspector.close')});
    close.dataset.action = 'close';
    close.addEventListener('click', () => closeInspector());
    let help = null;
    if (typeof helpUrl === 'function' && helpUrl(comp)) {
      help = h('button', {type: 'button', class: 'eev-btn eev-help', text: t('inspector.help')});
      help.dataset.action = 'help';
      help.addEventListener('click', () => { const live = doc.getComponent(comp.id), url = live && helpUrl(live); if (url) openHelp(url, {t, opener: help}); });
    }
    form.append(h('div', {class: 'eev-actions'}, help, ok, apply, close));
    form.addEventListener('submit', async (e) => { e.preventDefault(); const closing = e.submitter !== apply; if (await applyMeasured(closing) && closing) closeInspector(); });
    root.append(form);
    updateVisibility();
  }
  /**
   * One menu with every kind of the family (e.g. transformer of 2 to 6 windings, 2 to 4 separate coupled inductors, common-mode choke), each with its miniature
   * and name. It is the same menu for a transformer and for the inductors of a coupled group: choosing converts the whole thing, keeping the wires.
   */
  function buildMenu(comp, d, grp) {
    const g = d.link?.group, owner = d.variants ? d : g ? registry.getType(g.typeFor(2)) : null, v = owner?.variants;
    if (!v || (g && !grp)) return null;
    const entries = [];
    for (const o of v.options) entries.push({id: 't:' + o.type, kind: 'transformer', label: o.labelKey ? t(o.labelKey) : t('inspector.menu.windings', {n: o.value}), thumb: () => thumbnail(o.type)});
    if (v.split) {
      for (const n of v.split.counts) entries.push({id: 's:' + n, kind: 'coupled', label: t('inspector.menu.coupled', {n}), thumb: () => thumbnail(v.split.type, n)});
      if (v.split.type === 'cinductor' && owner.ports.length === 4) entries.push({id: 'choke', kind: 'emi', label: t('inspector.menu.choke'), thumb: () => thumbnail(v.split.type, 2, 'choke')});
    }
    const now = grp ? (grp.ids.length === 2 && comp.params.linkStyle === 'z' ? 'choke' : 's:' + grp.ids.length) : 't:' + comp.type;
    const mid = `eev-variant-${comp.id}`, wrap = h('div', {class: 'eev-field eev-kind'}), cur = entries.find((e) => e.id === now) ?? entries[0];
    const art = (e) => { const span = h('span', {class: 'eev-kind-art'}); try { if (thumbnail) span.append(thumbnail === undefined ? '' : e.thumb()); } catch { /* name only */ } return span; };
    // the whole family decides (the 2-winding kind also offers the choke), so the picker keeps one form while converting between its kinds
    const family = v.options.length + (v.split ? v.split.counts.length + (v.split.type === 'cinductor' ? 1 : 0) : 0);
    if (family <= ICON_ROW_MAX && iconRowsOf(entries.map((e) => e.id))) {   // few kinds: every miniature visible (the same rule as the symbol styles)
      const r = iconRow(entries.map((e) => ({id: e.id, label: e.label, art: () => art(e)})), t('inspector.menu.title'), () => cur.id, (id) => choose(comp, grp, id));
      r.row.id = mid; r.row.dataset.field = 'variant';
      wrap.append(h('span', {class: 'eev-kind-label', text: t('inspector.menu.label')}), r.row);
      return wrap;
    }
    const btn = h('button', {type: 'button', id: mid, class: 'eev-kind-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', title: t('inspector.menu.title')}, art(cur), h('span', {class: 'eev-kind-name', text: cur.label}), h('span', {class: 'eev-kind-caret', 'aria-hidden': 'true', text: '▾'}));
    btn.dataset.field = 'variant';
    const list = h('ul', {class: 'eev-kind-list', role: 'listbox', 'aria-label': t('inspector.menu.title'), hidden: true}), opts = [];
    let lastKind = null;
    const groupLabel = {transformer: t('inspector.menu.group.transformer'), coupled: t('inspector.menu.group.coupled'), emi: t('inspector.menu.group.emi')};
    for (const e of entries) {
      if (e.kind !== lastKind) { list.append(h('li', {class: 'eev-kind-group', role: 'presentation', text: groupLabel[e.kind]})); lastKind = e.kind; }
      const li = h('li', {class: 'eev-kind-item', role: 'option', tabindex: '-1', 'aria-selected': String(e.id === cur.id), 'data-choice': e.id}, art(e), h('span', {class: 'eev-kind-name', text: e.label}));
      opts.push(li); list.append(li);
      li.addEventListener('click', () => { open(false); btn.focus(); if (e.id !== cur.id) choose(comp, grp, e.id); });
      li.addEventListener('keydown', (ev) => {
        const i = opts.indexOf(li);
        if (ev.key === 'ArrowDown') { ev.preventDefault(); opts[Math.min(opts.length - 1, i + 1)].focus(); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); opts[Math.max(0, i - 1)].focus(); }
        else if (ev.key === 'Home') { ev.preventDefault(); opts[0].focus(); }
        else if (ev.key === 'End') { ev.preventDefault(); opts[opts.length - 1].focus(); }
        else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); li.click(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); open(false); btn.focus(); }
      });
    }
    function open(on) { list.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) (opts.find((o) => o.getAttribute('aria-selected') === 'true') ?? opts[0]).focus(); }
    btn.addEventListener('click', () => open(list.hidden));
    btn.addEventListener('keydown', (ev) => { if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); open(true); } else if (ev.key === 'Escape' && !list.hidden) { ev.preventDefault(); ev.stopPropagation(); open(false); } });
    wrap.addEventListener('focusout', (ev) => { if (!list.hidden && !wrap.contains(ev.relatedTarget)) open(false); });
    wrap.append(h('label', {for: mid, text: t('inspector.menu.label')}), btn, list);
    return wrap;
  }
  /** Chosen entry of the menu: [join the group into the equivalent transformer], then convert it or split it, all in ONE undoable step; the inspector follows the result. */
  function choose(comp, grp, key) {
    let ids = [comp.id];
    applying = true;
    try {
      stack.transaction(t('inspector.menu.undo'), (s) => {
        let id = comp.id;
        if (grp) id = s.joinSeparate(id);
        const type = doc.getComponent(id).type;
        if (key.startsWith('t:')) { if (key.slice(2) !== type) s.convertComponentType(id, key.slice(2)); ids = [id]; }
        else if (key === 'choke') ids = s.splitIntoSeparate(id, 2, 'choke');
        else ids = s.splitIntoSeparate(id, Number(key.slice(2)));
      });
    } catch (e) { applying = false; onMessage(e.message, 'error'); render(); return; }
    applying = false;
    onMessage(key === 'choke' ? t('inspector.chokeDone') : key.startsWith('s:') ? t('inspector.splitDone', {n: key.slice(2)}) : t('inspector.menu.done'));
    if (onSelect) onSelect(ids); else { current = ids[0]; render(); }
  }
  /** Model level (descriptor.levels) as a list with explicit names: choosing converts the type and / or writes its parameters, in ONE undoable step. */
  function buildLevels(comp, d) {
    const id = `eev-level-${comp.id}`, match = (o) => o.type === comp.type && Object.entries(o.set ?? {}).every(([k, v]) => comp.params[k] === v);
    const sel = h('select', {id});
    for (const o of d.levels) sel.append(h('option', {value: o.id, text: t(o.labelKey), selected: match(o)}));
    sel.dataset.field = 'model-level';
    sel.addEventListener('change', () => {
      const o = d.levels.find((x) => x.id === sel.value);
      applying = true;
      try {
        stack.transaction(t('inspector.menu.undo'), (s) => {
          if (o.type !== comp.type) {
            const carry = o.carry?.(comp.type, comp.params) ?? {};
            s.convertComponentType(comp.id, o.type);
            for (const [k, v] of Object.entries(carry)) s.setParam(comp.id, k, v);
          }
          for (const [k, v] of Object.entries(o.set ?? {})) s.setParam(comp.id, k, v);
        });
      } catch (e) { applying = false; onMessage(e.message, 'error'); render(); return; }
      applying = false;
      if (onSelect) onSelect([comp.id]); else { current = comp.id; render(); }
    });
    return h('div', {class: 'eev-field'}, h('label', {for: id, text: t('param.level')}), sel);
  }
  /** Rotation and mirroring of each inductor of a coupled group: each one is placed on its own. */
  function buildPlacement(comp, grp) {
    const box = h('fieldset', {class: 'eev-placement'}, h('legend', {text: t('inspector.placement')}));
    grp.members.forEach((m, j) => {
      const rid = `eev-place-${comp.id}-${m.id}`, rot = ((m.rotation ?? 0) % 360 + 360) % 360;
      const sel = h('select', {id: rid + '-rot', 'aria-label': t('inspector.placeRotation', {j: j + 1})});
      for (const r of [0, 90, 180, 270]) sel.append(h('option', {value: String(r), text: `${r}°`, selected: r === rot}));
      sel.dataset.field = 'place-rot-' + m.id;
      const mir = h('input', {type: 'checkbox', id: rid + '-mir', checked: !!m.mirror});
      mir.dataset.field = 'place-mirror-' + m.id;
      box.append(h('div', {class: 'eev-place-row', 'data-current': String(m.id === comp.id)}, h('span', {class: 'eev-place-name', text: t('inspector.placeWinding', {j: j + 1, id: m.id})}), h('label', {class: 'eev-place-rot', for: rid + '-rot', text: t('inspector.rotation') + ' '}, sel),
        h('label', {class: 'eev-place-mir', for: rid + '-mir'}, mir, ' ' + t('inspector.mirror'))));
      placeRows.push({id: m.id, sel, mir, rot, mirror: !!m.mirror});
    });
    return box;
  }
  function closeInspector() { hide(); onMessage(null); container.dispatchEvent(new CustomEvent('eev-inspector-close', {bubbles: true})); }
  /** Component as it would be with the selectors' current values (not yet applied); `group`: the equivalent transformer of a coupled group. */
  const controlsWhen = (d, s, name) => s.type === 'integer' && Object.values(d?.params ?? {}).some((q) => q.when && name in q.when);
  /** A field named in a condition the host evaluates (`whenExpr`): typing in it shows or hides the others as it goes. */
  const conditionUses = (d, name) => Object.values(d?.params ?? {}).some((q) => typeof q.whenExpr === 'string' && new RegExp(`(^|[^\\w.])${name}(?![\\w])`).test(q.whenExpr));
  function draftComponent(group = false) {
    const comp = doc.getComponent(current), grp = group ? groupOf(comp) : null;
    const params = {...(grp ? grp.vparams : comp.params)};
    for (const [name, f] of fields) if (!!f.group === !!grp && (f.s.type === 'enum' || f.s.type === 'boolean' || (!grp && conditionUses(registry.getType(comp.type), name)))) params[name] = rawOf(f);
    for (const [name, f] of fields) if (!!f.group === !!grp && controlsWhen(registry.getType(comp.type), f.s, name)) {   // a count that shows fields (e.g. outputs -> one equation each)
      const n = Number(rawOf(f));
      if (Number.isInteger(n) && n >= f.s.min && n <= f.s.max) params[name] = n;
    }
    return grp ? {...comp, type: grp.vd.type, params} : {...comp, params};
  }
  // without an adapter rule (FastSim), a field follows the `when` of its schema (e.g. the voltmeter's fields of each symbol style)
  const activeOf = (c, name) => (paramActive ? paramActive(c, name) : paramActiveByWhen(registry.getType(c.type), c.params, name));
  function updateVisibility() {
    if (!current) return;
    const draft = draftComponent(false), gdraft = fields.size && [...fields.values()].some((f) => f.group) ? draftComponent(true) : null;
    if (folderRow) folderRow.hidden = !folderFm || draft.params[folderFm.key] !== folderFm.level;
    for (const [name, f] of fields) {
      f.active = activeOf(f.group ? gdraft : draft, name);
      f.row.hidden = !f.active;
      if ((name === 'output' && (draft.type === 'voltmeter' || draft.type === 'ammeter')) || (name === 'style' && registry.getType(draft.type).modeGroups?.some((g) => g.tee))) f.row.hidden = true;   // chosen by the symbol / waveform icon
      if (draft.type === 'diode' && ['is','n','cjo','vj','m','tt','bv','ibv'].includes(name)) {
        if (['simple-diode', 'ideal-diode'].includes(draft.params.modelLevel)) f.row.hidden = true;
        f.input.disabled = draft.params.modelLevel === 'folder-diode';
      } else if (folderFm?.params.includes(name)) f.input.disabled = draft.params[folderFm.key] === folderFm.level;   // BJT / MOSFET: these values belong to the model of the file
      if (!f.active) { f.err.textContent = ''; f.input.setAttribute('aria-invalid', 'false'); }
    }
    for (const g of groupTitles) g.title.hidden = g.names.every((n) => fields.get(n)?.row.hidden);
  }
  /** Linked parameters of the type (descriptor.derive): the fields that follow the one just edited are filled in right away, before Apply. */
  function linkFields(changed) {
    const comp = current && doc.getComponent(current), grp = comp && groupOf(comp), d = comp && registry.getType(comp.type);
    const own = fields.get(changed), inGroup = !!own?.group, src = inGroup ? grp?.vd : d, touched = [];
    if (!src?.derive) return touched;
    const draft = {...(inGroup ? grp.vparams : comp.params)};
    for (const [name, f] of fields) {
      if (!!f.group !== inGroup) continue;
      if (f.s.type === 'enum' || f.s.type === 'boolean') { draft[name] = rawOf(f); continue; }
      if (f.s.type === 'string') { draft[name] = rawOf(f); continue; }
      const r = parseField(f.s, rawOf(f), numbers);
      if (r.ok && r.value !== undefined) draft[name] = r.value;
    }
    const out = src.derive(draft, changed) ?? {};
    if (out.error) { if (own) fieldError(own, out.key && t(out.key, out.args) !== out.key ? t(out.key, out.args) : out.error); return touched; }
    for (const [name, v] of Object.entries(out.set ?? {})) {
      const f = fields.get(name);
      if (!f || name === changed || !!f.group !== inGroup) continue;
      f.input.value = f.s.type === 'string' || f.s.type === 'enum' ? String(v) : (() => { try { return numbers?.format ? numbers.format(v) : String(v); } catch { return String(v); } })();
      if (f.s.type === 'enum') f.input.dispatchEvent(new Event('eev-linked'));
      fieldError(f, '');
      touched.push(name);
    }
    return touched;   // the fields that followed `changed`: a choice applies them with itself
  }
  const rawOf = (f) => f.s.type === 'boolean' ? f.input.checked : f.input.value;
  function validateOne(name) {
    const f = fields.get(name), r = parseField(f.s, rawOf(f), numbers);
    f.err.textContent = r.ok ? '' : t(r.key, r.params);
    f.input.setAttribute('aria-invalid', r.ok ? 'false' : 'true');
    return r;
  }
  /** Parameters chosen by a row of icons (the type's variant): their option name follows the type name in the title. */
  const isIconParam = (name, comp) => (name === 'symbolStyle' || name === 'poles' || (name === 'angle' && comp.type === 'gearbox') || (name === 'op' && comp.type === 'logic') || (name === 'carrier' && comp.type === 'pwm') || (name === 'mode' && comp.type === 'unwrap') || (name === 'layout' && comp.type === 'integrator'));
  /** Title text: `<id> · <type>`, plus ` — <option>` of the icon-chosen parameter when that option has a translated name. */
  function titleOf(comp, d, typeLabel) {
    if (d.netLabel || d.annotation) return typeLabel;
    const name = Object.keys(d.params ?? {}).find((k) => isIconParam(k, comp) && k !== 'angle');
    const raw = name === undefined ? undefined : comp.params?.[name] ?? d.params[name]?.default, v = raw === undefined ? undefined : String(raw);
    const key = v === undefined ? null : [`opt.${comp.type}.${v}`, `opt.${name}.${v}`, 'opt.' + v].find((k) => t(k) !== k);
    return `${comp.id} · ${typeLabel}${key ? ` — ${t(key)}` : ''}`;
  }
  function fieldError(f, text) { f.err.textContent = text; f.input.setAttribute('aria-invalid', text ? 'true' : 'false'); }
  /** Translated, explicit message for a refused rename / name; falls back to the model's own text. */
  function refusal(e, comp, d, name) {
    const key = 'inspector.err.' + e.code;
    const typeLabel = t('type.' + comp.type) === 'type.' + comp.type ? d.label : t('type.' + comp.type);
    const text = t(key, {name: e.details?.name ?? e.details?.id ?? name ?? '', type: typeLabel, existing: e.details?.existing ?? ''});
    return text === key ? e.message : text;
  }
  /**
   * Choices apply at once: the enum / boolean fields that differ from the stored value (the one just chosen, what it linked, e.g. the meter's output flag
   * that goes with its symbol), the `names` given (a stepped integer, the fields `derive` filled in), the "show" boxes, the label position and the placement.
   * Typed fields keep waiting for OK / Apply, whatever they hold. One undo step. `soft` (a stepped integer): a refusal leaves the stepped value in its field, with the
   * reason, for the user to complete (e.g. the signs of a Sum with one more input) and Apply; otherwise a refused choice goes back to the stored value.
   */
  function applyChoices(names = [], soft = false) {
    const comp = current && doc.getComponent(current);
    if (!comp) return false;
    const only = new Set(names.filter((n) => fields.get(n) && !fields.get(n).group));
    for (const [name, f] of fields) {
      if (f.group || !f.active || (f.s.type !== 'enum' && f.s.type !== 'boolean')) continue;
      if (f.s.type === 'boolean' ? rawOf(f) !== (f.original === true) : rawOf(f) !== f.original) only.add(name);
    }
    // the model of a folder file needs the file's own pick (applyAll / OK): until then the level only waits
    if (folderFm && only.has(folderFm.key) && rawOf(fields.get(folderFm.key)) === folderFm.level && comp.params[folderFm.key] !== folderFm.level) only.delete(folderFm.key);
    return applyAll(only, soft);
  }
  /** `only`: a Set of parameter names = apply just those (plus the display flags and the placement) at once, the other fields untouched; null = everything (OK / Apply). */
  let measurementRequest = 0;
  async function applyMeasured(closing = true) {
    const id = current, comp = doc.getComponent(id), text = textField?.value.trim() ?? '';
    const request = ++measurementRequest;
    if (!comp) return false;
    let metrics = null;
    if (text && text !== displayOf(comp).text) {
      try {
        const d = registry.getType(comp.type);
        const maxWidth = d.displayMaxWidth?.(comp.params) ?? DISPLAY_MAX_WIDTH;
        metrics = await measureDisplayLabel(text, {maxWidth});
      } catch (e) {
        if (current === id && request === measurementRequest) onMessage(e.message || 'Não foi possível medir o texto.', 'error');
        return false;
      }
    }
    if (current !== id || request !== measurementRequest || (textField?.value.trim() ?? '') !== text) return false;
    return applyAll(null, false, closing, metrics);
  }
  function applyAll(only = null, soft = false, closing = true, metrics = null) {   // closing: OK (leaves the window) also requires the pending fields (a required name left empty); a choice or Apply does not
    const comp = doc.getComponent(current);
    if (!comp) return false;
    if (only === null && !metrics && textField?.value.trim() && textField.value.trim() !== displayOf(comp).text) {
      applyMeasured(closing);
      return false;
    }
    const now = only !== null;   // a choice: only what it touched is validated and applied, the form is rebuilt keeping what was typed elsewhere
    const refuse = (message, name) => {   // a refused choice goes back to the stored value (what the canvas shows), with the reason in the field and the status line
      if (soft) { if (name && fields.get(name)) fieldError(fields.get(name), message); onMessage(message, 'error'); return false; }
      rebuild(true, only);
      if (name && fields.get(name)) fieldError(fields.get(name), message);
      onMessage(message, 'error');
      return false;
    };
    const d = registry.getType(comp.type), grp = groupOf(comp);
    const changes = [], gvals = {};
    const exprCfg = numbers?.expressions, nextExprs = exprCfg ? exprCfg.read(comp.params[exprCfg.param]) : {};
    let bad = null;
    if (!now && folderSelect && folderFm && fields.get(folderFm.key)?.input.value === folderFm.level) {
      const selected = folderModels[Number(folderSelect.value) - 1];
      if (!selected) { onMessage(t('inspector.folderDiodeRequired'), 'error'); folderSelect.focus(); return false; }
      const validation = validateFolderDiode(comp.id, selected);
      if (!validation.ok) { onMessage(validation.diagnostics?.[0]?.message ?? t('inspector.folderDiodeRequired'), 'error'); folderSelect.focus(); return false; }
      const file = selected.path.split('/').pop();
      if (comp.params.libraryFile !== file) changes.push(['libraryFile', file]);
      if (comp.params.libraryModel !== selected.name) changes.push(['libraryModel', selected.name]);
    }
    for (const [name, f] of fields) {
      if (!f.active || (now && !only.has(name))) continue;
      const r = validateOne(name);
      if (r.ok && d.netLabel?.param === name) {
        try { checkLabelName(d, r.value); } catch (e) { if (!(e instanceof EditorError)) throw e; fieldError(f, refusal(e, comp, d, r.value)); bad ??= f; continue; }
      }
      if (!r.ok) { bad ??= f; continue; }
      if (r.expression !== undefined) {   // an expression over workspace variables: the number stays, the expression is kept in the hidden parameter
        if (f.group || !exprCfg) { fieldError(f, t('inspector.invalidNumber')); bad ??= f; continue; }
        nextExprs[name] = r.expression; continue;
      }
      if (name in nextExprs && !f.group) delete nextExprs[name];   // a plain number replaces the expression
      if (!f.group && f.s.type !== 'string') {
        const key = comp.id + '\u0000' + name, raw = String(rawOf(f)).trim();
        if (/[A-Za-zμµ]/.test(raw.replace(/[eE][+-]?\d+$/, ''))) typedText.set(key, {value: r.value, text: raw}); else typedText.delete(key);
      }
      if (f.group) { if (rawOf(f) !== f.shown) gvals[name] = r.value; continue; }   // only what was typed (or linked) counts: the others keep their exact stored value
      if (r.value !== comp.params[name]) changes.push([name, r.value]);
    }
    if (typeof d.finalize === 'function' && !bad) for (const [n, v] of Object.entries(d.finalize(comp.params, Object.fromEntries(changes)) ?? {})) if (v !== comp.params[n]) changes.push([n, v]);
    if (exprCfg && !bad) { const w = exprCfg.write(nextExprs); if (w !== (comp.params[exprCfg.param] ?? '')) changes.push([exprCfg.param, w]); }
    // coupled group: the fields of the equivalent transformer become the L and k of each inductor
    const gsets = [];
    if (grp && Object.keys(gvals).length) {
      // only the form switched (nothing typed): the stored L and k stay exactly as they are; the other form's numbers were just a view of them
      const typed = [...fields.values()].some((f) => f.group && f.edited);
      const mem = typed ? grp.g.fromVirtual({...grp.vparams, ...gvals}, grp.ids.length) : grp.ids.map(() => ({form: gvals.mode === 'leakage' ? 'leakage' : 'coupled'}));
      grp.ids.forEach((mid, j) => { for (const [n, v] of Object.entries(mem[j])) if (doc.getComponent(mid).params[n] !== v) gsets.push([mid, n, v]); });
    }
    const place = placeRows.filter((r) => Number(r.sel.value) !== r.rot || r.mir.checked !== r.mirror);
    let newId = null;
    if (nameField && !now) {
      const v = nameField.input.value.trim();
      if (!v) { fieldError(nameField, t('inspector.required')); bad ??= nameField; } else { fieldError(nameField, ''); if (v !== comp.id) newId = v; }
    }
    const disp = displayOf(comp), flags = {};
    if (showName && showName.checked !== disp.name) flags.name = showName.checked;
    if (showValue && showValue.checked !== disp.value) flags.value = showValue.checked;
    if (posField && posField.value !== disp.pos) flags.pos = posField.value;
    if (!now && textField && textField.value.trim() !== disp.text) flags.text = textField.value.trim();
    const shownParams = {};
    for (const [name, f] of fields) if (f.showParam && f.showParam.checked !== (disp.params[name] === true)) shownParams[name] = f.showParam.checked;
    if (Object.keys(shownParams).length) flags.params = shownParams;
    // a parameter marked `unique` (the signal name of a named voltmeter or ammeter) cannot repeat among the components that use it: the
    // components of any type whose descriptor marks the same parameter `unique` (voltmeters and ammeters share one space of signal names)
    for (const [name, f] of fields) {
      if (bad || !f.active || f.group || !f.s.unique || (now && !only.has(name))) continue;
      const v = rawOf(f);
      if (v === '' || v === undefined) continue;
      const after = {...comp.params, ...Object.fromEntries(changes)};
      if (!paramActiveByWhen(d, after, name)) continue;
      const uniqueIn = (c) => { const cd = c.type === comp.type ? d : registry.getType(c.type); return cd?.params?.[name]?.unique ? cd : null; };
      const other = doc.state.components.find((c) => c.id !== comp.id && uniqueIn(c) && String(c.params[name]).toLowerCase() === String(v).toLowerCase() && paramActiveByWhen(uniqueIn(c), c.params, name));   // case-insensitive, as SPICE node names
      if (other) { fieldError(f, t('inspector.err.duplicateSignal', {name: v, id: other.id})); bad = f; }
    }
    if (bad) {
      if (now) { const name = [...fields].find(([, f]) => f === bad)?.[0], text = bad.err.textContent || t('inspector.fix'); return refuse(text, name); }
      bad.input.focus(); onMessage(t('inspector.fix'), 'error'); return false;
    }
    // cross-field rules of the type (descriptor.check, e.g. one sign per input of a Sum, lo < hi of a Limiter): checked on the final values, before anything is applied
    // `pending` results (a required text still empty, e.g. the signal name of a meter) never refuse a choice or Apply: they only block OK
    let pendingText = '';
    if (typeof d.check === 'function' && (changes.length || (!now && closing))) {
      const e = d.check({...comp.params, ...Object.fromEntries(changes)});
      if (e && e.pending && !(closing && !now)) pendingText = e.key && t(e.key, e.args) !== e.key ? t(e.key, e.args) : (e.message ?? '');
      else if (e) {
        const text = e.key && t(e.key, e.args) !== e.key ? t(e.key, e.args) : (e.message ?? t('inspector.fix'));
        const f = e.param ? fields.get(e.param) : null;
        if (now) return refuse(text, e.param);
        if (f) { fieldError(f, text); f.input.focus(); }
        onMessage(text, 'error');
        return false;
      }
    }
    if (!changes.length && !gsets.length && !place.length && newId === null && !Object.keys(flags).length) { if (!now) onMessage(t('inspector.nochange')); return true; }
    const was = comp.id;
    applying = true;
    try {
      stack.transaction(t('inspector.undoLabel', {id: d.netLabel ? (comp.params[d.netLabel.param] ?? was) : was}), (s) => {
        let id = was;
        for (const [mid, n, v] of gsets) s.setParam(mid, n, v);
        for (const r of place) {
          let c = doc.getComponent(r.id);
          if (r.mir.checked !== !!c.mirror) { s.mirror([r.id]); c = doc.getComponent(r.id); }
          const delta = ((Number(r.sel.value) - (c.rotation ?? 0)) % 360 + 360) % 360;
          if (delta) s.rotate([r.id], delta);
        }
        if (newId !== null) { onRename(was, newId); current = newId; s.renameComponent(was, newId); id = newId; }
        for (const [n, v] of changes) s.setParam(id, n, v);
        if (Object.keys(flags).length) s.setDisplay(id, flags, metrics);
      });
    } catch (e) {
      current = was; onRename(null); applying = false;
      if (e instanceof EditorError) {
        const f = e.code === 'invalid-label-name' ? fields.get(d.netLabel?.param) : ['invalid-designator', 'duplicate-id', 'invalid-id'].includes(e.code) ? nameField : null;
        const msg = refusal(e, comp, d, e.code === 'invalid-label-name' ? changes.find(([n]) => n === d.netLabel?.param)?.[1] : newId);
        if (now) return refuse(msg, changes[0]?.[0]);
        if (f) { fieldError(f, msg); f.input.focus(); }
        onMessage(msg, 'error');
        return false;
      }
      throw e;
    }
    onRename(null); applying = false;
    if (d.netLabel) { const nm = doc.getComponent(current)?.params[d.netLabel.param]; if (typeof nm === 'string' && nm) onLabelName(nm); }
    if (now) { rebuild(true); if (pendingText) onMessage(pendingText); return true; }   // the choice is on the canvas; what was typed elsewhere stays in its field, the focus stays on the control
    render();
    root.querySelector('button[data-action=apply]')?.focus();
    onMessage(t('inspector.applied', {id: d.netLabel ? (doc.getComponent(current)?.params[d.netLabel.param] ?? current) : current}));
    return true;
  }
  function show(id) { current = id; render(); }
  function hide() { current = null; render(); }
  // On touch screens focusing a text field pops up the on-screen keyboard: leave it to the user's own tap on the field.
  function focus() {
    if (globalThis.matchMedia?.('(pointer: coarse)').matches) return;
    const f = root.querySelector('input[type=text],select'); f?.focus(); f?.select?.();
  }
  /**
   * Rebuild the form from the stored values, giving back the focus (and the caret) and what was typed but not applied in fields whose stored value did not change.
   * `drop` (a Set of parameter names): a refused choice, which goes back to the stored value.
   */
  function rebuild(force = false, drop = null) {
    const comp = current && doc.getComponent(current);
    if (!comp) { hide(); return; }
    const ae = document.activeElement, inside = root.contains(ae) ? ae : null;
    const draftFolderModel = force && folderSelect ? folderModels[Number(folderSelect.value)-1] : null;
    const focusKey = inside ? (inside.dataset.param ? 'param:' + inside.dataset.param : inside.dataset.field ? 'field:' + inside.dataset.field : null) : null;
    const caret = inside && typeof inside.selectionStart === 'number' ? [inside.selectionStart, inside.selectionEnd] : null;
    const kept = [];   // unapplied edits whose underlying value did not change
    const prev = rendered ?? {id: comp.id, disp: displayOf(comp)};
    for (const [name, f] of fields) {
      const typed = rawOf(f);
      if (!drop?.has(name) && f.active && typed !== f.shown && f.original === (f.group ? groupOf(comp)?.vparams[name] : comp.params[name])) kept.push(['param:' + name, typed]);
    }
    if (!drop && nameField && nameField.input.value !== prev.id && comp.id === prev.id) kept.push(['field:designator', nameField.input.value]);
    const nd = displayOf(comp);
    if (!drop && textField && textField.value !== prev.disp.text && nd.text === prev.disp.text) kept.push(['field:display-text', textField.value]);
    if (!drop && showName && showName.checked !== prev.disp.name && nd.name === prev.disp.name) kept.push(['field:show-name', showName.checked]);
    if (!drop && showValue && showValue.checked !== prev.disp.value && nd.value === prev.disp.value) kept.push(['field:show-value', showValue.checked]);
    if (!drop && posField && posField.value !== prev.disp.pos && nd.pos === prev.disp.pos) kept.push(['field:label-pos', posField.value]);
    render();
    if (draftFolderModel && folderSelect) {
      const index = folderModels.findIndex((model) => model.path === draftFolderModel.path && model.name === draftFolderModel.name);
      if (index >= 0) folderSelect.value = String(index+1);
    }
    const find = (key) => root.querySelector(key.startsWith('param:') ? `[data-param="${key.slice(6)}"]` : `[data-field="${key.slice(6)}"]`);
    for (const [key, v] of kept) { const el = find(key); if (!el) continue; if (el.type === 'checkbox') el.checked = v === true; else el.value = v; }
    updateVisibility();
    if (focusKey) {
      const el = find(focusKey);
      if (el) { el.focus({preventScroll: true}); if (caret && typeof el.setSelectionRange === 'function' && el.type === 'text') { try { el.setSelectionRange(caret[0], caret[1]); } catch { /* not selectable */ } } }
    }
  }
  return {show, hide, focus, apply: () => applyAll(), destroy() { root.remove(); }, get componentId() { return current; }, get applying() { return applying; }, get element() { return root; },
    /**
     * Call on every document change (undo / redo included). When the inspected component changed (id, parameters or display
     * flags) the form is rebuilt with fresh values even if focus is inside it; the focused field (and caret) is restored, and
     * unapplied edits in fields whose underlying value did not change are kept. Changes that do not affect the component
     * leave the form untouched.
     */
    refresh(force = false) {
      if (applying || !current) return;
      const comp = doc.getComponent(current);
      if (!comp) { hide(); return; }
      if (!force && rendered && signature(comp) === rendered.sig) return;
      rebuild(force);
    }};
}
export {checkParamValue};
