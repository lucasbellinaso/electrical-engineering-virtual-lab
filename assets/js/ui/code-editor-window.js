// Enlargeable, resizable window for a code editor (a modal <dialog> with the CodeMirror editor of code-editor.js inside).
// Needs `assets/css/editor-shell.css` on the page (the `.ce-win` window look, shared with the editors of the project); the sizing
// rules below are adopted by this module itself (no inline <style>, which the page CSP `style-src 'self'` forbids).
// The Fast Sim has its own copy of this pattern in `buildSimpleCPanel` (experiments/fast-sim/app.js); moving it here is left for a separate change.
import {createCodeEditor} from './code-editor.js?v=1.1.183';

let sheetAdded = false;
function ensureStyles() {
  if (sheetAdded || !('adoptedStyleSheets' in Document.prototype)) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`.cew{inset:0;margin:auto;display:none;flex-direction:column;resize:both;overflow:hidden;width:min(64rem,calc(100vw - 2rem));height:min(40rem,calc(100vh - 2rem));min-width:min(20rem,calc(100vw - 2rem));min-height:12rem}
.cew[open]{display:flex}.cew .ce-win-body{flex:1;min-height:0;display:flex;padding:0}.cew .cew-host{flex:1;min-width:0;min-height:0;display:flex}
.cew .ce-win-foot{align-items:center;justify-content:flex-end}.cew .cew-status{margin-right:auto;font-size:.85rem}`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; sheetAdded = true;
}
let counter = 0;

/**
 * Opens the window and resolves with {dialog, editor, status(text), close()} once the editor is ready.
 * `onChange(text)` fires on every user edit; `onClose(text)` once, when the window closes (any way) with the final text.
 * `actions`: [{label, run}] extra buttons in the footer (e.g. Compile); `run` receives the current text and `status(text)`.
 */
export async function openCodeEditorWindow({title, text = '', language = 'c', label = title, closeLabel = 'Close', actions = [], onChange = () => {}, onClose = () => {}}) {
  ensureStyles();
  const id = `cew-title-${++counter}`, dialog = document.createElement('dialog');
  dialog.className = 'ce-win cew'; dialog.setAttribute('aria-labelledby', id);
  const mk = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt !== undefined) n.textContent = txt; return n; };
  const head = mk('div', 'ce-win-head'), h2 = mk('h2', '', title); h2.id = id; head.append(h2);
  const body = mk('div', 'ce-win-body'), host = mk('div', 'cew-host'); body.append(host);
  const foot = mk('div', 'ce-win-foot'), statusEl = mk('span', 'cew-status'); statusEl.setAttribute('role', 'status');
  const close = mk('button', 'ce-btn', closeLabel); close.type = 'button';
  foot.append(statusEl);
  dialog.append(head, body, foot);
  document.body.append(dialog); dialog.showModal();
  let editor = null;
  const status = (m) => { statusEl.textContent = m; };
  editor = await createCodeEditor({host, label, language, text, onChange: () => onChange(editor.getText())});
  for (const {label: l, run} of actions) {
    const b = mk('button', 'ce-btn', l); b.type = 'button'; b.addEventListener('click', () => run(editor.getText(), status)); foot.append(b);
  }
  foot.append(close);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { const final = editor.getText(); editor.destroy(); dialog.remove(); onClose(final); }, {once: true});
  editor.focus();
  return {dialog, editor, status, close: () => dialog.close()};
}
