// C8b: subsistema disparado (`trigger`): executa uma vez por borda aceita, retém as saídas entre disparos, e combina com `enable`.
import test from 'node:test';
import {subControls} from '../assets/js/fastsim/sub-controls.js';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-trigger-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
// u = 1000·t (0.1 per step of 0.1 ms); the clock is high 0.5 ms out of each 2 ms, starting at td = 0.5 ms: rising edges at 0.5, 2.5, 4.5, 6.5, 8.5 ms
const text = ({port = 'sync = trigger(edge=rising)', inner = 'G1 = gain(u=u, y=y, K=1)', extra = '', conn = 'sync=ck, ', td = '0.0005', ports = '', src = 'R1 = ramp(y=u1, slope=1000)', simx = ''} = {}) => `evlm 1
model m
  simulation = transient(tStop=0.009, dt=1e-4, decimation=1${simx})
  netlist
    ${src}
    CK = pulse(y=ck, v1=0, v2=1, td=${td}, f=500, duty=0.25)
    EN = step(y=en, t0=0.005, before=1, after=0)${extra}
    S = acc(u=u1, ${conn}y=out)
    P1 = probe(u=out, name='out')
  end
  model acc
    ports
      u = input()
      ${port}
${ports}      y = output()
    end
    netlist
      ${inner}
    end
  end
end
`;
const errors = (v) => [...v.problems.syntax, ...v.problems.validation.filter((i) => i.severity === 'error'), ...v.problems.engine].map((i) => i.code);
const run = async (t, logs) => { const v = evlmView(t); assert.deepEqual(errors(v), []); return Array.from((await runModel(v.model, {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})})).signals.out); };
const r1 = (a) => a.map((x) => Math.round(x * 1e3) / 1e3);
const distinct = (a) => [...new Set(r1(a))];

test('borda de subida: o bloco roda uma vez por borda, no mesmo passo, e retém a saída entre disparos', async () => {
  const logs = [], y = await run(text(), logs);
  assert.deepEqual(distinct(y), [0, 0.5, 2.5, 4.5, 6.5, 8.5]);
  assert.ok(Math.abs(y[5] - 0.5) < 1e-9 && y[4] === 0, 'written at the step of the edge');
  assert.ok(logs.some((l) => /disparo é visto na grade do passo dt/.test(l)), 'the grid approximation is told');
});

test('borda de descida e ambas', async () => {
  assert.deepEqual(distinct(await run(text({port: 'sync = trigger(edge=falling)'}))), [0, 1, 3, 5, 7, 9]);   // falls at 1, 3, 5, 7, 9 ms (td + 0.5 ms of each 2)
  assert.deepEqual(distinct(await run(text({port: 'sync = trigger(edge=both)'}))), [0, 0.5, 1, 2.5, 3, 4.5, 5, 6.5, 7, 8.5, 9]);
});

test('runAtStart: com entrada não nula em t = 0 a saída é escrita no primeiro passo; sem ele continua 0 até a primeira borda', async () => {
  const src = 'R1 = constant(y=u1, value=7)';
  const on = await run(text({port: 'sync = trigger(edge=rising, runAtStart=true)', src}));
  const off = await run(text({port: 'sync = trigger(edge=rising)', src}));
  assert.equal(on[0], 7, 'ran at t = 0');
  assert.deepEqual([off[0], off[4], off[5]], [0, 0, 7], 'waits for the first edge (0.5 ms)');
  const high = await run(text({td: '0', src}));   // the clock is high from t = 0: that is no edge
  assert.equal(high[0], 0);
  assert.equal(high[5], 0, 'the level alone does not fire');
  assert.equal(high[20], 7, 'the next rising edge (2 ms) does');
});

test('enable + trigger: o disparo com o subsistema desligado é descartado, sem fila', async () => {
  // enable goes off at 5 ms: the edges at 6.5 and 8.5 ms are lost
  const y = await run(text({port: 'sync = trigger(edge=rising)', ports: '      en = enable(outputs=hold, states=hold)\n', conn: 'sync=ck, en=en, '}));
  assert.deepEqual(distinct(y), [0, 0.5, 2.5, 4.5]);
});

test('o texto impresso mantém trigger(edge=, runAtStart=) e volta igual', () => {
  const v = evlmView(text({port: 'sync = trigger(edge=both, runAtStart=true)'}));
  assert.deepEqual(subControls(v.model.submodels.acc).trigger, {port: 'sync', edge: 'both', runAtStart: true});
  const {text: out} = printEvlmModel(v.model);
  assert.match(out, /sync = trigger\(edge=both, runAtStart=true\)/);
  const again = evlmView(out);
  assert.deepEqual(errors(again), []);
  assert.deepEqual(subControls(again.model.submodels.acc).trigger, {port: 'sync', edge: 'both', runAtStart: true});
});

test('recusas com o nome do bloco: integrador (passo de tempo), pino de disparo sem ligação e borda inválida', async () => {
  const integ = evlmView(text({inner: 'I1 = integrator(u=u, y=y)'}));
  await assert.rejects(() => runModel(integ.model, {}, {loader}), /I1 \(integrator\).*passo de tempo/);
  const open = evlmView(text({conn: ''}));
  await assert.rejects(() => runModel(open.model, {}, {loader}), /pino de disparo 'sync' não está ligado/);
  const bad = evlmView(text({port: 'sync = trigger(edge=sideways)'}));
  await assert.rejects(() => runModel(bad.model, {}, {loader}), /trigger\.edge deve ser/);
});

test('período herdado ou automático também é recusado: o bloco teria o relógio próprio além da borda do subsistema', async () => {
  for (const extraParams of ["domain='discrete', Ts=-1", "domain='auto'", "domain='discrete', Ts=1e-3"]) {
    const v = evlmView(text({inner: `RL1 = relay(u=u, y=y, ${extraParams})`}));
    await assert.rejects(() => runModel(v.model, {}, {loader}), /RL1 \(relay\)/, extraParams);
  }
});

test('o disparo só é visto na grade nominal: um corte do passo por um relógio desalinhado não executa o subsistema fora da grade', async () => {
  // edges at 0.55 + 2n ms (inside a step of 0.1 ms), a sampler of 0.35 ms cuts the steps: the run happens at the grid step after the edge, never at a cut
  const y = await run(text({td: '0.00055', simx: ', switchingEvents=true', extra: '\n    SM = sampler(u=u1, y=sm, Ts=0.00035)\n    PS = probe(u=sm, name=\'sm\')'}));
  assert.deepEqual(distinct(y), [0, 0.6, 2.6, 4.6, 6.6, 8.6]);   // 4.55 would be a run at a cut (0.0455 s of the ramp), off the grid
});

test('a saída do subsistema disparado não herda a taxa da entrada discreta: a execução aparece no instante da borda, não no tick seguinte', async () => {
  const v = evlmView(text({src: 'R1 = constant(y=u0, value=7)\n    DS = sampler(u=u0, y=u1, Ts=1e-3)'}));
  assert.deepEqual(errors(v), []);
  const r = await runModel(v.model, {}, {loader});
  assert.equal(r.rates.out ?? null, null);
  const out = Array.from(r.signals.out);
  assert.equal(out[4], 0);
  assert.equal(out[5], 7, 'the edge at 0.5 ms is recorded at 0.5 ms (the sampler only ticks at 1 ms)');
});
