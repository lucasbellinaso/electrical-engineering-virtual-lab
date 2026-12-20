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
const same2 = (a, b, label) => { assert.deepEqual(Object.keys(a.signals).sort(), Object.keys(b.signals).sort(), label); for (const k of Object.keys(a.signals)) assert.deepEqual(Array.from(a.signals[k]), Array.from(b.signals[k]), `${label}: ${k}`); };
const problems = (text, values = {}, lang = 'pt-BR') => validateEvlm(text, { values, lang }).problems.filter((p) => p.severity === 'error').map((p) => `${p.code}@${p.line}`);

test('sem troca, o modelo padrão simula como o circuito escrito com ele', async () => {
  const a = await sim(REPLACEABLE());
  same(a, await sim(CIRCUIT('Z1 = resistor(p=c, n=gnd, R=Rl)')), 'padrão');
  const c = compileEvlm(REPLACEABLE(), { engine: FASTSIM_ENGINE });
  const z = c.ir.models.carga.components.find((x) => x.name === 'Z1');
  assert.equal(z.type, 'resistor');
  assert.equal(z.via, 'Load');
  // o IR guarda cada parâmetro interno como as outras expressões, {expr, value?}; `descriptor` é a forma de entrada (Rl continua expressão)
  const ir = { source: 'catalog', ref: 'resistor', params: { R: { expr: 'Rl', value: 10 } }, pins: {} };
  assert.deepEqual(c.ir.models.carga.parameters.Load, { expr: "component('resistor', R=Rl)", kind: 'model', model: ir, value: ir,
    descriptor: { source: 'catalog', ref: 'resistor', params: { R: { expr: 'Rl' } }, pins: {} }, label: 'Carga', source: c.ir.models.carga.parameters.Load.source });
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
  assert.deepEqual(v.parameters.find((p) => p.name === 'Load'), { name: 'Load', kind: 'model', value: { source: 'catalog', ref: 'resistor', params: { R: { expr: 'Rl' } }, pins: {} } });
  const s = await evlmSimulate({ text: REPLACEABLE(), parameters: { Load: { source: 'local', ref: 'rl', params: { R: 2, L: 5e-4 } } } }, { run });
  const e = await evlmSimulate({ text: CIRCUIT('Z1 = rl(p=c, n=gnd, R=2, L=5e-4)') }, { run });
  assert.ok(s.ok && e.ok && Object.keys(s.signals).length > 0);
  assert.deepEqual(s.signals, e.signals);
  await assert.rejects(evlmSimulate({ text: REPLACEABLE(), parameters: { Load: { a: 1 } } }, { run }), /Invalid value for parameter Load/);
});

// chave com a interface PowerSwitch (p, n, g): o MOSFET tem d, s, g e o IGBT c, e, g, então cada candidato diz o seu pins=
const SWITCHES = (dflt = "component('mosfet', pins={p: d, n: s})", choices = "[component('mosfet', pins={p: d, n: s}), component('igbt', pins={p: c, n: e})]", iface = ', interface=PowerSwitch') => `evlm 1
model chaveada
  parameters
    SwitchModel = param(${dflt}${iface}, choices=${choices})
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    R0 = resistor(p=a, n=b, R=5)
    K = step(y=g1, t0=1e-3, before=0, after=1)
    Q1 = SwitchModel(p=b, n=gnd, g=g1)
    VM = voltmeter(p=b, n=gnd, v=vb)
  end
  simulation = transient(tStop=2e-3, dt=1e-5)
  model PowerSwitch
    ports
      p = electrical()
      n = electrical()
      g = input()
    end
  end
end
`;
const HAND = (line) => SWITCHES().replace('Q1 = SwitchModel(p=b, n=gnd, g=g1)', line);
const q1 = (text, values) => compileEvlm(text, { engine: FASTSIM_ENGINE, values }).ir.models.chaveada.components.find((x) => x.name === 'Q1');

test('choices por identidade: o MOSFET e o IGBT encaixam na PowerSwitch pelo pins= do candidato, com parâmetros sobrescritos', async () => {
  const base = await sim(SWITCHES());
  assert.ok(Object.keys(base.signals).length > 0);
  same2(base, await sim(HAND('Q1 = mosfet(d=b, s=gnd, g=g1)')), 'MOSFET padrão');
  const m = q1(SWITCHES());
  assert.deepEqual([m.type, m.via, m.pins.d.net, m.pins.s.net, m.pins.g.net], ['mosfet', 'SwitchModel', 'b', 'gnd', 'g1']);
  // o valor sem pins= usa o do candidato; os parâmetros internos mudam livremente
  const igbt = { source: 'catalog', ref: 'igbt', params: { Vce0: 1.2 } };
  same2(await sim(SWITCHES(), { SwitchModel: igbt }), await sim(HAND('Q1 = igbt(c=b, e=gnd, g=g1, Vce0=1.2)')), 'IGBT com Vce0');
  assert.deepEqual(compileEvlm(SWITCHES(), { engine: FASTSIM_ENGINE, values: { SwitchModel: igbt } }).ir.models.chaveada.parameters.SwitchModel.value,
    { source: 'catalog', ref: 'igbt', params: { Vce0: { expr: '1.2', value: 1.2 } }, pins: { p: 'c', n: 'e' } });
  same2(await sim(SWITCHES(), { SwitchModel: { source: 'catalog', ref: 'mosfet', params: { Ron: 0.05 } } }), await sim(HAND('Q1 = mosfet(d=b, s=gnd, g=g1, Ron=0.05)')), 'MOSFET com Ron');
  // o mesmo mapeamento repetido no valor é aceito
  assert.deepEqual(problems(SWITCHES(), { SwitchModel: { source: 'catalog', ref: 'igbt', pins: { p: 'c', n: 'e' } } }), []);
  // o padrão sem pins= também usa o do candidato
  same2(await sim(SWITCHES("component('mosfet', Ron=0.05)")), await sim(HAND('Q1 = mosfet(d=b, s=gnd, g=g1, Ron=0.05)')), 'padrão sem pins=');
  // Ron continua conferido sozinho: um parâmetro que o modelo não tem é erro
  assert.ok(problems(SWITCHES(), { SwitchModel: { source: 'catalog', ref: 'igbt', params: { Vce: 1.2 } } }).some((x) => x.startsWith('E104')));
});

test('choices: candidatos repetidos, mapeamento em conflito e pins= inválido são erros claros', () => {
  const err = (text, values, re) => {
    const errs = validateEvlm(text, { values, lang: 'pt-BR' }).problems.filter((p) => p.severity === 'error');
    assert.ok(errs.some((p) => p.code === 'E119' && re.test(p.message)), `${re}: ${JSON.stringify(errs.map((p) => `${p.code}@${p.line} ${p.message}`))}`);
  };
  err(SWITCHES(undefined, "[component('mosfet', pins={p: d, n: s}), component('mosfet', pins={p: s, n: d})]"), {}, /dois candidatos da implementação mosfet/);
  err(SWITCHES(undefined, "[component('mosfet', pins={p: d, n: s}), component('mosfet', Ron=1, pins={p: d, n: s})]"), {}, /dois candidatos/);
  err(SWITCHES(), { SwitchModel: { source: 'catalog', ref: 'igbt', pins: { p: 'e', n: 'c' } } }, /\{p: e, n: c\}.*\{p: c, n: e\}/);
  err(SWITCHES("component('mosfet', pins={p: d, n: x})", "[component('mosfet'), component('igbt', pins={p: c, n: e})]"), {}, /não tem a porta x.*d, s, g, j/);
  err(SWITCHES("component('mosfet', pins={p: d, n: d})", "[component('mosfet'), component('igbt', pins={p: c, n: e})]"), {}, /as portas p, n da interface chegam à mesma porta d de mosfet/);
  err(SWITCHES("component('mosfet', pins={p: d, q: s})", "[component('mosfet'), component('igbt', pins={p: c, n: e})]"), {}, /q não é porta da interface PowerSwitch/);
  // fora da lista: badChoice com os candidatos
  assert.ok(problems(SWITCHES(), { SwitchModel: { source: 'catalog', ref: 'diode' } }).includes('E106@4'));
});

test('pins é reservado só dentro de component(): um parâmetro interno homônimo recebe valor pela instância ou pelo campo params', async () => {
  // um submodelo com o parâmetro pins (o número de resistores em paralelo): os modelos que já existem continuam valendo
  const BANCO = `
  model banco
    parameters
      pins = param(1, min=1, max=4)
    end
    ports
      p = electrical()
      n = electrical()
    end
    netlist
      R1 = resistor(p=p, n=n, R=20/pins)
    end
  end`;
  const text = (inst, dflt = 'component(banco)') => CIRCUIT(inst, BANCO, `\n    Load = param(${dflt})`);
  assert.deepEqual(problems(CIRCUIT('Z1 = banco(p=c, n=gnd, pins=2)', BANCO)), [], 'o submodelo com pins continua válido');
  const two = await sim(CIRCUIT('Z1 = resistor(p=c, n=gnd, R=10)'));
  same(await sim(text('Z1 = Load(p=c, n=gnd, pins=2)')), two, 'pela instância');
  same(await sim(text('Z1 = Load(p=c, n=gnd)'), { Load: { source: 'local', ref: 'banco', params: { pins: 2 } } }), two, 'pelo campo params');
  // dentro de component(...), pins= é sempre o mapeamento: um número dá E119 com os caminhos certos
  const v = validateEvlm(text('Z1 = Load(p=c, n=gnd)', 'component(banco, pins=2)'), { lang: 'pt-BR' });
  assert.ok(v.problems.some((p) => p.code === 'E119' && /instância.*params/.test(p.message)), JSON.stringify(v.problems));
});

test('valor dado de fora malformado: E119 com o lugar do problema, sem exceção e sem null no que o validador lê', async () => {
  const { descriptorFromValue } = await import('../assets/js/evlm/resolve-models.js');
  const bad = [
    [{ source: 'local', ref: 'rl', params: { R: [[1, 2], 3] } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: [1, null] } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: 42 }, 'params'],
    [{ source: 'local', ref: 'rl', params: [1, 2] }, 'params'],
    [{ source: 'local', ref: 'rl', params: { R: [[1, 2], [3]] } }, 'params.R'],   // não retangular
    [{ source: 'local', ref: 'rl', params: { R: [[[1]]] } }, 'params.R'],         // três dimensões
    [{ source: 'local', ref: 'rl', params: { R: [] } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: NaN } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: Infinity } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: [1, Infinity] } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: new Array(5000).fill(1) } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: { x: 1 } } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: { expr: '2 +' } } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: { expr: "component('resistor')" } } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { R: 'x'.repeat(2000) } }, 'params.R'],
    [{ source: 'local', ref: 'rl', params: { 'R L': 1 } }, 'params.R L'],
    [{ source: 'local', ref: 'rl', params: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`p${i}`, 1])) }, 'params'],
    [{ source: 'local', ref: 'rl', pins: 'p' }, 'pins'],
    [{ source: 'local', ref: 'rl', pins: { p: 3 } }, 'pins.p'],
    [{ source: 'local', ref: 'rl', pins: { p: 'a b' } }, 'pins.p'],
    [{ source: 'local', ref: 7 }, 'ref'],
    [{ source: 'local', ref: 'x'.repeat(300) }, 'ref'],
    [{ source: 'web', ref: 'rl' }, 'source'],
    [{ source: 'local', ref: 'rl', extra: 1 }, 'extra'],
    [{ evlm: 'model/9', source: 'local', ref: 'rl' }, 'evlm'],
    [Object.assign(Object.create({ ref: 'rl' }), {}), '{source, ref, params, pins}'],
    [null, '{source, ref, params, pins}'],
  ];
  const at = { line: 5, col: 3 };
  for (const [v, detail] of bad) {
    assert.deepEqual(descriptorFromValue(v, at), { error: 'modelValue', at, detail }, JSON.stringify(v)?.slice(0, 80));
    const r = validateEvlm(REPLACEABLE(), { values: { Load: v }, lang: 'pt-BR' });   // nada lança
    assert.ok(!r.ok && r.problems.some((p) => p.code === 'E119' && p.line === 5), JSON.stringify(v)?.slice(0, 80));
  }
  // os válidos: nenhum nó null, posição do param, matriz retangular, negativo, lógico, texto e expressão
  const ok = descriptorFromValue({ evlm: 'model/1', source: 'local', ref: '#rl', params: { R: -2, L: [[1, 2], [3, 4]], on: true, modo: 'b', K: { expr: 'Rl*2' } }, pins: { p: 'p' } }, at);
  const walk = (n) => { assert.notEqual(n, null); if (Array.isArray(n)) n.forEach(walk); else if (typeof n === 'object') Object.values(n).forEach((x) => { if (x !== undefined && typeof x === 'object') walk(x); }); };
  assert.equal(ok.ref, 'rl');
  ok.params.forEach((k) => walk(k.value));
  assert.deepEqual(ok.params.map((k) => k.value.type), ['unary', 'list', 'name', 'string', 'binary']);
});

test('mapeamento efetivo um para um: o pins= explícito e os nomes iguais juntos', async () => {
  // rl tem p e n; a interface (o padrão, rl) também
  const PN = `
  model PN
    ports
      p = electrical()
      n = electrical()
    end
  end`;
  const t = (pins) => CIRCUIT('Z1 = Load(p=c, n=gnd)', PN, `\n    Load = param(component(rl, R=2${pins}), interface=PN)`);
  // colisão entre explícito e implícito: p -> n (explícito) e n -> n (mesmo nome)
  const v = validateEvlm(t(', pins={p: n}'), { lang: 'pt-BR' });
  assert.ok(v.problems.some((p) => p.code === 'E119' && /portas p, n da interface chegam à mesma porta n de #rl/.test(p.message)), JSON.stringify(v.problems));
  // dado de fora: a mesma colisão
  assert.ok(problems(REPLACEABLE(), { Load: { source: 'local', ref: 'rl', pins: { n: 'p' } } }).includes('E119@5'));
  // sem interface=, a interface vem do padrão; a colisão aparece na instância, onde p (renomeado para n) e n chegam ao mesmo pino
  const inferred = validateEvlm(CIRCUIT('Z1 = Load(p=c, n=gnd)', '', "\n    Load = param(component(rl, R=2, pins={p: n}))"), { lang: 'pt-BR' });
  assert.ok(inferred.problems.some((p) => p.code === 'E119' && p.line === 11 && /portas p, n da interface chegam à mesma porta n/.test(p.message)), JSON.stringify(inferred.problems));
  // permutação completa válida: p -> n e n -> p é o RL ligado ao contrário
  assert.deepEqual(problems(t(', pins={p: n, n: p}')), []);
  same(await sim(REPLACEABLE(), { Load: { source: 'local', ref: 'rl', params: { R: 2 }, pins: { p: 'n', n: 'p' } } }), await sim(CIRCUIT('Z1 = rl(n=c, p=gnd, R=2)')), 'permutação');
  // parcial válido: um modelo com portas a e n; pins={p: a} leva p -> a e n continua n
  const an = RL.replace('model rl', 'model rl_an').replace('p = electrical()', 'a = electrical()').replace('R1 = resistor(p=p', 'R1 = resistor(p=a');
  const partial = CIRCUIT('Z1 = Load(p=c, n=gnd)', an, "\n    Load = param(component(rl_an, R=2, pins={p: a}))");
  assert.deepEqual(problems(partial), []);
  same(await sim(partial), await sim(CIRCUIT('Z1 = rl(p=c, n=gnd, R=2)')), 'parcial');
  // com a interface PowerSwitch: pins={p: g} no MOSFET leva p e g à mesma porta g
  assert.ok(problems(SWITCHES(), { SwitchModel: { source: 'catalog', ref: 'mosfet' } }).length === 0);
  const g = validateEvlm(SWITCHES("component('mosfet', pins={p: g, n: s})", "[component('mosfet'), component('igbt', pins={p: c, n: e})]"), { lang: 'pt-BR' });
  assert.ok(g.problems.some((p) => p.code === 'E119' && /portas p, g da interface chegam à mesma porta g/.test(p.message)), JSON.stringify(g.problems));
});

test('ida e volta pela AI Connection: o descritor devolvido volta como entrada sem mudar tipo nem sentido', async () => {
  const { evlmValidate, evlmSimulate } = await import('../assets/js/evlm/tools.js');
  const AJUST = `
  model ajust
    parameters
      R = param(5)
      on = param(true)
      modo = param('a', choices=['a', 'b'])
      K = param([1 2])
    end
    ports
      p = electrical()
      n = electrical()
    end
    netlist
      R1 = resistor(p=p, n=n, R=R)
    end
  end`;
  const text = CIRCUIT('Z1 = Load(p=c, n=gnd)', AJUST, "\n    Load = param(component(ajust, R=Rl*2, on=false, modo='b', K=[3 4; 5 6]))");
  const first = evlmValidate({ text });
  assert.ok(first.ok, JSON.stringify(first.problems));
  const d = first.parameters.find((p) => p.name === 'Load').value;
  assert.deepEqual(d, { source: 'local', ref: 'ajust', params: { R: { expr: 'Rl*2' }, on: false, modo: 'b', K: [[3, 4], [5, 6]] }, pins: {} });
  // de volta, igual: o IR do valor é o mesmo do padrão, campo a campo
  const back = compileEvlm(text, { engine: FASTSIM_ENGINE, values: { Load: structuredClone(d) } }).ir.models.carga.parameters.Load;
  assert.deepEqual(back.value, back.model);
  assert.deepEqual(back.descriptor, d);
  assert.deepEqual(evlmValidate({ text, parameters: { Load: d } }).parameters.find((p) => p.name === 'Load').value, d, 'segunda volta');
  // a expressão continua seguindo o pai: com Rl = 4, R = 8, igual ao padrão com Rl = 4
  const a = await evlmSimulate({ text, parameters: { Rl: 4, Load: d } }, { run });
  const b = await evlmSimulate({ text, parameters: { Rl: 4 } }, { run });
  const c = await evlmSimulate({ text: CIRCUIT('Z1 = resistor(p=c, n=gnd, R=8)') }, { run });
  assert.ok(a.ok && b.ok && c.ok);
  assert.deepEqual(a.signals, b.signals);
  assert.deepEqual(a.signals, c.signals);
  // tipos: o texto 'b' continua texto, true/false lógico, a matriz número; o texto '2' não vira número
  assert.ok(problems(text, { Load: { ...d, params: { ...d.params, modo: 'c' } } }).some((x) => x.startsWith('E106')), 'texto fora das choices do submodelo');
  const asText = compileEvlm(text, { engine: FASTSIM_ENGINE, values: { Load: { ...d, params: { ...d.params, R: '2' } } } }).ir.models.carga.parameters.Load;
  assert.deepEqual(asText.value.params.R, { expr: "'2'", value: '2' }, "o texto '2' não vira o número 2");
  assert.equal(asText.descriptor.params.R, '2');
});

/* ------------------------------------------------------------- etapa B ------------------------------------------------------------- */
const errsOf = (text, values = {}) => validateEvlm(text, { values, lang: 'pt-BR' }).problems.filter((p) => p.severity === 'error');
const hasErr = (text, values, code, re) => {
  const e = errsOf(text, values);
  assert.ok(e.some((p) => p.code === code && re.test(p.message)), `${code} ${re}: ${JSON.stringify(e.map((p) => `${p.code}@${p.line} ${p.message}`))}`);
};
// uma chave escrita como submodelo, para variar as portas
const CHAVE = (ports, body = '', name = 'chave_x') => `
  model ${name}
    ports
${ports.map((x) => `      ${x}`).join('\n')}
    end
    netlist
      S1 = switch(p=p, n=n, g=g)${body}
    end
  end`;

test('contrato de portas: domínio, direção, size, portas que faltam e portas obrigatórias a mais', () => {
  const all = "[component('mosfet', pins={p: d, n: s}), component('igbt', pins={p: c, n: e}), component(chave_x)]";
  const sw = (value, extra = '') => [SWITCHES(undefined, extra ? all : undefined).replace('  model PowerSwitch', `${extra}\n  model PowerSwitch`), { SwitchModel: value }];
  // o resistor não tem o comando g
  hasErr(...sw({ source: 'catalog', ref: 'resistor', pins: { p: 'p', n: 'n' } }), 'E119', /resistor não tem as portas que a interface PowerSwitch de SwitchModel pede: g/);
  // g como saída em vez de entrada
  hasErr(...sw({ source: 'local', ref: 'chave_x' }, CHAVE(['p = electrical()', 'n = electrical()', 'g = output()'])), 'E119', /g: input\(\) \/ output\(\)/);
  // p trifásico (size=3) contra o p escalar da interface
  hasErr(...sw({ source: 'local', ref: 'chave_x' }, CHAVE(['p = electrical(size=3)', 'n = electrical()', 'g = input()'])), 'E119', /p: electrical\(\) \/ electrical\(size=3\)/);
  // p mecânico
  hasErr(...sw({ source: 'local', ref: 'chave_x' }, CHAVE(['p = mechanical()', 'n = electrical()', 'g = input()'])), 'E119', /p: electrical\(\) \/ mechanical\(\)/);
  // uma porta obrigatória a mais (t elétrica) que a interface não liga; uma saída a mais é opcional e passa
  hasErr(...sw({ source: 'local', ref: 'chave_x' }, CHAVE(['p = electrical()', 'n = electrical()', 'g = input()', 't = electrical()'])), 'E119', /portas obrigatórias que a interface PowerSwitch de SwitchModel não liga: t/);
  const [okText, okValues] = sw({ source: 'local', ref: 'chave_x' }, CHAVE(['p = electrical()', 'n = electrical()', 'g = input()', 'st = output()'], '\n      K1 = constant(y=st, value=1)'));
  assert.deepEqual(errsOf(okText, okValues).map((p) => `${p.code} ${p.message}`), []);
  // o mapeamento aparece na mensagem: p -> d chegou, mas o IGBT não tem s
  hasErr(...sw({ source: 'catalog', ref: 'igbt', pins: { p: 'c', n: 's' } }), 'E119', /igbt não tem a porta s/);
});

test('contrato: o padrão e cada candidato de choices são conferidos; sem interface=, ela vem do padrão', () => {
  // um candidato que não cumpre a interface dá erro na linha dele, mesmo sem ser escolhido
  hasErr(SWITCHES(undefined, "[component('mosfet', pins={p: d, n: s}), component('resistor')]"), {}, 'E119', /resistor não tem as portas que a interface PowerSwitch de SwitchModel pede: g/);
  // sem interface=: a interface é a do resistor padrão (p, n); um capacitor cumpre, um MOSFET sem pins= não
  assert.deepEqual(problems(REPLACEABLE(), { Load: { source: 'catalog', ref: 'capacitor', params: { C: 1e-6 } } }), []);
  hasErr(REPLACEABLE(), { Load: { source: 'catalog', ref: 'mosfet' } }, 'E119', /mosfet não tem as portas que a interface resistor de Load pede: p, n/);
  hasErr(REPLACEABLE(), { Load: { source: 'catalog', ref: 'mosfet' } }, 'E119', /mosfet tem portas obrigatórias que a interface resistor de Load não liga: d, s, g/);
  // com o pins= do padrão, a interface tem os nomes da interface (p, n), não os do MOSFET
  assert.deepEqual(errsOf(SWITCHES().replace(', interface=PowerSwitch', ''), { SwitchModel: { source: 'catalog', ref: 'igbt', params: { Vce0: 1.2 } } }).map((p) => p.code), []);
});

test('size= que depende de parâmetro: o literal do descritor decide; sem como saber, o validador pede interface=', () => {
  const VAR = `
  model carga_n
    parameters
      N = param(1)
    end
    ports
      p = electrical(size=N)
      n = electrical()
    end
    netlist
      R1 = resistor(p=p, n=n, R=1)
    end
  end`;
  const PN = `
  model PN
    ports
      p = electrical()
      n = electrical()
    end
  end`;
  const text = (dflt, iface = ', interface=PN') => CIRCUIT('Z1 = Load(p=c, n=gnd)', VAR + PN, `\n    Load = param(${dflt}${iface})`);
  assert.deepEqual(problems(text('component(carga_n)')), []);
  hasErr(text('component(carga_n, N=3)'), {}, 'E119', /p: electrical\(\) \/ electrical\(size=3\)/);
  // N vem de uma conta: sem interface=, e com outro modelo escolhido, falta dizer as portas
  const calc = (v) => CIRCUIT('Z1 = Load(p=c, n=gnd)', VAR.replace('N = param(1)', 'N = param(k)\n      k = param(1)'), "\n    Load = param(component(carga_n))").replace('N = param(k)', 'N = param(2*k)');
  hasErr(calc(), { Load: { source: 'catalog', ref: 'resistor', params: { R: 1 } } }, 'E119', /dependem de parâmetros: declare interface=/);
  assert.ok(!errsOf(calc(), {}).some((p) => /interface=/.test(p.message)), 'o padrão sozinho não precisa de interface=');
});

test('ciclos de submodelos: direto, por um parâmetro de modelo e indireto, com a cadeia inteira; um diamante não é ciclo', () => {
  const T = (subs) => `evlm 1
model top
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=1)
    X1 = a1(p=a, n=gnd)
  end
${subs}
end
`;
  const SUB = (name, body, params = '') => `  model ${name}${params ? `\n    parameters\n      ${params}\n    end` : ''}
    ports
      p = electrical()
      n = electrical()
    end
    netlist
      ${body}
    end
  end`;
  hasErr(T(SUB('a1', 'Y = a1(p=p, n=n)')), {}, 'E120', /Submodelos em ciclo: a1 > a1\./);
  hasErr(T(SUB('a1', 'Y = M(p=p, n=n)', 'M = param(component(a1))')), {}, 'E120', /a1 > M: a1/);
  hasErr(T(SUB('a1', 'Y = b1(p=p, n=n)') + '\n' + SUB('b1', 'Y = M(p=p, n=n)', "M = param(component('#a1'))")), {}, 'E120', /a1 > b1 > M: a1/);
  // o mesmo submodelo usado duas vezes por caminhos diferentes não é ciclo
  const diamond = T(SUB('a1', 'Y = b1(p=p, n=m)\n      Z = c1(p=m, n=n)') + '\n' + SUB('b1', 'R1 = resistor(p=p, n=n, R=1)') + '\n' + SUB('c1', 'Y = b1(p=p, n=n)'));
  assert.deepEqual(errsOf(diamond).map((p) => p.code), []);
  // o ciclo não deixa simular (antes, só o motor percebia, ao rodar)
  assert.equal(validateEvlm(T(SUB('a1', 'Y = a1(p=p, n=n)'))).canSimulate, false);
});

test('mensagens da etapa B nos três idiomas', () => {
  for (const kind of ['modelPortMissing', 'modelPortMismatch', 'modelPortExtra', 'modelInterfaceNeeded', 'submodelCycle']) {
    const texts = ['pt-BR', 'en', 'es'].map((l) => validateMessage(kind, { name: 'Load', value: 'x', iface: 'PN', ports: 'p', chain: 'a > a' }, l));
    assert.ok(texts.every((t) => t && t !== kind && !t.includes('{')), kind);
    assert.equal(new Set(texts).size, 3, kind);
  }
});
