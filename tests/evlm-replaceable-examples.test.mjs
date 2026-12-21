// Etapa D dos modelos substituíveis (docs/evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md, seção 11): os dois exemplos (cargas e controladores
// substituíveis) e os testes de integração: cada escolha igual, bit a bit, ao circuito montado à mão; A → B → A com modelos de estrutura
// diferente (resistor, RL com o estado do indutor, RC com o do capacitor); a comparação pelo EEVL Scripts nos dois modos; e o arquivo de
// dependência trocado entre execuções.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const rt = { ...runtime, ...support };
const dir = mkdtempSync(join(tmpdir(), 'evlm-replaceable-examples-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const run = (m, p) => runModel(m, p, { loader });
const read = (n) => readFileSync(new URL(`../docs/evlm/examples/${n}`, import.meta.url), 'utf8');
const CARGAS = read('cargas_substituiveis.evlm'), CTRL = read('controladores_substituiveis.evlm');
const sim = async (text, values = {}, extra = {}) => { const r = await runEvlm(text, { values, run, lang: 'pt-BR', ...extra }); assert.ok(r.ok, JSON.stringify(r.problems)); return r; };
const arrays = (r) => Object.fromEntries(Object.entries(r.signals).map(([k, v]) => [k, Array.from(v)]));
const same = (a, b, label) => assert.deepEqual(arrays(a), arrays(b), label);
// o mesmo texto com a instância escrita à mão (o modelo no lugar do parâmetro), sem o parâmetro de modelo
const hand = (text, from, to) => { assert.ok(text.includes(from), from); return text.replace(from, to); };

test('os exemplos validam, simulam e estão na forma do formatador', async () => {
  for (const text of [CARGAS, CTRL]) {
    const v = validateEvlm(text, { lang: 'pt-BR' });
    assert.ok(v.ok && v.canSimulate, JSON.stringify(v.problems));
  }
  const r = await sim(CTRL);
  assert.equal(r.passed, true, 'o PI padrão zera o erro');
});

test('cargas: cada escolha igual ao circuito montado à mão; A → B → A com resistor, RL e RC', async () => {
  const line = 'Z1 = Carga(p=c, n=gnd)';
  const R = await sim(CARGAS), RL = await sim(CARGAS, { Carga: { source: 'local', ref: 'carga_rl' } }), RC = await sim(CARGAS, { Carga: { source: 'local', ref: 'carga_rc', params: { C: 47e-6 } } });
  same(R, await sim(hand(CARGAS, line, 'Z1 = resistor(p=c, n=gnd, R=Rl)')), 'resistor');
  same(RL, await sim(hand(CARGAS, line, 'Z1 = carga_rl(p=c, n=gnd)')), 'RL');
  same(RC, await sim(hand(CARGAS, line, 'Z1 = carga_rc(p=c, n=gnd, C=47e-6)')), 'RC');
  // estruturas diferentes dão respostas diferentes: o RL começa quase sem corrente, e no RC a corrente cai a quase zero com o capacitor
  // carregado, enquanto a do resistor fica constante
  const i = (r) => Array.from(r.signals.AM);
  assert.ok(Math.abs(i(RL)[1]) < Math.abs(i(R)[1]) / 2, 'RL');
  assert.ok(Math.abs(i(RC).at(-1)) < Math.abs(i(R).at(-1)) / 2, 'RC');
  // A → B → A → C → A: cada execução começa do estado inicial, sem resto da anterior
  const seq = [];
  for (const v of [{}, { Carga: { source: 'local', ref: 'carga_rl' } }, {}, { Carga: { source: 'local', ref: 'carga_rc', params: { C: 47e-6 } } }, {}]) seq.push(await sim(CARGAS, v));
  same(seq[0], seq[2], 'A, B, A');
  same(seq[0], seq[4], 'A, C, A');
  same(seq[1], RL, 'B');
  same(seq[3], RC, 'C');
  // o parâmetro comum (Rl) continua valendo para o resistor, e um valor fora das choices é recusado
  same(await sim(CARGAS, { Rl: 4 }), await sim(hand(CARGAS, line, 'Z1 = resistor(p=c, n=gnd, R=4)')), 'Rl = 4');
  assert.ok(!validateEvlm(CARGAS, { values: { Carga: { source: 'catalog', ref: 'capacitor' } } }).ok);
});

test('controladores: P e PI iguais à malha montada à mão; o check mostra que só o PI zera o erro', async () => {
  const line = 'C1 = Ctrl(erro=e, u=u)';
  const P = await sim(CTRL, { Ctrl: { source: 'local', ref: 'p_ctrl', params: { Kp: 4 } } }), PI = await sim(CTRL);
  same(P, await sim(hand(CTRL, line, 'C1 = p_ctrl(erro=e, u=u, Kp=4)')), 'P');
  same(PI, await sim(hand(CTRL, line, 'C1 = pi_ctrl(erro=e, u=u, Kp=2, Ki=200)')), 'PI');
  assert.equal(P.passed, false);
  assert.equal(PI.passed, true);
  const y = Array.from(P.signals.y);
  assert.ok(Math.abs(y[y.length - 1] - 0.8) < 1e-3, 'P com Kp = 4: y = Kp/(1+Kp) = 0,8');
  same(await sim(CTRL), PI, 'P, PI: a segunda PI igual à primeira');
});

// ---- pelo EEVL Scripts, nos dois modos ----------------------------------------------------------------------------------------------
async function script(src, mode, files) {
  const r = translate(src, { mode, validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null);
  const session = { format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) };
  const hooks = () => { rt.setOutputSink(() => {}); rt.setSession(session); rt.setFileSession({ files, folder: 'proj' }); };
  const evlm = async (req) => { try { return req.op === 'validate' ? validateEvlm(req.text, req) : await runEvlm(req.text, { ...req, run }); } finally { hooks(); } };
  const io = { env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write() {}, evlm, display() {}, publish() {}, setFormat() {}, clc() {}, clearVars() {} };
  hooks();
  rt.setActiveIo(io);
  if (mode === 'fast') await mod.main(rt, env, io);
  else {
    const g = mod.main(rt, env, io);
    for (let s = g.next(); !s.done;) {
      if (s.value && typeof s.value.then === 'function') {
        let v, failed = false;
        try { v = await s.value; } catch (e) { v = e; failed = true; }
        s = failed ? g.throw(v) : g.next(v);
      } else s = g.next();
    }
  }
  return env;
}
const get = (s, k) => s.elems[0].get(k);

test('a comparação do exemplo pelo EEVL Scripts: um array de descritores num laço, nos dois modos', async () => {
  const files = { 'controladores_substituiveis.evlm': CTRL, 'cargas_substituiveis.evlm': CARGAS };
  const src = `Q(1) = component('#p_ctrl', 'Kp', 4);
Q(2) = component('#pi_ctrl');
for k = 1:2
  r = simulate('controladores_substituiveis.evlm', 'Ctrl', Q(k));
  ok(k) = r.passed;
  yf(k) = r.signals.y(end);
end
C(1) = component('resistor', 'R', 10); C(2) = component('#carga_rl'); C(3) = component('#carga_rc');
for k = 1:3
  s = simulate('cargas_substituiveis.evlm', 'Carga', C(k));
  i1(k) = s.signals.AM(2);
end`;
  const P = await sim(CTRL, { Ctrl: { source: 'local', ref: 'p_ctrl', params: { Kp: 4 } } }), PI = await sim(CTRL);
  for (const mode of ['debug', 'fast']) {
    const env = await script(src, mode, files);
    assert.deepEqual(Array.from(env.ok.re), [0, 1], mode);
    assert.deepEqual(Array.from(env.yf.re), [P.signals.y.at(-1), PI.signals.y.at(-1)], mode);
    const R = await sim(CARGAS), RL = await sim(CARGAS, { Carga: { source: 'local', ref: 'carga_rl' } }), RC = await sim(CARGAS, { Carga: { source: 'local', ref: 'carga_rc' } });
    assert.deepEqual(Array.from(env.i1.re), [R, RL, RC].map((x) => x.signals.AM[1]), mode);
    assert.equal(get(get(env.r, 'params'), 'Ctrl').elems[0].get('ref'), 'pi_ctrl');
  }
});

test('o arquivo de dependência trocado entre execuções do script: outro resultado e outra impressão digital, e volta igual', async () => {
  const carga = (L) => `evlm 1\nmodel rl\n  parameters\n    R = param(10)\n    L = param(${L})\n  end\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    R1 = resistor(p=p, n=m, R=R)\n    L1 = inductor(p=m, n=n, L=L)\n  end\nend\n`;
  const main = CARGAS.replace("choices=[component('resistor'), component(carga_rl), component(carga_rc)],", "choices=[component('resistor'), component(carga_rl), component(carga_rc), component('rl.evlm')],");
  const src = "r = simulate('main.evlm', 'Carga', component('rl.evlm')); i = r.signals.AM; d = r.info;";
  const a1 = await script(src, 'fast', { 'main.evlm': main, 'rl.evlm': carga(10e-3) });
  const b = await script(src, 'fast', { 'main.evlm': main, 'rl.evlm': carga(1e-3) });
  const a2 = await script(src, 'fast', { 'main.evlm': main, 'rl.evlm': carga(10e-3) });
  assert.deepEqual(Array.from(a1.i.re), Array.from(a2.i.re));
  assert.notDeepEqual(Array.from(a1.i.re), Array.from(b.i.re));
  const raw = (L) => runEvlm(main, { values: { Carga: { source: 'file', ref: 'rl.evlm' } }, files: { 'rl.evlm': carga(L) }, path: 'main.evlm', run });
  const [ra, rb] = [await raw(10e-3), await raw(1e-3)];
  assert.notEqual(ra.dependencies[0].sha256, rb.dependencies[0].sha256);
  assert.deepEqual(Array.from(ra.signals.AM), Array.from(a1.i.re));
});
