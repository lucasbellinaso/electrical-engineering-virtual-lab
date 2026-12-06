import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { butter, filtfilt, lfilterZi, lfilter, freqz } from '../assets/js/core/signal.js';
import { callFunction } from '../assets/js/script/runtime/registry.js';
import { runScript } from './helpers/run-script.mjs';
import { fromRows } from '../assets/js/script/runtime/value.js';

// butter, filtfilt, lfilterZi e lfilter com zi contra scipy.signal (fixtures geradas por scripts/build-scipy-signal-refs.py,
// fora do Octave; os equivalentes do Octave estão em tests/script-studio/octave/cases.mjs, ids p2-butter-* e p2-filtfilt-*).
const REF = JSON.parse(readFileSync(new URL('./fixtures/signal-scipy-refs.json', import.meta.url), 'utf8'));
const relErr = (u, v) => {
  assert.equal(u.length, v.length);
  const s = Math.max(...v.map(Math.abs), 1e-300);
  return Math.max(0, ...u.map((x, i) => Math.abs(x - v[i]))) / s;
};
const label = (c) => `butter(${c.n}, ${JSON.stringify(c.Wn)}, ${c.type}${c.analog ? ', analógico' : ''})`;
const row = (...x) => fromRows([x]);

test('butter: 94 casos contra scipy.signal.butter (b, a) com erro relativo ≤ 1e-13', () => {
  assert.equal(REF.butter.length, 94);
  let worst = 0;
  for (const c of REF.butter) {
    const r = butter(c.n, c.Wn, { type: c.type, analog: c.analog });
    const e = Math.max(relErr(r.b, c.b), relErr(r.a, c.a));
    worst = Math.max(worst, e);
    assert.ok(e <= 1e-13, `${label(c)}: erro ${e}`);
    assert.ok(Math.abs(r.k - c.k) <= 1e-13 * Math.abs(c.k), `${label(c)}: k`);
  }
  assert.ok(worst < 1e-13);
});

test('butter: módulos dos polos e ganhos de referência (|p| < 1 no digital)', () => {
  for (const c of REF.butter.filter((q) => !q.analog)) {
    const r = butter(c.n, c.Wn, { type: c.type });
    const pabs = r.p.map(([re, im]) => Math.hypot(re, im)).sort((x, y) => x - y);
    assert.ok(relErr(pabs, c.pabs) <= 1e-13, label(c));
    assert.ok(pabs.every((m) => m < 1), `${label(c)}: estável`);
  }
});

test('butter: valores conhecidos do MATLAB/Octave (butter(2, 0.2)) e propriedades de |H|', () => {
  const { b, a } = butter(2, 0.2);
  // MATLAB documenta [b, a] = butter(2, 0.2) = [0.0675 0.1349 0.0675], [1 -1.1430 0.4128]
  assert.ok(relErr(b, [0.06745527388907191, 0.13491054777814382, 0.06745527388907191]) < 1e-14);
  assert.ok(relErr(a, [1, -1.1429805025399011, 0.41280159809618877]) < 1e-14);
  const mag = (bb, aa, w) => { const { h } = freqz(bb, aa, [w, w + 1e-9]); return Math.hypot(h[0].re, h[0].im); };
  const cases = [[butter(4, 0.3), 0.3 * Math.PI, 0.0, 'low'], [butter(3, 0.4, { type: 'high' }), 0.4 * Math.PI, Math.PI, 'high']];
  for (const [f, wc, wRef] of cases) {
    assert.ok(Math.abs(mag(f.b, f.a, wc) - Math.SQRT1_2) < 1e-6, `|H(Wn)| = 1/√2 (${f.b.length})`);
    assert.ok(Math.abs(mag(f.b, f.a, wRef === Math.PI ? Math.PI - 1e-9 : 1e-9) - 1) < 1e-6);
  }
  const bp = butter(3, [0.2, 0.5]);
  for (const w of [0.2, 0.5]) assert.ok(Math.abs(mag(bp.b, bp.a, w * Math.PI) - Math.SQRT1_2) < 1e-6);
  const bs = butter(3, [0.2, 0.5], { type: 'stop' });
  for (const w of [0.2, 0.5]) assert.ok(Math.abs(mag(bs.b, bs.a, w * Math.PI) - Math.SQRT1_2) < 1e-6);
  assert.ok(mag(bs.b, bs.a, Math.sqrt(0.2 * 0.5) * 0 + 0.3 * Math.PI) < 0.2, 'rejeita a faixa');
});

test('butter: entradas inválidas', () => {
  assert.throws(() => butter(0, 0.2), RangeError);
  assert.throws(() => butter(2.5, 0.2), RangeError);
  assert.throws(() => butter(2, 1), RangeError);
  assert.throws(() => butter(2, 0), RangeError);
  assert.throws(() => butter(2, -0.1), RangeError);
  assert.throws(() => butter(2, [0.4, 0.2]), RangeError);
  assert.throws(() => butter(2, [0.2, 1.2]), RangeError);
  assert.throws(() => butter(2, 0.3, { type: 'stop' }), RangeError);
  assert.throws(() => butter(2, [0.1, 0.3], { type: 'low' }), RangeError);
  assert.throws(() => butter(2, 0.3, { type: 'band' }), RangeError);
  assert.throws(() => butter(2, NaN), TypeError);
  assert.throws(() => butter(2, 0, { analog: true }), RangeError);
});

test('lfilterZi: 8 sistemas contra scipy.signal.lfilter_zi; resposta a degrau constante', () => {
  assert.equal(REF.filtfilt.length, 8);
  for (const c of REF.filtfilt) assert.ok(relErr(lfilterZi(c.b, c.a), c.zi) <= 1e-10);
  const { b, a } = butter(3, 0.2), zi = lfilterZi(b, a);
  const y = lfilter(b, a, new Array(10).fill(1), zi).y;
  const dc = b.reduce((s, v) => s + v, 0) / a.reduce((s, v) => s + v, 0);
  for (const v of y) assert.ok(Math.abs(v - dc) < 1e-13);
  assert.deepEqual(lfilterZi([2], [1]), []);
  assert.throws(() => lfilterZi([1], [1, -1]), RangeError); // polo em z = 1
});

test('filtfilt: 8 casos contra scipy.signal.filtfilt (padtype odd, padlen 3·(n-1)) com erro relativo ≤ 1e-10', () => {
  for (const c of REF.filtfilt) {
    const y = filtfilt(c.b, c.a, c.x);
    assert.ok(relErr(y, c.y) <= 1e-10, `a de comprimento ${c.a.length}`);
  }
});

test('filtfilt: fase zero, ganho DC 1, amostras insuficientes e constante preservada', () => {
  const { b, a } = butter(2, 0.1);
  const n = 200, x = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * i) / 100));
  const y = filtfilt(b, a, x);
  // senoide de baixa frequência passa sem defasagem (fase zero): y ≈ |H|² x
  const mid = y.slice(50, 150).map((v, i) => v / x[50 + i]).filter((_, i) => Math.abs(x[50 + i]) > 0.5);
  for (const r of mid) assert.ok(Math.abs(r - mid[0]) < 1e-3 && r > 0.9);
  const c = filtfilt(b, a, new Array(30).fill(3));
  for (const v of c) assert.ok(Math.abs(v - 3) < 1e-10);
  assert.throws(() => filtfilt(b, a, [1, 2, 3, 4, 5, 6]), RangeError); // exige length > 3·ordem = 6
  assert.equal(filtfilt(b, a, [1, 2, 3, 4, 5, 6, 7]).length, 7);
  assert.throws(() => filtfilt(b, a, [1, { re: 1, im: 1 }, 2, 3, 4, 5, 6, 7]), TypeError);
});

test('lfilter com condições iniciais: y e zf contra scipy.signal.lfilter(zi=...)', () => {
  const l = REF.lfilter, o = lfilter(l.b, l.a, l.x, l.zi);
  assert.ok(relErr(o.y, l.y) <= 1e-14);
  assert.ok(relErr(o.zf, l.zf) <= 1e-14);
  // dividir o sinal em dois blocos e passar zf adiante dá o mesmo resultado que filtrar tudo
  const all = lfilter(l.b, l.a, l.x, l.zi).y;
  const p1 = lfilter(l.b, l.a, l.x.slice(0, 7), l.zi), p2 = lfilter(l.b, l.a, l.x.slice(7), p1.zf);
  assert.ok(relErr([...p1.y, ...p2.y], all) <= 1e-14);
});

test('runtime: butter e filtfilt pelo registro (formas, saídas e erros)', () => {
  const [b, a] = callFunction('butter', [2, 0.2], 2);
  assert.equal(b.rows, 1); assert.equal(b.cols, 3); assert.equal(a.cols, 3);
  assert.ok(Math.abs(b.re[0] - 0.06745527388907191) < 1e-15 && a.re[0] === 1);
  const hp = callFunction('butter', [3, 0.4, 'high'], 2);
  const ref = butter(3, 0.4, { type: 'high' });
  assert.ok(relErr(Array.from(hp[0].re), ref.b) < 1e-15);
  assert.equal(callFunction('butter', [2, row(0.1, 0.3)], 2)[0].cols, 5); // faixa: ordem 2n
  assert.equal(callFunction('butter', [2, row(0.1, 0.3), 'stop'], 2)[1].cols, 5);
  const an = callFunction('butter', [1, 100, 's'], 2); // 1/(s/100 + 1) = 100/(s + 100)
  assert.ok(Math.abs(an[0] - 100) < 1e-12); assert.deepEqual(Array.from(an[1].re).map((v) => Math.round(v * 1e12) / 1e12), [1, 100]);
  const x = row(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
  const y = callFunction('filtfilt', [b, a, x])[0];
  assert.equal(y.rows, 1); assert.equal(y.cols, 10);
  assert.ok(relErr(Array.from(y.re), filtfilt(Array.from(b.re), Array.from(a.re), Array.from(x.re))) < 1e-15);
  // coluna e matriz (por coluna)
  const M = fromRows([[1, 2], [2, 1], [3, 5], [4, 2], [5, 8], [6, 3], [7, 9], [8, 4]]);
  const Y = callFunction('filtfilt', [b, a, M])[0];
  const col2 = filtfilt(Array.from(b.re), Array.from(a.re), [2, 1, 5, 2, 8, 3, 9, 4]);
  assert.ok(relErr(Array.from(Y.re).slice(8), col2) < 1e-15);
  for (const bad of [[2, 1], [2, row(0.1, 0.2, 0.3)], [2, 0.2, 'foo'], [2, 0.2, 'stop'], [0, 0.2], [2, 0.2, 'high', 'high']]) {
    assert.throws(() => callFunction('butter', bad, 2), /butter/, JSON.stringify(bad));
  }
  assert.throws(() => callFunction('filtfilt', [b, a, row(1, 2, 3)]), /filtfilt/);
  assert.throws(() => callFunction('butter', [2, 0.2], 3), /butter|saída/i);
});

test('Script Studio: script completo com butter, freqz, filter e filtfilt (tradutor + runtime)', async () => {
  const r = await runScript(`[b, a] = butter(2, 0.2);
t = 0:99;
x = sin(2*pi*0.02*t) + 0.5*sin(2*pi*0.4*t);
y = filtfilt(b, a, x);
yc = filter(b, a, x);
[bh, ah] = butter(3, [0.1 0.3]);
[bs, as] = butter(2, 50, 's');
n1 = numel(bh);
e = max(abs(y(40:60) - sin(2*pi*0.02*t(40:60))));
`, { mode: 'fast' });
  assert.equal(r.error, null);
  assert.equal(r.env.n1.re ? r.env.n1.re[0] : r.env.n1, 7);
  assert.ok((r.env.e.re ? r.env.e.re[0] : r.env.e) < 0.05, 'a componente de 0,4·fs/2 é removida sem defasagem');
  assert.equal(r.env.y.cols, 100);
});
