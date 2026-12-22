// Y aterrado / não aterrado no fluxo ABC e 012: `solid` ≡ `pin` ligado à terra; `open` converge (neutro flutuante registrado) e não tem corrente de sequência zero.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-flow-gnd-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net) => Object.fromEntries(PH.map((k) => [k, net + k])), upper = (net) => ({A: net + 'a', B: net + 'b', C: net + 'c'});
const flow = async (g2, rep, third = false) => {
  const parts = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 13800, Scc: 200e6, xr: 10}),
    C('T', 'transformer3ph', {...upper('g'), ...abc('s'), ...(g2 === 'pin' ? {n: '0'} : {})}, {conn1: 'Y', grounding1: 'solid', conn2: 'Y', grounding2: g2, n1: 13800 / Math.sqrt(3), n2: 4160 / Math.sqrt(3), r1: 0.2, ll1: 1e-3, r2: 0.02, ll2: 1e-4, lm: 50}),
    C('CY', 'cpl_ac3', {...abc('s'), theta: 'th', n: '0'}, {conn: 'Y', pqmode: 'pq', perphase: true, Pa: 0.5e6, Qa: 0.1e6, Pb: 0.1e6, Qb: 0.02e6, Pc: 0.1e6, Qc: 0.02e6, Imax: 1e5, Vmin: 100}),
    C('TH', 'constant', {y: 'th'}, {})];
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: rep, mode: 'steady', analysis: 'power-flow'});
  return solveRegionFlow(await resolveComponents({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}}, {}, {loader}), n.region);
};
const zeroSeq = (r) => Math.max(...r.elements.find((e) => e.id === 'T').terminals.map((t) => t.sequence[0]?.I ?? 0));

for (const rep of ['abc', '012']) test(`fluxo ${rep}: solid ≡ pin aterrado; open converge e sem corrente de sequência zero`, async () => {
  const solid = await flow('solid', rep), pin = await flow('pin', rep), open = await flow('open', rep);
  for (const r of [solid, pin, open]) assert.ok(r.ok, JSON.stringify(r.diagnostics));
  near(solid.totals.source.P, pin.totals.source.P, 1e-3); near(solid.totals.loss.P, pin.totals.loss.P, 1e-3);
  assert.ok(zeroSeq(solid) > 1, `solid ${zeroSeq(solid)}`);
  assert.ok(zeroSeq(open) < zeroSeq(solid) * 1e-3, `open ${zeroSeq(open)}`);
});
