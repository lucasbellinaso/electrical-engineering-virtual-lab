// V3 do plano de validação numérica (#1101): os ensaios de scripts/validation/fastsim-* que rodam só com Node passam a rodar no
// npm test. Antes, os números ficavam só nos README (inventário V0: docs/validation/INVENTARIO.md, frente FastSim conversores).
// Cada script roda como processo próprio, como está documentado. Critérios:
//  - térmica, PWM, Clarke/Park e DAB: os critérios escritos antes no próprio script ou README (o script falha sozinho fora deles);
//  - SCR RL e indução: os README dizem que não houve critério prévio. Aqui entram só guardas de regressão, não aceite: erro do SCR
//    abaixo de 1 ppm do pico de corrente e caindo com o passo; na indução, corrente a menos de 1e-4 % e erro de torque de primeira
//    ordem (cai pela metade com o passo, como o README descreve), abaixo de 0,5 %.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const runScript = (path, env = {}) => {
  const r = spawnSync(process.execPath, [path], { cwd: root, encoding: 'utf8', timeout: 120000, env: { ...process.env, ...env } });
  assert.equal(r.status, 0, `${path} terminou com ${r.status}:\n${r.stderr}`);
  return r.stdout;
};
const jsonLines = (out) => out.trim().split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));

test('térmica RC: solução analítica a 1e-6 °C e resíduo de energia abaixo de 0,1 J (critério do script)', () => {
  const [r] = jsonLines(runScript('scripts/validation/fastsim-thermal-analytic/check.mjs'));
  assert.equal(r.samples, 5001);
  assert.ok(r.maxError_C <= 1e-6, `erro ${r.maxError_C} °C`);
  assert.ok(r.maxEnergyResidual_J <= 0.1, `resíduo ${r.maxEnergyResidual_J} J`);
});

test('PWM com tempo morto: seis configurações dentro dos critérios definidos antes no README (bordas, atraso, exclusão mútua)', () => {
  const rows = jsonLines(runScript('scripts/validation/fastsim-pwm-gates/check.mjs'));
  assert.equal(rows.length, 6);
  for (const r of rows) {
    assert.equal(r.transitions, r.internalEvents, 'cada transição vem de um evento interno');
    assert.ok(r.worstEdge <= r.quant / 2 + 1e-12, `borda ${r.worstEdge} s > metade da resolução ${r.quant} s`);
    assert.ok(r.worstDelay <= r.quant + 1e-12, `atraso difere de 1 µs em ${r.worstDelay} s, mais que uma resolução ${r.quant} s`);
  }
});

test('Clarke/Park: 9360 conferências algébricas abaixo de 1e-12 (tolerância do README)', () => {
  const r = JSON.parse(runScript('scripts/validation/fastsim-clarke-park-analytic/validate.mjs'));
  assert.equal(r.scalarChecks, 9360);
  assert.ok(r.maxAbsoluteError <= 1e-12, `erro ${r.maxAbsoluteError}`);
});

test('DAB: as verificações de especificação do script passam (oito bordas, 200 amostras por chave, sinais da extinção)', () => {
  runScript('scripts/validation/fastsim-dab/check.mjs');
});

test('SCR com carga RL contra a solução fechada: guarda de regressão (1 ppm do pico e erro caindo com o passo)', () => {
  const r = JSON.parse(runScript('scripts/validation/fastsim-rectifier-12-pulse/analytic-rl.mjs'));
  const p = r.parameters, w = 2 * Math.PI * p.frequency_Hz, peak = p.V_peak_V / Math.hypot(p.R_ohm + p.Ron_ohm, w * p.L_H);
  const [coarse, fine] = r.cases;
  assert.deepEqual([coarse.dt_s, fine.dt_s], [2e-6, 1e-6]);
  for (const c of r.cases) assert.ok(c.max_abs_A <= 1e-6 * peak, `dt ${c.dt_s}: erro máximo ${c.max_abs_A} A, pico ${peak.toFixed(3)} A`);
  assert.ok(fine.rms_A < coarse.rms_A && fine.max_abs_A < coarse.max_abs_A, 'o erro cai com o passo');
});

test('máquina de indução contra o circuito equivalente fasorial: guarda de regressão (corrente e convergência de 1ª ordem do torque)', () => {
  const rows = jsonLines(runScript('scripts/validation/fastsim-induction/validate.mjs'));
  assert.equal(rows.length, 6);
  for (const r of rows) {
    assert.ok(Math.abs(r.currentErrorPct) <= 1e-4, `s=${r.s}, dt=${r.dt}: corrente ${r.currentErrorPct} %`);
    assert.ok(Math.abs(r.torqueErrorPct) <= 0.5, `s=${r.s}, dt=${r.dt}: torque ${r.torqueErrorPct} %`);
  }
  for (const s of [0.01, 0.03, 0.05]) {
    const [a, b] = [1e-5, 5e-6].map((dt) => rows.find((r) => r.s === s && r.dt === dt).torqueErrorPct);
    assert.ok(a / b >= 1.8 && a / b <= 2.2, `s=${s}: razão ${a / b} (primeira ordem: ~2)`);
  }
});

test('DAB com recuperação de diodo em modo preciso (100 ns): 200 médias por período a 15 A ± 0,02 A, ZVS antes das 160 últimas ligações e análises sem efeito no resultado (critérios do script)', () => {
  // o script roda 25, 50 e 100 ns à mão; na suíte, só 100 ns (~12 s). Ele também confere que tirar as análises por período não muda nenhum sinal.
  const out = runScript('scripts/validation/fastsim-dab-recovery/compare.mjs', { DAB_DTS: '1e-7' });
  assert.match(out, /gates: 160/);
  assert.match(out, /periods: 200/);
});
