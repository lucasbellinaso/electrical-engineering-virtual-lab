// Workspace panel of the circuit editor (upper right, as in EEVL Scripts and Fast Sim): the variables the initial script defined and the
// results of the last simulation (node voltages, diode operating points) as rows of a name / value / size / class table.
// Each row has a type (initial script, final script, measure) shown in the Type column, with the checkbox filter of workspace-filter.js.
// Only text nodes are written to the DOM. API: setScript(rows), setResults(rows, {valueHeads}), setFinal(rows), clearResults(), clear(), refreshLabels().
// A row is {name, values: [string], size: '1×1', cls: 'double'}; `values` has one entry per value column (one per .step value).
import {bindRowMenu} from '../../assets/js/ui/context-menu.js?v=1.1.183';
import {createKindFilter, countKinds, sortByKind} from '../../assets/js/ui/workspace-filter.js?v=1.1.183';
const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

/** Row of the table for a variable of the initial script, as summarizeVars() describes it ({name, text}): size and class come from the text. */
export function variableRow({name, text}) {
  const m = /^matrix (\d+)x(\d+)$/.exec(text);
  if (m) return {name, values: [text], size: `${m[1]}×${m[2]}`, cls: 'double'};
  if (text.startsWith('[') && text.endsWith(']')) { const rows = text.slice(1, -1).split(';'); return {name, values: [text], size: `${rows.length}×${rows[0].trim().split(/\s+/).length}`, cls: 'double'}; }
  if (text.startsWith('"')) return {name, values: [text], size: '1×1', cls: 'char'};
  if (text === 'true' || text === 'false') return {name, values: [text], size: '1×1', cls: 'logical'};
  return {name, values: [text], size: '1×1', cls: /^-?[\d.]/.test(text) ? 'double' : text};
}

/** Rows of the `.meas` values: `runs` is one list of measures per `.step` value (a single list without `.step`); a failed measure shows '—'. */
export function measureRows(runs, format) {
  const names = [...new Set(runs.flatMap((list) => (list ?? []).map((m) => m.name)))];
  return names.map((name) => {
    const values = runs.map((list) => { const m = list?.find((x) => x.name === name); return !m || m.error ? '—' : format(m.value); });
    return {name, values: [values.length === 1 ? values[0] : `[${values.join(' ')}]`], size: `1×${values.length}`, cls: 'double', meas: true};
  });
}

/** `menu(row)` (row = {name, group, ...}) lists the right-click / long-press actions of a variable. */
export function createWorkspaceView({head, body, table, empty, filterHost, tr, menu = () => []}) {
  let script = [], results = [], finals = [], valueHeads = null;
  const filter = createKindFilter({host: filterHost, kinds: ['init', 'final', 'measure'], tr, storageKey: 'eevl-circuit-editor-ws-hidden', onChange: () => render()});
  const KIND = {script: 'init', result: 'measure', final: 'final'};
  const all = () => sortByKind([['script', script], ['result', results], ['final', finals]].flatMap(([group, list]) => list.map((r) => ({...r, group}))), (r) => KIND[r.group]);
  function render() {
    const every = all(), rows = every.filter((r) => filter.shows(KIND[r.group]));
    filter.update(countKinds(every, (r) => KIND[r.group]));
    filterHost.hidden = !every.length;
    head.replaceChildren(); body.replaceChildren();
    const cols = Math.max(1, ...rows.map((r) => r.values.length));
    const heads = valueHeads ?? Array.from({length: cols}, () => tr('ws.value'));
    const tr0 = mk('tr');
    for (const [i, h] of [tr('ws.name'), tr('ws.type'), ...heads, tr('ws.size'), tr('ws.class')].entries()) { const th = mk('th', i > 1 && i <= heads.length + 1 ? 'ce-ws-num' : '', h); th.scope = 'col'; tr0.append(th); }
    head.append(tr0);
    for (const r of rows) {
      const row = mk('tr', `ce-ws-row ce-ws-${r.group}`); row.dataset.name = r.name; row.dataset.group = r.group; row.tabIndex = -1;
      const name = mk('th', 'ce-ws-name', r.name); name.scope = 'row';
      row.dataset.kind = KIND[r.group];
      row.append(name, mk('td', 'ce-ws-type', tr(`ws.kind.${KIND[r.group]}`)));
      for (let i = 0; i < heads.length; i++) row.append(mk('td', 'ce-ws-num', r.values[i] ?? ''));
      row.append(mk('td', '', r.size ?? '1×1'), mk('td', '', r.cls ?? 'double'));
      body.append(row);
    }
    const first = body.querySelector('tr'); if (first) first.tabIndex = 0;
    table.hidden = !rows.length; empty.hidden = rows.length > 0;
    empty.textContent = tr(every.length ? 'ws.allHidden' : 'ws.empty');
  }
  body.addEventListener('click', (e) => { const row = e.target.closest('tr'); if (row) for (const x of body.querySelectorAll('tr')) x.tabIndex = x === row ? 0 : -1; });
  body.addEventListener('keydown', (e) => {
    const list = [...body.querySelectorAll('tr')], i = list.indexOf(e.target.closest('tr')); if (i < 0) return;
    const to = e.key === 'ArrowDown' ? list[Math.min(i + 1, list.length - 1)] : e.key === 'ArrowUp' ? list[Math.max(i - 1, 0)] : e.key === 'Home' ? list[0] : e.key === 'End' ? list.at(-1) : null;
    if (to) { e.preventDefault(); for (const x of list) x.tabIndex = x === to ? 0 : -1; to.focus(); }
  });
  bindRowMenu(body, {getItems: (tr0) => { const r = all().find((x) => x.name === tr0.dataset.name && x.group === tr0.dataset.group); return r ? menu(r) : []; }, label: tr('ws.menuLabel')});
  render();
  return {
    setScript(rows) { script = rows; render(); },
    setResults(rows, opts = {}) { results = rows; valueHeads = opts.valueHeads ?? null; render(); },
    /** What the final script defined (it belongs to one simulation: it goes away with the results). */
    setFinal(rows) { finals = rows; render(); },
    clearResults() { results = []; finals = []; valueHeads = null; render(); },
    clear() { script = []; results = []; finals = []; valueHeads = null; render(); },
    refreshLabels() { filter.refreshLabels(); render(); },
    /** Rows of the three groups, for the project tab that owns them (see exportState/importState in app.js). */
    exportState: () => ({script: [...script], results: [...results], finals: [...finals], valueHeads: valueHeads ? [...valueHeads] : null}),
    /** null: a tab that never ran; the initial-script rows stay (the page recomputes them), the results go. */
    importState(s) { if (s) { script = [...s.script]; results = [...s.results]; finals = [...s.finals]; valueHeads = s.valueHeads ? [...s.valueHeads] : null; } else { results = []; finals = []; valueHeads = null; } render(); },
    rows: () => [...script, ...results, ...finals],
  };
}
