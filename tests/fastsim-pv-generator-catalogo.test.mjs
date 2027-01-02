// Gerador fotovoltaico do FastSim (`pv_generator`) contra os dados de catálogo do próprio módulo, sem usar o modelo do motor
// como oráculo: cada valor esperado vem só dos parâmetros (Voc, Isc, Vmp, Imp, alpha, beta) e de condições que os dois
// modelos prometem por construção (docs/FAST-SIM.md, arranjo fotovoltaico; docs/PHOTOVOLTAIC.md).
// - De Soto: o ajuste de cinco parâmetros impõe Isc, Voc, (Vmp, Imp), dP/dV = 0 no ponto de máxima potência e
//   Voc(27 °C) = Voc·(1 + 2·beta/100). O componente é medido no circuito (fonte de tensão imposta ou carga de 1 GΩ), então
//   a tolerância cobre a tabela por partes de 480 pontos (passo de ~0,15 V): 1e-4 na corrente de Vmp, 1e-5 nas tensões.
// - IEC 62891: Isc(G, T) = Isc·(G/1000)·(1 + alpha/100·(T − 25)) é exata nas equações fornecidas; em STC a curva reproduz
//   Voc e Imp do catálogo a 0,15 % (a correção de irradiância das equações vale 0,9991 em 1000 W/m², não 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-pv-cat-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const CAT = { Voc: 49.5, Isc: 13.9, Vmp: 41.5, Imp: 13, alpha: 0.045, beta: -0.275, cells: 72 };
const base = { pvModel: 'desoto', ...CAT, Ns: 1, Np: 1, Rd: 1, G: 1000, T: 25 };
const model = (components) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 2e-4, dt: 1e-5, decimation: 1 } });
const last = (a) => a[a.length - 1];
const rel = (got, want) => Math.abs(got / want - 1);

/** Corrente gerada (saindo de p) com a tensão `Vs` imposta por uma fonte ideal. */
async function current(params, Vs) {
  const r = await runModel(model([C('PV1', 'pv_generator', { p: 'a', n: '0' }, { ...base, ...params }), C('AM', 'ammeter', { p: 'a', n: 'm', i: 'ia' }), C('V1', 'vdc', { p: 'm', n: '0' }, { V: Vs })]), {}, { loader });
  return last(r.signals.AM);
}
/** Tensão em aberto (carga de 1 GΩ). */
async function openVoltage(params) {
  const r = await runModel(model([C('PV1', 'pv_generator', { p: 'a', n: '0' }, { ...base, ...params }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1e9 }), C('VM', 'voltmeter', { p: 'a', v: 'va' }, { grounded: 1 })]), {}, { loader });
  return last(r.signals.VM);
}

test('De Soto em STC: Isc, Voc e Imp em Vmp do catálogo, medidos no circuito', async () => {
  const isc = await current({}, 0), imp = await current({}, CAT.Vmp), voc = await openVoltage({});
  assert.ok(rel(isc, CAT.Isc) < 1e-6, `Isc ${isc}`);
  assert.ok(rel(imp, CAT.Imp) < 1e-4, `Imp ${imp}`);
  assert.ok(rel(voc, CAT.Voc) < 1e-5, `Voc ${voc}`);
});

test('De Soto em STC: Vmp do catálogo é o ponto de máxima potência (P maior que a ±0,3 V e ±1 V; dP/dV abaixo de 1 % de Imp)', async () => {
  const P = async (v) => v * await current({}, v);
  const p0 = await P(CAT.Vmp);
  for (const d of [-1, -0.3, 0.3, 1]) assert.ok(p0 > await P(CAT.Vmp + d), `P(${CAT.Vmp + d}) passa P(Vmp) = ${p0}`);
  const dPdV = (await P(CAT.Vmp + 0.3) - await P(CAT.Vmp - 0.3)) / 0.6;
  assert.ok(Math.abs(dPdV) < 0.01 * CAT.Imp, `dP/dV = ${dPdV} W/V`);
});

test('De Soto: Voc a 27 °C é Voc·(1 + 2·beta/100), condição do ajuste; com metade do beta o erro passa de 100 vezes a tolerância', async () => {
  const want = CAT.Voc * (1 + 2 * CAT.beta / 100), got = await openVoltage({ T: 27 });
  assert.ok(rel(got, want) < 1e-5, `Voc(27 °C) ${got} != ${want}`);
  const wrong = await openVoltage({ T: 27, beta: CAT.beta / 2 });
  assert.ok(rel(wrong, want) > 100 * 1e-5, `o controle negativo não se afasta: ${wrong}`);
});

test('IEC 62891: Isc(G, T) = Isc·(G/1000)·(1 + alpha/100·(T − 25)) em cinco condições, pelo circuito', async () => {
  for (const [G, T] of [[1000, 25], [1000, 60], [500, 60], [200, -10], [1300, 45]]) {
    const want = CAT.Isc * (G / 1000) * (1 + CAT.alpha / 100 * (T - 25)), got = await current({ pvModel: 'iec', G, T }, 0);
    assert.ok(rel(got, want) < 1e-9, `G=${G} T=${T}: ${got} != ${want}`);
  }
});

test('IEC 62891 em STC: Voc e Imp em Vmp do catálogo a 0,15 % (correção de irradiância 0,9991 em 1000 W/m²)', async () => {
  const voc = await openVoltage({ pvModel: 'iec' }), imp = await current({ pvModel: 'iec' }, CAT.Vmp);
  assert.ok(rel(voc, CAT.Voc) < 1.5e-3, `Voc ${voc}`);
  assert.ok(rel(imp, CAT.Imp) < 1.5e-3, `Imp ${imp}`);
});
