// Etapa U5 (parte 3): portas de modelo agrupadas na EVLM. `bus = electrical(size=3, conductors='ABC')` num submodelo vira uma porta por condutor (`bus.A`, `bus.B`, `bus.C`) e a
// instância `LD = load3(bus=g)` liga `bus.A=g.A, ...`; o FastSim deixa de recusar `size>1` quando o conjunto de condutores é conhecido. A resposta é a do circuito sem submodelo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-u5c-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const SIM = '  simulation = transient(tStop=0.05, dt=0.00002, decimation=1)\n';
const SRC = "    SRC = vsine3p(Vpk=310, f=60, view='uni', S=bus, Sn=gnd)\n";
const LOAD = (port) => `  model load3
    ports
      bus = ${port}
      nn = electrical()
    end
    netlist
      RA = resistor(p=bus.A, n=m, R=2)
      RB = resistor(p=bus.B, n=m, R=3)
      RC = resistor(p=bus.C, n=m, R=4)
      LN = inductor(p=m, n=nn, L=1e-3, rpar=1e7)
      VB = voltmeter(p=bus.B, n=nn, v=vb, output=true)
    end
  end
`;
const nested = (port = "electrical(size=3, conductors='ABC')") => `evlm 1\nmodel m\n${SIM}  netlist\n${SRC}    LD = load3(bus=bus, nn=gnd)\n  end\n${LOAD(port)}end\n`;
const flat = `evlm 1\nmodel m\n${SIM}  netlist\n${SRC}    RA = resistor(p=bus.A, n=m, R=2)\n    RB = resistor(p=bus.B, n=m, R=3)\n    RC = resistor(p=bus.C, n=m, R=4)
    LN = inductor(p=m, n=gnd, L=1e-3, rpar=1e7)\n    VB = voltmeter(p=bus.B, n=gnd, v=vb, output=true)\n  end\nend\n`;
const run = async (src) => {
  const c = compileEvlm(src, {engine: FASTSIM_ENGINE});
  assert.ok(c.canSimulate, JSON.stringify(c.problems));
  return {c, signals: (await runModel(c.model, {}, {loader})).signals};
};

test('o submodelo com porta agrupada compila em uma porta por condutor e a instância liga cada uma', async () => {
  const {c} = await run(nested());
  const inst = c.model.netlist.components.find((x) => x.id === 'LD');
  assert.deepEqual(inst.ports, {'bus.A': 'bus.A', 'bus.B': 'bus.B', 'bus.C': 'bus.C', nn: 'gnd'});
  const sub = Object.values(c.model.submodels)[0];
  assert.deepEqual(sub.netlist.components.filter((x) => x.type === 'port').map((x) => [x.params.name, x.ports.p]), [['bus.A', 'bus.A'], ['bus.B', 'bus.B'], ['bus.C', 'bus.C'], ['nn', 'nn']]);
});

test('a resposta do circuito com o submodelo é a do circuito escrito sem ele (tensão em B, amostra a amostra)', async () => {
  const a = (await run(nested())).signals, b = (await run(flat)).signals;
  const ka = Object.keys(a).find((k) => /VB/.test(k)), kb = Object.keys(b).find((k) => /VB/.test(k));
  assert.ok(a[ka].length > 1000 && a[ka].length === b[kb].length);
  const F = Math.max(...b[kb].map(Math.abs));
  assert.ok(F > 300, `pico da fonte: ${F}`);
  for (let k = 0; k < b[kb].length; k++) assert.ok(Math.abs(a[ka][k] - b[kb][k]) <= 1e-9 * F, `VB[${k}]`);
});

test('a porta ABCN do submodelo com uma rede ABC do pai segue sendo E118 (conjuntos diferentes)', () => {
  const e = (validateEvlm(nested("electrical(size=4, conductors='ABCN')"), {engine: FASTSIM_ENGINE}).issues ?? []).filter((d) => d.severity === 'error');
  assert.ok(e.some((d) => d.code === 'E118'), JSON.stringify(e));
});

test('porta agrupada sem nomes de condutor (size=5) continua bloqueando a simulação, como antes', () => {
  const c = compileEvlm(nested('electrical(size=5)'), {engine: FASTSIM_ENGINE});
  assert.equal(c.canSimulate, false);
  assert.ok(c.problems.engine.length >= 1);
});

test('porta agrupada do modelo raiz: uma porta por condutor, ligada a hv.A, hv.B, hv.C', async () => {
  const src = `evlm 1\nmodel m\n  ports\n    hv = electrical(size=3, conductors='ABC')\n  end\n${SIM}  netlist\n    SRC = vsine3p(Vpk=310, f=60, view='uni', S=hv, Sn=gnd)\n    RA = resistor(p=hv.A, n=gnd, R=2)\n    RB = resistor(p=hv.B, n=gnd, R=2)\n    RC = resistor(p=hv.C, n=gnd, R=2)\n  end\nend\n`;
  const c = compileEvlm(src, {engine: FASTSIM_ENGINE});
  assert.deepEqual(c.model.netlist.components.filter((x) => x.type === 'port').map((x) => [x.params.name, x.ports.p]), [['hv.A', 'hv.A'], ['hv.B', 'hv.B'], ['hv.C', 'hv.C']]);
  assert.equal(c.problems.validation.filter((d) => d.severity === 'error').length, 0, JSON.stringify(c.problems));
});
