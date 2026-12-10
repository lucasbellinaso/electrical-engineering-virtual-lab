// Blocos divide (N/D, política de denominador nulo, complexo) e lut (tabela 1-D; docs/FAST-SIM.md, seção 4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { portSpecs } from '../assets/js/fastsim/model.js';
import { fastsimDomain } from '../assets/js/editor/domains/fastsim.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsdl-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1 } });
const run = (comps) => runModel(model(comps), {}, { loader });
const K = (id, net, value) => C(id, 'constant', { y: net }, { value });
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
/** Registro: escalar = {k: valor}; vetor = [elemento][k: valor]. `at` lê o elemento e (0-based) no passo k (0 = t0). */
const at = (r, name, e = 0, k = 0) => (Array.isArray(r.signals[name]) ? r.signals[name][e][k] : r.signals[name][k]);
/** todos os elementos de um vetor no último passo */
const last = (r, name) => r.signals[name].map((row) => row[Object.keys(row).length - 1]);
const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} vs ${b}`);
const nearAll = (got, exp, tol) => { assert.equal(got.length, exp.length); exp.forEach((v, i) => near(got[i], v, tol)); };

test('divide real: valores analíticos e broadcast escalar nos dois lados', async () => {
  const r = await run([K('A', 'a', '[6 -4 0 2]'), K('B', 'b', '[3 2 5 1]'), K('S', 's', 3), K('Z', 'z', 2),
    C('D1', 'divide', { n: 'a', d: 'b', y: 'q1' }), C('D2', 'divide', { n: 's', d: 'b', y: 'q2' }), C('D3', 'divide', { n: 'a', d: 'z', y: 'q3' }),
    probe('q1'), probe('q2'), probe('q3')]);
  nearAll(last(r, 'q1'), [2, -2, 0, 2]);
  nearAll(last(r, 'q2'), [1, 1.5, 0.6, 3]);
  nearAll(last(r, 'q3'), [3, -2, 0, 1]);
  assert.equal(r.signals.q1.length, 4);   // um sinal de 4 elementos
});

test('divide: portas n e d, saída y; ordem e dtype com entradas inteiras (saída real)', async () => {
  assert.deepEqual(portSpecs('divide', {}).map((p) => p.id), ['n', 'd', 'y']);
  assert.deepEqual(fastsimDomain.types.divide.ports.map((p) => p.id), ['n', 'd', 'y']);
  const r = await run([K('A', 'a', 7), K('B', 'b', 2), C('T', 'datatype', { u: 'a', y: 'ai' }, { to: 'int' }), C('T2', 'datatype', { u: 'b', y: 'bi' }, { to: 'int' }),
    C('D', 'divide', { n: 'ai', d: 'bi', y: 'q' }), probe('q')]);
  near(at(r, 'q'), 3.5);   // 7/2 em divisão real, não inteira
});

test("divide: denominador nulo com zero = 'error' (padrão) lança erro com o id do bloco e o elemento", async () => {
  await assert.rejects(run([K('A', 'a', '[1 2]'), K('B', 'b', '[1 0]'), C('DV', 'divide', { n: 'a', d: 'b', y: 'q' }), probe('q')]),
    (e) => /DV/.test(e.message) && /elemento 2/.test(e.message) && /denominador nulo/.test(e.message));
  await assert.rejects(run([K('A', 'a', 1), K('B', 'b', 0), C('DV', 'divide', { n: 'a', d: 'b', y: 'q' }, { zero: 'error' }), probe('q')]), /DV/);
});

test("divide: zero = 'zero' dá y = 0 onde d = 0; 'clamp' troca |d| < eps por ±eps (sinal de d, +eps em d = 0)", async () => {
  const comps = [K('A', 'a', '[1 1 1 1]'), K('B', 'b', '[0 1e-6 -1e-6 0.5]')];
  const rz = await run([...comps, C('D', 'divide', { n: 'a', d: 'b', y: 'q' }, { zero: 'zero' }), probe('q')]);
  nearAll(last(rz, 'q'), [0, 1e6, -1e6, 2], 1e-9);   // zero só zera d = 0; d pequeno continua dividido
  const rc = await run([...comps, C('D', 'divide', { n: 'a', d: 'b', y: 'q' }, { zero: 'clamp', eps: '1e-3' }), probe('q')]);
  nearAll(last(rc, 'q'), [1000, 1000, -1000, 2], 1e-9);
  const rn = await run([K('A', 'a', '[2 -2]'), K('B', 'b', '[-1e-4 -1e-4]'), C('D', 'divide', { n: 'a', d: 'b', y: 'q' }, { zero: 'clamp', eps: 0.5 }), probe('q')]);
  nearAll(last(rn, 'q'), [-4, 4], 1e-12);   // d < 0 com |d| < eps → −eps
});

test('divide: parâmetros inválidos são erros de construção (zero, eps com clamp)', async () => {
  const d = (params) => [K('A', 'a', 1), K('B', 'b', 2), C('DV', 'divide', { n: 'a', d: 'b', y: 'q' }, params), probe('q')];
  await assert.rejects(run(d({ zero: 'nope' })), /zero inválido/);
  await assert.rejects(run(d({ zero: 'clamp', eps: 0 })), /eps deve ser finito e > 0/);
  await assert.rejects(run(d({ zero: 'clamp', eps: -1e-3 })), /DV|eps/);
  await run(d({ zero: 'error', eps: 0 }));   // eps só é exigido com clamp
});

test('divide complexo: (3+4j)/(1+2j) = 2,2 − 0,4j; real/complexo misturados; zero policy complexa', async () => {
  const z = (id, re, im) => [K(`${id}r`, `${id}r`, re), K(`${id}i`, `${id}i`, im), C(`Z${id}`, 'real2complex', { re: `${id}r`, im: `${id}i`, z: id }, {})];
  const r = await run([...z('n', 3, 4), ...z('d', 1, 2), C('D', 'divide', { n: 'n', d: 'd', y: 'q' }), C('C2', 'complex2real', { z: 'q', re: 'qr', im: 'qi' }), probe('qr'), probe('qi')]);
  near(at(r, 'qr'), 2.2, 1e-12); near(at(r, 'qi'), -0.4, 1e-12);
  // real 6 dividido por 2j = −3j
  const r2 = await run([K('A', 'a', 6), K('Bi', 'bi', 0), K('B2', 'b2', 2), C('Zb', 'real2complex', { re: 'bi', im: 'b2', z: 'd' }), C('D', 'divide', { n: 'a', d: 'd', y: 'q' }),
    C('C2', 'complex2real', { z: 'q', re: 'qr', im: 'qi' }), probe('qr'), probe('qi')]);
  near(at(r2, 'qr'), 0, 1e-12); near(at(r2, 'qi'), -3, 1e-12);
  // zero complexo: 0 com 'zero'; 'error' lança
  const zc = [K('A', 'a', 1), K('Bi', 'bi', 0), K('B2', 'b2', 0), C('Zb', 'real2complex', { re: 'bi', im: 'b2', z: 'd' }), probe('a')];
  const rz = await run([...zc, C('D', 'divide', { n: 'a', d: 'd', y: 'q' }, { zero: 'zero' }), C('C2', 'complex2real', { z: 'q', re: 'qr', im: 'qi' }), probe('qr')]);
  near(at(rz, 'qr'), 0);
  await assert.rejects(run([...zc, C('D', 'divide', { n: 'a', d: 'd', y: 'q' }), C('C2', 'complex2real', { z: 'q', re: 'qr', im: 'qi' }), probe('qr')]), /DV|D:|denominador nulo/);
  // clamp complexo: |d| = 0 vira eps; |d| < eps mantém a fase
  const rc = await run([K('A', 'a', 1), K('Bi', 'bi', 0), K('B2', 'b2', 0), C('Zb', 'real2complex', { re: 'bi', im: 'b2', z: 'd' }),
    C('D', 'divide', { n: 'a', d: 'd', y: 'q' }, { zero: 'clamp', eps: '1e-3' }), C('C2', 'complex2real', { z: 'q', re: 'qr', im: 'qi' }), probe('qr')]);
  near(at(rc, 'qr'), 1000, 1e-9);
});

test('lut: interpolação linear, nearest, previous; nós exatos; broadcast por elemento', async () => {
  const tab = { xtab: '[0 1 3]', ytab: '[0 10 30]' };
  const u = K('U', 'u', '[-1 0.5 1 2 3 4]');   // dentro e fora (clamp)
  const r = await run([u, C('L1', 'lut', { u: 'u', y: 'a' }, tab), C('L2', 'lut', { u: 'u', y: 'b' }, { ...tab, method: 'nearest' }), C('L3', 'lut', { u: 'u', y: 'c' }, { ...tab, method: 'previous' }),
    probe('a'), probe('b'), probe('c')]);
  nearAll(last(r, 'a'), [0, 5, 10, 20, 30, 30], 1e-12);      // 0.5→5; 2→20 (segmento 1..3)
  nearAll(last(r, 'b'), [0, 10, 10, 30, 30, 30]);            // nearest: 0,5 empata entre 0 e 1 → ponto superior (10)
  nearAll(last(r, 'c'), [0, 0, 10, 10, 30, 30]);             // degrau: y(1) = 10 até x = 3
});

test("lut: 'nearest' empata para o ponto superior; 'previous' usa o nó à esquerda", async () => {
  const r = await run([K('U', 'u', '[0.5 2.9 1.5]'), C('L', 'lut', { u: 'u', y: 'a' }, { xtab: '[0 1 3]', ytab: '[0 10 30]', method: 'nearest' }),
    C('P', 'lut', { u: 'u', y: 'b' }, { xtab: '[0 1 3]', ytab: '[0 10 30]', method: 'previous' }), probe('a'), probe('b')]);
  nearAll(last(r, 'a'), [10, 30, 10]);   // 0,5 empata entre 0 e 1 → 10; 2,9 → 3 (mais próximo); 1,5 → 1 (0,5 de distância contra 1,5)
  nearAll(last(r, 'b'), [0, 10, 10]);
});

test("lut: extrapolação 'clamp', 'linear' (prolonga os segmentos extremos) e 'error' (erro com o id)", async () => {
  const tab = { xtab: '[0 1 3]', ytab: '[0 10 30]' };
  const r = await run([K('U', 'u', '[-1 4]'), C('Lc', 'lut', { u: 'u', y: 'c' }, tab), C('Ll', 'lut', { u: 'u', y: 'l' }, { ...tab, extrapolation: 'linear' }),
    C('Ln', 'lut', { u: 'u', y: 'n' }, { ...tab, extrapolation: 'linear', method: 'nearest' }), probe('c'), probe('l'), probe('n')]);
  nearAll(last(r, 'c'), [0, 30]);
  nearAll(last(r, 'l'), [-10, 40]);
  nearAll(last(r, 'n'), [-10, 40]);   // extrapolação linear vale qualquer que seja o método
  await assert.rejects(run([K('U', 'u', 4), C('LE', 'lut', { u: 'u', y: 'y' }, { ...tab, extrapolation: 'error' }), probe('y')]), (e) => /LE/.test(e.message) && /fora da tabela/.test(e.message));
  // dentro da faixa, 'error' não dispara
  const ok = await run([K('U', 'u', 2), C('LE', 'lut', { u: 'u', y: 'y' }, { ...tab, extrapolation: 'error' }), probe('y')]);
  near(at(ok, 'y'), 20);
});

test('lut: tabela em coluna, expressões e comparação com referência independente (busca binária)', async () => {
  const xs = Array.from({ length: 11 }, (_, i) => i * 0.7 - 2), ys = xs.map((x) => Math.sin(x) + 0.3 * x * x);
  const col = (a) => '[' + a.map((v) => String(v)).join(';') + ']';
  const qs = [-2.5, -2, -1.3, 0, 0.7, 1.4, 2.1, 3.9, 4.9, 5.5];
  const r = await run([K('U', 'u', '[' + qs.join(' ') + ']'), C('L', 'lut', { u: 'u', y: 'y' }, { xtab: col(xs), ytab: col(ys), extrapolation: 'linear' }), probe('y')]);
  const ref = (q) => {   // referência: segmento por busca linear, extrapolação do primeiro/último segmento
    let k = 0; while (k < xs.length - 2 && q > xs[k + 1]) k++;
    return ys[k] + (q - xs[k]) * (ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]);
  };
  nearAll(last(r, 'y'), qs.map(ref), 1e-12);
});

test('lut: tabela inválida é erro de construção (tamanho, ordem, pontos, matriz, método, extrapolação)', async () => {
  const bad = (p, re) => assert.rejects(run([K('U', 'u', 1), C('L', 'lut', { u: 'u', y: 'y' }, p), probe('y')]), re);
  await bad({ xtab: '[0]', ytab: '[0]' }, /pelo menos 2 pontos/);
  await bad({ xtab: '[0 1 2]', ytab: '[0 1]' }, /mesmo número de pontos \(3 e 2\)/);
  await bad({ xtab: '[0 2 1]', ytab: '[0 1 2]' }, /tabela inválida.*estritamente crescente/);
  await bad({ xtab: '[0 1 1]', ytab: '[0 1 2]' }, /estritamente crescente/);
  await bad({ xtab: '[0 1; 2 3]', ytab: '[0 1 2 3]' }, /vetor \(linha ou coluna\)/);
  await bad({ xtab: '[0 1]', ytab: '[0 1]', method: 'cubic' }, /method inválido/);
  await bad({ xtab: '[0 1]', ytab: '[0 1]', extrapolation: 'spline' }, /extrapolation inválida/);
});

test('lut: entrada complexa é erro de compilação; saída real; largura do sinal preservada', async () => {
  await assert.rejects(run([K('A', 'a', 1), K('B', 'b', 0), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' }), C('L', 'lut', { u: 'z', y: 'y' }, {}), probe('y')]), /complexa/);
  const r = await run([K('U', 'u', '[0 1 2 3]'), C('L', 'lut', { u: 'u', y: 'y' }, { xtab: '[0 2]', ytab: '[5 9]' }), probe('y')]);
  assert.equal(r.signals.y.length, 4);
  nearAll(last(r, 'y'), [5, 7, 9, 9]);   // y = 5 + 2u em [0, 2]; clamp em u = 3
});

test('texto: divide e lut fazem ida e volta (print -> parse)', () => {
  const m = model([K('A', 'a', 1), K('B', 'b', 2), C('DV', 'divide', { n: 'a', d: 'b', y: 'q' }, { zero: 'clamp', eps: '1e-6' }),
    C('LT', 'lut', { u: 'q', y: 'l' }, { xtab: '[0 1 2]', ytab: '[0 10 20]', method: 'nearest', extrapolation: 'error' }), probe('l')]);
  const back = parseModelText(printModelText(m));
  assert.ok(back.ok, JSON.stringify(back.errors));
  const comp = (mm, id) => mm.netlist.components.find((c) => c.id === id);
  for (const id of ['DV', 'LT']) {
    assert.equal(comp(back.model, id).type, comp(m, id).type);
    assert.deepEqual(comp(back.model, id).ports, comp(m, id).ports, id);
    for (const [k, v] of Object.entries(comp(m, id).params)) assert.equal(String(comp(back.model, id).params[k]), String(v), `${id}.${k}`);
  }
});
