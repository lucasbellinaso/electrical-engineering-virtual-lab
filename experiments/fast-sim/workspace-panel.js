// Workspace panel of Fast Sim, in the look of the EEVL Scripts' Workspace (name / value / size / class table, roving keyboard focus, one row selected).
// Rows come from assets/js/fastsim/workspace-summary.js: variables left by the init script and the recorded simulation signals.
// A click on a signal selects it and asks the page to plot it (replacing the workspace figure); Ctrl/Cmd/Shift+click adds or removes it from
// the selection (overlay). Each row has a type (`group`, Type column) with the checkbox filter of workspace-filter.js. No innerHTML. A right click (menu key, long press) opens menu(row). API: setRows(rows), clear(), refreshLabels(), selected().
import {bindRowMenu} from '../../assets/js/ui/context-menu.js?v=1.1.183';
import {createKindFilter, countKinds, sortByKind, WORKSPACE_KINDS, DEFAULT_HIDDEN_KINDS} from '../../assets/js/ui/workspace-filter.js?v=1.1.183';
import {isAutoSignal} from '../../assets/js/fastsim/workspace-summary.js';
const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

export function createWorkspacePanel({body, table, empty, newFig, filterHost, tr, getLang = () => 'en', onPlot, menu = () => []}) {
  let rows = [];
  const selection = new Set();
  const fmt = () => new Intl.NumberFormat('en', {useGrouping: false, maximumSignificantDigits: 5});
  const plottable = (r) => r.kind === 'signal';
  /** Value column as in EEVL Scripts: a scalar as is, up to 6 elements as [a b; c d], anything bigger as `min … max`. */
  const valueText = (r, num) => {
    if (r.rows === 1 && r.cols === 1 && Number.isFinite(r.last)) return num(r.last);
    if (r.data) return `[${r.data.map((row) => row.map(num).join(' ')).join('; ')}]`;
    return Number.isFinite(r.min) && Number.isFinite(r.max) ? `${num(r.min)} … ${num(r.max)}` : '…';
  };
  const filter = createKindFilter({host: filterHost, kinds: WORKSPACE_KINDS, tr, storageKey: 'eevl-fast-sim-ws-hidden', onChange: () => render(), defaultHidden: DEFAULT_HIDDEN_KINDS});
  const groupOf = (r) => r.group ?? (r.kind === 'signal' ? (isAutoSignal(r.name) ? 'auto' : 'measure') : 'init');
  function render() {
    const nf = fmt(), num = (v) => (Number.isFinite(v) ? nf.format(v) : '–');
    body.replaceChildren();
    filter.update(countKinds(rows, groupOf));
    filterHost.hidden = !rows.length;
    const visible = sortByKind(rows, groupOf).filter((r) => filter.shows(groupOf(r)));
    for (const n of [...selection]) if (!visible.some((r) => r.name === n)) selection.delete(n);   // a hidden row is not plotted by "New figure"
    for (const r of visible) {
      const tr0 = mk('tr', `fs-ws-row${plottable(r) ? ' is-signal' : ''}`); tr0.dataset.name = r.name; tr0.dataset.kind = r.kind; tr0.tabIndex = -1;
      if (plottable(r)) tr0.setAttribute('aria-selected', String(selection.has(r.name)));
      tr0.title = plottable(r) ? tr('ws.plotTip', {name: r.name}) : '';
      const name = mk('th', 'ce-ws-name'); name.scope = 'row'; name.append(mk('span', `fs-ws-kind fs-ws-${r.kind}`, r.kind === 'signal' ? '~' : 'x'), mk('span', '', r.name));
      tr0.dataset.group = groupOf(r);
      tr0.append(name, mk('td', 'ce-ws-type', tr(`ws.kind.${groupOf(r)}`)), mk('td', 'ce-ws-num', valueText(r, num)), mk('td', '', `${r.rows}×${r.cols}`), mk('td', '', 'double'));
      body.append(tr0);
    }
    const first = body.querySelector('tr'); if (first) first.tabIndex = 0;
    table.hidden = !visible.length; empty.hidden = visible.length > 0;
    empty.textContent = tr(rows.length ? 'ws.allHidden' : 'ws.empty');
    newFig.disabled = !selection.size;
  }
  function activate(row, additive) {
    const r = rows.find((x) => x.name === row.dataset.name); if (!r || !plottable(r)) return;
    if (additive) { selection.has(r.name) ? selection.delete(r.name) : selection.add(r.name); } else { selection.clear(); selection.add(r.name); }
    for (const x of body.querySelectorAll('tr.is-signal')) x.setAttribute('aria-selected', String(selection.has(x.dataset.name)));
    newFig.disabled = !selection.size;
    if (selection.size) onPlot([...selection], {fresh: false});
  }
  body.addEventListener('click', (e) => { const row = e.target.closest('tr'); if (row) { for (const x of body.querySelectorAll('tr')) x.tabIndex = x === row ? 0 : -1; activate(row, e.ctrlKey || e.metaKey || e.shiftKey); } });
  body.addEventListener('keydown', (e) => {
    const list = [...body.querySelectorAll('tr')], i = list.indexOf(e.target.closest('tr')); if (i < 0) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(list[i], e.ctrlKey || e.metaKey || e.shiftKey); return; }
    const to = e.key === 'ArrowDown' ? list[Math.min(i + 1, list.length - 1)] : e.key === 'ArrowUp' ? list[Math.max(i - 1, 0)] : e.key === 'Home' ? list[0] : e.key === 'End' ? list.at(-1) : null;
    if (to) { e.preventDefault(); for (const x of list) x.tabIndex = x === to ? 0 : -1; to.focus(); }
  });
  bindRowMenu(body, {getItems: (row) => { const r = rows.find((x) => x.name === row.dataset.name); return r ? menu(r) : []; }, label: tr('ws.menuLabel')});
  newFig.addEventListener('click', () => { if (selection.size) onPlot([...selection], {fresh: true}); });
  render();
  return {
    setRows(next) { rows = next; for (const n of [...selection]) if (!rows.some((r) => r.name === n)) selection.delete(n); render(); },
    clear() { rows = []; selection.clear(); render(); },
    refreshLabels() { filter.refreshLabels(); render(); },
    selected: () => [...selection],
  };
}
