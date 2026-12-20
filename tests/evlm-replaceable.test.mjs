// Modelos substituíveis no .evlm (docs/evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md, PR A): parâmetro de modelo com o descritor component(...),
// instâncias que usam o parâmetro no lugar do tipo, troca pelo valor dado de fora, precedência dos parâmetros internos, pins=, interface=,
// choices e as mensagens. A troca é comparada com o circuito equivalente escrito à mão, bit a bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { validateMessage } from '../assets/js/evlm/validate.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'evlm-replaceable-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const run = (model, params) => runModel(model, params, { loader });

// uma fonte de 10 V com 1 Ω em série alimenta a carga Z1; a carga é o parâmetro Load
const RL = `
  model rl
    parameters
      R = param(5)
      L = param(1e-3)
    end
    ports
      p = electrical()
      n = electrical()
    end
    netlist
      R1 = resistor(p=p, n=m, R=R)
      L1 = inductor(p=m, n=n, L=L)
    end
  end`;
const CIRCUIT = (load, extra = '', params = '') => `evlm 1
model carga
  parameters
    Rl = param(10, unit='ohm')${params}
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    R0 = resistor(p=a, n=b, R=1)
    ${load}
    AM = ammeter(p=b, n=c, i=ib)
    VM = voltmeter(p=b, n=gnd, v=vb)
  end
  simulation = transient(tStop=2e-3, dt=1e-5)
${extra}${RL}
end
`;
const REPLACEABLE = (dflt = "component('resistor', R=Rl)", extraParam = '') => CIRCUIT('Z1 = Load(p=c, n=gnd)', '', `\n    Load = param(${dflt}, label='Carga'${extraParam})`);
const sim = async (text, values = {}) => {
  const r = await runEvlm(text, { values, run });
  assert.ok(r.ok, JSON.stringify(r.problems));
  return r;
};
const same = (a, b, label) => {
  assert.deepEqual(Object.keys(a.signals).sort(), Object.keys(b.signals).sort(), label);
  for (const k of ['VM', 'AM']) assert.deepEqual(Array.from(a.signals[k]), Array.from(b.signals[k]), `${label}: ${k}`);
};
const problems = (text, values = {}, lang = 'pt-BR') => validateEvlm(text, { values, lang }).problems.filter((p) => p.severity === 'error').map((p) => `${p.code}@${p.line}`);

test('sem troca, o modelo padrão simula como o circuito escrito com ele', async () => {
  const a = await sim(REPLACEABLE());
  same(a, await sim(CIRCUIT('Z1 = resistor(p=c, n=gnd, R=Rl)')), 'padrão');
  const c = compileEvlm(REPLACEABLE(), { engine: FASTSIM_ENGINE });
  const z = c.ir.models.carga.components.find((x) => x.name === 'Z1');
  assert.equal(z.type, 'resistor');
  assert.equal(z.via, 'Load');
  assert.deepEqual(c.ir.models.carga.parameters.Load, { expr: "component('resistor', R=Rl)", kind: 'model', model: { source: 'catalog', ref: 'resistor', params: { R: 'Rl' }, pins: {} },
    value: { source: 'catalog', ref: 'resistor', params: { R: 'Rl' }, pins: {} }, label: 'Carga', source: z.source && c.ir.models.carga.parameters.Load.source });
  assert.ok(!('Load' in c.model.parameters), 'o parâmetro de modelo não vai para o init da simulação');
});

test('troca do resistor por uma carga RL (submodelo local), igual ao circuito montado à mão; A, B, A sem contaminação', async () => {
  const rl = { source: 'local', ref: 'rl', params: { R: 2, L: 5e-4 } };
  const b = await sim(REPLACEABLE(), { Load: rl });
  same(b, await sim(CIRCUIT('Z1 = rl(p=c, n=gnd, R=2, L=5e-4)')), 'RL');
  const a1 = await sim(REPLACEABLE()), a2 = await sim(REPLACEABLE());
  same(a1, a2, 'A, B, A');
  assert.notDeepEqual(Array.from(b.signals.AM), Array.from(a1.signals.AM));
  // o RL como padrão e o resistor do catálogo como troca
  same(await sim(REPLACEABLE("component(rl, R=2, L=5e-4)"), { Load: { source: 'catalog', ref: 'resistor', params: { R: 10 } } }), a1, 'catálogo dado de fora');
  same(await sim(REPLACEABLE("component('#rl', R=2, L=5e-4)")), b, "'#rl' é o submodelo local");
});

test('precedência: padrão do modelo < o que o pai escreve na instância < o que o descritor traz', async () => {
  const withParent = (d) => CIRCUIT('Z1 = Load(p=c, n=gnd, R=3)', '', `\n    Load = param(${d})`);
  same(await sim(withParent('component(rl)')), await sim(CIRCUIT('Z1 = rl(p=c, n=gnd, R=3)')), 'o pai sobre o padrão');
  same(await sim(withParent('component(rl, R=7)')), await sim(CIRCUIT('Z1 = rl(p=c, n=gnd, R=7)')), 'o descritor sobre o pai');
  same(await sim(withParent('component(rl)'), { Load: { source: 'local', ref: 'rl', params: { R: 9 } } }), await sim(CIRCUIT('Z1 = rl(p=c, n=gnd, R=9)')), 'o descritor dado de fora');
});

test('o mesmo parâmetro em várias instâncias, cada uma com estado próprio; pins= liga portas de nomes diferentes', async () => {
  const two = (load2) => CIRCUIT(`Z1 = Load(p=c, n=gnd)\n    V2 = vdc(p=d, n=gnd, V=3)\n    R2 = resistor(p=d, n=e, R=1)\n    ${load2}\n    AM2 = ammeter(p=e, n=f, i=i2)`, '', "\n    Load = param(component(rl, R=2))");
  const r = await sim(two('Z2 = Load(p=f, n=gnd)'));
  const explicit = await sim(CIRCUIT('Z1 = rl(p=c, n=gnd, R=2)\n    V2 = vdc(p=d, n=gnd, V=3)\n    R2 = resistor(p=d, n=e, R=1)\n    Z2 = rl(p=f, n=gnd, R=2)\n    AM2 = ammeter(p=e, n=f, i=i2)'));
  same(r, explicit, 'duas instâncias');
  assert.deepEqual(Array.from(r.signals.AM2), Array.from(explicit.signals.AM2));
  assert.notDeepEqual(Array.from(r.signals.AM), Array.from(r.signals.AM2), 'cada instância com a sua corrente');
  // um modelo com portas a e b: pins={p: a, n: b} liga as portas p e n da instância
  const ab = RL.replace('model rl', 'model rl_ab').replace('p = electrical()', 'a = electrical()').replace('n = electrical()', 'b = electrical()').replace('R1 = resistor(p=p', 'R1 = resistor(p=a').replace('L1 = inductor(p=m, n=n', 'L1 = inductor(p=m, n=b');
  const mapped = CIRCUIT('Z1 = Load(p=c, n=gnd)', ab, "\n    Load = param(component(rl_ab, R=2, pins={p: a, n: b}))");
  same(await sim(mapped), await sim(CIRCUIT('Z1 = rl(p=c, n=gnd, R=2)')), 'pins=');
});

test('dentro de for, num submodelo com o seu próprio parâmetro de modelo, e choices', async () => {
  const loop = CIRCUIT('for k = 1:2\n      Z(k) = Load(p=c, n=gnd)\n    end', '', "\n    Load = param(component('resistor', R=20))");
  same(await sim(loop), await sim(CIRCUIT('Z1 = resistor(p=c, n=gnd, R=10)')), 'dois de 20 Ω em paralelo');
  // um submodelo com o seu parâmetro de modelo (aninhado): o padrão dele vale, e só o do modelo principal recebe valor de fora
  const nested = `
  model dupla
    parameters
      Inner = param(component('resistor', R=5))
    end
    ports
      p = electrical()
      n = electrical()
    end
    netlist
      X1 = Inner(p=p, n=m)
      X2 = Inner(p=m, n=n)
    end
  end`;
  same(await sim(CIRCUIT('Z1 = Load(p=c, n=gnd)', nested, "\n    Load = param(component(dupla))")), await sim(CIRCUIT('Z1 = resistor(p=c, n=gnd, R=10)')), 'aninhado');
  const ch = (v) => problems(REPLACEABLE("component('resistor', R=Rl)", ''), {}).concat(problems(CIRCUIT('Z1 = Load(p=c, n=gnd)', '', "\n    Load = param(component('resistor', R=Rl), choices=[component('resistor'), component(rl)])"), v));
  assert.deepEqual(ch({ Load: { source: 'local', ref: 'rl' } }), []);
  assert.deepEqual(ch({ Load: { source: 'catalog', ref: 'capacitor', params: { C: 1e-6 } } }), ['E106@5']);
});

test('erros claros: modelo inexistente, origem ainda não lida, nome em conflito, interface, parâmetros e valores inválidos', () => {
  const cases = [
    [REPLACEABLE("component('resistr', R=Rl)"), 'E119@5', /resistr.*Load.*resistor/s],
    [REPLACEABLE("component('#nada')"), 'E119@5', /#nada/],
    [REPLACEABLE("component('cargas/rl.evlm')"), 'E119@5', /arquivo ou biblioteca/],
    [REPLACEABLE("component('resistor', 10)"), 'E119@5', /um só argumento/],
    [REPLACEABLE("component('resistor', pins=3)"), 'E119@5', /pins=/],
    [CIRCUIT('Z1 = resistor(p=c, n=gnd, R=1)', '', "\n    rl = param(component('resistor'))"), 'E119@5', /nome de um componente ou submodelo/],
    [REPLACEABLE("component(rl)", ', interface=Nada'), 'E119@5', /interface=/],
    [REPLACEABLE("component(rl)", ', interface=rl'), 'E119@5', /só deve declarar portas/],
    [REPLACEABLE("component('resistor', Rx=3)"), 'E104@5', /Rx/], // parâmetro que o modelo não tem: na linha do param
    [CIRCUIT('Z1 = Load(p=c, n=gnd, L=1)', '', "\n    Load = param(component('resistor'))"), 'E104@11', /L/], // o pai passa algo que o modelo escolhido não tem
  ];
  for (const [text, code, re] of cases) {
    const v = validateEvlm(text, { lang: 'pt-BR' });
    const errs = v.problems.filter((p) => p.severity === 'error');
    assert.ok(errs.some((p) => `${p.code}@${p.line}` === code && re.test(p.message)), `${code} ${re}: ${JSON.stringify(errs.map((p) => `${p.code}@${p.line} ${p.message}`))}`);
  }
  // valores dados de fora
  assert.deepEqual(problems(REPLACEABLE(), { Load: 3 }).filter((x) => x.startsWith('E117')).length, 1);
  assert.ok(problems(REPLACEABLE(), { Load: { ref: 7 } }).includes('E119@5'));
  assert.ok(problems(REPLACEABLE(), { Load: { source: 'catalog', ref: 'resistor', params: { R: { x: 1 } } } }).includes('E119@5'));
  // a instância de um modelo que não existe não dá um segundo erro de componente desconhecido
  assert.deepEqual(problems(REPLACEABLE("component('resistr')")), ['E119@5']);
});

test('mensagens dos modelos substituíveis nos três idiomas', () => {
  for (const kind of ['modelRef', 'modelPositional', 'modelPins', 'modelValue', 'unknownModel', 'modelSourceLater', 'modelParamShadows', 'modelInterface', 'modelInterfaceBody']) {
    const texts = ['pt-BR', 'en', 'es'].map((l) => validateMessage(kind, { name: 'Load', value: 'x' }, l));
    assert.ok(texts.every((t) => t && t !== kind), kind);
    assert.equal(new Set(texts).size, 3, kind);
  }
});

test('pela AI Connection: evlm.validate lista o parâmetro de modelo e evlm.simulate aceita o descritor', async () => {
  const { evlmValidate, evlmSimulate } = await import('../assets/js/evlm/tools.js');
  const v = evlmValidate({ text: REPLACEABLE() });
  assert.ok(v.ok);
  assert.deepEqual(v.parameters.find((p) => p.name === 'Load'), { name: 'Load', kind: 'model', value: { source: 'catalog', ref: 'resistor', params: { R: 'Rl' }, pins: {} } });
  const s = await evlmSimulate({ text: REPLACEABLE(), parameters: { Load: { source: 'local', ref: 'rl', params: { R: 2, L: 5e-4 } } } }, { run });
  const e = await evlmSimulate({ text: CIRCUIT('Z1 = rl(p=c, n=gnd, R=2, L=5e-4)') }, { run });
  assert.ok(s.ok && e.ok && Object.keys(s.signals).length > 0);
  assert.deepEqual(s.signals, e.signals);
  await assert.rejects(evlmSimulate({ text: REPLACEABLE(), parameters: { Load: { a: 1 } } }, { run }), /Invalid value for parameter Load/);
});
