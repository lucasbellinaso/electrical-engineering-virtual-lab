// Real-browser check of the control-port commands of the FastSim (C8): in an open submodel the context menu of the Canvas adds the Enable port, undo and
// redo take it and bring it back, and on the instance the control pin sits on the bottom face and follows the rotation, the mirroring and the undo.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-control-port-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, cdp, sleep} = page;
const T = 'window.__fastSimTest';
const MODEL = `evlm 1
model ctl
  netlist
    K = constant(y=a, value=1)
    X1 = acc(u=a, y=b)
    P1 = probe(u=b, name='b')
  end
  simulation = transient(tStop=0.01, dt=1e-4)
  model acc
    ports
      u = input()
      y = output()
    end
    netlist
      G = gain(u=u, y=y, K=2)
    end
  end
end
`;
const run = (code) => ev(`(${code})`);
const mouse = (type, x, y, button = 'left', buttons = 0) => cdp('Input.dispatchMouseEvent', {type, x, y, button, buttons, clickCount: 1});
const ports = () => run(`${T}.doc.state.components.filter((c) => c.type === 'port').map((c) => [c.params.name, c.params.portKind, c.params.control ?? ''])`);
/** Where the control pin of the instance sits in relation to the centre of the instance: 'b' | 't' | 'l' | 'r'. */
const face = () => ev(`(() => {
  const g = document.querySelector('#canvas [data-id="X1"]'), pin = g?.querySelector('rect[data-control], path[data-control]'), body = g?.querySelector('rect.fs-submodel');
  if (!g || !pin || !body) return null;
  const b = body.getBoundingClientRect(), p = pin.getBoundingClientRect(), c = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];   // the face is the side of the body the pin centre is beyond
  const [px, py] = c(p), inside = (v, lo, hi) => v >= lo && v <= hi;
  if (px < b.left) return 'l'; if (px > b.right) return 'r';
  if (py > b.bottom || (inside(px, b.left, b.right) && py > (b.top + b.bottom) / 2 && py >= b.bottom - 6)) return 'b';
  return 't';
})()`);

try {
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');}catch{}"});
  await size(1500, 950);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready === '1'`), 'the page opens', 60000);
  await run(`${T}.openModelText(${JSON.stringify(MODEL)}, 'ctl.evlm')`);   // a model of the reader: not protected
  await wait(() => run(`${T}.doc.state.components.some((c) => c.id === 'X1')`), 'the model opens');
  await sleep(500);
  assert.equal(await face(), null, 'no control pin yet');
  // inside the submodel: the context menu of the empty Canvas adds the Enable port
  await run(`${T}.openSub('acc')`);
  await wait(() => run(`${T}.path.length === 1`), 'the submodel opens');
  await sleep(400);
  const before = await ports();
  const [x, y] = await run(`((r) => [r.right - 40, r.bottom - 40])(document.querySelector('#canvas').getBoundingClientRect())`);
  const menu = async () => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y, 'right', 2); await mouse('mouseReleased', x, y, 'right', 0); await wait(() => ev(`!!document.querySelector('.eev-menu')`), 'the menu'); };
  await menu();
  assert.deepEqual(await ev(`[...document.querySelectorAll('.eev-menu [data-action^="cport-"]')].map((b) => [b.dataset.action, b.disabled])`), [['cport-add-enable', false], ['cport-add-trigger', false]]);
  await ev(`(document.querySelector('.eev-menu [data-action="cport-add-enable"]').click(), true)`);
  await wait(async () => (await ports()).length === before.length + 1, 'the Enable port is added');
  assert.ok((await ports()).some(([n, k, c]) => n === 'en' && k === 'in' && c === 'enable'));
  // the new port stays selected: its menu shows the kind (Enable checked), and the kind can change to Trigger and back by undo
  await menu();
  assert.deepEqual(await ev(`[...document.querySelectorAll('.eev-menu [data-action^="cport-"]')].map((b) => [b.dataset.action, b.getAttribute('aria-checked'), b.disabled])`),
    [['cport-kind-data', 'false', false], ['cport-kind-enable', 'true', false], ['cport-kind-trigger', 'false', false], ['cport-remove', null, false]]);
  await ev(`(document.querySelector('.eev-menu [data-action="cport-kind-trigger"]').click(), true)`);
  await wait(async () => (await ports()).some(([n, , c]) => n === 'en' && c === 'trigger'), 'the port becomes a Trigger');
  await run(`${T}.stack.undo()`); assert.ok((await ports()).some(([n, , c]) => n === 'en' && c === 'enable'), 'undo gives the Enable back');
  // undo and redo
  await run(`${T}.stack.undo()`); assert.deepEqual(await ports(), before, 'undo takes the port away');
  await run(`${T}.stack.redo()`); assert.ok((await ports()).some(([n, , c]) => n === 'en' && c === 'enable'), 'redo brings it back');
  await shot('submodel-enable-port');
  // on the instance: bottom face, and it follows the rotation and the mirroring
  await run(`${T}.goToDepth(0)`);
  await wait(() => run(`${T}.path.length === 0`), 'back to the model');
  await wait(async () => (await face()) !== null, 'the control pin is on the instance');
  assert.equal(await face(), 'b', 'the control pin is on the bottom face');
  await run(`${T}.stack.rotate(['X1'], 90)`); await sleep(700);
  assert.equal(await face(), 'l', 'rotated 90 degrees: the bottom face is on the left');
  await run(`${T}.stack.rotate(['X1'], 90)`); await sleep(700);
  assert.equal(await face(), 't', 'rotated 180 degrees: on top');
  await run(`${T}.stack.rotate(['X1'], 180)`); await run(`${T}.stack.mirror(['X1'])`); await sleep(700);
  assert.equal(await face(), 'b', 'mirroring keeps the bottom face');
  for (let i = 0; i < 4; i++) await run(`${T}.stack.undo()`);
  await sleep(700); assert.equal(await face(), 'b', 'undo restores the instance');
  await run(`${T}.stack.redo()`); await sleep(700);
  assert.equal(await face(), 'l', 'redo brings the rotation back');
  await shot('instance-control-pin');
  assert.deepEqual(runtimeErrors, [], runtimeErrors.join('\n'));
  console.log('PASS  control port: menu, undo/redo, bottom face, rotation and mirroring');
} finally { await page.close?.(); }
