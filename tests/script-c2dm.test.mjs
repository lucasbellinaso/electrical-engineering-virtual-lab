// Analítico: 10/(s+30), s=(2/T)(z-1)/(z+1), T=0.01 => 10(z+1)/(230z-170).
import test from 'node:test';
import assert from 'node:assert/strict';
import { callFunction, lookup } from '../assets/js/script/runtime/registry.js';
import { fromRows, complexScalar } from '../assets/js/script/runtime/value.js';
import { runScript } from './helpers/run-script.mjs';

const R = fromRows;
const values = v => typeof v === 'number' ? [v] : Array.from(v.re);
const near = (v, expected) => {
  const actual = values(v);
  assert.equal(actual.length, expected.length);
  actual.forEach((x, i) => assert.ok(Math.abs(x - expected[i]) <= 1e-12, `${x} != ${expected[i]}`));
};

test('c2dm: contrato do registro e uma saída', () => {
  const e = lookup('c2dm');
  assert.deepEqual([e.minIn, e.maxIn, e.maxOut, e.retKind], [3, 7, 4, 'double']);
  near(callFunction('c2dm', [10, R([[1, 30]]), 0.01, 'tustin'])[0], [1 / 23, 1 / 23]);
});

for (const mode of ['debug', 'fast']) for (const lang of ['pt-BR', 'en', 'es']) {
  test(`c2dm (${mode}, ${lang}): exemplo solicitado, orientação e paridade c2d/tfdata`, async () => {
    const r = await runScript(`
num_s = [10]; den_s = [1 30]; T = 0.01;
[num_z, den_z] = c2dm(num_s, den_s, T, 'tustin');
num_only = c2dm(num_s, den_s, T, 'tustin');
[num_col, den_col] = c2dm(num_s, den_s', T, 'tustin');
[nz, dz] = c2dm(num_s, den_s, T);
[nz_exp, dz_exp] = c2dm(num_s, den_s, T, 'zoh');
[nr, dr] = tfdata(c2d(tf(num_s, den_s), T, 'zoh'), 'v');
`, { mode, lang });
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    for (const n of ['num_z', 'num_only', 'num_col']) near(e[n], [1 / 23, 1 / 23]);
    for (const n of ['den_z', 'den_col']) near(e[n], [1, -17 / 23]);
    assert.deepEqual([e.num_z.rows, e.num_z.cols, e.den_z.rows, e.den_z.cols], [1, 2, 1, 2]);
    near(e.nz, [(1 - Math.exp(-0.3)) / 3]);
    near(e.dz, [1, -Math.exp(-0.3)]);
    for (const [a, b] of [['nz', 'nr'], ['dz', 'dr'], ['nz', 'nz_exp'], ['dz', 'dz_exp']]) {
      assert.deepEqual(values(e[a]), values(e[b]));
    }
  });

  test(`c2dm (${mode}, ${lang}): integrador, ganho estático, zero, escala e termo direto`, async () => {
    const r = await runScript(`
[ni, di] = c2dm(1, [1 0], 0.2, 'tustin');
[niz, diz] = c2dm(1, [1 0], 0.2);
[ng, dg] = c2dm(6, 2, 0.1, 'tustin');
[n0, d0] = c2dm(0, [1 30], 0.01, 'tustin');
[ns, ds] = c2dm([0 20], [0 2 60], 0.01, 'tustin');
[nf, df] = c2dm([1 2], [1 3], 0.1, 'tustin');
[nref, dref] = tfdata(c2d(tf([1 2], [1 3]), 0.1, 'tustin'), 'v');
`, { mode, lang });
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    near(e.ni, [0.1, 0.1]); near(e.di, [1, -1]);
    near(e.niz, [0.2]); near(e.diz, [1, -1]);
    near(e.ng, [3]); near(e.dg, [1]); near(e.n0, [0]);
    near(e.ns, [1 / 23, 1 / 23]); near(e.ds, [1, -17 / 23]);
    near(e.nf, [22 / 23, -18 / 23]); near(e.df, [1, -17 / 23]);
    assert.deepEqual(values(e.nf), values(e.nref));
    assert.deepEqual(values(e.df), values(e.dref));
  });
}

test('c2dm: entradas inválidas e limites de saídas usam ScriptError com nome c2dm', () => {
  const args = [10, R([[1, 30]]), 0.01];
  const cases = [
    [[], 1, 'tooFewInputs'], [[...args, 'tustin', 1], 1, 'badArgument'],
    [[...args, 'tustin', 1, 2, 3, 4], 1, 'tooManyInputs'],
    [args, 3, 'tooManyOutputs'],
    ...[0, -1, NaN, Infinity, -Infinity, R([[1, 2]]), complexScalar(1, 1)].map(T => [[10, args[1], T], 2, 'badArgument']),
    ...['foh', 'prewarp', 'bad', 1].map(m => [[...args, m], 2, 'badArgument']),
    [[R([[1, 2], [3, 4]]), args[1], 0.01], 2, 'badArgument'],
    [[complexScalar(1, 1), args[1], 0.01], 2, 'badArgument'],
    [[R([[]]), args[1], 0.01], 2, 'badArgument'],
    [[10, R([[0, 0]]), 0.01], 2, 'badArgument'],
    [[10, R([[1, NaN]]), 0.01], 2, 'badArgument'],
    [[R([[1, 0]]), 1, 0.01], 2, 'sysImproper'],
    [[1, R([[1, -200]]), 0.01, 'tustin'], 2, 'badArgument'],
    [[R([[1, 2]]), 1, 1, 0, 0.01], 4, 'badArgument'],
  ];
  for (const [a, n, code] of cases) assert.throws(() => callFunction('c2dm', a, n), e => {
    assert.equal(e.code, code);
    assert.equal(e.params.name, 'c2dm');
    return true;
  });
});

for (const mode of ['debug', 'fast']) for (const lang of ['pt-BR', 'en', 'es']) {
  test(`c2dm (${mode}, ${lang}): erros traduzidos nos dois modos`, async () => {
    for (const [source, code, fragment] of [
      ["[n,d] = c2dm(10, [1 30], Inf);", 'badArgument', { 'pt-BR': 'finito', en: 'finite', es: 'finito' }],
      ["[n,d] = c2dm(10, [1 30], 0.01, 'foh');", 'badArgument', { 'pt-BR': 'não suportado', en: 'unsupported', es: 'no compatible' }],
      ["[n,d,x] = c2dm(10, [1 30], 0.01);", 'tooManyOutputs', { 'pt-BR': 'c2dm', en: 'c2dm', es: 'c2dm' }],
    ]) {
      const r = await runScript(source, { mode, lang });
      assert.equal(r.error?.code, code);
      assert.ok(r.error.message.includes(fragment[lang]), r.error.message);
      assert.ok(r.error.message.includes('c2dm'), r.error.message);
    }
  });
}

for (const mode of ['debug', 'fast']) for (const lang of ['pt-BR', 'en', 'es']) {
  for (const method of ['zoh', 'tustin', 'bilinear', 'prewarp', 'matched', 'euler']) {
    test(`conversões (${mode}, ${lang}, ${method}): TF, matrizes c2dm, d2c e d2d`, async () => {
      const opt = `'${method}'${method === 'prewarp' ? ', 10' : ''}`;
      const r = await runScript(`
G = tf([2 3], [1 5 6]); T = 0.05; T2 = 0.08;
Gd = c2d(G, T, ${opt});
[n, d] = c2dm([2 3], [1 5 6], T, ${opt});
[nr, dr] = tfdata(Gd, 'v');
Gc = d2c(Gd, ${opt});
Gd2 = d2d(Gd, T2, ${opt});
direct = c2d(G, T2, ${opt});
err_back = abs(evalfr(Gc, 2) - evalfr(G, 2));
err_resample = abs(evalfr(Gd2, 1.1) - evalfr(direct, 1.1));
[A,B,C,D] = ssdata(G);
[Ad,Bd,Cd,Dd] = c2dm(A,B,C,D,T,${opt});
Gdm = ss(Ad,Bd,Cd,Dd,T);
err_matrices = abs(evalfr(Gdm, 1.1) - evalfr(Gd, 1.1));
one_output = c2dm(A,B,C,D,T,${opt});
`, { mode, lang });
      assert.equal(r.error, null, JSON.stringify(r.error));
      const e = r.env;
      assert.deepEqual(values(e.n), values(e.nr)); assert.deepEqual(values(e.d), values(e.dr));
      assert.deepEqual(values(e.one_output), values(e.Ad));
      for (const key of ['err_back', 'err_resample', 'err_matrices']) assert.ok(e[key] < 1e-9, `${key}: ${e[key]}`);
      assert.equal(e.Gd2.Ts, 0.08);
      assert.equal(e.Gc.Ts, 0);
    });
  }

  test(`conversões (${mode}, ${lang}): MIMO, default ss, static e ZPK`, async () => {
    const r = await runScript(`
A=[-2 1;0 -3]; B=eye(2); C=eye(2); D=zeros(2);
[Ad,Bd,Cd,Dd] = c2dm(A,B,C,D,0.05);
G = ss(A,B,C,D);
Gd = c2d(G,0.05); [Ar,Br,Cr,Dr] = ssdata(Gd);
Gd2 = d2d(Gd,0.08,'euler');
[Ag,Bg,Cg,Dg] = c2dm([],[],[],[1 2;3 4],0.05,'bilinear');
Gz = zpk(tf([1],[1 3]));
Gzd = c2d(Gz,0.05,'matched');
Gzc = d2c(Gzd,'matched');
Gz2 = d2d(Gzd,0.08,'matched');
`, { mode, lang });
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    for (const [a, b] of [['Ad','Ar'], ['Bd','Br'], ['Cd','Cr'], ['Dd','Dr']]) assert.deepEqual(values(e[a]), values(e[b]));
    assert.deepEqual([e.Ag.rows, e.Ag.cols], [0, 0]);
    assert.deepEqual(values(e.Dg), [1, 3, 2, 4]);
    for (const k of ['Gzd', 'Gzc', 'Gz2']) assert.equal(e[k].kind, 'zpk');
    assert.equal(e.Gd2.kind, 'ss');
  });

  test(`conversões (${mode}, ${lang}): validações de Wc, domínio e matched MIMO`, async () => {
    for (const [source, code] of [
      ["c2d(tf(1,[1 3]),0.1,'prewarp');", 'badArgument'],
      ["c2d(tf(1,[1 3]),0.1,'prewarp',40);", 'badArgument'],
      ["[n,d] = c2dm(1,[1 3],0.1,'prewarp',-1);", 'badArgument'],
      ["d2c(c2d(tf(1,[1 3]),0.1),'prewarp',40);", 'badArgument'],
      ["d2d(c2d(tf(1,[1 3]),0.1),0.01,'prewarp',40);", 'badArgument'],
      ["d2d(tf(1,[1 3]),0.1);", 'sysNotDiscrete'],
      ["[a,b,c,d] = c2dm(-1,[1 2],1,[0 0],0.1,'matched');", 'sysSISORequired'],
    ]) {
      const r = await runScript(source, { mode, lang });
      assert.equal(r.error?.code, code, JSON.stringify(r.error));
      if (source.includes('prewarp')) assert.match(r.error.message, /Wc/);
    }
  });
}

for (const mode of ['debug', 'fast']) test(`impulse em c2d e c2dm (${mode})`, async () => {
  const r = await runScript(`
G = tf(1, [1 1]); T = 0.1;
Gd = c2d(G, T, 'impulse');
[n, d] = c2dm(1, [1 1], T, 'impulse');
[n2, d2] = tfdata(Gd, 'v');
[A,B,C,D] = c2dm(-1, 1, 1, 0, T, 'impulse');
`, { mode });
  assert.equal(r.error, null, JSON.stringify(r.error));
  near(r.env.n, [0.1, 0]); near(r.env.d, [1, -Math.exp(-0.1)]);
  near(r.env.n2, values(r.env.n)); near(r.env.d2, values(r.env.d));
  near(r.env.A, [Math.exp(-0.1)]); near(r.env.B, [0.1*Math.exp(-0.1)]);
  near(r.env.C, [1]); near(r.env.D, [0.1]);
  for (const source of ["c2d(tf([1 2],[1 3]),0.1,'impulse');", "d2c(c2d(tf(1,[1 1]),0.1),'impulse');", "d2d(c2d(tf(1,[1 1]),0.1),0.1,'impulse');"]) {
    const bad = await runScript(source, { mode });
    assert.equal(bad.error?.code, 'badArgument', JSON.stringify(bad.error));
  }
});
