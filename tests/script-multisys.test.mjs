// Gráficos de sistemas com vários sistemas por chamada (bode(G1, G2), step(...)), hold('on') nos gráficos automáticos,
// horizonte do step discreto e scatter com cor por valor/RGB. Run e Fast Run devem gerar a mesma figura.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { takeOutput, takeWarnings } from '../assets/js/script/runtime/io.js';
import { buildPlot } from '../experiments/script-studio/figures-plot.js';

const rt = Object.freeze({ ...runtime, ...support });

async function run(source, mode) {
  runtime.resetFigures();
  const r = translate(source, { mode, validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  const io = { env, decls: Object.create(null), write() {}, display() {}, publish() {}, format: 'short', lang: 'pt-BR' };
  let error = null;
  try { if (mode === 'debug') { const g = mod.main(rt, env, io); while (!g.next().done); } else mod.main(rt, env, io); } catch (e) { error = e; }
  takeOutput(); takeWarnings();
  return { error, specs: runtime.snapshotFigures() };
}
async function both(src) {
  const d = await run(src, 'debug'); const f = await run(src, 'fast');
  assert.deepEqual(f.specs, d.specs, 'Run e Fast Run devem gerar a mesma figura');
  assert.equal(f.error && f.error.code, d.error && d.error.code);
  return d;
}
const PRE = 'G1 = tf(1, [1 1]); G2 = tf(1, [1 2 1]);\n';
const names = (ax) => ax.traces.map((t) => t.name);

test('bode(G1, G2): uma série por sistema em cada eixo, cores distintas, legenda só na magnitude com os nomes das variáveis', async () => {
  const { error, specs } = await both(`${PRE}bode(G1, G2)`);
  assert.equal(error, null);
  const [mag, ph] = specs[0].axes;
  assert.deepEqual(names(mag), ['G1', 'G2']);
  assert.notEqual(mag.traces[0].colorIndex, mag.traces[1].colorIndex);
  assert.equal(mag.legend.show, true); assert.equal(ph.legend.show, false);
  assert.equal(ph.traces.length, 2);
  // sem w: grade de frequências comum (união das faixas automáticas de cada sistema)
  assert.deepEqual(mag.traces[0].x, mag.traces[1].x);
  const solo = (await both(`${PRE}bode(G2)`)).specs[0].axes[0].traces[0].x;
  assert.ok(mag.traces[0].x[0] <= solo[0] && mag.traces[0].x.at(-1) >= solo.at(-1) * (1 - 1e-9));
  assert.equal(mag.title, 'Bode Diagram'); assert.equal(ph.xlabel, 'Frequency (rad/s)');
  // |G1(j0.01)| ≈ 1 e |G2(j0.01)| ≈ 1; em w = 10 rad/s, G1 ≈ -20 dB e G2 ≈ -40 dB
  const i10 = mag.traces[0].x.findIndex((w) => Math.abs(w - 10) / 10 < 1e-9);
  if (i10 >= 0) { assert.ok(Math.abs(mag.traces[0].y[i10] + 20.04) < 0.1); assert.ok(Math.abs(mag.traces[1].y[i10] + 40.08) < 0.2); }
});

test('bode com um só sistema não muda: sem nome, sem legenda; w numérico e LineSpec por sistema', async () => {
  const one = (await both(`${PRE}bode(G1)`)).specs[0].axes;
  assert.deepEqual(names(one[0]), ['']); assert.equal(one[0].legend.show, false);
  const w = (await both(`${PRE}bode(G1, G2, [1 10 100])`)).specs[0].axes;
  assert.deepEqual(w[0].traces.map((t) => t.x), [[1, 10, 100], [1, 10, 100]]);
  const ls = (await both(`${PRE}bode(G1, 'r--', G2, 'k', [1 10])`)).specs[0].axes[0];
  assert.deepEqual(ls.traces.map((t) => [t.color, t.lineStyle]), [['#ff0000', '--'], ['#000000', '-']]);
  const bad = await run(`${PRE}bode(G1, [1 10], G2)`, 'debug');
  assert.equal(bad.error.code, 'badArgument');
  const none = await run('bode(5)', 'debug');
  assert.equal(none.error.code, 'sysExpected');
});

test('argumentos que não são variáveis usam G1, G2... na legenda', async () => {
  const ax = (await both(`${PRE}bode(G1 * 2, G2 * 3)`)).specs[0].axes[0];
  assert.deepEqual(names(ax), ['G1', 'G2']);
});

test('step e impulse com vários sistemas (contínuo e discreto); stairs no discreto', async () => {
  const st = (await both(`${PRE}Gd = c2d(G1, 0.1);\nstep(G1, G2, Gd)`)).specs[0].axes[0];
  assert.deepEqual(names(st), ['G1', 'G2', 'Gd']);
  assert.deepEqual(st.traces.map((t) => t.kind), ['line', 'line', 'stairs']);
  assert.equal(st.title, 'Step Response'); assert.equal(st.xlabel, 'Time (seconds)'); assert.equal(st.legend.show, true);
  assert.ok(Math.abs(st.traces[0].y.at(-1) - 1) < 0.02); // G1(0) = 1
  const tf = (await both(`${PRE}step(G1, G2, 3)`)).specs[0].axes[0];
  assert.ok(Math.abs(tf.traces[0].x.at(-1) - 3) < 1e-9 && Math.abs(tf.traces[1].x.at(-1) - 3) < 1e-9, 'Tfinal vale para todos');
  const im = (await both(`${PRE}impulse(G1, G2)`)).specs[0].axes[0];
  assert.equal(im.traces.length, 2); assert.equal(im.title, 'Impulse Response');
});

test('step discreto: horizonte automático pela dinâmica (5τ_d, o mesmo critério do contínuo em amostras), não um número fixo', async () => {
  // polo em z = a: τ_d = 1/(-ln a); K = ⌈5τ_d⌉ amostras além da primeira (limites 10 e 1000)
  const len = async (a) => (await both(`step(tf(1 - ${a}, [1 -${a}], 0.01));`)).specs[0].axes[0].traces[0].y.length;
  const expected = (a) => Math.min(1000, Math.max(10, Math.ceil(5 / -Math.log(a)))) + 1;
  for (const a of [0.5, 0.8, 0.9, 0.97, 0.995]) assert.equal(await len(a), expected(a), `a = ${a}`);
  assert.ok((await len(0.97)) > 4 * (await len(0.8)));
  // contínuo: 501 pontos até 5τ, τ = 1/|Re λ| mais lento; o discreto equivalente (amostrado) cobre o mesmo intervalo de tempo
  const c = (await both('step(tf(1, [1 10]))')).specs[0].axes[0].traces[0];
  assert.ok(Math.abs(c.x.at(-1) - 0.5) < 1e-9);
  const d = (await both('step(c2d(tf(1, [1 10]), 0.01))')).specs[0].axes[0].traces[0];
  assert.ok(Math.abs(d.x.at(-1) - 0.5) < 0.011, `fim discreto ${d.x.at(-1)}`);
});

test('nyquist, nichols e pzmap com vários sistemas: uma cor e uma entrada de legenda por sistema', async () => {
  const ny = (await both(`${PRE}nyquist(G1, G2)`)).specs[0].axes[0];
  assert.equal(ny.traces.length, 5); // 2 × (ω > 0, ω < 0) + ponto -1
  assert.deepEqual(ny.traces.map((t) => t.noLegend), [false, true, false, true, true]);
  assert.equal(ny.traces[0].colorIndex, ny.traces[1].colorIndex);
  assert.notEqual(ny.traces[0].colorIndex, ny.traces[2].colorIndex);
  const nyOne = (await both(`${PRE}nyquist(G1)`)).specs[0].axes[0];
  assert.equal(nyOne.traces.length, 3); assert.deepEqual(names(nyOne), ['ω > 0', 'ω < 0', '-1']); // forma de um sistema inalterada
  const ni = (await both(`${PRE}nichols(G1, G2)`)).specs[0].axes[0];
  assert.deepEqual(names(ni), ['G1', 'G2']);
  const pz = (await both(`${PRE}pzmap(G1, tf([1 1], [1 2 3]))`)).specs[0].axes[0];
  assert.deepEqual(pz.traces.map((t) => t.marker), ['x', 'x', 'o']);
  assert.deepEqual(pz.traces.map((t) => t.noLegend), [false, false, true]);
  assert.equal(pz.traces[1].colorIndex, pz.traces[2].colorIndex);
  const mg = await run(`${PRE}margin(G1, G2)`, 'debug');
  assert.equal(mg.error.code, 'tooManyInputs');
  assert.equal(mg.specs.length, 0, 'margin com dois sistemas erra antes de desenhar');
});

test("hold('on') acumula os gráficos automáticos; sem hold, substitui (como plot)", async () => {
  const repl = (await both(`${PRE}bode(G1);\nbode(G2);`)).specs[0].axes;
  assert.equal(repl[0].traces.length, 1);
  const acc = (await both(`${PRE}hold('on');\nbode(G1);\nbode(G2);`)).specs[0].axes;
  assert.deepEqual(names(acc[0]), ['G1', 'G2']); assert.equal(acc[1].traces.length, 2);
  assert.equal(acc[0].legend.show, true);
  assert.equal(acc.every((a) => a.hold === true), true, 'o hold continua ligado depois');
  // gráfico feito antes do hold: as séries antigas recebem nome
  const late = (await both(`${PRE}bode(G1);\nhold('on');\nbode(G2);`)).specs[0].axes;
  assert.deepEqual(names(late[0]), ['G1', 'G2']);
  const stp = (await both(`${PRE}step(G1);\nhold('on');\nstep(G2, 'r');`)).specs[0].axes[0];
  assert.equal(stp.traces.length, 2); assert.equal(stp.title, 'Step Response');
  const off = (await both(`${PRE}hold('on');\nstep(G1);\nhold('off');\nstep(G2);`)).specs[0].axes[0];
  assert.equal(off.traces.length, 1);
  const pl = (await both(`${PRE}hold('on');\nplot(1:3);\nstep(G1);`)).specs[0].axes[0];
  assert.equal(pl.traces.length, 2, 'step soma-se ao plot sob hold');
  const norm = (await both(`${PRE}step(G1);`)).specs[0].axes[0];
  assert.equal(norm.hold, false);
});

test('com saída atribuída não desenha; mais de dois argumentos com saída continuam erro', async () => {
  const r = await run(`${PRE}[y, t] = step(G1);`, 'debug');
  assert.equal(r.specs.length, 0);
  const e = await run(`${PRE}[y, t] = step(G1, G2, 3);`, 'debug');
  assert.equal(e.error.code, 'tooManyInputs');
});

const SC = 'x = [1 2 3 4]; y = [1 4 9 16];\n';
test('scatter com C vetor: cor por valor (escala de min a max); C matriz n×3: RGB por ponto; 1×3: cor única', async () => {
  const v = (await both(`${SC}scatter(x, y, 40, [10 20 30 50], 'filled')`)).specs[0].axes[0].traces[0];
  assert.deepEqual(v.cvalues, [10, 20, 30, 50]); assert.equal(v.cmin, 10); assert.equal(v.cmax, 50);
  assert.equal(v.pointColors, null); assert.equal(v.color, null); assert.equal(v.filled, true);
  const col = (await both(`${SC}scatter(x, y, 40, [10; 20; 30; 50])`)).specs[0].axes[0].traces[0];
  assert.deepEqual(col.cvalues, [10, 20, 30, 50]);
  const rgb = (await both(`${SC}scatter(x, y, 40, [1 0 0; 0 1 0; 0 0 1; 0.5 0.5 0.5], 'filled')`)).specs[0].axes[0].traces[0];
  assert.deepEqual(rgb.pointColors, ['#ff0000', '#00ff00', '#0000ff', '#808080']); assert.equal(rgb.cvalues, null);
  const one = (await both(`${SC}scatter(x, y, 40, [0 0.5 1])`)).specs[0].axes[0].traces[0];
  assert.equal(one.color, '#0080ff'); assert.equal(one.cvalues, null);
  const same = (await both('scatter([1 2 3], [4 5 6], 30, [0 0.5 1])')).specs[0].axes[0].traces[0];
  assert.equal(same.color, '#0080ff', '1×3 com 3 pontos é cor RGB, como o MATLAB');
  const flat = (await both(`${SC}scatter(x, y, 40, [5 5 5 5])`)).specs[0].axes[0].traces[0];
  assert.equal(flat.cmax, 6);
  const letter = (await both(`${SC}scatter(x, y, 40, 'r', 'filled')`)).specs[0].axes[0].traces[0];
  assert.equal(letter.color, '#ff0000');
  for (const src of [`${SC}scatter(x, y, 40, [1 2 3])`, `${SC}scatter(x, y, 40, [2 0 0; 0 1 0; 0 0 1; 0 0 0])`, `${SC}scatter(x, y, 40, (1:4) * 1i)`]) {
    assert.equal((await run(src, 'debug')).error.code, 'badArgument', src);
  }
});

test('página: scatter por valor usa colorscale e min/max; RGB usa cores por ponto; entradas noLegend ficam fora da legenda', async () => {
  const sp = (await both(`${SC}scatter(x, y, 40, [10 20 30 50], 'filled'); hold('on'); scatter(x, y, 40, [1 0 0; 0 1 0; 0 0 1; 0 0 0])`)).specs[0];
  const { data } = buildPlot(sp);
  const m0 = data[0].marker;
  assert.deepEqual(m0.color, [10, 20, 30, 50]); assert.equal(m0.cmin, 10); assert.equal(m0.cmax, 50);
  assert.equal(m0.colorscale.length, 8); assert.equal(m0.showscale, false); assert.equal(m0.line.width, 0);
  assert.deepEqual(data[1].marker.color, ['#ff0000', '#00ff00', '#0000ff', '#000000']);
  const ny = buildPlot((await both(`${PRE}nyquist(G1, G2)`)).specs[0]).data;
  assert.deepEqual(ny.map((d) => d.showlegend), [true, false, true, false, false]);
});
