// Real-browser check of the parameters table of the Model tab (docs/FAST-SIM.md, section 3) with values that are not numbers: a text with choices is a
// list, true / false a checkbox; the choice goes to the .evlm text, the diagram of its `case` is drawn, and Simulate uses it.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-parameters-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const MODEL = `evlm 1
model t
  parameters
    m = param('a', choices=['a', 'b'], label='Tipo')
    big = param(true, label='Grande')
    k = param(3, min=1, group='G')
  end
  \`\`\`evls init
  g = k*(1 + strcmp(m, 'b'))*(1 + 9*big);
  \`\`\`
  netlist
    G = ground(p=gnd)
    V = vdc(p=x, n=gnd, V=g)
  end
  variants m
    case 'a'
      netlist
        R = resistor(p=x, n=gnd, R=1)
      end
    case 'b'
      netlist
        R = resistor(p=x, n=gnd, R=1)
        R2 = resistor(p=x, n=gnd, R=2)
      end
  end
  probes
    vx = probe(net=x)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
const cell = (name) => `[...document.querySelectorAll('#pane-model .fs-table tr')].find(r=>r.querySelector('[data-col=name]')?.value===${J(name)}).querySelector('td [data-col=value]')`;
const status = () => ev("document.querySelector('#run-status').textContent");
/** Runs and returns the value of `g` in the Workspace. */
async function run() {
  await ev("(document.querySelector('#run-status').textContent='',true)");
  await ev(`${T}.runSimulation()`);
  await wait(async () => /finished in|Simulation error|Invalid model/.test(await status()), 'end of the run');
  assert.match(await status(), /finished in/);
  const rows = await ev("[...document.querySelectorAll('#dock-right tr')].map(r=>[...r.children].map(c=>c.textContent.trim()))");
  const row = rows.find((r) => r.some((c) => /^\W?x?g$/.test(c)));
  assert.ok(row, `g in ${JSON.stringify(rows)}`);
  return Number(row.find((c) => /^\d+$/.test(c)));
}
try {
  await size(1366, 850);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  await ev("(()=>{const s=document.querySelector('#language');s.value='en';s.dispatchEvent(new Event('change'));return true})()");
  const lab = await readFile(new URL('../docs/evlm/examples/pll_lab.evlm', import.meta.url), 'utf8');
  await ev(`${T}.openModelText(${J(lab)},'pll_lab.evlm')`);
  await wait(() => ev(`${T}.model.name==='pll_lab'`), 'the example with a text, a switch and an inherited period opens');
  assert.equal(await ev("document.querySelectorAll('#pane-model [aria-invalid]').length"), 0);
  assert.equal(await ev(`${cell('Ts')}.value`), 'inherit');
  console.log('PASS  a model with text, true / false and inherit in the root parameters opens');

  await ev(`${T}.openModelText(${J(MODEL)},'t.evlm')`);
  await wait(() => ev(`${T}.model.name==='t'`), 'open');
  assert.deepEqual(await ev(`[${cell('m')}.tagName,[...${cell('m')}.options].map(o=>o.textContent).join(),${cell('big')}.type,${cell('k')}.type]`), ['SELECT', 'a,b', 'checkbox', 'text']);
  assert.equal(await run(), 30);
  await ev(`(()=>{const s=${cell('m')};s.value="'b'";s.dispatchEvent(new Event('input'));s.dispatchEvent(new Event('change'));return true})()`);
  assert.equal(await run(), 60);
  assert.ok(await ev(`${T}.doc.state.components.some(c=>c.id==='R2')`), 'the diagram of the chosen case');
  assert.match(await ev(`${T}.evlmDoc.text`), /m = param\('b', choices=\['a', 'b'\], label='Tipo'\)/);
  await ev(`(${cell('big')}.click(),true)`);
  assert.equal(await run(), 6);
  assert.match(await ev(`${T}.evlmDoc.text`), /big = param\(false, label='Grande'\)/);
  assert.match(await ev(`${T}.evlmDoc.text`), /k = param\(3, min=1, group='G'\)/);
  await shot('parametros');
  console.log('PASS  the list and the checkbox change the text, the diagram and the simulation');
  // an instance of a submodel with types: the names of the options, in the language of the page, and the port that only one of them has
  const two = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nAM = ammeter(p=a, n=e, i=ia)\nX = v(p=e, n=gnd, tipo='b', o=m)\nR9 = resistor(p=m, n=gnd, R=1)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nmodel v\nports\np = electrical()\nn = electrical()\no = electrical(when=tipo == 'b')\nend\nparameters\ntipo = param('a', choices=['a', 'b'], label='Tipo', labels={a: 'Direto', b: text(pt_BR='Com meio', en='With middle')})\nend\nvariants tipo\ncase 'a'\nnetlist\nR1 = resistor(p=p, n=n, R=1)\nend\ncase 'b'\nnetlist\nR1 = resistor(p=p, n=o, R=1)\nR2 = resistor(p=o, n=n, R=1)\nend\nend\nend\nend\n`;
  await ev(`${T}.openModelText(${J(two)},'two.evlm')`); await wait(() => ev(`${T}.doc.state.components.some(c=>c.id==='X')`), 'two types');
  const pins = () => ev(`[...${T}.view.svg.querySelectorAll("[data-sym=submodel] [data-pin]")].map(x=>x.getAttribute('data-pin')).sort().join()`), wires = () => ev(`${T}.doc.state.wires.length`), before = await wires();
  assert.equal(await pins(), 'n,o,p'); await shot('tipo-b');
  await ev(`(()=>{${T}.view.selectComponents(['X']);${T}.view.inspector.show('X');return true})()`);
  assert.deepEqual(await ev(`[...document.querySelector('.eev-inspector [data-param=tipo]').options].map(o=>o.textContent)`), ['Direto', 'With middle']);
  await ev(`(()=>{const s=document.querySelector('.eev-inspector [data-param=tipo]');s.value="'a'";s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await wait(async () => await pins() === 'n,p', 'the port leaves the symbol'); assert.equal(await wires(), before - 1);
  assert.equal(await ev(`document.body.textContent.includes('does not have X.o')`), true, 'says which connection left'); await shot('tipo-a');
  assert.match(await ev(`${T}.modelEvlmText()`), /X = v\(p=e, n=gnd, tipo='a'\)/);
  await ev(`${T}.stack.undo();true`); assert.equal(await pins(), 'n,o,p'); assert.equal(await wires(), before); assert.match(await ev(`${T}.modelEvlmText()`), /X = v\(p=e, n=gnd, tipo='b', o=\w+\)/);
  console.log('PASS  an instance changes type: option names, port, wires, message, text and undo');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
