// C → Wasm page: a project of .c/.h files (CodeMirror editor), one marked .c compiled with the project's WCC compiler, optionally
// hardened with Binaryen (in a Worker, pinned CDN version), checked against the black-box contract and downloaded as a .wasm.
// The source is never uploaded or stored; see docs/C-WASM-PAGE.md.
import {initialize} from '../../assets/js/common.js';
import {language as initialLanguage} from '../../assets/js/i18n.js';
import {createCodeEditor} from '../../assets/js/ui/code-editor.js?v=1.1.183';
import {openCodeEditorWindow} from '../../assets/js/ui/code-editor-window.js';
import {createCCompiler} from '../../assets/js/c-compiler/index.js';
import {createHardener} from '../../assets/js/c-compiler/harden-client.js';
import {createWorkerTaskManager} from '../../assets/js/workers/task-manager.js';
import {simpleCExports} from '../../assets/js/fastsim/simple-c.js';
import {BINARYEN_URL, TEMPLATE_C} from './config.js';

const $ = (id) => document.getElementById(id);
const MAX_FILES = 128, MAX_BYTES = 2_000_000;
const locales = await (await fetch('locales.json')).json();
let lang = initialLanguage in locales ? initialLanguage : 'en';
const tr = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), locales[lang]?.[key] ?? locales.en[key] ?? key);

// ---- project state (memory only) ----
const files = new Map();          // path -> text
let active = null, mainFile = null, editor = null, windowOpen = false, busy = false;
let statusState = ['', {}], filesNoteState = null, result = null;

function validPath(path) {
  return typeof path === 'string' && path.length > 0 && path.length <= 240 && /\.(c|h)$/.test(path) &&
    path.split('/').every((s) => /^[A-Za-z0-9_.-]+$/.test(s) && s !== '.' && s !== '..');
}
const byteLength = (s) => new TextEncoder().encode(s).length;
const totalBytes = () => [...files.values()].reduce((n, s) => n + byteLength(s), 0);
const isC = (name) => name.endsWith('.c');

function syncActiveText() { if (editor && active && files.has(active)) files.set(active, editor.getText()); }
function selectFile(name) {
  syncActiveText(); active = name;
  editor?.setText(files.get(name) ?? ''); $('file-name').value = name ?? '';
  renderFiles();
}
function renderFiles() {
  const list = $('file-list'); list.replaceChildren();
  for (const name of [...files.keys()].sort()) {
    const li = document.createElement('li'); if (name === active) li.dataset.active = '';
    const pick = Object.assign(document.createElement('button'), {type: 'button', className: 'cw-pick', textContent: name});
    if (name === active) pick.setAttribute('aria-current', 'true');
    pick.addEventListener('click', () => selectFile(name)); li.append(pick);
    if (isC(name)) {
      const label = document.createElement('label'), radio = Object.assign(document.createElement('input'), {type: 'radio', name: 'main', checked: name === mainFile});
      radio.setAttribute('aria-label', tr('mainLabel', {name})); radio.addEventListener('change', () => { mainFile = name; });
      label.append(radio, tr('mainShort')); li.append(label);
    }
    const x = Object.assign(document.createElement('button'), {type: 'button', className: 'cw-x', textContent: '×'});
    x.setAttribute('aria-label', tr('removeFile', {name})); x.addEventListener('click', () => removeFile(name)); li.append(x);
    list.append(li);
  }
  const has = files.size > 0;
  for (const id of ['file-name', 'enlarge', 'download-source']) $(id).disabled = !has;
  if (!has) { filesNoteState = ['noFiles', {}]; } else if (filesNoteState?.[0] === 'noFiles') filesNoteState = null;
  renderFilesNote();
}
function renderFilesNote() {
  const c = [...files.keys()].filter(isC).length, h = files.size - c;
  $('files-note').textContent = filesNoteState ? tr(...filesNoteState) : files.size ? tr('filesNote', {count: files.size, c, h}) : '';
}
function removeFile(name) {
  syncActiveText(); files.delete(name);
  if (mainFile === name) mainFile = [...files.keys()].filter(isC).sort()[0] ?? null;
  if (active === name) active = [...files.keys()].sort()[0] ?? null;
  editor?.setText(files.get(active) ?? ''); $('file-name').value = active ?? ''; renderFiles();
}
function addFile(path, text) {
  if (!validPath(path) || (files.size >= MAX_FILES && !files.has(path))) return false;
  const old = files.has(path) ? byteLength(files.get(path)) : 0;
  if (totalBytes() - old + byteLength(text) > MAX_BYTES) return false;
  files.set(path, text);
  if (!mainFile && isC(path)) mainFile = path;
  return true;
}
async function addBrowserFiles(list) {
  syncActiveText(); let skipped = 0, rejected = false, first = null;
  for (const f of list) {
    const rel = (f.webkitRelativePath || f.name).split('/'); if (f.webkitRelativePath) rel.shift();
    const path = rel.join('/');
    if (!/\.(c|h)$/.test(path)) { skipped++; continue; }
    if (f.size > MAX_BYTES || !addFile(path, await f.text())) { rejected = true; if (!validPath(path)) skipped++; continue; }
    first ??= path;
  }
  filesNoteState = rejected ? ['tooMany', {}] : skipped ? ['skipped', {count: skipped}] : null;
  if (first) selectFile(first); else renderFiles();
}
function newFile() {
  syncActiveText(); let n = 1, name = 'controller.c';
  while (files.has(name)) name = `controller${++n}.c`;
  addFile(name, files.size ? '' : TEMPLATE_C); selectFile(name); editor?.focus();
}

// ---- status ----
function setStatus(key, vars = {}) { statusState = [key, vars]; $('status').textContent = key ? tr(key, vars) : ''; }
function showErrors(text) { const pre = $('errors'); pre.hidden = !text; pre.textContent = text ?? ''; }

// ---- workers ----
const exec = createWorkerTaskManager({
  timeoutMs: 20000, maxQueue: 2,
  createWorker: () => new Worker(new URL('./wasm-worker.js', import.meta.url), {type: 'module'}),
  decode: (d, id) => d?.id !== id ? null : d.type === 'result' ? {type: 'result', result: d.result} : d.type === 'error' ? {type: 'error', error: new Error(d.message)} : null,
});

// ---- compile ----
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256(bytes) { return crypto?.subtle ? hex(await crypto.subtle.digest('SHA-256', bytes)) : '—'; }
const safeModuleName = () => { const v = $('module-name').value.trim(); return /^[A-Za-z0-9_.-]{1,60}$/.test(v) ? v.replace(/\.wasm$/, '') : 'controller'; };

async function compile() {
  if (busy) return; syncActiveText(); showErrors(null);
  if (!mainFile || !files.has(mainFile)) { setStatus('needMain'); return; }
  busy = true; $('compile').disabled = true; $('result').hidden = true; result = null;
  const level = $('level').value, compiler = createCCompiler(), hardener = createHardener({binaryenUrl: BINARYEN_URL});
  try {
    setStatus('compiling');
    const project = {[mainFile]: files.get(mainFile)};
    for (const [name, text] of files) if (name.endsWith('.h')) project[name] = text;
    const raw = await compiler.compile({files: project, entryPoints: simpleCExports, noMain: true});
    if (raw.exitCode !== 0 || !raw.wasm) { setStatus(''); showErrors(`${tr('compileError')}\n\n${raw.stderr || raw.stdout || ''}`); return; }
    let out = raw.wasm;
    if (level === 'strip') {
      setStatus('hardening');
      try { out = (await hardener.harden(raw.wasm, 'strip')).wasm; }
      catch (e) { setStatus(''); showErrors(tr('hardenError', {message: String(e?.message ?? e)})); return; }
    }
    setStatus('checking');
    const inspection = await exec.submit({op: 'inspect', a: out});
    result = {raw: raw.wasm, out, level, inspection, hash: await sha256(out), rawHash: await sha256(raw.wasm), name: safeModuleName()};
    renderResult(); setStatus('done');
  } catch (e) { setStatus(''); showErrors(String(e?.message ?? e)); }
  finally { compiler.dispose(); hardener.dispose(); busy = false; $('compile').disabled = false; }
}

function renderResult() {
  if (!result) return;
  const {out, raw, inspection, hash, level} = result, facts = $('facts'); facts.replaceChildren();
  const row = (k, v) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = tr(k); dd.append(v); facts.append(dt, dd); };
  const code = (t) => Object.assign(document.createElement('code'), {textContent: t});
  row('factSize', `${out.length} B`); row('factRaw', `${raw.length} B`); row('factLevel', level);
  row('factHash', code(hash));
  row('factExports', code(inspection.exports.map((e) => e.name).join(', ') || '—'));
  row('factImports', inspection.imports.length ? code(inspection.imports.map((i) => `${i.module}.${i.name}`).join(', ')) : tr('noImports'));
  const list = $('problems'); list.replaceChildren();
  if (inspection.ok) { const li = document.createElement('li'); li.textContent = tr('contractOk'); li.dataset.ok = ''; list.append(li); }
  else for (const p of inspection.problems) { const li = document.createElement('li'); li.textContent = tr(`problem-${p.code}`, {name: p.name ?? ''}); list.append(li); }
  $('result').hidden = false;
}
function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], {type})), a = Object.assign(document.createElement('a'), {href: url, download: name});
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function verify() {
  const nin = Number($('nin').value), nout = Number($('nout').value), out = $('verify-status');
  if (!result) return;
  if (![nin, nout].every((n) => Number.isInteger(n) && n >= 1 && n <= 16)) { out.textContent = tr('verifyPorts'); return; }
  $('verify').disabled = true; out.textContent = tr('verifying');
  try {
    const r = await exec.submit({op: 'compare', a: result.raw, b: result.out, nin, nout});
    out.textContent = r.same ? tr('verifySame', {steps: r.steps}) : tr('verifyDiff', {step: r.firstDifference.step, output: r.firstDifference.output + 1, a: r.firstDifference.a, b: r.firstDifference.b});
  } catch (e) { out.textContent = e?.code === 'timeout' ? tr('verifyTimeout') : tr('verifyError', {message: String(e?.message ?? e)}); }
  finally { $('verify').disabled = false; }
}

// ---- static text and language ----
function applyLanguage() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-local]').forEach((n) => { n.textContent = tr(n.dataset.local); });
  editor?.setLabel(tr('editorLabel')); setStatus(...statusState); renderFiles(); renderResult();
}

// ---- wiring ----
await initialize();
lang = $('language')?.value in locales ? $('language').value : lang;
editor = await createCodeEditor({host: $('editor'), label: tr('editorLabel'), language: 'c', text: '', onChange: syncActiveText});
$('language')?.addEventListener('change', (e) => { lang = e.target.value in locales ? e.target.value : 'en'; applyLanguage(); });
$('open-folder').addEventListener('click', () => $('folder-input').click());
$('add-files').addEventListener('click', () => $('files-input').click());
for (const id of ['folder-input', 'files-input']) $(id).addEventListener('change', async (e) => { await addBrowserFiles([...e.target.files]); e.target.value = ''; });
$('new-file').addEventListener('click', newFile);
$('compile').addEventListener('click', compile);
$('download').addEventListener('click', () => result && download(result.out, `${result.name}.wasm`, 'application/wasm'));
$('verify').addEventListener('click', verify);
$('download-source').addEventListener('click', () => { syncActiveText(); if (active) download(files.get(active), active.split('/').pop(), 'text/plain'); });
$('file-name').addEventListener('change', (e) => {
  const to = e.target.value.trim(); syncActiveText();
  if (!active || to === active) return;
  if (!validPath(to)) { filesNoteState = ['badName', {}]; e.target.value = active; renderFilesNote(); return; }
  if (files.has(to)) { filesNoteState = ['dupName', {}]; e.target.value = active; renderFilesNote(); return; }
  files.set(to, files.get(active)); files.delete(active); if (mainFile === active) mainFile = isC(to) ? to : null; active = to; filesNoteState = null;
  if (!mainFile && isC(to)) mainFile = to; renderFiles();
});
$('enlarge').addEventListener('click', async () => {
  if (windowOpen || !active) return; syncActiveText(); windowOpen = true;
  try {
    await openCodeEditorWindow({title: `${tr('enlargedTitle')} — ${active}`, text: files.get(active) ?? '', language: 'c', label: tr('editorLabel'), closeLabel: tr('close'),
      onChange: (text) => files.set(active, text), onClose: (text) => { files.set(active, text); editor.setText(text); windowOpen = false; $('enlarge').focus(); }});
  } catch (e) { windowOpen = false; throw e; }
});
applyLanguage();
window.addEventListener('pagehide', () => exec.dispose());
