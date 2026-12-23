// Scenarios tab of FastSim (docs/FAST-SIM.md, "Cenários"): the list of assets/js/fastsim/scenarios.js as cards. It only shows and asks: the page keeps
// the model and does what `actions` say. No innerHTML.
import {STOP_TIME, controlled, valueText, valuesOf} from '../../assets/js/fastsim/scenarios.js';

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  e.append(...kids); return e;
};
/** A value as a person reads it: a text without its quotes. */
const shown = (v) => { const t = valueText(v), m = /^'([\s\S]*)'$/.exec(t); return m ? m[1].replace(/''/g, "'") : t; };

/**
 * `getState()`: {scenarios, active: name|null, preferred: name|null (the last one opened), modified (the controlled values are in no scenario), shared: [names changed
 * that no scenario sets], locked, inSub, errors, running}. `actions`: add(label), open(name), update(name), rename(name, label), remove(name), release(key), save(name, on), runAll().
 */
export function createScenarioPanel({host, tr, getState, actions}) {
  let draft = null, renaming = null, removing = null, leaving = null;
  const nameOf = (k) => (k === STOP_TIME ? tr('scn.stopTime') : k);
  const button = (act, text, run, attrs = {}) => { const b = el('button', {type: 'button', class: 'ce-btn', 'data-act': act, ...attrs}, text); b.addEventListener('click', run); return b; };
  function open(s, st) {
    if (st.modified && !st.locked && s.name !== st.active) { leaving = s.name; render(); host.querySelector('[data-act=discard]')?.focus(); return; }
    leaving = null; actions.open(s.name);
  }
  function card(s, st) {
    const on = s.name === st.active, changed = !on && s.name === st.preferred && st.modified, busy = st.running;
    const head = el('div', {class: 'fs-scn-head'});
    if (renaming?.name === s.name) {
      const input = el('input', {type: 'text', 'aria-label': tr('scn.name'), autocomplete: 'off', spellcheck: 'false', maxlength: 80, 'data-act': 'rename-text'}); input.value = renaming.text;
      input.addEventListener('input', () => { renaming.text = input.value; });   // the list may be drawn again while the name is typed
      const done = (keep) => { if (renaming?.name !== s.name || !input.isConnected) return; renaming = null; if (keep && input.value.trim() && input.value.trim() !== s.label) actions.rename(s.name, input.value); else render(); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); done(e.key === 'Enter'); } });
      input.addEventListener('blur', () => done(true));
      head.append(input);
    } else {
      head.append(button('open', s.label, () => open(s, st), {class: 'ce-btn fs-scn-open', 'aria-label': tr('scn.open', {name: s.label}), 'aria-pressed': String(on), disabled: busy}));
      if (on || changed) head.append(el('span', {class: 'fs-scn-badge', 'data-kind': on ? 'open' : 'changed'}, tr(on ? 'scn.isOpen' : 'scn.isChanged')));
    }
    const keys = controlled(st.scenarios), own = valuesOf(s), list = el('dl', {class: 'fs-scn-values'});
    for (const k of keys) list.append(el('div', {}, el('dt', {}, nameOf(k)), el('dd', {}, k in own ? shown(own[k]) + (k === STOP_TIME ? ' s' : '') : tr('scn.unset'))));
    const li = el('li', {class: 'fs-scn', 'data-name': s.name, 'data-on': on}, head, ...(keys.length ? [list] : []));
    if (!st.locked) {
      const save = el('input', {type: 'checkbox', disabled: busy}); save.checked = s.save === true; save.addEventListener('change', () => actions.save(s.name, save.checked));
      const tools = el('div', {class: 'fs-scn-tools'});
      if (changed || (on && st.shared.length)) tools.append(button('update', tr('scn.update'), () => actions.update(s.name), {title: tr('scn.updateTip'), disabled: busy || st.errors}));
      tools.append(button('rename', tr('scn.rename'), () => { renaming = {name: s.name, text: s.label}; render(); const i = host.querySelector('[data-act=rename-text]'); i?.focus(); i?.select(); }, {disabled: busy}),
        button('remove', tr(removing === s.name ? 'scn.removeSure' : 'scn.remove'), () => { if (removing === s.name) { removing = null; actions.remove(s.name); } else { removing = s.name; render(); host.querySelector(`[data-name="${s.name}"] [data-act=remove]`)?.focus(); } }, {disabled: busy}));
      li.append(el('label', {class: 'fs-scn-save'}, save, tr('scn.save')), tools);
    } else if (s.save) li.append(el('p', {class: 'ce-hint'}, tr('scn.save')));
    return li;
  }
  let drawing = false;
  function render() { if (drawing) return; drawing = true; try { draw(); } finally { drawing = false; } }   // taking the focused field out sends its blur in the middle
  function draw() {
    const st = getState(), focus = host.contains(document.activeElement) ? document.activeElement : null;
    const back = focus && {name: focus.closest('[data-name]')?.dataset.name, act: focus.dataset.act, id: focus.id, from: focus.selectionStart, to: focus.selectionEnd};
    host.replaceChildren(el('h3', {class: 'fs-sub-h'}, tr('scn.title')), el('p', {class: 'ce-hint'}, tr(st.inSub ? 'scn.inSub' : st.locked && st.scenarios.length ? 'scn.hintLocked' : 'scn.hint')));
    if (st.inSub) return;
    const {scenarios} = st, n = scenarios.length;
    if (!st.locked) {
      const input = el('input', {type: 'text', id: 'scn-label', autocomplete: 'off', spellcheck: 'false', maxlength: 80}); input.value = draft ?? tr('scn.default', {n: n + 1});
      input.addEventListener('input', () => { draft = input.value; });
      const form = el('form', {class: 'fs-scn-new'}, el('label', {for: 'scn-label'}, tr('scn.name')), input, el('button', {type: 'submit', class: 'ce-btn', id: 'scn-add', disabled: st.running || st.errors}, tr('scn.add')));
      form.addEventListener('submit', (e) => { e.preventDefault(); const label = input.value.trim() || tr('scn.default', {n: n + 1}); draft = null; leaving = null; actions.add(label); });
      host.append(form);
      if (st.errors) host.append(el('p', {class: 'ce-hint', role: 'alert'}, tr('scn.errors')));
    }
    if (st.shared.length && n) host.append(el('p', {class: 'ce-hint fs-scn-note', role: 'note'}, tr('scn.shared', {names: st.shared.map(nameOf).join(', ')})));
    const target = st.modified ? scenarios.find((s) => s.name === leaving) : null;
    if (target) host.append(el('div', {class: 'fs-scn-lose', role: 'alert'}, el('p', {}, tr('scn.lose', {name: target.label})),
      button('discard', tr('scn.discard'), () => { leaving = null; actions.open(target.name); }), button('cancel', tr('scn.cancel'), () => { leaving = null; render(); })));
    if (!n) { host.append(el('p', {class: 'ce-hint'}, tr('scn.none'))); return; }
    host.append(el('ul', {class: 'fs-scn-list'}, ...scenarios.map((s) => card(s, st))));
    if (n > 1) host.append(button('run-all', tr('scn.runAll'), actions.runAll, {id: 'scn-run-all', title: tr('scn.runAllTip'), disabled: st.running}));
    const keys = controlled(scenarios);
    if (keys.length && !st.locked) host.append(el('div', {class: 'fs-scn-keys'}, el('p', {class: 'ce-hint'}, tr('scn.varying')),
      ...keys.map((k) => button('release', `${nameOf(k)} ×`, () => actions.release(k), {'data-key': k, title: tr('scn.release', {name: nameOf(k)}), 'aria-label': tr('scn.release', {name: nameOf(k)}), disabled: st.running}))));
    // what had the focus keeps it: the list is drawn again at each change of a value
    const next = back && (back.id ? document.getElementById(back.id) : back.act && host.querySelector(back.name ? `[data-name="${back.name}"] [data-act="${back.act}"]` : `[data-act="${back.act}"]`));
    if (next && document.activeElement !== next) { next.focus({preventScroll: true}); if (typeof back.from === 'number') next.setSelectionRange?.(back.from, back.to); }
  }
  return {render, reset() { draft = renaming = removing = leaving = null; }};
}
