// Demonstration of the PROPOSED .evlm model language (docs/evlm/README.md): two complete example files in the EEVL CodeMirror editor with
// the .evlm highlighting (assets/js/ui/evlm-mode.js), C and EEVL Scripts highlighted inside fences. Nothing is simulated or sent anywhere;
// Fast Sim does not read this syntax yet. The text can be edited and downloaded; the examples are read from docs/evlm/examples/.
import {initialize} from '../../assets/js/common.js';
import {language as initialLanguage} from '../../assets/js/i18n.js';
import {createCodeEditor} from '../../assets/js/ui/code-editor.js?v=1.1.183';
import {downloadBlob} from '../../assets/js/util.js?v=1.1.183';

const $ = (id) => document.getElementById(id);
const EXAMPLES = Object.freeze({pll_lab: '../../docs/evlm/examples/pll_lab.evlm', buck_isr: '../../docs/evlm/examples/buck_isr.evlm'});
const locales = await (await fetch('locales.json')).json();
let lang = initialLanguage in locales ? initialLanguage : 'en';
const tr = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), locales[lang]?.[key] ?? locales.en[key] ?? key);
const texts = new Map();   // example id -> text as last edited here (memory only)
let editor = null, current = 'pll_lab', stateKey = '';

function setState(key, vars = {}) { stateKey = key; $('state').textContent = key ? tr(key, vars) : ''; }
async function original(id) {
  const res = await fetch(EXAMPLES[id], {cache: 'no-cache'});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
async function show(id) {
  if (editor && current) texts.set(current, editor.getText());
  current = id;
  try {
    if (!texts.has(id)) texts.set(id, await original(id));
    editor.setText(texts.get(id)); setState('');
  } catch (e) { setState('loadError', {message: String(e?.message ?? e)}); }
}
function applyLanguage() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-local]').forEach((n) => { n.textContent = tr(n.dataset.local); });
  editor?.setLabel(tr('editorLabel'));
  if (stateKey) setState(stateKey);
}

await initialize();
lang = $('language')?.value in locales ? $('language').value : lang;
applyLanguage();
editor = await createCodeEditor({host: $('editor'), label: tr('editorLabel'), language: 'evlm', text: ''});
await show(current);
$('language')?.addEventListener('change', (e) => { lang = e.target.value in locales ? e.target.value : 'en'; applyLanguage(); });
$('example').addEventListener('change', (e) => show(e.target.value));
$('reset').addEventListener('click', async () => { texts.delete(current); await show(current); setState('restored'); });
$('download').addEventListener('click', () => { downloadBlob(new Blob([editor.getText()], {type: 'text/plain;charset=utf-8'}), `${current}.evlm`, 2000); setState('downloaded', {name: `${current}.evlm`}); });
document.documentElement.dataset.ready = '1';
