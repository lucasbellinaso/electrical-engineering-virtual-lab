import test from 'node:test';
import assert from 'node:assert/strict';
import { placeMenu, nextRowIndex, isRowEnabled, arrowSide, longPressStep, LONG_PRESS } from '../experiments/script-studio/context-menu.js';
import { createUndoSlot } from '../experiments/script-studio/undo-toast.js';

test('posicionamento: cabe, inverte à esquerda/acima e fica dentro da viewport', () => {
  const v = { w: 200, h: 100, vw: 1000, vh: 800 };
  assert.deepEqual(placeMenu({ ...v, x: 100, y: 100 }), { left: 100, top: 100 });
  assert.deepEqual(placeMenu({ ...v, x: 950, y: 100 }), { left: 750, top: 100 }); // inverte
  assert.deepEqual(placeMenu({ ...v, x: 100, y: 780 }), { left: 100, top: 680 });
  assert.deepEqual(placeMenu({ ...v, x: 5, y: 5 }), { left: 8, top: 8 }); // margem
  // menu maior que a viewport: encosta na margem, sem valores negativos
  const big = placeMenu({ x: 50, y: 50, w: 400, h: 900, vw: 300, vh: 500 });
  assert.equal(big.left, 8); assert.equal(big.top, 8);
  // ancorado: abaixo do elemento; sem espaço, acima; alinhado à direita se faltar largura
  const a = { left: 900, right: 980, top: 700, bottom: 730 };
  assert.deepEqual(placeMenu({ ...v, x: 0, y: 0, anchorRect: a }), { left: 780, top: 600 });
  assert.deepEqual(placeMenu({ ...v, x: 0, y: 0, anchorRect: { left: 10, right: 90, top: 10, bottom: 40 } }), { left: 10, top: 40 });
});

const rows = [
  { id: 'a', disabled: true },
  { id: 'b' },
  { separator: true },
  { id: 'c', disabled: true },
  { arrows: { left: { disabled: true }, right: { disabled: true } } },
  { id: 'd' },
  { arrows: { left: { disabled: true }, right: {} } },
];
test('foco por índice: pula desativados, separadores e setas totalmente desativadas; circular', () => {
  assert.equal(isRowEnabled(rows[2]), false);
  assert.equal(isRowEnabled(rows[4]), false);
  assert.equal(isRowEnabled(rows[6]), true);
  assert.equal(nextRowIndex(rows, -1, 'ArrowDown'), 1);
  assert.equal(nextRowIndex(rows, -1, 'ArrowUp'), 6);
  assert.equal(nextRowIndex(rows, 1, 'ArrowDown'), 5);
  assert.equal(nextRowIndex(rows, 5, 'ArrowDown'), 6);
  assert.equal(nextRowIndex(rows, 6, 'ArrowDown'), 1);
  assert.equal(nextRowIndex(rows, 1, 'ArrowUp'), 6);
  assert.equal(nextRowIndex(rows, 3, 'Home'), 1);
  assert.equal(nextRowIndex(rows, 3, 'End'), 6);
  assert.equal(nextRowIndex([{ disabled: true }, { separator: true }], -1, 'ArrowDown'), -1);
  assert.equal(nextRowIndex([], 0, 'Home'), -1);
  assert.equal(nextRowIndex([{ id: 'x' }], 0, 'ArrowDown'), 0);
});

test('linha de setas: ←/→ alternam e ficam se o outro lado está desativado', () => {
  const both = { arrows: { left: {}, right: {} } };
  assert.equal(arrowSide(both, 'left', 'ArrowRight'), 'right');
  assert.equal(arrowSide(both, 'right', 'ArrowLeft'), 'left');
  const onlyRight = { arrows: { left: { disabled: true }, right: {} } };
  assert.equal(arrowSide(onlyRight, 'right', 'ArrowLeft'), 'right');
  assert.equal(arrowSide(onlyRight, 'left', 'ArrowRight'), 'right');
});

test('toque longo: abre só no temporizador, sem movimento além de 8 px', () => {
  let r = longPressStep({ phase: 'idle' }, { type: 'down', x: 10, y: 10, id: 1 });
  assert.equal(r.action, 'start'); assert.equal(r.state.phase, 'pending');
  r = longPressStep(r.state, { type: 'move', x: 14, y: 13, id: 1 }); // 5 px
  assert.equal(r.action, null); assert.equal(r.state.phase, 'pending');
  r = longPressStep(r.state, { type: 'move', x: 99, y: 99, id: 2 }); // outro dedo: ignora
  assert.equal(r.state.phase, 'pending');
  const t = longPressStep(r.state, { type: 'timer' });
  assert.equal(t.action, 'open'); assert.equal(t.state.phase, 'fired');
  assert.equal(longPressStep(t.state, { type: 'timer' }).action, null); // não abre duas vezes
  assert.equal(longPressStep(t.state, { type: 'up' }).state.phase, 'idle');
  assert.equal(LONG_PRESS.delay, 500);
});

test('toque longo: mover > 8 px, rolar, soltar ou cancelar desarma sem abrir', () => {
  const down = longPressStep({ phase: 'idle' }, { type: 'down', x: 0, y: 0, id: 1 }).state;
  for (const ev of [{ type: 'move', x: 9, y: 0, id: 1 }, { type: 'scroll' }, { type: 'up' }, { type: 'cancel' }]) {
    const r = longPressStep(down, ev);
    assert.equal(r.action, 'stop', ev.type); assert.equal(r.state.phase, 'idle');
    assert.equal(longPressStep(r.state, { type: 'timer' }).action, null, `${ev.type}: timer tardio não abre`);
  }
  assert.equal(longPressStep(down, { type: 'move', x: 8, y: 0, id: 1 }).action, null); // exatamente 8 px ainda vale
});

test('desfazer: uma pendente por vez, expira em ms, desfaz só uma vez', () => {
  const timers = []; let now = 0;
  const slot = createUndoSlot({ setTimer: (fn, ms) => { timers.push({ fn, at: now + ms }); return timers.length - 1; }, clearTimer: (i) => { if (timers[i]) timers[i].dead = true; } });
  const fire = (t) => { now = t; for (const x of timers) if (!x.dead && x.at <= t) { x.dead = true; x.fn(); } };
  const log = [];
  const a = slot.set({ onUndo: () => log.push('a'), ms: 5000, onEnd: () => log.push('endA') });
  assert.equal(slot.pending, true);
  const b = slot.set({ onUndo: () => log.push('b'), ms: 5000, onEnd: () => log.push('endB') });
  assert.deepEqual(log, ['endA']);
  assert.equal(a.undo(), false); // o anterior expirou
  fire(4999); assert.equal(slot.pending, true);
  assert.equal(b.undo(), true); assert.equal(b.undo(), false);
  assert.deepEqual(log, ['endA', 'endB', 'b']);
  const c = slot.set({ onUndo: () => log.push('c'), ms: 5000 });
  fire(20000); assert.equal(slot.pending, false); assert.equal(c.undo(), false);
  assert.equal(log.includes('c'), false);
});
