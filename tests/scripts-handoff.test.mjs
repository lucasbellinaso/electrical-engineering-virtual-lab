// Passagem de código para o EEVL Scripts (assets/js/scripts-handoff.js): uso único, expiração, limites e nomes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { putScriptsHandoff, takeScriptsHandoff, handoffIdFrom, handoffFileName, HANDOFF_TTL_MS, HANDOFF_MAX_CHARS, HANDOFF_PREFIX } from '../assets/js/scripts-handoff.js';

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test('grava, lê uma única vez e apaga', () => {
  const st = memStorage();
  const id = putScriptsHandoff(st, { name: 'projeto SISO', text: 'Gc = tf(1, [1 0])', source: 'siso' }, 1000);
  assert.deepEqual(takeScriptsHandoff(st, id, 2000), { name: 'projeto_SISO.m', text: 'Gc = tf(1, [1 0])', source: 'siso' });
  assert.equal(takeScriptsHandoff(st, id, 2000), null);
  assert.equal(st.length, 0);
});

test('expiração, limpeza de entradas antigas e dados inválidos', () => {
  const st = memStorage();
  const old = putScriptsHandoff(st, { name: 'a', text: 'x = 1' }, 0, 'aaaaaaaa');
  assert.equal(takeScriptsHandoff(st, old, HANDOFF_TTL_MS + 1), null);
  putScriptsHandoff(st, { name: 'a', text: 'x = 1' }, 0, 'bbbbbbbb');
  st.setItem(`${HANDOFF_PREFIX}cccccccc`, '{lixo');
  putScriptsHandoff(st, { name: 'b', text: 'y = 2' }, HANDOFF_TTL_MS + 5, 'dddddddd');
  assert.deepEqual([...st.m.keys()], [`${HANDOFF_PREFIX}dddddddd`]);
  assert.throws(() => putScriptsHandoff(st, { name: 'c', text: 'x'.repeat(HANDOFF_MAX_CHARS + 1) }), RangeError);
  assert.throws(() => putScriptsHandoff(st, { name: 'c', text: 3 }), TypeError);
  assert.throws(() => putScriptsHandoff(st, { name: 'c', text: '' }, 0, '../x'), TypeError);
  assert.equal(takeScriptsHandoff(st, '../etc'), null);
});

test('id na URL e nomes de arquivo', () => {
  assert.equal(handoffIdFrom('https://x/experiments/scripts/index.html?import=abc12345'), 'abc12345');
  assert.equal(handoffIdFrom('https://x/experiments/scripts/index.html?import=../a'), null);
  assert.equal(handoffIdFrom('https://x/experiments/scripts/index.html'), null);
  assert.equal(handoffFileName('Projeto de controlador (SISO).m'), 'Projeto_de_controlador_SISO.m');
  assert.equal(handoffFileName('ação'), 'acao.m');
  assert.equal(handoffFileName('2x'), 'codigo_2x.m');
  assert.equal(handoffFileName(''), 'codigo.m');
});
