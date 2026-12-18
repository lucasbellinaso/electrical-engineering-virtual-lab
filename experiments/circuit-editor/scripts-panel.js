// "Scripts" tab of EEVL Spice (left column): the initial and the final script of the circuit, each in the formatted code editor with its own ▶.
// The text is stored in the same hidden note component as before (role init | post), so files stay compatible; documents that still show the
// old script note on the canvas open with their text here. ▶ of the initial script runs it (in a Worker) and lists the variables it defined;
// the final script's ▶ stays disabled until a simulation has run, then it runs over the signals of that simulation and draws its figures.
import {runInitScript, runFinalScript} from '../../assets/js/circuits/workspace-client.js?v=1.1.183';
import {createCodeEditor} from '../../assets/js/ui/code-editor.js?v=1.1.183';
import {createAnalysisMenu} from '../../assets/js/ui/analysis-menu.js?v=1.1.183';
import {appendScriptLines} from '../../assets/js/ui/context-menu.js?v=1.1.183';

const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } e.append(...kids); return e; };
const START = {init: '% Initial script: define the variables of the circuit\n', post: '% Final script: plots and analyses after the simulation\n'};

export async function mountScriptsPanel({view, stack, host, t, hasResults = () => false, run = runInitScript, runFinal = runFinalScript, finalInput = () => null, onVariables = () => {}, onFinal = () => {}, onLog = () => {}, createEditor = createCodeEditor, debounceMs = 400, analysis = null}) {
  const roles = ['init', 'post'], ui = {};
  let token = 0, applying = false;
  for (const role of roles) {
    const play = h('button', {type: 'button', class: 'ce-btn ce-script-play', id: `script-run-${role}`, 'data-role': role}, '▶');
    const status = h('span', {class: 'ce-script-status', id: `script-status-${role}`, 'aria-live': 'polite'});
    const title = h('strong', {class: 'ce-script-title', id: `script-title-${role}`});
    const box = h('div', {class: 'ce-script-editor', id: `script-editor-${role}`});
    const out = h('pre', {class: 'ce-script-out', id: `script-out-${role}`});
    host.append(h('section', {class: 'ce-script', 'data-role': role}, h('div', {class: 'ce-script-head'}, title, play, status), box, out));
    ui[role] = {play, status, title, box, out, editor: null, timer: 0, pending: null};
  }
  // "Análises ▾" of the final script: writes ready code (FFT, harmonics, measures, frequency) at the cursor or at the end of the script.
  const menu = analysis ? createAnalysisMenu({host: ui.post.play.parentElement, tr: t, getSignals: analysis.getSignals, getTime: analysis.getTime,
    hasEditorFocus: () => !!ui.post.editor?.hasFocus?.(),
    onInsert: (lines, {atCursor}) => {
      if (atCursor && ui.post.editor?.insertLines) { ui.post.editor.insertLines(lines); flush('post'); return; }
      flush('post'); view.setScriptText('post', appendScriptLines(view.scriptText('post'), lines)); sync();
    }}) : null;
  const label = (role) => t(role === 'init' ? 'script.init' : 'script.post');
  const syncPlay = () => {
    const needs = !hasResults();
    ui.post.play.disabled = needs; ui.post.play.title = needs ? t('script.needsRun') : t('script.run'); ui.post.play.setAttribute('aria-label', ui.post.play.title);
    ui.init.play.title = t('script.run'); ui.init.play.setAttribute('aria-label', t('script.run'));
  };
  const flush = (role) => { const u = ui[role]; if (u.timer) { clearTimeout(u.timer); u.timer = 0; } if (u.pending !== null) { const v = u.pending; u.pending = null; view.setScriptText(role, v); } };
  for (const role of roles) {
    const u = ui[role];
    u.editor = await createEditor({host: u.box, label: label(role), text: view.scriptText(role), onChange: () => {
      if (applying) return;
      u.pending = u.editor.getText();
      clearTimeout(u.timer); u.timer = setTimeout(() => flush(role), debounceMs);
    }});
  }
  const sync = () => {   // the document changed (undo, load, other edit): the editors follow it unless the person is typing
    for (const role of roles) {
      const u = ui[role]; u.title.textContent = label(role);
      if (u.pending !== null) continue;
      const text = view.scriptText(role);
      if (u.editor.getText() !== text) { applying = true; try { u.editor.setText(text); } finally { applying = false; } }
    }
    syncPlay(); menu?.refresh();
  };
  for (const role of roles) {
    const u = ui[role];
    u.play.addEventListener('click', async () => {
      flush(role);
      const final = role === 'post'; if (final && !hasResults()) return;
      const mine = ++token; u.play.disabled = true; u.status.textContent = t('script.running'); u.out.textContent = '';
      const text = u.editor.getText() || '';
      const r = final ? await runFinal(view.scriptText('init'), text, finalInput() ?? {}) : await run(text);
      if (mine !== token) return;
      u.play.disabled = false;
      if (!r.ok) { u.status.textContent = t('script.failed'); u.out.textContent = r.message; u.out.dataset.state = 'error'; onLog(`${label(role)}: ${r.message}`, 'error'); syncPlay(); return; }
      u.out.dataset.state = 'ok'; u.status.textContent = t('script.done');
      if (final) onFinal(r); else onVariables(r.variables ?? []);
      syncPlay();
      const lines = [...(r.output ?? []), ...(r.variables ?? []).map((v) => `${v.name} = ${v.text}`)];
      u.out.textContent = lines.join('\n') || t('script.noVariables');
      onLog(`${label(role)}: ${t('script.done')}`); for (const line of lines) onLog(line);   // the Output tab keeps the history
    });
  }
  const unsub = stack.subscribe(() => { sync(); });
  sync();
  /** Selects [from, to) of the script `role` in its editor and scrolls it into view (the text is first brought up to date with the document). */
  const reveal = (role, from, to) => { flush(role); sync(); ui[role]?.editor.reveal?.(from, to); };
  return {sync, reveal, flush: () => roles.forEach(flush), start: START, destroy() { unsub(); menu?.destroy(); for (const role of roles) { clearTimeout(ui[role].timer); ui[role].editor.destroy?.(); } host.replaceChildren(); }};
}
