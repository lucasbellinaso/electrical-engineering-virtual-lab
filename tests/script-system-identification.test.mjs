// Referência SciPy independente do exemplo completo; veja o gerador na fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exampleSource } from '../experiments/script-studio/examples.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import { runScript } from './helpers/run-script.mjs';

const ref = JSON.parse(readFileSync(new URL('./fixtures/system-identification-scipy.json', import.meta.url), 'utf8'));
const near = (actual, expected, tol, name) => {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${name}: ${actual} != ${expected} (tol ${tol})`);
};
const vectorNear = (actual, expected, tol, name) => {
  assert.equal(actual.length, expected.length, name);
  actual.forEach((v, i) => near(v, expected[i], tol, `${name}[${i}]`));
};

for (const mode of ['debug', 'fast']) {
  test(`identificação (${mode}): experimento, ótimo e modelos contra SciPy 1.18, com a mesma realização de ruído`, async () => {
    const r = await runScript(exampleSource('system-identification', 'pt-BR'), { mode });
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    for (const k of ['u_experimental', 'y', 'y_experimental', 'y_ideal', 'u_ream', 'u_ideal_resamp', 'y_ream']) {
      vectorNear(Array.from(e[k].re), ref[k], 1e-9, k);
      assert.deepEqual([e[k].rows, e[k].cols], [k.endsWith('ream') || k === 'u_ideal_resamp' ? 50 : 500, 1]);
    }
    vectorNear(Array.from(e.theta.re), ref.theta, 1e-4, 'theta');
    near(e.J_init, ref.J_init, 1e-8, 'J inicial');
    near(e.J, ref.J, 1e-6, 'J final');
    near(e.RMSE, ref.RMSE, 1e-6, 'RMSE');
    assert.equal(e.exitflag, 1);
    assert.ok(e.J < e.J_init / 1000, 'redução do custo com o chute original do autor');
    vectorNear(e.G_estimada.core.num, ref.num_c, 1e-3, 'numerador contínuo');
    vectorNear(e.G_estimada.core.den, ref.den_c, 1e-3, 'denominador contínuo');
    for (const k of ['y_estimado_d', 'y_estimado_c']) vectorNear(Array.from(e[k].re), ref[k], 1e-4, k);

    const figs = runtime.snapshotFigures();
    assert.deepEqual(figs.map(f => f.id), [1, 2, 3]);
    assert.deepEqual(figs.map(f => f.axes.map(a => a.traces.length)), [[3], [3], [3]]);
    assert.deepEqual(figs[2].axes[0].traces.map(t => t.x.length), [500, 50, 500]);
    assert.ok(figs.every(f => f.axes.every(a => a.xlabel || a.ylabel)));
  });
}

test('identificação: filter e lsim concordam; resíduos reproduzem J; modelo verdadeiro explica os dados sem ruído', async () => {
  const src = exampleSource('system-identification', 'pt-BR') + `
Gd_real = c2d(G, Ts);
[num_real, den_real] = tfdata(Gd_real, 'v');
y_sem_ruido = filter(num_real, den_real, u_ideal_resamp);
y_ideal_ream = interp1(time_s, y_ideal, t2_s);
erro_sem_ruido = max(abs(y_sem_ruido - y_ideal_ream));
y_filter = filter(theta(3:5), [1, theta(1), theta(2)], u_ideal_resamp);
erro_filter_lsim = max(abs(y_filter - y_estimado_d));
J_residuos = sum((y_ream - y_estimado_d).^2);
Gd_volta = c2d(G_estimada, Ts);
estavel = isstable(Gdiscr_estimado);
`;
  const r = await runScript(src);
  assert.equal(r.error, null, JSON.stringify(r.error));
  const e = r.env;
  near(e.erro_sem_ruido, 0, 1e-9, 'resposta ZOH sem ruído');
  near(e.erro_filter_lsim, 0, 1e-9, 'filter = lsim discreto');
  near(e.J_residuos, e.J, 1e-9, 'soma dos resíduos');
  assert.ok(e.estavel, 'modelo estimado deste experimento é estável');
  vectorNear(e.Gd_real.core.num, ref.num_d_true, 1e-10, 'c2d verdadeiro: num');
  vectorNear(e.Gd_real.core.den, ref.den_d_true, 1e-10, 'c2d verdadeiro: den');
  vectorNear(e.Gd_volta.core.num, e.Gdiscr_estimado.core.num, 1e-9, 'c2d(d2c(Gd)): num');
  vectorNear(e.Gd_volta.core.den, e.Gdiscr_estimado.core.den, 1e-9, 'c2d(d2c(Gd)): den');
});
