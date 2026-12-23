// Scenarios tab of FastSim (docs/FAST-SIM.md, "Cenários"): the list of assets/js/fastsim/scenarios.js as cards. It only shows and asks: the page keeps
// the model and does what `actions` say. No innerHTML.
import {RUN_SETTINGS, isOff, offId, shortNames, valueText, valuesOf} from '../../assets/js/fastsim/scenarios.js';

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  e.append(...kids); return e;
};
/** A value as a person reads it: a text without its quotes. */
const shown = (v) => { const t = valueText(v), m = /^'([\s\S]*)'$/.exec(t); return m ? m[1].replace(/''/g, "'") : t; };

/**
 * `getState()`: {scenarios, active: name|null, preferred: name|null (the last one opened), modified (the controlled values are in no scenario), shared: [names changed
 * that no scenario sets], locked, inSub, errors, running}. `actions`: add(label), open(name), update(name), rename(name, label), remove(name), release(keys), save(name, on), runAll(), and `groups`: toggle(name, on),
 * select(name), rename(name, to), remove(name). In the state, `scenarios` are unfolded, `rows` is what varies (rowsOf) and `groups` the ones of the open level: [{name, ids, on}].
 */
export function createScenarioPanel({host, tr, getState, actions}) {
  let draft = null, renaming = null, removing = null, leaving = null, naming = null;
  const nameOf = (k) => (RUN_SETTINGS[k] ? tr('scn.set.' + RUN_SETTINGS[k]) : k);
  const namesOf = (keys, parts) => [...keys.filter((k) => !isOff(k)).map(nameOf), ...shortNames(keys.filter(isOff).map(offId), parts)].join(', ');
  /** A text field in the place of a name: Enter or leaving it accepts, Esc gives up. */
  function nameField(edit, label, max, accept) {
    const input = el('input', {type: 'text', 'aria-label': label, autocomplete: 'off', spellcheck: 'false', maxlength: max, 'data-act': 'rename-text'}); input.value = edit.text;
    input.addEventListener('input', () => { edit.text = input.value; });   // the list may be drawn again while the name is typed
    const done = (keep) => { if (!input.isConnected || edit.over) return; edit.over = true; accept(keep ? input.value.trim() : ''); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); done(e.key === 'Enter'); } });
    input.addEventListener('blur', () => done(true));
    return input;
  }
  const focusName = () => { const i = host.querySelector('[data-act=rename-text]'); i?.focus(); i?.select(); };
  const button = (act, text, run, attrs = {}) => { const b = el('button', {type: 'button', class: 'ce-btn', 'data-act': act, ...attrs}, text); b.addEventListener('click', run); return b; };
  function open(s, st) {
    if (st.modified && !st.locked && s.name !== st.active) { leaving = s.name; render(); host.querySelector('[data-act=discard]')?.focus(); return; }
    leaving = null; actions.open(s.name);
  }
  function card(s, st) {
    const on = s.name === st.active, changed = !on && s.name === st.preferred && st.modified, busy = st.running;
    const head = el('div', {class: 'fs-scn-head'});
    if (renaming?.name === s.name) {
      head.append(nameField(renaming, tr('scn.name'), 80, (text) => { renaming = null; if (text && text !== s.label) actions.rename(s.name, text); else render(); }));
    } else {
      head.append(button('open', s.label, () => open(s, st), {class: 'ce-btn fs-scn-open', 'aria-label': tr('scn.open', {name: s.label}), 'aria-pressed': String(on), disabled: busy}));
      if (on || changed) head.append(el('span', {class: 'fs-scn-badge', 'data-kind': on ? 'open' : 'changed'}, tr(on ? 'scn.isOpen' : 'scn.isChanged')));
    }
    const {rows} = st, own = valuesOf(s), list = el('dl', {class: 'fs-scn-values'});
    for (const {keys: [k], name, off} of rows) list.append(el('div', {}, el('dt', {}, nameOf(name)), el('dd', {}, !Object.hasOwn(own, k) ? tr('scn.unset') : off ? tr(own[k] ? 'grp.off' : 'grp.on') : shown(own[k]) + (RUN_SETTINGS[k] && k !== '@decimation' ? ' s' : ''))));
    const li = el('li', {class: 'fs-scn', 'data-name': s.name, 'data-on': on}, head, ...(rows.length ? [list] : []));
    if (!st.locked) {
      const save = el('input', {type: 'checkbox', disabled: busy}); save.checked = s.save === true; save.addEventListener('change', () => actions.save(s.name, save.checked));
      const tools = el('div', {class: 'fs-scn-tools'});
      if (changed || (on && st.shared.length)) tools.append(button('update', tr('scn.update'), () => actions.update(s.name), {title: tr('scn.updateTip'), disabled: busy || st.errors}));
      tools.append(button('rename', tr('scn.rename'), () => { renaming = {name: s.name, text: s.label}; render(); focusName(); }, {disabled: busy}),
        button('remove', tr(removing === s.name ? 'scn.removeSure' : 'scn.remove'), () => { if (removing === s.name) { removing = null; actions.remove(s.name); } else { removing = s.name; render(); host.querySelector(`[data-name="${s.name}"] [data-act=remove]`)?.focus(); } }, {disabled: busy}));
      li.append(el('label', {class: 'fs-scn-save'}, save, tr('scn.save')), tools);
    } else if (s.save) li.append(el('p', {class: 'ce-hint'}, tr('scn.save')));
    return li;
  }
  /** The groups of components of the open level. */
  function groups(st) {
    if (!st.groups.length) return st.locked ? [] : [el('h3', {class: 'fs-sub-h'}, tr('grp.title')), el('p', {class: 'ce-hint'}, tr('grp.none'))];
    return [el('h3', {class: 'fs-sub-h'}, tr('grp.title')), el('ul', {class: 'fs-scn-list'}, ...st.groups.map((g) => {
      const n = g.ids.length, state = el('span', {class: 'ce-hint'}, g.on && g.on < n ? tr('grp.some', {on: g.on, n}) : tr('grp.count', {n})), li = el('li', {class: 'fs-scn', 'data-name': `group:${g.name}`, 'data-group': g.name});
      if (naming?.name === g.name) { li.append(nameField(naming, tr('grp.name'), 60, (text) => { naming = null; if (text && text !== g.name) actions.groups.rename(g.name, text); else render(); })); return li; }
      const box = el('input', {type: 'checkbox', disabled: st.running || st.locked, 'data-act': 'toggle'}); box.checked = g.on === n; box.indeterminate = g.on > 0 && g.on < n;
      box.addEventListener('change', () => actions.groups.toggle(g.name, box.checked));
      li.append(el('label', {class: 'fs-scn-save'}, box, el('b', {}, g.name), state));
      const tools = el('div', {class: 'fs-scn-tools'}, button('select', tr('grp.select'), () => actions.groups.select(g.name)));
      if (!st.locked) tools.append(button('rename', tr('scn.rename'), () => { naming = {name: g.name, text: g.name}; render(); focusName(); }, {disabled: st.running}), button('remove', tr('grp.remove'), () => actions.groups.remove(g.name), {title: tr('grp.removeTip'), disabled: st.running}));
      li.append(tools); return li;
    }))];
  }
  let drawing = false;
  function render() { if (drawing) return; drawing = true; try { const st = getState(), back = focused(); draw(st); host.append(...groups(st)); refocus(back); } finally { drawing = false; } }   // taking the focused field out sends its blur in the middle
  const focused = () => { const f = host.contains(document.activeElement) ? document.activeElement : null; return f && {name: f.closest('[data-name]')?.dataset.name, act: f.dataset.act, id: f.id, from: f.selectionStart, to: f.selectionEnd}; };
  /** What had the focus keeps it: the list is drawn again at each change of a value. */
  function refocus(back) {
    const at = back?.name && [...host.querySelectorAll('[data-name]')].find((x) => x.dataset.name === back.name), next = back && (back.id ? document.getElementById(back.id) : back.act && (back.name ? at?.querySelector(`[data-act="${back.act}"]`) : host.querySelector(`[data-act="${back.act}"]`)));
    if (next && document.activeElement !== next) { next.focus({preventScroll: true}); if (typeof back.from === 'number') next.setSelectionRange?.(back.from, back.to); }
  }
  function draw(st) {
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
    if (st.shared.length && n) host.append(el('p', {class: 'ce-hint fs-scn-note', role: 'note'}, tr('scn.shared', {names: namesOf(st.shared, st.parts)})));
    if (st.unknown.length) host.append(el('p', {class: 'ce-hint fs-scn-note', role: 'note'}, tr('scn.unknown', {names: st.unknown.join(', ')})));
    const target = st.modified ? scenarios.find((s) => s.name === leaving) : null;
    if (target) host.append(el('div', {class: 'fs-scn-lose', role: 'alert'}, el('p', {}, tr('scn.lose', {name: target.label})),
      button('discard', tr('scn.discard'), () => { leaving = null; actions.open(target.name); }), button('cancel', tr('scn.cancel'), () => { leaving = null; render(); })));
    if (!n) { host.append(el('p', {class: 'ce-hint'}, tr('scn.none'))); return; }
    host.append(el('ul', {class: 'fs-scn-list'}, ...scenarios.map((s) => card(s, st))));
    if (n > 1) host.append(button('run-all', tr('scn.runAll'), actions.runAll, {id: 'scn-run-all', title: tr('scn.runAllTip'), disabled: st.running}));
    if (st.rows.length && !st.locked) host.append(el('div', {class: 'fs-scn-keys'}, el('p', {class: 'ce-hint'}, tr('scn.varying')),
      ...st.rows.map(({keys, name}) => button('release', `${nameOf(name)} ×`, () => actions.release(keys), {'data-key': name, title: tr('scn.release', {name: nameOf(name)}), 'aria-label': tr('scn.release', {name: nameOf(name)}), disabled: st.running}))));
  }
  return {render, reset() { draft = renaming = removing = leaving = naming = null; }, /** The new group, with its name open to be typed. */ nameGroup(name) { naming = {name, text: name}; render(); focusName(); }};
}
