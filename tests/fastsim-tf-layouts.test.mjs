// Layouts da função de transferência no Fast Sim: série (zpk) e paralela, simulados por seções (sem polinômios).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { zpk2tf } from '../assets/js/core/analysis.js';
import { createRegistry } from '../assets/js/editor/document.js';
import { fastsimDomain, normalizeComponent } from '../assets/js/editor/domains/fastsim.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { portSpecs } from '../assets/js/fastsim/model.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-tfl-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const run = (block, sim = {}) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [C('S', 'step', { y: 'u' }, { t0: 0.01, before: 0, after: 1 }), block, C('P', 'probe', { u: 'y' }, { name: 'y' })] }, simulation: { tStop: 1, dt: 1e-3, decimation: 1, ...sim } }, {}, { loader });
const same = async (a, b, tol, sim) => {
  const [ra, rb] = [await run(a, sim), await run(b, sim)];
  assert.equal(ra.signals.y.length, rb.signals.y.length);
  assert.ok(ra.signals.y.length > 20);
  let e = 0; ra.signals.y.forEach((v, i) => { e = Math.max(e, Math.abs(v - rb.signals.y[i])); });
  assert.ok(e <= tol, `erro máximo ${e}`);
  return ra;
};
const io = { u: 'u', y: 'y' };

test('zpk contínuo = tf polinomial (zeros reais e complexos, polos reais e complexos)', async () => {
  const { num, den } = zpk2tf([[-4, 0], [-1, 3], [-1, -3]], [[-2, 0], [-7, 0], [-3, 5], [-3, -5], [-9, 0]], 3);
  // grau do numerador (3) < grau do denominador (5)
  await same(C('G', 'tf', io, { form: 'zpk', z: '[-4 -1+3j -1-3j]', p: '[-2 -7 -9 -3+5j -3-5j]', k: '3' }), C('G', 'tf', io, { num: `[${num.join(' ')}]`, den: `[${den.join(' ')}]` }), 1e-8);
});

test('paralela contínua = tf polinomial: dois polos reais, um par complexo e termo direto', async () => {
  // 1/(s+1) + 2/(s+3) + 2s/(s²+2s+5) + 0.5
  const den = zpk2tf([], [[-1, 0], [-3, 0], [-1, 2], [-1, -2]], 1).den;
  const a = [1, 4, 3], b = [1, 2, 5];
  const mul = (x, y) => { const o = new Array(x.length + y.length - 1).fill(0); x.forEach((p, i) => y.forEach((q, j) => { o[i + j] += p * q; })); return o; };
  const add = (...ps) => { const n = Math.max(...ps.map((p) => p.length)); return Array.from({ length: n }, (_, i) => ps.reduce((s, p) => s + (p[i - (n - p.length)] ?? 0), 0)); };
  const num = add(mul([1], mul([1, 3], b)), mul([2], mul([1, 1], b)), mul([2, 0], mul(a, [1])), mul([0.5], mul(a, b)));
  await same(C('G', 'tf', io, { form: 'parallel', r: '[1 2 1+0.5j 1-0.5j]', p: '[-1 -3 -1+2j -1-2j]', d: '0.5' }), C('G', 'tf', io, { num: `[${num.join(' ')}]`, den: `[${den.join(' ')}]` }), 1e-8);
});

test('discretizado: zpk e paralela com Tustin = tf polinomial discretizada; domínio discreto = dtf', async () => {
  const sim = { dt: 0.01, tStop: 3 };
  const zp = { form: 'zpk', z: '[-2]', p: '[-1 -5 -3+4j -3-4j]', k: '10', domain: 'discretized', Ts: '0.01', dmethod: 'tustin' };
  const { num, den } = zpk2tf([[-2, 0]], [[-1, 0], [-5, 0], [-3, 4], [-3, -4]], 10);
  await same(C('G', 'tf', io, zp), C('G', 'tf', io, { num: `[${num.join(' ')}]`, den: `[${den.join(' ')}]`, domain: 'discretized', Ts: '0.01', dmethod: 'tustin' }), 1e-8, sim);
  for (const method of ['zoh', 'euler', 'prewarp']) {
    await same(C('G', 'tf', io, { ...zp, dmethod: method, wc: '5' }), C('G', 'tf', io, { num: `[${num.join(' ')}]`, den: `[${den.join(' ')}]`, domain: 'discretized', Ts: '0.01', dmethod: method, wc: '5' }), 1e-8, sim);
  }
  // discreto: H(z) = 2(z − 0.2)/((z − 0.5)(z − 0.8))
  await same(C('G', 'tf', io, { form: 'zpk', z: '[0.2]', p: '[0.5 0.8]', k: '2', domain: 'discrete', Ts: '0.01' }), C('G', 'dtf', io, { num: '[2 -0.4]', den: '[1 -1.3 0.4]', Ts: 0.01 }), 1e-12, sim);
  // paralela discreta (residuez): 1/(1−0.5q) + 2/(1−0.8q) + 0.5, q = z⁻¹  =  (3.5 z² − 2.45 z + 0.2)/(z² − 1.3 z + 0.4)
  await same(C('G', 'tf', io, { form: 'parallel', r: '[1 2]', p: '[0.5 0.8]', d: '0.5', domain: 'discrete', Ts: '0.01' }), C('G', 'dtf', io, { num: '[3.5 -2.45 0.2]', den: '[1 -1.3 0.4]', Ts: 0.01 }), 1e-12, sim);
});

test('matched não vale em zpk/paralela (exigiria polinômios); polos repetidos na paralela e zeros demais dão erro', async () => {
  await assert.rejects(run(C('G', 'tf', io, { form: 'zpk', p: '[-1]', z: '[]', k: '1', domain: 'discretized', Ts: '0.01', dmethod: 'matched' })), /matched/);
  await assert.rejects(run(C('G', 'tf', io, { form: 'parallel', r: '[1 1]', p: '[-1 -1]', d: '0' })), /repetidos/);
  await assert.rejects(run(C('G', 'tf', io, { form: 'zpk', z: '[-1 -2]', p: '[-1]', k: '1' })), /imprópria/);
});

test('seis ressonadores próximos (ζ = 0,003): o zpk fica limitado e bate com o polinômio de precisão total; o polinômio digitado com 8 dígitos diverge', async () => {
  const ws = [100, 101, 102, 103, 104, 105], zeta = 0.003;
  const up = ws.map((w) => [-zeta * w, w * Math.sqrt(1 - zeta * zeta)]);
  const all = up.flatMap(([a, b]) => [[a, b], [a, -b]]);
  const k = ws.reduce((m, w) => m * w * w, 1), { den } = zpk2tf([], all, 1);
  const rd = (digits) => (v) => Number(v.toPrecision(digits));
  const sim = { tStop: 6, dt: 1e-3, decimation: 5 };
  const zpk = await run(C('G', 'tf', io, { form: 'zpk', z: '[]', p: `[${up.flatMap(([a, b]) => [`${a}+${b}j`, `${a}-${b}j`]).join(' ')}]`, k: String(k) }), sim);
  const full = await run(C('G', 'tf', io, { num: `[${k}]`, den: `[${den.join(' ')}]` }), sim);
  const typed = await run(C('G', 'tf', io, { num: `[${rd(8)(k)}]`, den: `[${den.map(rd(8)).join(' ')}]` }), sim);
  const yz = Array.from(zpk.signals.y), yf = Array.from(full.signals.y), yt = Array.from(typed.signals.y);
  const peak = Math.max(...yz.map(Math.abs));
  assert.ok(Number.isFinite(peak) && peak < 1e8, `zpk limitado: ${peak}`);
  let e = 0; yz.forEach((v, i) => { e = Math.max(e, Math.abs(v - yf[i])); });
  assert.ok(e < 1e-2 * peak, `zpk x polinômio de precisão total: erro relativo ${e / peak}`);
  assert.ok(!Number.isFinite(Math.max(...yt.map(Math.abs))) || Math.max(...yt.map(Math.abs)) > 1e3 * peak, 'o polinômio com 8 dígitos digitados deveria divergir');
});

test('editor: layouts viram zpk / rpk no motor; domínios mapeiam Ts e dmethod; volta ao editor preserva form e domain', () => {
  const n = (params) => normalizeComponent({ id: 'X', type: 'tf', params });
  const a = n({ form: 'zpk', num: '[1]', den: '[1 1]', z: '[]', p: '[-1]', k: '2', r: '[1]', d: '0', formSeen: 'zpk', domain: 'continuous', Ts: '1e-4', cols: 4, rows: 2 });
  assert.equal(a.type, 'zpk'); assert.deepEqual(Object.keys(a.params).sort(), ['cols', 'k', 'p', 'rows', 'z']);
  const b = n({ form: 'parallel', r: '[1]', rc: '[]', p: '[-1]', pc: '[]', d: '0', domain: 'discretized', Ts: '0.1', dmethod: 'tustin' });
  assert.equal(b.type, 'rpk'); assert.equal(b.params.dmethod, 'tustin'); assert.equal(b.params.Ts, '0.1'); assert.equal(b.params.num, undefined);
  const c = n({ form: 'zpk', p: '[0.5]', domain: 'discrete', Ts: '0.1', dmethod: 'zoh' });
  assert.equal(c.type, 'zpk'); assert.equal(c.params.dmethod, undefined); assert.equal(c.params.Ts, '0.1');
  assert.equal(n({ num: '[1]', den: '[1 1]' }).type, 'tf');   // sem form: polinomial, como antes
  assert.equal(n({ form: 'polynomial', num: '[1]', den: '[1 1]', domain: 'discrete', Ts: '0.1' }).type, 'dtf');
  assert.deepEqual(portSpecs('zpk').map((p) => p.id), ['u', 'y']); assert.deepEqual(portSpecs('rpk').map((p) => p.id), ['u', 'y']);
  // do texto / netlist de volta ao diagrama do editor
  const r = buildDiagram({ model: { netlist: { components: [C('G', 'zpk', io, { z: '[]', zc: '[]', p: '[-1]', pc: '[]', k: '2', Ts: '0.1', dmethod: 'tustin' }), C('Q', 'rpk', { u: 'u2', y: 'y2' }, { r: '[1]', rc: '[]', p: '[-1]', pc: '[]', d: '0' })] } } });
  const g = r.diagram.components.find((x) => x.id === 'G'), q = r.diagram.components.find((x) => x.id === 'Q');
  assert.equal(g.type, 'tf'); assert.equal(g.params.form, 'zpk'); assert.equal(g.params.domain, 'discretized');
  assert.equal(q.type, 'tf'); assert.equal(q.params.form, 'parallel'); assert.equal(q.params.domain, 'continuous');
});

test('editor: trocar o layout converte só quando seguro e não apaga o layout antigo', () => {
  const d = createRegistry([fastsimDomain]).getType('tf');
  assert.deepEqual(d.params.form.options, ['polynomial', 'zpk', 'parallel']);
  assert.equal(d.params.form.default, 'polynomial');
  const base = { form: 'zpk', formSeen: 'polynomial', num: '[5 10]', den: '[1 3 2]', domain: 'continuous' };
  const r = d.derive(base, 'form');
  assert.equal(r.set.formSeen, 'zpk'); assert.match(r.set.p, /-1/); assert.match(r.set.p, /-2/); assert.ok(r.set.z);
  const cx = d.derive({ form: 'parallel', formSeen: 'zpk', z: '[-2]', p: '[-1 -1+2j -1-2j]', k: '5', domain: 'continuous' }, 'form');
  assert.match(cx.set.r, /j/); assert.match(cx.set.p, /-1\+2j/);   // resíduos complexos na sintaxe do Scripts
  const back = d.derive({ ...base, ...r.set, form: 'polynomial', formSeen: 'zpk' }, 'form');
  assert.deepEqual(back, { set: { formSeen: 'polynomial' } });   // sem conversão para polinomial: os num/den antigos continuam
  assert.deepEqual(d.derive({ ...base, num: '[1]', den: '[1 1 1 1 1 1 1 1 1 1 1 1]' }, 'form'), { set: { formSeen: 'zpk' } });   // grau 11: recusado
  assert.deepEqual(d.derive(base, 'num'), {});
});

test('vetores complexos do Scripts nos campos: colar roots / residue / tf2zpk dá a mesma resposta que os pares [re im]', async () => {
  const ref = await run(C('G', 'zpk', io, { z: '[-4]', p: '[-2 -7]', k: '3', zc: '[-1 3]', pc: '[-3 5]' }));   // formato [re im] (engine)
  const sim = async (b) => Array.from((await run(b)).signals.y);
  const same = (a, b, tol = 1e-12) => { assert.equal(a.length, b.length); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `i=${i}`)); };
  const y0 = Array.from(ref.signals.y);
  same(await sim(C('G', 'tf', io, { form: 'zpk', z: '[-4 -1+3j -1-3j]', p: '[-2 -3+5j -7 -3-5j]', k: '3' })), y0);
  same(await sim(C('G', 'tf', io, { form: 'zpk', z: '[-1-3j -4 -1+3j]', p: '[-3-5j -2 -7 -3+5j]', k: '3' })), y0);   // ordem qualquer
  // expressões do Scripts: roots() e complex literais; residue() devolve complexo mesmo com parte imaginária nula
  same(await sim(C('G', 'tf', io, { form: 'zpk', z: '[-4; roots([1 2 10])]', p: '[roots([1 2 3 4])]', k: '3' })), Array.from((await run(C('G', 'zpk', io, { z: '[-4]', zc: '[-1 3]', p: 'roots([1 2 3 4])', k: '3' }))).signals.y));
  const par = await sim(C('G', 'tf', io, { form: 'parallel', r: '[1.25 -0.625-1.25j -0.625+1.25j]', p: '[-1 -1+2j -1-2j]', d: '0' }));
  same(par, Array.from((await run(C('G', 'tf', io, { num: '[5 10]', den: '[1 3 7 5]' }))).signals.y), 1e-9);   // 5(s+2)/((s+1)(s²+2s+5))
});

test('sistema não real e dados colados com poucos dígitos: erro claro e aviso', async () => {
  await assert.rejects(run(C('G', 'tf', io, { form: 'zpk', z: '[]', p: '[-1+2j -3]', k: '1' })), /conjugada.*não é real/);
  await assert.rejects(run(C('G', 'tf', io, { form: 'parallel', r: '[1+1j 1-2j]', p: '[-1+2j -1-2j]', d: '0' })), /não são conjugados/);
  const logs = [];
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [C('S', 'step', { y: 'u' }, { t0: 0, before: 0, after: 1 }), C('G', 'tf', io, { form: 'zpk', z: '[]', p: '[-1.234+2.5678j -1.2341-2.5679j]', k: '8' }), C('P', 'probe', { u: 'y' }, { name: 'y' })] }, simulation: { tStop: 0.1, dt: 1e-3, decimation: 1 } }, {}, { loader, onLog: (m) => logs.push(m) });
  assert.ok(r.signals.y.length > 10);
  assert.ok(logs.some((m) => /poucos dígitos/.test(m)), logs.join('|'));
});
