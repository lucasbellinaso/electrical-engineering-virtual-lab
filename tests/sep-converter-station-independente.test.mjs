// Estação conversora do fluxo (`converter_station`) num elo HVDC de dois terminais, resolvido à parte no teste só a partir
// dos parâmetros: equivalentes de rede de Thévenin (Vn, Scc, X/R), perdas a + b·I + c·I² (docs/SEP-HYBRID-FLOW.md) e a
// resistência de laço da linha CC. Nada vem do resultado do motor: a barra CA de cada estação sai de uma iteração de ponto
// fixo complexa por fase, a tensão CC da estação em potência sai da raiz do ramo e a estação em tensão CC fecha o balanço
// com um ponto fixo escalar nas perdas. Tolerância: 1e-7 relativa (o fluxo converge muito abaixo disso).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveComponents } from '../assets/js/fastsim/runner.js';
import { solveRegionFlow } from '../assets/js/fastsim/sep-flow.js';
import { normalizeRegion } from '../assets/js/editor/regions.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-cs-ind-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const PH = ['a', 'b', 'c'], abc = (net) => Object.fromEntries(PH.map((k) => [k, net + k]));
const model = (parts) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: parts } });
const region = (ids) => normalizeRegion({ id: 'SEP1', rect: { x: 0, y: 0, w: 800, h: 400 }, members: ids, Sbase: 100e6, mode: 'steady', analysis: 'power-flow', representation: 'positive' }).region;
const flow = async (parts) => solveRegionFlow(await resolveComponents(model(parts), {}, { loader }), region(parts.map((p) => p.id)));

const GRID = { Vn: 230e3, Scc: 5e9, xr: 10 }, LOSS = { la: 1e5, lb: 20, lc: 0.5 }, LINE = { len: 100, R: 0.02 };
const grid = (id, net, g = GRID) => C(id, 'equivalent_grid', { ...abc(net), n: '0' }, g);
const station = (id, acNet, dcNet, o) => C(id, 'converter_station', { ...abc(acNet), p: `${dcNet}p`, n: `${dcNet}n` }, { technology: 'mmc', Smax: 600e6, ...LOSS, ...o });
const lineDc = (id, from, to) => C(id, 'line_dc', { p: `${from}p`, n: `${from}n`, p2: `${to}p`, n2: `${to}n` }, { conductors: 'PN', lineModel: 'series', len: LINE.len, R: LINE.R, L: 1e-3, Lm: 0 });

// --- referência independente ---------------------------------------------------------------------------------------
const cx = (re, im = 0) => ({ re, im });
const mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const conj = (a) => cx(a.re, -a.im);
const abs = (a) => Math.hypot(a.re, a.im);
/** Tensão de linha na barra de uma carga S = P + jQ (trifásica, tirada da rede) atrás do Thévenin do equivalente. */
function busVoltage({ Vn, Scc, xr }, P, Q) {
  const zm = Vn * Vn / Scc, R = zm / Math.hypot(1, xr), Z = cx(R, xr * R), E = cx(Vn / Math.sqrt(3)), Sph = cx(P / 3, Q / 3);
  let V = E;
  for (let k = 0; k < 200; k++) { const I = conj(div(Sph, V)), Vn1 = cx(E.re - mul(Z, I).re, E.im - mul(Z, I).im); if (abs(cx(Vn1.re - V.re, Vn1.im - V.im)) < 1e-12 * Vn) { V = Vn1; break; } V = Vn1; }
  return Math.sqrt(3) * abs(V);
}
const lossOf = (P, Q, Vac) => { const I = Math.hypot(P, Q) / (Math.sqrt(3) * Vac); return LOSS.la + LOSS.lb * I + LOSS.lc * I * I; };
/** Elo: S1 em potência (Pref, Qref), S2 em tensão CC (Vdcref, Qref2). Potências positivas entrando na estação. */
function link({ Pref, Qref, Vdcref, Qref2 }) {
  const Rloop = LINE.len * (LINE.R + LINE.R);
  const V1ac = busVoltage(GRID, Pref, Qref), Ploss1 = lossOf(Pref, Qref, V1ac), Pdc1 = Ploss1 - Pref;   // P_ca + P_cc = perdas
  const Pinj = -Pdc1, V1dc = (Vdcref + Math.sqrt(Vdcref * Vdcref + 4 * Rloop * Pinj)) / 2, Idc = (V1dc - Vdcref) / Rloop;
  const Pdc2 = Vdcref * Idc;   // o que a rede CC entrega à estação 2
  let Pac2 = -Pdc2, V2ac = GRID.Vn, Ploss2 = 0;
  for (let k = 0; k < 200; k++) { V2ac = busVoltage(GRID, Pac2, Qref2); Ploss2 = lossOf(Pac2, Qref2, V2ac); const next = Ploss2 - Pdc2; if (Math.abs(next - Pac2) < 1e-9) { Pac2 = next; break; } Pac2 = next; }
  return { S1: { Vac: V1ac, Pac: Pref, Qac: Qref, Ploss: Ploss1, Pdc: Pdc1, Vdc: V1dc }, S2: { Vac: V2ac, Pac: Pac2, Qac: Qref2, Ploss: Ploss2, Pdc: Pdc2, Vdc: Vdcref }, Idc };
}

const rel = (got, want, what) => assert.ok(Math.abs(got - want) <= 1e-7 * Math.max(Math.abs(want), 1e3), `${what}: ${got} vs ${want}`);

for (const op of [
  { name: 'retificador a 400 MW com 50 Mvar, inversor em 640 kV', Pref: 400e6, Qref: 50e6, Vdcref: 640e3, Qref2: 0 },
  { name: 'sentido inverso: 250 MW tirados da rede do inversor, −80 Mvar nas duas', Pref: -250e6, Qref: -80e6, Vdcref: 500e3, Qref2: -80e6 },
]) {
  test(`elo de dois terminais contra a solução feita à parte: ${op.name}`, async () => {
    const r = await flow([grid('G1', 'x'), grid('G2', 'y'), station('S1', 'x', 'd1', { control: 'p', Pref: op.Pref, Qref: op.Qref }), station('S2', 'y', 'd2', { control: 'vdc', Vdcref: op.Vdcref, Qref: op.Qref2 }), lineDc('L1', 'd1', 'd2')]);
    assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
    const ref = link(op);
    for (const id of ['S1', 'S2']) {
      const s = r.elements.find((e) => e.id === id).station;
      for (const k of ['Vac', 'Pac', 'Qac', 'Ploss', 'Pdc', 'Vdc']) rel(s[k], ref[id][k], `${id}.${k}`);
    }
    rel(Math.abs(r.dc.branches[0].I), Math.abs(ref.Idc), 'corrente da linha CC');
  });
}

test('controle negativo: 1 % a mais em lc (Ω) move as perdas do inversor mais de 100 vezes a tolerância', async () => {
  const op = { Pref: 400e6, Qref: 50e6, Vdcref: 640e3, Qref2: 0 }, ref = link(op);
  const r = await flow([grid('G1', 'x'), grid('G2', 'y'), station('S1', 'x', 'd1', { control: 'p', Pref: op.Pref, Qref: op.Qref }), station('S2', 'y', 'd2', { control: 'vdc', Vdcref: op.Vdcref, lc: LOSS.lc * 1.01 }), lineDc('L1', 'd1', 'd2')]);
  const s = r.elements.find((e) => e.id === 'S2').station;
  assert.ok(Math.abs(s.Ploss / ref.S2.Ploss - 1) > 100 * 1e-7, `${s.Ploss} vs ${ref.S2.Ploss}`);
});
