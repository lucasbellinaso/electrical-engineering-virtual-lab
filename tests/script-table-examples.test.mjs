// Os três exemplos didáticos de tabelas do catálogo do EEVL Scripts (Parameter Sweep, Power Semiconductor Selection e Experimental Data
// Comparison), conferidos contra referências independentes em JavaScript puro: enumeração por laços aninhados, fórmulas fechadas do
// buck e a comparação ensaio × simulação refeita com os mesmos dados sintéticos. for e parfor dão o mesmo resultado nos dois modos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleSource } from '../experiments/scripts/examples.js';
import { runScript } from './helpers/run-script.mjs';
import { makeParforHost } from './helpers/parfor-host.mjs';

const host = makeParforHost();
test.after(() => host.dispose());
const LANGS = ['pt-BR', 'en', 'es'];
const run = (src, mode, parfor = true) => runScript(src, { mode, parfor: parfor ? host.parfor : undefined, evlm: host.evlm });
const col = (T, n) => Array.from(T.columns[T.names.indexOf(n)].re);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

test('Parameter Sweep: 500 linhas na ordem dos laços aninhados, ondulações e filtro contra a fórmula fechada, for = parfor', async () => {
  const src = exampleSource('parameter-sweep', 'pt-BR');
  const f = Array.from({ length: 10 }, (_, i) => Math.pow(10, Math.log10(10e3) + i * (Math.log10(100e3) - Math.log10(10e3)) / 9));
  const L = Array.from({ length: 10 }, (_, i) => (20 + i * 20) * 1e-6), C = [22, 47, 100, 220, 470].map((x) => x * 1e-6);
  const ref = [];
  for (const ff of f) for (const l of L) for (const c of C) { const dI = 12 * 0.75 / (l * ff); ref.push({ f: ff, l, c, dI, dV: dI / (8 * ff * c) }); }
  const aptas = ref.map((r, k) => ({ ...r, caso: k + 1 })).filter((r) => r.dV < 0.12 && r.dI < 4.8).sort((a, b) => a.dV - b.dV || a.caso - b.caso);
  for (const mode of ['debug', 'fast']) {
    const par = await run(src, mode), ser = await run(host.serial(src), mode, false);
    assert.equal(par.error, null, JSON.stringify(par.error)); assert.equal(ser.error, null, JSON.stringify(ser.error));
    assert.equal(par.text, ser.text, `${mode}: parfor e for imprimem o mesmo`);
    const R = par.env.Resultados;
    assert.equal(R.rows, 500);
    ref.forEach((r, k) => { near(col(R, 'fsw')[k], r.f, 1e-12, 'fsw'); near(col(R, 'L')[k], r.l, 1e-12, 'L'); near(col(R, 'C')[k], r.c, 1e-12, 'C'); near(col(R, 'dI')[k], r.dI, 1e-12, 'dI'); near(col(R, 'dV')[k], r.dV, 1e-12, 'dV'); });
    assert.equal(par.env.Aptos.rows, aptas.length);
    assert.deepEqual(col(par.env.Ranking, 'Caso').slice(0, 20), aptas.map((a) => a.caso).slice(0, 20));
    assert.match(par.text, new RegExp(`Configurações aptas: ${aptas.length} de 500`));
    assert.deepEqual(Array.from(par.env.dV.re), Array.from(ser.env.dV.re), 'dV bit a bit');
  }
  for (const lg of ['en', 'es']) assert.match((await run(exampleSource('parameter-sweep', lg), 'fast')).text, new RegExp(`: ${aptas.length} \\w+ 500`));
});

test('Power Semiconductor Selection: perdas e Tj contra a fórmula fechada, filtro de Tj, ranking por perdas e linhas do ranking', async () => {
  const dev = [{ V0: 0, rc: 0.02, Eon: 60e-6, Eoff: 40e-6 }, { V0: 1.2, rc: 0.02, Eon: 120e-6, Eoff: 150e-6 }];
  const ref = [];
  for (const [d, p] of dev.entries()) for (const f of [20e3, 40e3, 80e3]) {
    const dI = 48 * 0.25 * 0.75 / (100e-6 * f), Imin = 12 - dI / 2, Imax = 12 + dI / 2, Irms2 = 144 + dI * dI / 12;
    const Pq = p.V0 * 12 * 0.25 + p.rc * Irms2 * 0.25 + (p.Eon * Imin + p.Eoff * Imax) / 20 * f;
    const Pd = 0.7 * 12 * 0.75 + 0.01 * Irms2 * 0.75 + 20e-6 * Imin / 20 * f;
    ref.push({ caso: ref.length + 1, d: d + 1, f, P: Pq + Pd, Tj: 40 + 0.5 * Pq + (Pq + Pd) });
  }
  const aptas = ref.filter((r) => r.Tj < 60).sort((a, b) => a.P - b.P);
  assert.equal(aptas.length, 4);
  for (const lg of LANGS) for (const mode of ['debug', 'fast']) {
    const src = exampleSource('semiconductor-selection', lg);
    const par = await run(src, mode), ser = await run(host.serial(src), mode, false);
    assert.equal(par.error, null, JSON.stringify(par.error)); assert.equal(ser.error, null, JSON.stringify(ser.error));
    assert.equal(par.text, ser.text);
    const R = par.env.Resultados;
    ref.forEach((r, k) => { near(col(R, 'Perda_W')[k], r.P, 1e-12, 'perda'); near(col(R, 'Tj')[k], r.Tj, 1e-12, 'Tj'); });
    assert.deepEqual(col(par.env.Ranking, 'Caso'), aptas.map((a) => a.caso));
    if (lg === 'pt-BR') assert.deepEqual(par.text.split('\n').filter((l) => /^\d\. /.test(l)).map((l) => l.split(/\s+/).slice(1, 3).join(' ')), ['MOSFET 20', 'MOSFET 40', 'MOSFET 80', 'IGBT 20']);
  }
});

/** Referência independente do exemplo de ensaio: os mesmos dados sintéticos, interpolação linear à mão e as métricas. */
function ensaio() {
  const tau = 0.01, t1 = 0.04, v = (t) => (t >= t1 ? 3 + (5 * (1 - Math.exp(-t1 / tau)) - 3) * Math.exp(-(t - t1) / tau) : 5 * (1 - Math.exp(-t / tau)));
  const ts = Array.from({ length: 801 }, (_, i) => i * 1e-4);
  const tm = [], vm = [];
  for (let n = 0; n <= 200; n++) { const t = n * 4e-4 + 5e-5 * Math.sin(2.3 * n); tm.push(t); vm.push(1.02 * v(t) + 0.02 * Math.sin(7919 * (n + 1))); }
  const perdidas = new Set([19, 20, 54]);                         // vm([20 21 55]) = NaN, índices de 0
  const ti = tm.filter((_, i) => !perdidas.has(i)), vi = vm.filter((_, i) => !perdidas.has(i));
  const interp = (t) => {
    if (t < ti[0] || t > ti[ti.length - 1]) return NaN;
    let j = ti.findIndex((x) => x > t); if (j < 0) return vi[vi.length - 1]; if (j === 0) return vi[0];
    return vi[j - 1] + (vi[j] - vi[j - 1]) * (t - ti[j - 1]) / (ti[j] - ti[j - 1]);
  };
  const e = ts.map((t) => interp(t) - v(t)), idx = e.map((x, i) => (Number.isNaN(x) ? -1 : i)).filter((i) => i >= 0);
  const rmse = Math.sqrt(idx.reduce((s, i) => s + e[i] * e[i], 0) / idx.length);
  const emax = Math.max(...idx.map((i) => Math.abs(e[i]))), imax = idx.find((i) => Math.abs(e[i]) === emax);
  const vsim = ts.map(v);
  return { n: idx.length, rmse, emax, tmax: ts[imax], rel: 100 * rmse / (Math.max(...vsim) - Math.min(...vsim)) };
}

test('Experimental Data Comparison: RMSE, erro máximo e relativo contra a comparação refeita à mão; furos e degrau', async () => {
  const ref = ensaio();
  for (const lg of LANGS) for (const mode of ['debug', 'fast']) {
    const r = await run(exampleSource('experimental-comparison', lg), mode, false);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const nums = r.text.match(/-?\d+(?:[.,]\d+)?/g).map((x) => Number(x.replace(',', '.')));
    // 3 de 201 perdidas; 0 valores falsos com retenção e 4 com interpolação linear; pontos; RMSE; erro máximo; instante; relativo
    assert.deepEqual(nums.slice(0, 2), [3, 201]);
    assert.deepEqual(nums.slice(2, 4), [0, 4], 'retenção não inventa valores; linear inventa 4');
    assert.equal(nums[4], ref.n);
    near(nums[5], ref.rmse, 6e-5, 'RMSE'); near(nums[6], ref.emax, 6e-5, 'erro máximo'); near(nums[7], ref.tmax * 1000, 0.06, 'instante'); near(nums[8], ref.rel, 0.006, 'relativo');
    assert.deepEqual(r.env.S.names, ['Time', 'v_sim', 'u_sim', 'v_med']);
  }
  assert.equal(ref.n, 801, 'os furos são cobertos pelas amostras vizinhas e nenhum ponto sai da faixa do ensaio');
});
