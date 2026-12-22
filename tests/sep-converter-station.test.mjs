// HVDC, fatia 3: balanço em regime permanente da estação VSC. Referências analíticas independentes (fórmula fechada das perdas e solução da equação quadrática do caso Q = 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import {stationFromAc, stationFromDc, STATION_TECHNOLOGIES} from '../assets/js/power-systems/converter-station.js';

const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-12), `${msg}: ${a} vs ${b}`);
const ST = {technology: 'mmc', Vac: 400e3, Smax: 1.2e9, loss: {a: 2e6, b: 800, c: 0.05}};   // a em W, b em V, c em ohm

test('retificação: P_ca + P_cc = P_perdas com a fórmula fechada das perdas, e a corrente CC entra negativa (a estação entrega à rede CC)', () => {
  const r = stationFromAc({...ST, Pac: 1e9, Qac: 3e8, Vdc: 640e3});
  const S = Math.hypot(1e9, 3e8), I = S / (Math.sqrt(3) * 400e3), Ploss = 2e6 + 800 * I + 0.05 * I * I;
  near(r.S, S, 1e-14); near(r.Iac, I, 1e-14); near(r.Ploss, Ploss, 1e-14);
  near(r.Pac + r.Pdc, r.Ploss, 1e-14, 'balanço');
  assert.ok(r.Pdc < 0 && r.Idc < 0 && r.Ploss > 0);
  near(r.Idc, r.Pdc / 640e3, 1e-14);
  near(r.efficiency, (1e9 - Ploss) / 1e9, 1e-14);
  assert.equal(r.limit, false);
});
test('inversão: P_ca < 0 e P_cc > 0; a eficiência é a razão entre a potência entregue ao CA e a recebida do CC', () => {
  const r = stationFromAc({...ST, Pac: -9.5e8, Qac: 0});
  assert.ok(r.Pdc > 0 && r.Pdc > 9.5e8, 'a rede CC entrega mais do que sai no CA');
  near(r.Pac + r.Pdc, r.Ploss, 1e-14);
  near(r.efficiency, 9.5e8 / r.Pdc, 1e-14);
});
test('do lado CC: a solução devolve o P_ca que fecha o balanço e a ida e volta CA→CC→CA reproduz o ponto', () => {
  for (const [Pac, Qac] of [[1e9, 0], [1e9, 4e8], [-8e8, -2e8], [0, 5e8], [1e8, 0]]) {
    const fwd = stationFromAc({...ST, Pac, Qac}), back = stationFromDc({...ST, Pdc: fwd.Pdc, Qac});
    assert.equal(back.ok, true, `${Pac},${Qac}`);
    assert.ok(Math.abs(back.Pac - Pac) <= 1e-9 * 1e9, `Pac ${Pac},${Qac}: ${back.Pac}`);   // tolerância absoluta de 1e-9 da potência de referência (1 GW)
    near(back.Pac + back.Pdc, back.Ploss, 1e-12, 'balanço');
  }
});
test('caso Q = 0 com solução quadrática fechada: P_ca = (−B + √(B² − 4AC))/(2A) em função de P_cc', () => {
  const Pdc = -9.9e8, k = 1 / (Math.sqrt(3) * ST.Vac), {a, b, c} = ST.loss;
  // P + Pdc = a + b·k·P + c·k²·P² (P > 0): c k² P² + (b k − 1) P + (a − Pdc) = 0
  const A = c * k * k, B = b * k - 1, Cc = a - Pdc, P = (-B - Math.sqrt(B * B - 4 * A * Cc)) / (2 * A);
  near(stationFromDc({...ST, Pdc}).Pac, P, 1e-9);
});
test('limite de capacidade: |S| > S_max marca `limit` sem esconder o resultado; Q puro paga perdas e exige P_cc', () => {
  assert.equal(stationFromAc({...ST, Pac: 1.1e9, Qac: 6e8}).limit, true);
  const q = stationFromAc({...ST, Pac: 0, Qac: 5e8});
  assert.ok(q.Ploss > 0 && q.Pdc > 0, 'compensação reativa pura toma as perdas da rede CC');
  assert.equal(q.efficiency, null);
});
test('LCC não é suportado e as entradas inválidas são recusadas com código; nada é inferido', () => {
  assert.deepEqual(STATION_TECHNOLOGIES, ['vsc-2l', 'mmc']);
  const code = (o) => stationFromAc({...ST, Pac: 1e8, ...o}).code;
  assert.equal(code({technology: 'lcc'}), 'station-technology-unsupported');
  assert.equal(code({technology: 'x'}), 'station-technology-invalid');
  assert.equal(code({Vac: 0}), 'station-voltage-invalid');
  assert.equal(code({Smax: -1}), 'station-capacity-invalid');
  assert.equal(code({loss: {a: 0, b: 0}}), 'station-loss-invalid');
  assert.equal(code({loss: {a: -1, b: 0, c: 0}}), 'station-loss-invalid');
  assert.equal(code({Pac: NaN}), 'station-power-invalid');
  assert.equal(code({Vdc: 0}), 'station-dc-voltage-invalid');
  assert.equal(stationFromDc({...ST, Pdc: 'x'}).code, 'station-power-invalid');
  assert.equal(stationFromDc({...ST, technology: 'lcc', Pdc: 1}).code, 'station-technology-unsupported');
});
test('sem perdas, o balanço é P_ca = −P_cc exato e a eficiência é 1', () => {
  const r = stationFromAc({...ST, loss: {a: 0, b: 0, c: 0}, Pac: 7e8, Qac: 1e8, Vdc: 320e3});
  assert.deepEqual([r.Ploss, r.Pdc, r.efficiency], [0, -7e8, 1]);
  near(stationFromDc({...ST, loss: {a: 0, b: 0, c: 0}, Pdc: -7e8, Qac: 1e8}).Pac, 7e8, 1e-9);
});

test('rendimento só existe com transferência entre lados de sinais opostos; os dois lados alimentando as perdas dão null (nos dois sentidos da API)', () => {
  const a = stationFromAc({...ST, Pac: 1e6, Qac: 0});
  assert.ok(a.Pdc > 0 && a.Pac > 0);   // os dois lados alimentam as perdas
  assert.equal(a.efficiency, null);
  const b = stationFromDc({...ST, Pdc: a.Pdc, Qac: 0});
  assert.equal(b.ok, true); near(b.Pac, 1e6, 1e-6); assert.equal(b.efficiency, null);
  // potência útil nula: Pac = Ploss(0) + ... → Pdc = 0 (toda a entrada CA vira perda): rendimento 0, não negativo
  const z = stationFromDc({...ST, Pdc: 0, Qac: 0});
  assert.equal(z.ok, true);
  assert.ok(Math.abs(z.Pdc) < 1e-3 && z.Pac > 0);
  assert.ok(z.efficiency === null || (z.efficiency >= 0 && z.efficiency < 1e-9), `ef=${z.efficiency}`);
});
