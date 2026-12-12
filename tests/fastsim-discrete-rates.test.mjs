// Tempo discreto e múltiplas taxas no Fast Sim (docs/FAST-SIM.md, "Tempo discreto e múltiplas taxas"): taxa de cada sinal na compilação
// (herança pelos blocos puros), agenda com offset, registro só das amostras (tempo próprio, independente da decimação), `x`/`x_t` no post,
// ordem determinística em instantes coincidentes e o gráfico em pontos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { summarizeSignals } from '../assets/js/fastsim/workspace-summary.js';
import { tranWaveformSpec, MAX_STEM_SAMPLES } from '../assets/js/circuits/analysis-figures.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsd-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));

const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const P = (sig, name = sig) => C(`P_${name}`, 'probe', { u: sig }, { name });
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-5, decimation: 1, ...simulation }, ...extra });
const run = (m) => runModel(m, {}, { loader });
const close = (a, b, tol = 1e-12) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

test('taxa por sinal: dtf define; ganho e soma herdam; entrada contínua, zoh e constantes ficam na grade comum', async () => {
  const dt = 1e-5, Ts = 4 * dt;
  const r = await run(model([
    C('R', 'ramp', { y: 'u' }, { slope: 1000 }),
    C('K', 'constant', { y: 'k' }, { value: 2 }),
    C('F', 'dtf', { u: 'u', y: 'y' }, { num: '[1]', den: '[1 0]', Ts }),          // y[n] = u[n-1]
    C('G', 'gain', { u: 'y', y: 'g' }, { K: 3 }),                                  // discreto herdado
    C('S', 'sum', { u1: 'y', u2: 'k', y: 's' }, { signs: '++' }),                    // discreto + constante: discreto
    C('S2', 'sum', { u1: 'y', u2: 'u', y: 's2' }, { signs: '++' }),                  // discreto + contínuo: contínuo
    C('Z', 'zoh', { u: 'u', y: 'z' }, { Ts }),                                     // D/A: escada contínua
    C('G2', 'gain', { u: 'k', y: 'kk' }, { K: 1 }),                                // só constantes
    P('y'), P('g'), P('s'), P('s2'), P('z'), P('kk'), P('u')], { tStop: 1e-3, dt }));
  const N = r.t.length, M = Math.floor((N - 1) / 4) + 1;
  for (const n of ['y', 'g', 's']) {
    assert.equal(r.signals[n].length, M, n);
    assert.deepEqual(r.rates[n], { Ts, offset: 0 }, n);
    for (let m = 0; m < M; m++) assert.ok(close(r.times[n][m], m * Ts), `${n} t[${m}]`);
  }
  for (const n of ['s2', 'z', 'kk', 'u']) { assert.equal(r.signals[n].length, N, n); assert.equal(r.times[n], undefined, n); }
  for (let m = 1; m < M; m++) {
    const um1 = 1000 * (m - 1) * Ts;
    assert.ok(close(r.signals.y[m], um1, 1e-9), `y[${m}]`);
    assert.ok(close(r.signals.g[m], 3 * um1, 1e-9));
    assert.ok(close(r.signals.s[m], um1 + 2, 1e-9));
  }
  // o valor segurado continua sendo o que a parte contínua vê (s2 = y segurado + u)
  for (let k = 0; k < N; k++) assert.ok(close(r.signals.s2[k], r.signals.y[Math.floor(k / 4)] + r.signals.u[k], 1e-9), `s2[${k}]`);
  // zoh: escada contínua, como antes
  for (let k = 0; k < N; k++) assert.ok(close(r.signals.z[k], r.signals.u[k - (k % 4)], 1e-12), `z[${k}]`);
});

test('registro discreto independe da decimação: todas as amostras, nos instantes exatos', async () => {
  const dt = 1e-5, Ts = 3 * dt;
  const r = await run(model([C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 300 }), C('D', 'delay', { u: 'u', y: 'y' }, { Ts, x0: 0.5 }), P('y'), P('u')], { tStop: 2e-3, dt, decimation: 7 }));
  const N = Math.round(2e-3 / dt), M = Math.floor(N / 3) + 1;
  assert.equal(r.t.length, Math.floor(N / 7) + 1);
  assert.equal(r.signals.y.length, M);
  assert.equal(r.signals.y[0], 0.5);
  for (let m = 1; m < M; m++) assert.ok(close(r.signals.y[m], Math.sin(2 * Math.PI * 300 * (m - 1) * Ts), 1e-12), `y[${m}]`);
});

test('múltiplas taxas com offset: agenda, valores e ordem nos instantes coincidentes', async () => {
  const dt = 1e-5, T1 = 2 * dt, T2 = 6 * dt, off = 3 * dt;
  // u = k (rampa em passos); A: atraso a T1; B: atraso a T2 = 3·T1 com offset lendo A (taxa mais lenta lê a amostra mais recente da rápida);
  // F: ganho 1 com feedthrough a T2 lendo B (mesma taxa, lê a amostra do instante coincidente); a parte contínua (u) entra em qualquer taxa
  const comps = [
    C('R', 'ramp', { y: 'u' }, { slope: 1 / dt }),
    C('A', 'delay', { u: 'u', y: 'a' }, { Ts: T1 }),
    C('B', 'delay', { u: 'a', y: 'b' }, { Ts: T2, offset: off }),
    C('F', 'dtf', { u: 'b', y: 'c' }, { num: '[1 0]', den: '[1 0]', Ts: T2, offset: off }),   // c[n] = b(t_n)
    P('a'), P('b'), P('c')];
  const r = await run(model(comps, { tStop: 60 * dt, dt }));
  const N = 60;
  assert.deepEqual(r.rates.b, { Ts: T2, offset: off });
  assert.deepEqual(Array.from(r.times.b, (x) => Math.round(x / dt)), Array.from({ length: Math.floor((N - 3) / 6) + 1 }, (_, i) => 3 + 6 * i));
  // referência passo a passo da mesma semântica (saídas na ordem topológica, depois os updates)
  let memA = 0, curA = 0, memB = 0, curB = 0;
  const A = [], B = [], Cc = [];
  for (let k = 0; k <= N; k++) {
    const u = k;
    if (k % 2 === 0) curA = memA;
    if (k >= 3 && (k - 3) % 6 === 0) curB = memB;
    if (k % 2 === 0) A.push(curA);
    if (k >= 3 && (k - 3) % 6 === 0) { B.push(curB); Cc.push(curB); }
    if (k % 2 === 0) memA = u;
    if (k >= 3 && (k - 3) % 6 === 0) memB = curA;
  }
  assert.deepEqual(Array.from(r.signals.a, Math.round), A);
  assert.deepEqual(Array.from(r.signals.b, Math.round), B);
  assert.deepEqual(Array.from(r.signals.c, Math.round), Cc);
  // determinismo: duas execuções idênticas
  const r2 = await run(model(comps, { tStop: 60 * dt, dt }));
  for (const n of ['a', 'b', 'c']) assert.deepEqual(Array.from(r2.signals[n]), Array.from(r.signals[n]));
});

test('bloco discreto lendo sinal discreto: Ts do bloco tem de ser múltiplo inteiro ≥ 1 do Ts da entrada', async () => {
  const dt = 1e-5;
  const chain = (T1, T2, extra = {}, via = false) => run(model([
    C('R', 'ramp', { y: 'u' }, { slope: 1 }),
    C('A', 'delay', { u: 'u', y: 'a' }, { Ts: T1 }),
    ...(via ? [C('G', 'gain', { u: 'a', y: 'g' }, { K: 2 })] : []),     // taxa herdada pelo ganho também conta
    C('B', extra.type ?? 'dtf', { u: via ? 'g' : 'a', y: 'b' }, { ...(extra.type === 'zoh' ? {} : { num: '[1]', den: '[1 0]' }), Ts: T2, ...extra.p }), P('b')], { dt }));
  await chain(2 * dt, 6 * dt);                              // N = 3
  await chain(4 * dt, 4 * dt);                              // N = 1
  await chain(2 * dt, 6 * dt, { p: { offset: dt } });       // offsets não entram na regra
  await assert.rejects(chain(6 * dt, 2 * dt), /B: Ts=.*não é múltiplo inteiro.*de A.*razão 0\.333/);   // mais rápido que a entrada
  await assert.rejects(chain(4 * dt, 6 * dt), /razão 1\.5/);
  await assert.rejects(chain(4 * dt, 6 * dt, {}, true), /entrada 1 \(de G\)/);
  await assert.rejects(chain(4 * dt, 6 * dt, { type: 'zoh' }), /B: Ts=.*razão 1\.5/);
  // entradas contínuas e constantes: qualquer Ts
  await run(model([C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 50 }), C('K', 'constant', { y: 'k' }, { value: 1 }),
    C('B', 'dtf', { u: 'u', y: 'b' }, { num: '[1]', den: '[1 0]', Ts: 7 * dt }), C('B2', 'delay', { u: 'k', y: 'b2' }, { Ts: 3 * dt }), P('b'), P('b2')], { dt }));
});

test('offset inválido e Ts fora da grade: erros com a causa', async () => {
  const dt = 1e-5;
  const bad = (params) => run(model([C('R', 'ramp', { y: 'u' }, { slope: 1 }), C('D', 'delay', { u: 'u', y: 'y' }, params), P('y')], { dt }));
  await assert.rejects(bad({ Ts: 4 * dt, offset: 4 * dt }), /offset=.*\[0, Ts\)/);
  await assert.rejects(bad({ Ts: 4 * dt, offset: 1.5 * dt }), /offset=.*múltiplo inteiro de dt/);
  await assert.rejects(bad({ Ts: 2.5 * dt }), /múltiplo inteiro de dt.*mdc/);
});

test('post recebe só as amostras em x e os instantes em x_t; o resultado traz times e rates', async () => {
  const dt = 1e-5, Ts = 5 * dt;
  const r = await run(model([C('R', 'ramp', { y: 'u' }, { slope: 1 }), C('D', 'dtf', { u: 'u', y: 'y' }, { num: '[1]', den: '[1 0]', Ts }), P('y'), P('u')],
    { tStop: 1e-3, dt, decimation: 2 },
    { scripts: { init: '', functions: '', post: 'ny = numel(y); nt = numel(y_t); dtk = y_t(2) - y_t(1); nu = numel(u);' } }));
  const M = Math.round(1e-3 / Ts) + 1;
  assert.equal(r.vars.ny, M);
  assert.equal(r.vars.nt, M);
  assert.ok(close(r.vars.dtk, Ts));
  assert.equal(r.vars.nu, r.t.length);
  assert.deepEqual(Object.keys(r.times), ['y']);
  assert.deepEqual(r.rates.y, { Ts, offset: 0 });
});

test('workspace e gráfico: linhas da amostra discreta e pontos (stem) nos instantes de amostragem', () => {
  const t = Float64Array.from({ length: 11 }, (_, i) => i * 0.1);
  const td = Float64Array.of(0, 0.5, 1), yd = Float64Array.of(1, 2, 3);
  const rows = summarizeSignals(t, { u: t, y: yd }, { y: { Ts: 0.5, offset: 0 } });
  assert.deepEqual(rows.map((r) => [r.name, r.rows, r.Ts]), [['u', 11, undefined], ['y', 3, 0.5]]);
  const { spec } = tranWaveformSpec({ nodes: ['u', 'y'], time: t, nodeVoltages: { u: t, y: yd }, nodeTimes: { y: td } });
  const [lu, ly] = spec.axes[0].traces;
  assert.equal(lu.kind, 'line');
  assert.equal(ly.kind, 'stem');
  assert.deepEqual(ly.x, [0, 0.5, 1]);
  const many = Float64Array.from({ length: MAX_STEM_SAMPLES + 1 }, (_, i) => i);
  const dense = tranWaveformSpec({ nodes: ['y'], time: t, nodeVoltages: { y: many }, nodeTimes: { y: many } }).spec.axes[0].traces[0];
  assert.equal(dense.lineStyle, 'none');   // muitas amostras: só marcadores, nunca unidas por linhas
  assert.equal(dense.marker, '.');
});

test('modo ao vivo: pedaços trazem só as amostras novas dos discretos, com os instantes em times; a soma dos pedaços é o resultado', async () => {
  const dt = 1e-5, Ts = 3 * dt;
  const chunks = [];
  const r = await runModel(model([C('R', 'ramp', { y: 'u' }, { slope: 1 }), C('D', 'delay', { u: 'u', y: 'y' }, { Ts }), P('y'), P('u')], { tStop: 0.05, dt, decimation: 4 }),
    {}, { loader, onChunk: (c) => chunks.push(c), chunkSignals: ['y', 'u'], chunkMs: 0 });
  assert.ok(chunks.length > 1);
  const cat = (k, f) => chunks.flatMap((c) => Array.from(f(c)[k] ?? []));
  assert.deepEqual(cat('y', (c) => c.times), Array.from(r.times.y));
  assert.deepEqual(cat('y', (c) => c.signals), Array.from(r.signals.y));
  assert.deepEqual(chunks.flatMap((c) => Array.from(c.t)), Array.from(r.t));
  assert.ok(chunks.every((c) => c.times.u === undefined));
});

test('modo contínuo (scope): discretos chegam como amostras, nos instantes certos, através da volta dos buffers', async () => {
  const dt = 1e-5, Ts = 2 * dt;
  const chunks = [];
  const ctrl = { aborted: false };
  await assert.rejects(runModel(model([C('R', 'ramp', { y: 'u' }, { slope: 1 / dt }), C('D', 'delay', { u: 'u', y: 'y' }, { Ts }), P('y'), P('u')], { tStop: 1, dt, decimation: 1 }),
    {}, { loader, continuous: true, chunkMs: 0, chunkSignals: ['y', 'u'], signal: ctrl, onChunk: (c) => { chunks.push(c); if (chunks.length > 40) ctrl.aborted = true; } }), /interrompida/);
  const ty = chunks.flatMap((c) => Array.from(c.times.y ?? [])), y = chunks.flatMap((c) => Array.from(c.signals.y ?? []));
  assert.ok(ty.length > 2048, `${ty.length} amostras`);   // passou da volta do buffer (bufferRows = 2048)
  for (let m = 0; m < ty.length; m++) {
    assert.equal(Math.round(ty[m] / dt), 2 * m, `t[${m}]`);
    assert.equal(Math.round(y[m]), m ? 2 * (m - 1) : 0, `y[${m}]`);   // atraso de uma amostra da rampa u = k
  }
  const tu = chunks.flatMap((c) => Array.from(c.t));
  tu.forEach((x, i) => assert.equal(Math.round(x / dt), i));
});

test('buffer ao vivo: discretos ficam com os seus instantes (pontos), recortados pela janela do scope', async () => {
  const { createLiveBuffer } = await import('../assets/js/fastsim/live-buffer.js');
  const b = createLiveBuffer({ maxPoints: 100, windowSec: 1 });
  b.append(Float64Array.of(0, 0.5, 1), { u: Float64Array.of(0, 1, 2), y: Float64Array.of(10) }, { y: Float64Array.of(0) });
  b.append(Float64Array.of(1.5, 2), { u: Float64Array.of(3, 4), y: Float64Array.of(11, 12) }, { y: Float64Array.of(1, 2) });
  const s = b.snapshot();
  assert.deepEqual(s.time, [1, 1.5, 2]);
  assert.deepEqual(s.series.u, [2, 3, 4]);
  assert.deepEqual(s.times.y, [1, 2]);
  assert.deepEqual(s.series.y, [11, 12]);
  assert.deepEqual(b.labels().sort(), ['u', 'y']);
  const { spec } = tranWaveformSpec({ nodes: ['u', 'y'], time: s.time, nodeVoltages: s.series, nodeTimes: s.times });
  assert.deepEqual(spec.axes[0].traces.map((t) => t.kind), ['line', 'stem']);
});

/* ------------------------------ amostrador e D/A implícito ------------------------------ */
import { createRegistry } from '../assets/js/editor/document.js';
import { fastsimDomain } from '../assets/js/editor/domains/fastsim.js';
import { valueText, rateReadoutLines } from '../assets/js/editor/domains/fastsim-view.js';
import { evalConstant } from '../assets/js/fastsim/sample-rate.js';

test('amostrador: transforma o sinal contínuo em discreto (pontos em offset + n·Ts); diferente do zoh, a saída é discreta', async () => {
  const dt = 1e-5, Ts = 4 * dt, w = 2 * Math.PI * 300;
  const r = await run(model([C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 300 }),
    C('A', 'sampler', { u: 'u', y: 'us' }, { Ts, fs: 1 / Ts, ws: 2 * Math.PI / Ts, show: 'fs', offset: dt }),
    C('Z', 'zoh', { u: 'u', y: 'uz' }, { Ts }), P('us'), P('uz')], { tStop: 2e-3, dt, decimation: 3 }));
  assert.deepEqual(r.rates.us, { Ts, offset: dt });
  assert.equal(r.times.uz, undefined);
  r.times.us.forEach((t, m) => { assert.ok(close(t, dt + m * Ts), `t[${m}]`); assert.ok(close(r.signals.us[m], Math.sin(w * t), 1e-12), `us[${m}]`); });
  assert.equal(r.signals.us.length, Math.floor((200 - 1) / 4) + 1);
});

test('amostrador entre taxas: Ts múltiplo inteiro da entrada discreta; senão erro; fs/ws/show de modelos antigos são ignorados', async () => {
  const dt = 1e-5;
  const chain = (T1, T2, extra = {}) => run(model([C('R', 'ramp', { y: 'u' }, { slope: 1 }), C('D', 'delay', { u: 'u', y: 'a' }, { Ts: T1 }),
    C('A', 'sampler', { u: 'a', y: 'b' }, { Ts: T2, ...extra }), P('b')], { dt }));
  const ok = await chain(2 * dt, 6 * dt);
  assert.deepEqual(ok.rates.b, { Ts: 6 * dt, offset: 0 });
  await assert.rejects(chain(4 * dt, 6 * dt), /A: Ts=.*não é múltiplo inteiro.*de D.*razão 1\.5/);
  await assert.rejects(chain(6 * dt, 2 * dt), /razão 0\.333/);
  const logs = [];
  const old = await runModel(model([C('R', 'ramp', { y: 'u' }, { slope: 1 }), C('A', 'sampler', { u: 'u', y: 'b' }, { Ts: 4 * dt, fs: 1000, ws: 5, show: 'ws' }), P('b')], { dt }), {}, { loader, onLog: (s) => logs.push(s) });
  assert.deepEqual(old.rates.b, { Ts: 4 * dt, offset: 0 });
  assert.ok(!logs.some((l) => /fs=|ws=/.test(l)), logs.join('\n'));
  // Ts como expressão com variáveis do init
  const ex = await run(model([C('R', 'ramp', { y: 'u' }, { slope: 1 }), C('A', 'sampler', { u: 'u', y: 'b' }, { Ts: '1/fs' }), P('b')], { dt },
    { scripts: { init: `fs = ${Math.round(1 / (4 * dt))};`, functions: '', post: '' } }));
  assert.ok(close(ex.rates.b.Ts, 4 * dt), JSON.stringify(ex.rates));
});

test('amostrador no editor: só Ts (expressão) e offset; fs/ωs são leitura calculada abaixo de Ts no inspetor, não no canvas', () => {
  const d = createRegistry([fastsimDomain]).getType('sampler');
  assert.deepEqual(Object.keys(d.params), ['Ts', 'offset']);
  assert.equal(d.derive, undefined);
  const c = (Ts, type = 'sampler', extra = {}) => ({ id: 'A1', type, params: { Ts, offset: '0', ...extra } });
  assert.equal(valueText(c('0.0001')), '0.0001 s');
  assert.equal(valueText(c('1/fs')), '1/fs');
  assert.deepEqual(rateReadoutLines(c('1e-4')), ['fₛ = 10000 Hz', 'ωₛ = 62832 rad/s']);
  assert.deepEqual(rateReadoutLines(c('1/(2*50)', 'zoh')), ['fₛ = 100 Hz', 'ωₛ = 628.32 rad/s']);
  assert.deepEqual(rateReadoutLines(c('1/fs')), []);        // variáveis do modelo: só se sabe ao simular
  assert.deepEqual(rateReadoutLines(c('0', 'script')), []);
  assert.deepEqual(rateReadoutLines(c('1e-4', 'gain')), []);
  assert.deepEqual(rateReadoutLines(c('1e-4', 'tf', { domain: 'continuous' })), []);
  // fs e ωs: só no inspetor (fieldHint abaixo de Ts), nunca no desenho do canvas
  const reg = createRegistry([fastsimDomain]);
  for (const t of ['sampler', 'zoh', 'delay', 'delayn', 'quantizer', 'script', 'tf', 'ss']) {
    const h = reg.getType(t).fieldHint;
    assert.equal(typeof h, 'function', t);
    assert.equal(h('Ts', '1e-4', {}), 'fₛ = 10000 Hz   ·   ωₛ = 62832 rad/s', t);
    assert.equal(h('Ts', '1/fs', {}), null, t);
    assert.equal(h('offset', '1e-4', {}), null, t);
  }
  assert.equal(reg.getType('gain').fieldHint, undefined);
  assert.equal(evalConstant('2*pi/(3+1)^2'), 2 * Math.PI / 16);
  assert.equal(evalConstant('Ts/10'), null);
  assert.equal(evalConstant('1/'), null);
});

test('D/A implícito: aviso quando um sinal discreto entra na parte contínua sem zoh; pwm, zoh, amostrador e probe não avisam', async () => {
  const dt = 1e-5, Ts = 4 * dt;
  const warnings = async (extra) => {
    const logs = [];
    await runModel(model([C('Sn', 'sine', { y: 'u' }, { amp: 0.5, f: 300, offset: 0.5 }), C('F', 'dtf', { u: 'u', y: 'y' }, { num: '[1]', den: '[1 0]', Ts }), P('y'), ...extra], { dt }),
      {}, { loader, onLog: (s) => logs.push(s) });
    return logs.filter((l) => /sem ZOH ou outro conversor D\/A/.test(l));
  };
  assert.deepEqual(await warnings([]), []);
  assert.deepEqual(await warnings([C('G', 'gain', { u: 'y', y: 'g' }, { K: 2 }), C('Z', 'zoh', { u: 'g', y: 'z' }, { Ts }), C('T', 'tf', { u: 'z', y: 'o' }, { num: '[1]', den: '[1e-3 1]' }),
    C('A', 'sampler', { u: 'y', y: 's' }, { Ts: 2 * Ts }), C('CR', 'carrier', { y: 'c' }, { f: 1000, min: 0, max: 1 }), C('PW', 'pwm', { m: 'y', c: 'c', g: 'g1', gn: 'g2' }, { deadTime: 0 })]), []);
  const tfw = await warnings([C('T', 'tf', { u: 'y', y: 'o' }, { num: '[1]', den: '[1e-3 1]' })]);
  assert.equal(tfw.length, 1); assert.match(tfw[0], /T: recebe o sinal discreto 'F\.y'/);
  assert.match((await warnings([C('S', 'sum', { u1: 'y', u2: 'u', y: 's' }, { signs: '+-' })]))[0], /S: recebe o sinal discreto/);   // mistura com contínuo
  const phys = await warnings([C('Vs', 'vcontrolled', { p: 'a', n: '0', u: 'y' }, { gain: 1 }), C('R1', 'resistor', { p: 'a', n: '0' }, { R: 1 })]);
  assert.equal(phys.length, 1); assert.match(phys[0], /Vs: recebe o sinal discreto 'F\.y'/);
});

test('documento do editor antigo com fs, ws e show no amostrador abre sem erro (campos ignorados, Ts mantido)', async () => {
  const { createRegistry: cr, fromJSON, FORMAT } = await import('../assets/js/editor/document.js');
  const reg = cr([fastsimDomain]);
  const json = { format: FORMAT, version: 1, components: [{ id: 'A1', domainId: 'fastsim', type: 'sampler', position: { x: 0, y: 0 }, rotation: 0, mirror: false,
    params: { Ts: '1e-4', fs: '10000', ws: '62831.8530718', show: 'fs', offset: '0' } }], wires: [] };
  let doc;
  assert.doesNotThrow(() => { doc = fromJSON(JSON.stringify(json), reg); });
  const c = doc.toJSON().components.find((x) => x.id === 'A1');
  assert.equal(c.params.Ts, '1e-4');
});
