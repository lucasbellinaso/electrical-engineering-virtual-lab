// Netlist panel controller: editable netlist with two-way sync (docs/VISUAL-EDITOR.md section 4).
//  text -> diagram: debounced (400 ms) or Ctrl+Enter; valid text is applied as ONE undo entry (applyNetlistText with keepNodeNames),
//                   invalid text shows diagnostics and never touches the diagram.
//  diagram -> text: any document change that does not come from this panel regenerates the text (scroll and caret line kept);
//                   with unapplied text it only raises the "Reload text / Keep editing" banner.
// "Show layout comments" off: the `* @...` lines stay in the document (merged back before applying) and are only hidden from view.
import {buildNetlist, NetlistError} from '../../assets/js/editor/domains/analog.js?v=1.1.183';
import {applyNetlistText} from '../../assets/js/editor/domains/analog-sync.js?v=1.1.183';
import {EditorError} from '../../assets/js/editor/document.js?v=1.1.183';
import {createNetlistEditor} from './netlist-editor.js?v=1.1.183';
import {splitLayout, mergeLayout, describeDiagnostic} from './netlist-text-core.js?v=1.1.183';

export const DEBOUNCE_MS = 400;
export const LAYOUT_KEY = 'eevl-circuit-editor-netlist-layout';

export async function initNetlistPanel({doc, stack, tr, store, debounceMs = DEBOUNCE_MS, getFiles = () => null}) {
  const $ = (id) => document.getElementById(id);
  const els = {host: $('netlist-editor'), layout: $('netlist-layout'), banner: $('netlist-banner'), status: $('netlist-status'), errors: $('netlist-errors'), reload: $('netlist-reload'), keep: $('netlist-keep')};
  let layoutShown = store.get(LAYOUT_KEY) !== '0';
  let hidden = [];                 // layout lines of the document (current), merged back when they are hidden from view
  let syncedView = '', syncedFull = '';   // editor text / full text last in sync with the document
  let applying = false, timer = 0, blocked = false, lastErrors = null, statusFn = null;
  els.layout.checked = layoutShown;

  const display = (full) => (layoutShown ? full : splitLayout(full).visible);
  /** Full text (with layout comments) of the editor content. */
  const mergedNow = () => (layoutShown ? {text: editor.getText(), insertAt: Infinity, count: 0} : mergeLayout(editor.getText(), hidden));
  const isDirty = () => !blocked && editor.getText() !== syncedView;

  function setStatus(fn, state) { statusFn = fn; els.status.textContent = fn ? fn() : ''; els.status.dataset.state = state; }
  function showBanner(on) { els.banner.hidden = !on; }
  function clearErrors() { lastErrors = null; els.errors.replaceChildren(); els.errors.hidden = true; editor.setDiagnostics([]); }

  function renderErrors() {
    els.errors.replaceChildren();
    if (!lastErrors) { els.errors.hidden = true; return; }
    const items = [];
    for (const d of lastErrors) {
      const key = tr(d.key) === d.key ? 'nlErr.unknown' : d.key;
      const message = tr(key, d.params) + (d.hiddenLine ? ' ' + tr('netlistHiddenLine') : '');
      items.push({...d, message});
      const li = document.createElement('li'); li.dataset.code = d.code;
      if (d.line > 0) {
        const a = document.createElement('a');
        a.href = `#netlist-line-${d.line}`; a.dataset.line = String(d.line); a.textContent = tr('netlistLine', {line: d.line}); a.title = tr('netlistLineGoto', {line: d.line});
        a.addEventListener('click', (e) => { e.preventDefault(); editor.goToLine(d.line); });
        li.append(a, ': ');
      }
      li.append(message);
      els.errors.append(li);
    }
    els.errors.hidden = false;
    editor.setDiagnostics(items);
  }
  function showErrors(diagnostics, merged) {
    const map = layoutShown ? null : merged;
    lastErrors = diagnostics.filter((d) => d.severity === 'error').map((d) => describeDiagnostic(d, merged.text, map));
    renderErrors();
    const n = lastErrors.length;
    setStatus(() => (n === 1 ? tr('netlistErrors1') : tr('netlistErrorsN', {n})), 'error');
  }

  function generate() {
    try { blocked = false; return buildNetlist(doc, {layout: true}).text; }
    catch (e) { if (!(e instanceof NetlistError)) throw e; blocked = true; setStatus(() => tr('netlistError', {message: e.message}), 'error'); return null; }
  }
  /** Replace the editor text by the text of the document (discarding unapplied edits). */
  function refreshFromDoc(status = null) {
    clearTimeout(timer);
    const full = generate();
    if (full === null) {                       // e.g. visual-only components have no text: show why, read-only
      const msg = els.status.textContent; hidden = []; syncedFull = syncedView = '* ' + msg;
      editor.setReadOnly(true); editor.setText(syncedView, {preserve: false}); clearErrors(); showBanner(false); return;
    }
    editor.setReadOnly(false);
    hidden = splitLayout(full).hidden; syncedFull = full; syncedView = display(full);
    editor.setText(syncedView);
    clearErrors(); showBanner(false);
    if (status) setStatus(status.fn, status.state); else setStatus(() => tr('netlistHint'), 'ok');
  }

  function applyNow() {
    clearTimeout(timer);
    if (blocked) return {ok: false, changed: false};
    const view = editor.getText();
    if (view === syncedView) { clearErrors(); showBanner(false); setStatus(() => tr('netlistHint'), 'ok'); return {ok: true, changed: false}; }
    const merged = mergedNow();
    let r;
    applying = true;
    try { r = applyNetlistText(stack, merged.text, {keepNodeNames: true, files: getFiles(), label: tr('netlistUndoLabel')}); }
    catch (e) {
      if (!(e instanceof EditorError)) throw e;
      applying = false;
      lastErrors = [{line: 0, code: 'unknown', key: 'nlErr.unknown', params: {message: tr('netlistApplyFailed', {message: e.message})}, severity: 'error', hiddenLine: false}];
      renderErrors(); setStatus(() => tr('netlistErrors1'), 'error');
      return {ok: false, changed: false};
    } finally { applying = false; }
    if (!r.ok) { showErrors(r.diagnostics, merged); return r; }
    // the document now has the text's circuit: its layout lines (new components, wires) replace the hidden ones
    let gen = null; try { gen = buildNetlist(doc, {layout: true}).text; } catch (e) { if (!(e instanceof NetlistError)) throw e; }
    if (gen !== null) hidden = splitLayout(gen).hidden;
    syncedView = view; syncedFull = layoutShown ? view : mergeLayout(view, hidden).text;
    clearErrors(); showBanner(false);
    const s = r.summary;
    const approx = r.diagnostics.some((d) => d.code === 'behavioral-b-resistor-approximation');
    const tableApprox = r.diagnostics.some((d) => d.code === 'behavioral-table-approximation');
    const fn = () => (r.changed ? tr('netlistApplied', {added: s.added.length + s.renamed.length, removed: s.removed.length, changed: s.changed.length}) : tr('netlistNoChange')) + (approx ? ' ' + tr('irApproxWarning') : '') + (tableApprox ? ' ' + tr('tableApproxWarning') : '');
    setStatus(fn, 'applied');
    // once the editor is not being used the text is regenerated (canonical order, the new @pos/@wire lines)
    if (!editor.hasFocus()) refreshFromDoc({fn, state: 'applied'});
    return r;
  }

  function onUserChange() {
    if (blocked) return;
    clearTimeout(timer);
    if (editor.getText() === syncedView) { clearErrors(); showBanner(false); setStatus(() => tr('netlistHint'), 'ok'); return; }
    setStatus(() => tr('netlistPending'), 'pending');
    timer = setTimeout(applyNow, debounceMs);
  }

  const editor = await createNetlistEditor({
    host: els.host, label: tr('netlistEditorLabel'), onChange: onUserChange, onApply: applyNow,
    onBlur: () => { if (!isDirty() && !blocked) { const full = generate(); if (full !== null && display(full) !== syncedView) refreshFromDoc(statusFn ? {fn: statusFn, state: els.status.dataset.state} : null); } },
  });
  let scheduled = false;
  stack.subscribe(() => {
    if (applying || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {                       // coalesces the events of one gesture
      scheduled = false;
      if (isDirty()) { showBanner(true); return; }
      refreshFromDoc();
    });
  });

  els.reload.addEventListener('click', () => { refreshFromDoc(); editor.focus(); });
  els.keep.addEventListener('click', () => { showBanner(false); editor.focus(); });
  els.layout.addEventListener('change', () => {
    const dirty = isDirty(), full = dirty ? mergedNow().text : null;
    layoutShown = els.layout.checked; store.set(LAYOUT_KEY, layoutShown ? '1' : '0');
    if (!dirty) { refreshFromDoc(); return; }
    const sp = splitLayout(full);
    hidden = sp.hidden;
    editor.setText(display(full)); syncedView = display(syncedFull);
    if (lastErrors) { clearErrors(); onUserChange(); }
  });
  refreshFromDoc();

  return {
    editor, applyNow, refreshFromDoc, isDirty,
    getText: () => editor.getText(),
    getFullText: () => mergedNow().text,
    isLayoutShown: () => layoutShown,
    refreshLabels() { editor.setLabel(tr('netlistEditorLabel')); if (statusFn) els.status.textContent = statusFn(); if (lastErrors) renderErrors(); },
  };
}
