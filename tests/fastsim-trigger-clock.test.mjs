// C8c: blocos com período próprio dentro do subsistema disparado: o disparo é o relógio deles, e o Ts vem da origem do disparo (pulse por frequência) ou é um número escrito
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-trigger-clock-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
// a pulse of 5 kHz (period 0.2 ms) drives the trigger; the input is a ramp of 1000/s; dt = 20 us
const text = ({inner = 'I = dintegrator(u=u, y=y, Ts=-1)', origin = 'P = pulse(y=clk, f=5000, duty=0.5)', ports = '', conn = '', outside = '', tStop = '0.002'} = {}) => `evlm 1
model m
  simulation = transient(tStop=${tStop}, dt=2e-5, decimation=1)
  netlist
    R = ramp(y=u1, slope=1000)
    ${origin}
    S = acc(u=u1, clk=clk, ${conn}y=out)
    P1 = probe(u=out, name='out')${outside}
  end
  model acc
    ports
      u = input()
      clk = trigger(edge=rising)
${ports}      y = output()
    end
    netlist
      ${inner}
    end
  end
end
`;
const errors = (v) => [...v.problems.syntax, ...v.problems.validation.filter((i) => i.severity === 'error'), ...v.problems.engine].map((i) => i.code);
const run = async (t, logs) => { const v = evlmView(t); assert.deepEqual(errors(v), []); return runModel(v.model, {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})}); };

test('Ts = -1 dentro do subsistema disparado herda o período da origem (pulse por frequência) e o disparo é o relógio: uma amostra por borda', async () => {
  const r = await run(text());
  assert.deepEqual(r.rates.out, {Ts: 2e-4, offset: 0});
  const ref = await run(text({inner: 'I = dintegrator(u=u, y=y, Ts=2e-4)'}));   // the same period written as a number: the same samples
  assert.deepEqual(Array.from(r.signals.out), Array.from(ref.signals.out));
  assert.ok(r.signals.out.length >= 8 && r.signals.out.length <= 11, `${r.signals.out.length} amostras em 2 ms, uma por borda`);
});

test('as amostras são as do disparo, não as de um relógio próprio: o PI discreto dentro do subsistema dá o mesmo que um PI amostrado fora com o mesmo período', async () => {
  const pi = (ts) => `C = pid(e=u, y=y, kind=pi, Kp=2, Ki=300, Ts=${ts})`;
  const inside = await run(text({inner: pi('-1')}));
  assert.deepEqual(inside.rates.out, {Ts: 2e-4, offset: 0});
  // outside: the pid has its own clock of the same period
  const outside = await run(`evlm 1
model m
  simulation = transient(tStop=0.002, dt=2e-5, decimation=1)
  netlist
    R = ramp(y=u1, slope=1000)
    C = pid(e=u1, y=out, kind=pi, Kp=2, Ki=300, Ts=2e-4)
    P1 = probe(u=out, name='out')
  end
end
`);
  assert.deepEqual(Array.from(inside.signals.out), Array.from(outside.signals.out), 'amostra a amostra');
});

test('com Ts numérico diferente do período da origem há aviso; sem origem com período conhecido, Ts = -1 é recusado e o número escrito vale', async () => {
  const logs = [];
  await run(text({inner: 'I = dintegrator(u=u, y=y, Ts=1e-3)'}), logs);
  assert.ok(logs.some((l) => /I: Ts=0.001 difere do período 0.0002 da origem do disparo/.test(String(l?.message ?? l))), JSON.stringify(logs).slice(0, 300));
  const cmp = "S2 = sine(y=w, amp=1, f=5000)\n    CP = compare(a=w, b=z0, y=clk, op='>')\n    Z0 = constant(y=z0, value=0)";
  const v = evlmView(text({origin: cmp, inner: 'I = dintegrator(u=u, y=y, Ts=-1)'}));
  await assert.rejects(() => runModel(v.model, {}, {loader}), /I: Ts herdado dentro de subsistema disparado pede uma origem com período conhecido/);
  const ok = await run(text({origin: cmp, inner: 'I = dintegrator(u=u, y=y, Ts=2e-4)'}));
  assert.deepEqual(ok.rates.out, {Ts: 2e-4, offset: 0});
});

test('enable + trigger: o disparo que chega com o subsistema desligado é descartado também para o bloco com o disparo como relógio', async () => {
  const on = await run(text({ports: '      en = enable()\n', conn: 'en=e1, ', outside: '\n    E1 = step(y=e1, t0=0.001, before=1, after=0)'}));
  const all = await run(text());
  const a = Array.from(on.signals.out), b = Array.from(all.signals.out);
  assert.deepEqual(a.slice(0, 5), b.slice(0, 5), 'ligado: as mesmas amostras');
  assert.ok(a.slice(6).every((x) => x === a[5]) && b.at(-1) > b[5], 'desligado a partir de 1 ms: a saída fica retida e nenhum disparo entra depois');
});

test('os blocos com relógio próprio que o disparo ainda não sabe executar continuam recusados com o nome', async () => {
  const v = evlmView(text({inner: 'RL = relay(u=u, y=y, domain=discrete, Ts=2e-4)'}));
  await assert.rejects(() => runModel(v.model, {}, {loader}), /RL \(relay\).*período próprio/);
});
