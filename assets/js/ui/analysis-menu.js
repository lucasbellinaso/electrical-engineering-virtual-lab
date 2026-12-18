// "Análises ▾" of the final script of Fast Sim and EEVL Spice: a button with a list of analyses (FFT, harmonics and THD, measures in a
// window, signal frequency). Choosing one opens a small form (signal, time window, options); "Inserir" writes ready code into the final
// script (analysis-snippets.js), where the person can edit it. Nothing is hidden: the code is the analysis.
// The page gives: tr (translator), getSignals() -> [{id, label}], getTime() -> identifier of the time vector or null (not a transient run),
// onInsert(lines, {atCursor}) -> writes in the script (the page owns the editor and the model) and hasEditorFocus() (insert at the cursor
// when the editor had the focus as the button was pressed; otherwise at the end of the script).
import {ANALYSES, WINDOWS, analysisCode} from './analysis-snippets.js';

const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'text') e.textContent = v; else if (v !== false && v !== undefined) e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids); return e;
};
let seq = 0;

/** Field descriptions of each analysis (labels are translation keys). */
const FIELDS = {
  fft: [{id: 'window', type: 'select', options: WINDOWS, label: 'analysis.window', opt: (w) => `analysis.win_${w}`}, {id: 'tstart', type: 'number', label: 'analysis.tstart', tip: 'analysis.tstartTip'},
    {id: 'fmax', type: 'number', label: 'analysis.fmax'}, {id: 'fscale', type: 'select', options: ['linear', 'log'], label: 'analysis.fscale', opt: (o) => `analysis.scale_${o}`}],
  thd: [{id: 'f1', type: 'number', label: 'analysis.f1', required: true}, {id: 'nharm', type: 'number', label: 'analysis.nharm', value: 10, step: 1, min: 2}, {id: 'tstart', type: 'number', label: 'analysis.tstart', tip: 'analysis.tstartTip'}],
  measures: [{id: 'tstart', type: 'number', label: 'analysis.tstart', tip: 'analysis.tstartTip'}, {id: 'f', type: 'number', label: 'analysis.fsig', tip: 'analysis.fsigTip'}],
  freq: [{id: 'tstart', type: 'number', label: 'analysis.tstart', tip: 'analysis.tstartTip'}, {id: 'method', type: 'select', options: ['zerocross', 'fft'], label: 'analysis.method', opt: (o) => `analysis.method_${o}`}],
};

export function createAnalysisMenu({host, tr, getSignals, getTime, onInsert, hasEditorFocus = () => false}) {
  const uid = `an${++seq}`;
  const details = h('details', {class: 'an-menu'});
  const summary = h('summary', {class: 'ce-btn an-btn', 'aria-haspopup': 'true'});
  const pop = h('div', {class: 'an-pop', role: 'group'});
  details.append(summary, pop);
  host.append(details);
  let focusedBefore = false;
  summary.addEventListener('pointerdown', () => { focusedBefore = !!hasEditorFocus(); });   // before the click moves the focus: insert at the cursor only if it was in the editor
  const label = () => { summary.textContent = `${tr('analysis.button')} ▾`; summary.title = tr('analysis.buttonTip'); };

  const close = () => { details.open = false; };
  const listView = () => {
    pop.replaceChildren();
    const time = getTime();
    if (!time) { pop.append(h('p', {class: 'an-note', text: tr('analysis.needsTran')})); return; }
    const ul = h('ul', {class: 'an-list'});
    for (const k of ANALYSES) {
      const b = h('button', {type: 'button', class: 'an-item', text: tr(`analysis.${k}`)});
      b.addEventListener('click', () => formView(k));
      ul.append(h('li', {}, b));
    }
    pop.append(h('p', {class: 'an-title', text: tr('analysis.title')}), ul);
    ul.querySelector('button')?.focus();
  };
  const formView = (kind) => {
    pop.replaceChildren();
    const signals = getSignals(), time = getTime() || 't';
    const form = h('form', {class: 'an-form', novalidate: true});
    const field = (id, labelText, control, tip) => {
      const l = h('label', {for: `${uid}-${id}`, text: labelText});
      control.id = `${uid}-${id}`; if (tip) control.title = tip;
      return h('div', {class: 'an-field'}, l, control);
    };
    let sigCtl;
    if (signals.length) {
      sigCtl = h('select', {name: 'signal'}, ...signals.map((s) => h('option', {value: s.id, text: s.label ?? s.id})));
    } else sigCtl = h('input', {type: 'text', name: 'signal', autocomplete: 'off', spellcheck: 'false', placeholder: 'vo'});
    form.append(h('p', {class: 'an-title', text: tr(`analysis.${kind}`)}), field('signal', tr('analysis.signal'), sigCtl));
    const ctl = {};
    for (const f of FIELDS[kind]) {
      let c;
      if (f.type === 'select') c = h('select', {name: f.id}, ...f.options.map((o) => h('option', {value: o, text: tr(f.opt(o))})));
      else { c = h('input', {type: 'number', name: f.id, step: f.step ?? 'any', inputmode: 'decimal', min: f.min, value: f.value}); }
      ctl[f.id] = c; form.append(field(f.id, tr(f.label) + (f.required ? ' *' : ''), c, f.tip ? tr(f.tip) : ''));
    }
    const err = h('p', {class: 'an-err', role: 'alert'});
    const back = h('button', {type: 'button', class: 'ce-btn an-back', text: tr('analysis.back')});
    const ok = h('button', {type: 'submit', class: 'ce-btn an-ok', text: tr('analysis.insert')});
    form.append(err, h('div', {class: 'an-actions'}, back, ok));
    back.addEventListener('click', listView);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const p = {signal: sigCtl.value.trim(), time};
      for (const f of FIELDS[kind]) { const c = ctl[f.id]; p[f.id] = f.type === 'select' ? c.value : (c.value === '' ? undefined : c.valueAsNumber); }
      try {
        const lines = analysisCode(kind, p, tr);
        onInsert(lines, {atCursor: focusedBefore});
        close();
      } catch (ex) {
        if (!ex.field) throw ex;
        err.textContent = tr(ex.code === 'signal' ? 'analysis.errSignal' : ex.code === 'f1' ? 'analysis.errF1' : 'analysis.errNumber');
        (ctl[ex.field] ?? sigCtl).focus();
      }
    });
    pop.append(form);
    sigCtl.focus();
  };

  details.addEventListener('toggle', () => { if (details.open) listView(); else focusedBefore = false; });
  details.addEventListener('keydown', (e) => { if (e.key === 'Escape' && details.open) { e.stopPropagation(); close(); summary.focus(); } });
  document.addEventListener('pointerdown', (e) => { if (details.open && !details.contains(e.target)) close(); });
  label();
  return {
    refresh() { label(); if (details.open) listView(); },
    setVisible(v) { details.hidden = !v; if (!v) close(); },
    destroy() { details.remove(); },
  };
}
