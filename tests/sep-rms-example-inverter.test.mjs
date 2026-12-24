// Exemplo do menu "Inversor com PLL e controle de P e Q" (experiments/fast-sim/examples/inverter-pll-pq.evlm): compila, roda na RMS e o controle de blocos segue as referências antes e depois do afundamento.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-exinv-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const text = readFileSync(new URL('../experiments/fast-sim/examples/inverter-pll-pq.evlm', import.meta.url), 'utf8');

test('o exemplo compila sem erro, parte do equilíbrio do fluxo e o controle por blocos segue P e Q antes, durante e depois do afundamento', async () => {
  const c = compileEvlm(text, {engine: FASTSIM_ENGINE});
  assert.deepEqual([...c.problems.syntax, ...c.problems.validation.filter((i) => i.severity === 'error'), ...c.problems.engine], []);
  const comps = await resolveComponents(c.model, {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 1180, h: 360}, members: ['EQ', 'L1', 'L2', 'G', 'INV', 'FM', 'F'], Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 3, step: 0.002}}).region;
  const r = solveRegionRms(comps, region, {});
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  const s = r.signals, t = r.time, at = (n, tt) => s[n][t.findIndex((v) => v >= tt)], Sb = 10e6;
  // a PLL travou na partida: a tensão do exemplo é a do fluxo (ângulo do parâmetro th0 = ângulo da barra)
  const flow = solveRegionFlow(comps, {...region, analysis: 'power-flow'});
  assert.ok(Math.abs(flow.buses.find((b) => b.id === 'L1.a2').angle * Math.PI / 180 - s['FM.vang'][0]) < 1e-9, 'th0 do exemplo = ângulo da barra do fluxo');
  assert.ok(Math.abs(at('INV.P', 0) - 1.5e6) < 10 && Math.abs(at('INV.Q', 0) - 3e5) < 10);
  assert.ok(Math.abs(at('INV.Q', 0.9) - 6e5) < 0.01 * 6e5, `Q segue o degrau de referência: ${at('INV.Q', 0.9)}`);
  assert.ok(Math.min(...s['FM.vmag']) < 0.7, `afundamento de tensão (mín ${Math.min(...s['FM.vmag'])})`);
  assert.ok(Math.abs(at('INV.P', 1.15) - 1.5e6) < 0.05 * 1.5e6, `P no afundamento: ${at('INV.P', 1.15)}`);
  assert.ok(Math.abs(at('INV.P', 2) - 1.5e6) < 0.03 * 1.5e6 && Math.abs(at('INV.Q', 2) - 6e5) < 0.03 * 6e5, 'P e Q voltam às referências depois do afundamento');
  assert.ok(s['INV.ipt'].every((v) => Math.abs(v) <= 1.2 + 1e-9), 'o limite de corrente vale');
  void Sb;
});

test('limite do módulo da corrente: com Ip e Iq saturando juntos, |I| = raiz(Ip² + Iq²) nunca passa de Ilim (a proporção P/Q é mantida) e P e Q voltam depois do afundamento', async () => {
  // Ilim e Q depois do degrau escolhidos para que o afundamento exija mais corrente que o limite nos dois eixos
  const hard = text.replace('Qref1 = param(0.06', 'Qref1 = param(0.15').replace('Ilim = param(1.2', 'Ilim = param(0.25');
  const c = compileEvlm(hard, {engine: FASTSIM_ENGINE});
  const comps = await resolveComponents(c.model, {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 1180, h: 360}, members: ['EQ', 'L1', 'L2', 'G', 'INV', 'FM', 'F'], Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 3, step: 0.002}}).region;
  const r = solveRegionRms(comps, region, {});
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  const s = r.signals, t = r.time, at = (n, tt) => s[n][t.findIndex((v) => v >= tt)];
  const mag = s['INV.ipt'].map((v, i) => Math.hypot(v, s['INV.iqt'][i]));
  assert.ok(Math.max(...mag) <= 0.25 + 1e-9, `|I| máximo ${Math.max(...mag)}`);
  const k = mag.findIndex((v) => v >= 0.25 - 1e-6);
  assert.ok(k > 0 && Math.abs(s['INV.ipt'][k]) > 0.05 && Math.abs(s['INV.iqt'][k]) > 0.05, 'o limite foi atingido com os dois eixos em uso (a limitação por eixo deixaria passar |I| até 0,35)');
  assert.ok(at('INV.P', 1.05) < 0.9 * 1.5e6, 'durante o afundamento o limite reduz P');
  assert.ok(Math.abs(at('INV.P', 2) - 1.5e6) < 0.03 * 1.5e6 && Math.abs(at('INV.Q', 2) - 1.5e6) < 0.03 * 1.5e6, 'P e Q voltam às referências depois do afundamento');
});
