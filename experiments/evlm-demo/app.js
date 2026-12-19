// Demonstration of the PROPOSED .evlm model language (docs/evlm/README.md): five example files in the EEVL CodeMirror editor with
// the .evlm highlighting (assets/js/ui/evlm-mode.js), C and EEVL Scripts highlighted inside fences. Nothing is simulated or sent anywhere;
// Fast Sim does not read this syntax yet. The text can be edited and downloaded; the examples are read from docs/evlm/examples/.
// "Check model" runs the validator (assets/js/evlm/validate.js) with the Fast Sim pins and lists each problem with code and line.
import {initialize} from '../../assets/js/common.js';
import {language as initialLanguage} from '../../assets/js/i18n.js';
import {createCodeEditor} from '../../assets/js/ui/code-editor.js?v=1.1.183';
import {downloadBlob} from '../../assets/js/util.js?v=1.1.183';
import {createExampleStore} from './example-store.js';
import {validateEvlm} from '../../assets/js/evlm/validate.js';
import {portSpecs, optionalPorts} from '../../assets/js/fastsim/model.js';

const $ = (id) => document.getElementById(id);
const EXAMPLES = Object.freeze(Object.fromEntries(['pll_lab', 'buck_isr', 'buck_interleaved', 'inverter_bus', 'supervisor_futuro']
  .map((id) => [id, `../../docs/evlm/examples/${id}.evlm`])));
const locales = await (await fetch('locales.json')).json();
let lang = initialLanguage in locales ? initialLanguage : 'en';
const tr = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), locales[lang]?.[key] ?? locales.en[key] ?? key);
let editor = null, current = 'pll_lab', stateKey = '';

function setState(key, vars = {}) { stateKey = key; $('state').textContent = key ? tr(key, vars) : ''; }
const store = createExampleStore(async (id) => {
  const res = await fetch(EXAMPLES[id], {cache: 'no-cache'});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
});
/** Validate the text and list the problems under the editor. */
function check() {
  const r = validateEvlm(editor.getText(), {lang, engine: {portSpecs, optionalPorts}});
  const errors = r.issues.filter((i) => i.severity === 'error').length, warnings = r.issues.length - errors;
  $('issues').replaceChildren(...r.issues.map((i) => {
    const li = document.createElement('li');
    li.className = i.severity === 'error' ? 'ev-error' : 'ev-warning';
    li.textContent = `${i.code} · ${tr('position', {line: i.line, col: i.col})}: ${i.message}`;
    return li;
  }));
  $('summary').textContent = r.issues.length ? tr('issuesFound', {errors, warnings}) : tr('noIssues');
}
async function show(id) {
  current = id; $('example').value = id;
  try { editor.setText(await store.select(id, store.shown ? editor.getText() : undefined)); setState(''); }
  catch (e) { editor.setText(''); setState('loadError', {message: String(e?.message ?? e)}); }
  check();
}
/** Example labels: the inverter is a sketch (the bus is reserved) and the supervisor is a future section. */
const TAGS = {inverter_bus: 'sketch', supervisor_futuro: 'future'};
function applyLanguage() {
  document.documentElement.lang = lang;
  for (const o of $('example').options) o.textContent = `${o.value}.evlm${TAGS[o.value] ? ` (${tr(TAGS[o.value])})` : ''}`;
  document.querySelectorAll('[data-local]').forEach((n) => { n.textContent = tr(n.dataset.local); });
  editor?.setLabel(tr('editorLabel'));
  if (stateKey) setState(stateKey);
  if (editor) check();
}

await initialize();
lang = $('language')?.value in locales ? $('language').value : lang;
applyLanguage();
editor = await createCodeEditor({host: $('editor'), label: tr('editorLabel'), language: 'evlm', text: ''});
await show(current);
$('language')?.addEventListener('change', (e) => { lang = e.target.value in locales ? e.target.value : 'en'; applyLanguage(); });
$('example').addEventListener('change', (e) => show(e.target.value));
$('validate').addEventListener('click', check);
$('reset').addEventListener('click', async () => { store.reset(current); await show(current); if (store.shown === current) setState('restored'); });
$('download').addEventListener('click', () => { downloadBlob(new Blob([editor.getText()], {type: 'text/plain;charset=utf-8'}), `${current}.evlm`, 2000); setState('downloaded', {name: `${current}.evlm`}); });
document.documentElement.dataset.ready = '1';
