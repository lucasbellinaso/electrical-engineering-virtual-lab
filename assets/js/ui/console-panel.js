// Bottom panel of the visual editors (EEVL Spice and Fast Sim): two tabs, Warnings and Output, plus the "Shortcuts and gestures" help.
//  - Warnings: kind 'warn' | 'error' (diagnostics, errors, simulation warnings). A counter on the tab signals news without opening the panel.
//    `clearWarnings()` empties it; both apps call it when a new simulation starts (the "Clear" button still empties only the open tab).
//    The help sits below the messages, folded to one line while there are messages (they take the visual priority) and open while the list is empty.
//  - Output: every other line (run log, script output) plus whatever the app adds to `outPane` (Fast Sim: the run statistics).
// The app owns the layout (initDockShell: collapse, resize, saved size); this module owns the panel's content. Text only (textContent), no HTML strings.
const CONSOLE_MAX = 2000;

const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === false || v == null) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : String(v)); }
  e.append(...kids);
  return e;
};

/**
 * @param {{host: HTMLElement, tr: (key: string, params?: object) => string, getLang?: () => string, getShell?: () => ({isCollapsed: Function, expand: Function}|undefined),
 *   say?: (text: string) => void, help?: {titleKey: string, itemKeys: string[], list?: boolean}[]}} o
 *   host     the <section class="ce-panel ce-console-panel" id="panel-console"> that receives the header and the body
 *   help     groups of the help: a folded <details> each; `itemKeys` are translation keys, shown as a list (`list`, default) or as paragraphs
 *   say      receives the "copied" / "could not copy" feedback
 */
export function mountConsolePanel({host, tr, getLang = () => undefined, getShell = () => undefined, say = () => {}, help = []}) {
  const counts = {warn: 0, error: 0};
  let pane = 'out', helpTouched = false;

  const badge = el('span', {class: 'ce-con-badge', id: 'warn-count', hidden: true});
  const tabWarnText = el('span'), tabOutText = el('span');
  const tabWarn = el('button', {type: 'button', role: 'tab', class: 'ce-con-tab', id: 'ctab-warn', 'data-pane': 'warn', 'aria-selected': 'false', 'aria-controls': 'pane-warn', tabindex: '-1'}, tabWarnText, ' ', badge);
  const tabOut = el('button', {type: 'button', role: 'tab', class: 'ce-con-tab', id: 'ctab-out', 'data-pane': 'out', 'aria-selected': 'true', 'aria-controls': 'pane-out'}, tabOutText);
  const tabs = [tabWarn, tabOut];
  const tablist = el('div', {class: 'ce-con-tabs', role: 'tablist'}, ...tabs);
  const title = el('h2', {id: 'console-title', class: 'ce-sr'});
  const copyBtn = el('button', {type: 'button', class: 'ce-btn ce-con-mini', id: 'console-copy'});
  const clearBtn = el('button', {type: 'button', class: 'ce-btn ce-con-mini', id: 'console-clear'});
  const collapseBtn = el('button', {type: 'button', class: 'ce-btn ce-icon-btn ce-collapse', id: 'collapse-console', 'data-collapse': 'console', 'aria-controls': 'console-body'});
  host.setAttribute('aria-labelledby', 'console-title');
  host.append(el('header', {class: 'ce-panel-head'}, title, tablist, el('span', {class: 'ce-con-actions'}, copyBtn, clearBtn), collapseBtn));

  const outLog = el('pre', {id: 'console-out', class: 'ce-con-log', role: 'log', 'aria-live': 'polite', tabindex: '0'});
  const warnLog = el('pre', {id: 'console-warn', class: 'ce-con-log', role: 'log', 'aria-live': 'polite', tabindex: '0'});
  const helpBox = el('div', {class: 'ce-con-help', id: 'console-help'});
  const helpDetails = help.map(() => el('details', {class: 'ce-con-helpgroup'}, el('summary'), el('div')));
  helpBox.append(...helpDetails);
  helpDetails.forEach((d) => d.addEventListener('toggle', () => { if (String(d.open) !== d.dataset.want) helpTouched = true; }));   // not the state this panel set itself: the person did it
  const paneOut = el('div', {class: 'ce-con-pane', id: 'pane-out', role: 'tabpanel', 'aria-labelledby': 'ctab-out'}, outLog);
  const paneWarn = el('div', {class: 'ce-con-pane ce-con-pane-warn', id: 'pane-warn', role: 'tabpanel', 'aria-labelledby': 'ctab-warn', hidden: true}, warnLog, helpBox);
  host.append(el('div', {class: 'ce-con-wrap', id: 'console-body'}, paneOut, paneWarn));

  /** With no message the help is the pane's content (open); the first message folds it to its summary line, unless the person opened or closed it themselves. */
  function syncHelp() {
    const empty = counts.warn + counts.error === 0;
    warnLog.dataset.empty = String(empty);
    if (helpTouched) return;
    helpDetails.forEach((d, i) => { const open = empty && i === 0; d.dataset.want = String(open); d.open = open; });
  }
  function syncBadge() {
    const n = counts.warn + counts.error;
    badge.hidden = n === 0; badge.textContent = String(n); badge.dataset.level = counts.error ? 'error' : 'warn';
    tabWarn.title = n ? tr('console.warnCount', {warn: counts.warn, error: counts.error}) : '';
    syncHelp();
  }
  function refreshLabels() {
    title.textContent = tr('console.title');
    tablist.setAttribute('aria-label', tr('console.title'));
    tabWarnText.textContent = tr('console.tabWarn'); tabOutText.textContent = tr('console.tabOut');
    copyBtn.textContent = tr('console.copy'); clearBtn.textContent = tr('console.clear');
    outLog.setAttribute('aria-label', tr('console.label')); warnLog.setAttribute('aria-label', tr('console.warnLabel'));
    help.forEach((g, i) => {
      const d = helpDetails[i];
      d.firstElementChild.textContent = tr(g.titleKey);
      const body = d.lastElementChild; body.replaceChildren();
      if (g.list === false) body.append(...g.itemKeys.map((k) => el('p', {text: tr(k)})));
      else body.append(el('ul', {}, ...g.itemKeys.map((k) => el('li', {text: tr(k)}))));
    });
    tabWarn.title = counts.warn + counts.error ? tr('console.warnCount', {warn: counts.warn, error: counts.error}) : '';
  }

  function log(text, kind = 'info') {
    const isWarn = kind === 'warn' || kind === 'error', out = isWarn ? warnLog : outLog;
    out.append(el('span', {class: 'ce-con-line', 'data-kind': kind, text: `[${new Date().toLocaleTimeString(getLang())}] ${text}\n`}));
    while (out.childElementCount > CONSOLE_MAX) { const old = out.firstElementChild; if (isWarn) counts[old.dataset.kind === 'error' ? 'error' : 'warn']--; old.remove(); }
    if (isWarn) { counts[kind]++; syncBadge(); }   // a new warning is signalled on the tab; the panel is never opened by itself
    out.scrollTop = out.scrollHeight;
  }
  function showPane(name, focus = false) {
    pane = name;
    for (const t of tabs) { const on = t.dataset.pane === name; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); }
    paneOut.hidden = name !== 'out'; paneWarn.hidden = name !== 'warn';
  }
  function clear() {
    if (pane === 'warn') { warnLog.replaceChildren(); counts.warn = counts.error = 0; syncBadge(); } else outLog.replaceChildren();
  }
  /** Empties the Warnings list (whatever tab is open): the apps call it when a new run starts, so a message of an earlier run does not outlive the run that fixed it. */
  function clearWarnings() { warnLog.replaceChildren(); counts.warn = counts.error = 0; syncBadge(); }
  function copy() {
    const text = (pane === 'warn' ? warnLog : outLog).textContent;
    return Promise.resolve(navigator.clipboard?.writeText(text)).then(() => say(tr('console.copied')), () => say(tr('console.copyFailed')));
  }
  for (const t of tabs) {
    t.addEventListener('click', () => { showPane(t.dataset.pane); const sh = getShell(); if (sh?.isCollapsed('console')) sh.expand('console'); });
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); showPane(tabs[(tabs.indexOf(t) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].dataset.pane, true);
    });
  }
  copyBtn.addEventListener('click', copy); clearBtn.addEventListener('click', clear);
  refreshLabels(); syncBadge();
  return {log, clear, clearWarnings, copy, showPane, refreshLabels, pane: () => pane, counts: () => ({...counts}), outPane: paneOut, outLog, warnLog};
}
