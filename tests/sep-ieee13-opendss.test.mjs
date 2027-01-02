// IEEE 13 barras desequilibrado: fluxo trifásico do motor puro contra as tensões de nó do OpenDSS
// (scripts/validacao-distribuicao/dss_volts_si.json, taps fixos dos resultados publicados, ControlMode=OFF).
// Tolerância fixada antes, pela convergência da referência: o OpenDSS para quando a tensão muda menos que a tolerância
// padrão da solução (1e-4 pu), que nem IEEE13Nodeckt.dss nem ieee13-opendss.py alteram. Logo 1e-4 pu no módulo e,
// pela mesma ordem (1e-4 rad), 0,006° no ângulo. Relatório: docs/SEP-VALIDACAO-RMS-EMT.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {REG_TAPS, compareIeee13} from '../scripts/validacao-distribuicao/ieee13.mjs';

const TOL_MAG_PU = 1e-4, TOL_ANG_DEG = 0.006;

test('IEEE 13: as 35 tensões de nó batem com o OpenDSS dentro da convergência da referência', () => {
  const r = compareIeee13();
  assert.equal(r.converged, true);
  assert.equal(r.nodes, 35, 'todos os nós existentes no OpenDSS, menos a fonte, entram na comparação');
  assert.ok(r.maxMag <= TOL_MAG_PU, `maior erro de módulo ${r.maxMag.toExponential(2)} pu em ${r.worst}`);
  assert.ok(r.maxAngDeg <= TOL_ANG_DEG, `maior erro de ângulo ${r.maxAngDeg.toFixed(5)}°`);
});

test('IEEE 13: um passo de tap a mais em qualquer fase do regulador sai da tolerância (o critério discrimina)', () => {
  for (const phase of [0, 1, 2]) {
    const taps = [...REG_TAPS];
    taps[phase] += 0.00625;                  // um passo de tap do regulador de 32 passos (±10 %)
    const r = compareIeee13({taps});
    assert.equal(r.converged, true);
    assert.ok(r.maxMag > 10 * TOL_MAG_PU, `fase ${'abc'[phase]}: ${r.maxMag.toExponential(2)} pu deveria exceder 10× a tolerância`);
  }
});
