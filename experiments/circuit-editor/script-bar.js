// Run bar of the initial / final script block of EEVL Spice: shown over the canvas while exactly that block is selected.
// ▶ of the initial script runs it (in a Worker) and lists the variables it defined, its output or its error; the final script's ▶ stays disabled
// until a simulation has run; then it runs in the Worker over the signals of that simulation and draws its figures.
import {runInitScript, runFinalScript} from '../../assets/js/circuits/workspace-client.js';

const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } e.append(...kids); return e; };

export function mountScriptBar({view, doc, container, t, hasResults = () => false, run = runInitScript, runFinal = runFinalScript, finalInput = () => null, initText = () => '', onVariables = () => {}, onFinal = () => {}}) {
  const title = h('strong', {class: 'ce-scriptbar-title'});
  const play = h('button', {type: 'button', class: 'ce-btn ce-scriptbar-play', id: 'scriptbar-run'}, '▶');
  const status = h('span', {class: 'ce-scriptbar-status', 'aria-live': 'polite'});
  const out = h('pre', {class: 'ce-scriptbar-out', id: 'scriptbar-out'});
  const bar = h('div', {class: 'ce-scriptbar', id: 'scriptbar', role: 'group', hidden: ''}, h('div', {class: 'ce-scriptbar-head'}, title, play, status), out);
  container.append(bar);
  let current = null, token = 0;
  const scriptSelected = () => {
    const keys = view.getSelection();
    if (keys.length !== 1 || !keys[0].startsWith('c:')) return null;
    const c = doc.getComponent(keys[0].slice(2));
    return c && c.params?.role && c.params.role !== 'none' ? c : null;
  };
  const sync = () => {
    const c = scriptSelected();
    if (c?.id !== current?.id) { out.textContent = ''; status.textContent = ''; token++; }
    current = c;
    bar.hidden = !c;
    if (!c) return;
    title.textContent = t(c.params.role === 'init' ? 'script.init' : 'script.post');
    const final = c.params.role === 'post';
    play.disabled = final && !hasResults();
    play.title = final && !hasResults() ? t('script.needsRun') : t('script.run');
    play.setAttribute('aria-label', play.title);
  };
  play.addEventListener('click', async () => {
    const c = current; if (!c) return;
    const final = c.params.role === 'post';
    if (final && !hasResults()) return;
    const mine = ++token; play.disabled = true; status.textContent = t('script.running'); out.textContent = '';
    const r = final ? await runFinal(initText(), c.params.text, finalInput() ?? {}) : await run(c.params.text);
    if (mine !== token) return;
    play.disabled = false;
    if (!r.ok) { status.textContent = t('script.failed'); out.textContent = r.message; out.dataset.state = 'error'; sync(); return; }
    out.dataset.state = 'ok'; status.textContent = t('script.done'); if (final) onFinal(r); else onVariables(r.variables ?? []);
    sync();
    out.textContent = [...(r.output ?? []), ...(r.variables ?? []).map((v) => `${v.name} = ${v.text}`)].join('\n') || t('script.noVariables');
  });
  const unsub = view.subscribeEditing(sync);
  sync();
  return {sync, destroy() { unsub(); bar.remove(); }};
}
