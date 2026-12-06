import test from 'node:test';
import assert from 'node:assert/strict';
import { baseName, keepExtension, insertionSlot, targetIndex, autoScrollStep, scrollToReveal, pastThreshold } from '../experiments/script-studio/tabs-core.js';

test('extensão oculta: só abas cujo nome sem extensão colide com outra mantêm a extensão', () => {
  assert.equal(baseName('filtro.evls'), 'filtro');
  assert.equal(baseName('x.pdf'), 'x.pdf');
  assert.deepEqual(keepExtension(['a.evls', 'b.m', 'c.evlm']), [false, false, false]);
  assert.deepEqual(keepExtension(['a.evls', 'a.m', 'b.evls']), [true, true, false]);
  assert.deepEqual(keepExtension(['Ab.evls', 'aB.txt']), [true, true]); // sem diferenciar maiúsculas
  assert.deepEqual(keepExtension([]), []);
});

test('arrasto: limiar, posição de inserção e índice final', () => {
  assert.equal(pastThreshold(4, 4), true);
  assert.equal(pastThreshold(2, 2), false);
  const rects = [{ left: 0, right: 100 }, { left: 100, right: 200 }, { left: 200, right: 300 }];
  assert.equal(insertionSlot(rects, -10), 0);
  assert.equal(insertionSlot(rects, 40), 0);
  assert.equal(insertionSlot(rects, 60), 1);
  assert.equal(insertionSlot(rects, 160), 2);
  assert.equal(insertionSlot(rects, 999), 3);
  assert.equal(targetIndex(0, 0), 0); // soltar onde estava
  assert.equal(targetIndex(0, 1), 0);
  assert.equal(targetIndex(0, 3), 2);
  assert.equal(targetIndex(2, 0), 0);
  assert.equal(targetIndex(1, 3), 2);
});

test('rolagem: automática perto das bordas e para revelar a aba ativa', () => {
  assert.equal(autoScrollStep(500, 0, 1000), 0);
  assert.ok(autoScrollStep(5, 0, 1000) < 0);
  assert.ok(autoScrollStep(995, 0, 1000) > 0);
  assert.ok(Math.abs(autoScrollStep(-50, 0, 1000)) <= 18);
  assert.equal(scrollToReveal(0, 0, 500, 100, 200), 0);
  assert.equal(scrollToReveal(0, 0, 500, 450, 600), 112);
  assert.equal(scrollToReveal(300, 0, 500, 250, 350), 300);
  assert.equal(scrollToReveal(300, 0, 500, -40, 60), 248); // revela pela esquerda
  assert.equal(scrollToReveal(300, 0, 500, 5, 60), 293);
});
