// Etapa U5 (parte 2): componentes de grupo na EVLM. `S=bus` (perfil `uni`) expande em um pino por condutor, `a=bus.A, b=bus.B, c=bus.C`; `bus.A` é a rede do condutor A.
// O circuito escrito com portas agrupadas simula igual ao escrito com um fio por condutor; erros de conjunto e de condutor têm código e mensagem nos três idiomas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-u5b-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const text = (body, ports = '') => `evlm 1\nmodel m\n${ports}  simulation = transient(tStop=0.05, dt=0.00002, decimation=1)\n  netlist\n${body.split('\n').map((l) => '    ' + l).join('\n')}\n  end\nend\n`;
const issues = (src, lang = 'pt-BR') => validateEvlm(src, {lang, engine: FASTSIM_ENGINE}).issues ?? [];
const errors = (src, lang) => issues(src, lang).filter((d) => d.severity === 'error');

const SRC = "vsine3p(Vpk=310, f=60, view='uni'";
const uniText = text(`SRC = ${SRC}, S=bus, Sn=gnd)
RA = resistor(p=bus.A, n=x, R=0.5)
RB = resistor(p=bus.B, n=y, R=0.5)
RC = resistor(p=bus.C, n=z, R=0.5)
LA = inductor(p=x, n=nn, L=1e-3, rpar=1e7)
LB = inductor(p=y, n=nn, L=1e-3, rpar=1e7)
LC = inductor(p=z, n=nn, L=1e-3, rpar=1e7)
RN = resistor(p=nn, n=gnd, R=1e6)
IA = ammeter(p=bus.A, n=u, i=ia, output=true)
VA = voltmeter(p=bus.B, n=gnd, v=vb, output=true)`.replace('IA = ammeter(p=bus.A, n=u, i=ia, output=true)\n', ''));
const convText = text(`SRC = vsine3p(Vpk=310, f=60, a=ba, an=gnd, b=bb, bn=gnd, c=bc, cn=gnd)
RA = resistor(p=ba, n=x, R=0.5)
RB = resistor(p=bb, n=y, R=0.5)
RC = resistor(p=bc, n=z, R=0.5)
LA = inductor(p=x, n=nn, L=1e-3, rpar=1e7)
LB = inductor(p=y, n=nn, L=1e-3, rpar=1e7)
LC = inductor(p=z, n=nn, L=1e-3, rpar=1e7)
RN = resistor(p=nn, n=gnd, R=1e6)
VA = voltmeter(p=bb, n=gnd, v=vb, output=true)`);

test('o circuito com porta agrupada é válido, sem avisos, e o IR guarda o conjunto de condutores do pino S', () => {
  assert.deepEqual(issues(uniText), []);
  const c = compileEvlm(uniText, {engine: FASTSIM_ENGINE});
  assert.ok(c.canSimulate, JSON.stringify(c.problems));
  const pin = c.ir.models.m.components.find((x) => x.name === 'SRC').pins.S;
  assert.deepEqual([pin.net, pin.size, pin.conductors], ['bus', 3, 'ABC']);
});

test('a netlist do modelo expandida tem os pinos físicos de cada condutor (bus.A, bus.B, bus.C) e nenhum parâmetro view', () => {
  const m = compileEvlm(uniText, {engine: FASTSIM_ENGINE}).model, n = toNetlist(m).components.find((c) => c.id === 'SRC');
  assert.deepEqual(n.ports, {a: 'bus.A', b: 'bus.B', c: 'bus.C', an: 'gnd', bn: 'gnd', cn: 'gnd'});
  assert.equal(n.params.view, undefined);
});

test('a resposta do circuito agrupado é a do circuito convencional (mesmas amostras da tensão em B)', async () => {
  const run = async (src) => {
    const c = compileEvlm(src, {engine: FASTSIM_ENGINE});
    assert.ok(c.canSimulate, JSON.stringify(c.problems));
    return (await runModel(c.model, {}, {loader})).signals;
  };
  const a = await run(uniText), b = await run(convText);
  assert.ok(a.VA.length > 1000 && a.VA.length === b.VA.length);
  const F = Math.max(...b.VA.map(Math.abs));
  assert.ok(F > 300, `a fonte é de 310 V de pico: ${F}`);
  for (let k = 0; k < b.VA.length; k++) assert.ok(Math.abs(a.VA[k] - b.VA[k]) <= 1e-9 * F, `VA[${k}]`);
});

test('um condutor que o grupo não tem (bus.N num grupo ABC) e uma rede que não é de grupo (x.A) são erros, nos três idiomas', () => {
  const bad = text(`SRC = ${SRC}, S=bus, Sn=gnd)\nR1 = resistor(p=bus.N, n=gnd, R=1)`), notGroup = text(`SRC = ${SRC}, S=bus, Sn=gnd)\nR1 = resistor(p=bus.A, n=gnd, R=1)\nR2 = resistor(p=w.A, n=gnd, R=1)`);
  for (const [lang, re] of [['pt-BR', /não existe/], ['en', /does not exist/], ['es', /no existe/]]) {
    const e = errors(bad, lang).find((d) => d.code === 'E118');
    assert.ok(e && re.test(e.message) && /ABC/.test(e.message), `${lang}: ${JSON.stringify(errors(bad, lang))}`);
  }
  assert.ok(errors(notGroup).some((d) => d.code === 'E106' && /w/.test(d.message)));
});

test('só o nome inteiro de um condutor vale: bus.AB, bus.ABC e bus.A.B são E118 (não são substrings aceitas), bus.A, bus.B e bus.C seguem válidos', () => {
  const ref = (r) => text(`SRC = ${SRC}, S=bus, Sn=gnd)\nR1 = resistor(p=${r}, n=gnd, R=1)`);
  for (const r of ['bus.AB', 'bus.BC', 'bus.ABC', 'bus.A.B', 'bus.N', 'bus.a']) assert.ok(errors(ref(r)).some((d) => d.code === 'E118'), `${r}: ${JSON.stringify(errors(ref(r)))}`);
  for (const r of ['bus.A', 'bus.B', 'bus.C']) assert.deepEqual(errors(ref(r)), [], r);
});

test('o pino de grupo (3 condutores) não liga na mesma rede de um terminal comum (E118 de tamanho)', () => {
  const e = errors(text(`SRC = ${SRC}, S=bus, Sn=gnd)\nR1 = resistor(p=bus, n=gnd, R=1)`));
  assert.ok(e.some((d) => d.code === 'E118'), JSON.stringify(e));
});

test('um componente convencional (sem view) segue como antes: nada muda nos pinos', () => {
  const c = compileEvlm(convText, {engine: FASTSIM_ENGINE});
  const n = toNetlist(c.model).components.find((x) => x.id === 'SRC');
  assert.deepEqual(n.ports, {a: 'ba', an: 'gnd', b: 'bb', bn: 'gnd', c: 'bc', cn: 'gnd'});
});
