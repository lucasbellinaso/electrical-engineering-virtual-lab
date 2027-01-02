// C8a: subsistema habilitado (`enable`): enquanto desligado não avança e retém ou zera as saídas; retém ou reinicia os estados; não reintegra o período suspenso.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {subControls} from '../assets/js/fastsim/sub-controls.js';
import {gateBlock} from '../assets/js/fastsim/enable-gate.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-enable-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
// enable = 1 until 3 ms, 0 until 6 ms, 1 again; the input is 1000 and dt = 0.1 ms (an integrator gains 0.1 per step)
const text = ({port = 'en = enable(outputs=hold, states=hold)', inner = 'I1 = integrator(u=u, y=y)', main = '', conn = 'en=en_s, ', sim = 'dt=1e-4'} = {}) => `evlm 1
model m
  simulation = transient(tStop=0.009, ${sim}, decimation=1)
  netlist
    K1 = constant(y=u1, value=1000)
    E1 = step(y=e1, t0=0.003, before=1, after=0)
    E2 = step(y=e2, t0=0.006, before=0, after=1)
    ES = sum(u1=e1, u2=e2, y=en_s, signs='++')
    S = acc(u=u1, ${conn}y=out)
    P1 = probe(u=out, name='out')${main}
  end
  model acc
    ports
      u = input()
      ${port}
      y = output()
    end
    netlist
      ${inner}
    end
  end
end
`;
const view = (t) => evlmView(t);
const errors = (v) => [...v.problems.syntax, ...v.problems.validation.filter((i) => i.severity === 'error'), ...v.problems.engine].map((i) => i.code);
const run = async (t) => { const v = view(t); assert.deepEqual(errors(v), []); return Array.from((await runModel(v.model, {}, {loader})).signals.out); };
const r2 = (a) => a.map((x) => Math.round(x * 1e6) / 1e6);

test('enable com hold/hold: o integrador para, as saídas ficam e, religado, retoma sem integrar o período suspenso', async () => {
  const y = await run(text());
  assert.ok(Math.abs(y[29] - 2.9) < 1e-9);
  for (let k = 30; k < 60; k++) assert.equal(y[k], y[29], `k=${k}`);   // kept while off
  assert.ok(Math.abs(y[61] - (y[59] + 0.2)) < 1e-9, `${y[59]} ${y[61]}`);   // takes up where it stopped
});

test('sem enable o subsistema integra o tempo todo (o comportamento de antes não muda)', async () => {
  const y = await run(text({port: '', conn: ''}));
  assert.ok(Math.abs(y.at(-1) - 0.1 * (y.length - 1)) < 1e-6);
});

test('outputs=reset: a saída vale 0 enquanto desligado; o estado continua (states=hold)', async () => {
  const y = await run(text({port: 'en = enable(outputs=reset, states=hold)'}));
  assert.deepEqual(r2(y.slice(30, 60)), new Array(30).fill(0));
  assert.ok(Math.abs(y[61] - 3.1) < 1e-6, `${y[61]}`);   // the state was kept: 2.9 + 2 steps
});

test('states=reset: ao religar o integrador recomeça do valor inicial; outputs=hold mantém a saída enquanto desligado', async () => {
  const y = await run(text({port: 'en = enable(outputs=hold, states=reset)'}));
  assert.ok(Math.abs(y[45] - 2.9) < 1e-9);
  assert.ok(y[61] < 0.5, `${y[61]}`);   // started again from 0
  assert.ok(Math.abs(y[61] - 0.15) < 1e-6, `${y[61]}`);   // the same two steps of the first run after a reset (tustin: 0.05 + 0.1)
});

test('enable não conectado: o subsistema fica sempre habilitado', async () => {
  const y = await run(text({conn: ''}));
  assert.ok(Math.abs(y.at(-1) - 0.1 * (y.length - 1)) < 1e-6);
});

test('o texto impresso do modelo mantém enable(outputs=, states=) e volta igual', () => {
  const v = view(text({port: 'en = enable(outputs=reset, states=reset)'}));
  assert.deepEqual(subControls(v.model.submodels.acc).enable, {port: 'en', outputs: 'reset', states: 'reset'});
  const {text: out} = printEvlmModel(v.model);
  assert.match(out, /en = enable\(outputs=reset, states=reset\)/);
  const again = view(out);
  assert.deepEqual(errors(again), []);
  assert.deepEqual(subControls(again.model.submodels.acc).enable, {port: 'en', outputs: 'reset', states: 'reset'});
});

test('recusa, com o nome do bloco, o que o enable ainda não segura: componente físico, relógio próprio e integração de vários estágios', async () => {
  const phys = view(text({inner: 'I1 = integrator(u=u, y=y)\n      V1 = vdc(p=a, n=gnd, V=1)\n      R1 = resistor(p=a, n=gnd, R=1)'}));
  await assert.rejects(() => runModel(phys.model, {}, {loader}), /\((vdc|resistor)\).*físico/);
  const clk = view(text({inner: 'T1 = timer(u=u, y=y)'}));
  await assert.rejects(() => runModel(clk.model, {}, {loader}), /T1 \(timer\).*relógio/);
  const ms = view(text({sim: "dt=1e-4, integration='rk4'"}));
  await assert.rejects(() => runModel(ms.model, {}, {loader}), /I1 \(integrator\).*vários estágios/);
});

test('enable com valor de modo inválido dá erro claro', async () => {
  const v = view(text({port: 'en = enable(outputs=freeze, states=hold)'}));
  await assert.rejects(() => runModel(v.model, {}, {loader}), /enable\.outputs deve ser 'hold' ou 'reset'/);
});

test('subsistemas aninhados: o de dentro só roda com os dois habilitados', async () => {
  const t = `evlm 1
model m
  simulation = transient(tStop=0.009, dt=1e-4, decimation=1)
  netlist
    K1 = constant(y=u1, value=1000)
    E1 = step(y=e1, t0=0.003, before=1, after=0)
    E2 = step(y=e2, t0=0.006, before=1, after=0)
    S = outer(u=u1, en=e1, y=out, en2=e2)
    P1 = probe(u=out, name='out')
  end
  model outer
    ports
      u = input()
      en = enable()
      en2 = input()
      y = output()
    end
    netlist
      S2 = inner(u=u, en=en2, y=y)
    end
  end
  model inner
    ports
      u = input()
      en = enable()
      y = output()
    end
    netlist
      I1 = integrator(u=u, y=y)
    end
  end
end
`;
  const y = await run(t);
  assert.ok(Math.abs(y[29] - 2.9) < 1e-9);
  for (let k = 30; k < y.length; k++) assert.equal(y[k], y[29]);   // the outer gate is off from 3 ms on, and it wins over the inner one (on until 6 ms, then off)
});

test('discreto: o bloco amostrado só avança nos instantes da sua grade que caem no período habilitado, sem recuperar os perdidos', async () => {
  const on = await run(text({inner: 'I1 = dintegrator(u=u, y=y, Ts=1e-3)', conn: 'en=e1, '}));
  const all = await run(text({inner: 'I1 = dintegrator(u=u, y=y, Ts=1e-3)', conn: ''}));
  assert.deepEqual(all, Array.from({length: all.length}, (_, k) => 1000 * k));   // one step of 1000 per tick of 1 ms
  assert.deepEqual(on, [0, 1000, 2000, ...new Array(all.length - 3).fill(2000)]);   // off from 3 ms: kept, and the lost ticks are not caught up
});

test('uma saída ligada direto à entrada (alias) ou produzida fora do subsistema é recusada: não há bloco dentro dele para reter ou zerar', async () => {
  const alias = view(text({port: 'en = enable(outputs=hold, states=hold)', inner: 'I1 = integrator(u=u, y=z)'}).replace('      y = output()', '      y = output(net=u)'));
  await assert.rejects(() => runModel(alias.model, {}, {loader}), /saída 'y' de S\/ vem direto de uma entrada ou de fora/);
});

test('a retenção guarda o valor do passo aceito: uma avaliação provisória (seca, por estágio ou antecipada) não entra na memória', () => {
  const sig = (...v) => Float64Array.from(v), en = sig(1), out = sig(0), ins = [sig(5)];
  const outs = [out];
  const W = gateBlock({output: (s, i, o) => { o[0][0] = s.v; }, update: () => {}, pure: true, breaks: () => []}, {gate: [{sig: 0, outputs: 'hold', states: 'hold'}]}, outs, [en], () => {});
  assert.equal(W.pure, undefined, 'não é puro: caminhos de previsão não o avaliam à frente');
  const st = {v: 1};
  W.output(st, ins, outs, {});            // accepted step: the output is 1
  W.update(st, ins, {});                  // committed
  st.v = 99; W.output(st, ins, outs, {dry: true});   // a provisional evaluation writes 99 and never commits
  en[0] = 0;                              // the gate goes off
  W.output(st, ins, outs, {});
  assert.equal(out[0], 1, 'retém o valor comprometido, não o provisório');
});

test('a saída condicionada não herda a taxa da entrada: o registro mostra o instante real da execução, e o integral confere com o gráfico', async () => {
  // constant 7 -> sampler 1 ms -> gain inside an enable subsystem; the enable pulses are off the 1 ms grid
  const t = `evlm 1
model m
  simulation = transient(tStop=0.004, dt=1e-4, decimation=1)
  netlist
    R = constant(y=src, value=7)
    D = sampler(u=src, y=ds, Ts=1e-3)
    CK = pulse(y=ck, v1=0, v2=1, td=0.0005, f=500, duty=0.25)
    S = acc(u=ds, en=ck, y=out)
    P1 = probe(u=out, name='out')
    I = integrator(u=out, y=z)
    P2 = probe(u=z, name='z')
  end
  model acc
    ports
      u = input()
      en = enable(outputs=reset, states=hold)
      y = output()
    end
    netlist
      G = gain(u=u, y=y, K=1)
    end
  end
end
`;
  const v = evlmView(t);
  assert.deepEqual(errors(v), []);
  const r = await runModel(v.model, {}, {loader});
  assert.equal(r.rates.out ?? null, null, 'the conditioned output is on the continuous grid');
  const out = Array.from(r.signals.out);
  assert.deepEqual(out.map((x) => Math.round(x)), [0, 0, 0, 0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].slice(0, out.length), 'the 0.5 ms pulses are recorded at their own instants');
  assert.ok(Math.abs(r.signals.z.at(-1) - 0.007) < 2e-3, `${r.signals.z.at(-1)}`);
});

test('bloco com relógio próprio e outputs=reset: o relógio interno fica (Ts), mas a saída não é um sinal discreto; a queda fora do tick aparece no instante', async () => {
  const t = `evlm 1
model m
  simulation = transient(tStop=0.004, dt=1e-4, decimation=1)
  netlist
    R = constant(y=src, value=7)
    E = step(y=en, t0=0.0005, before=1, after=0)
    S = acc(u=src, en=en, y=out)
    P1 = probe(u=out, name='out')
    I = integrator(u=out, y=z)
    P2 = probe(u=z, name='z')
  end
  model acc
    ports
      u = input()
      en = enable(outputs=reset, states=hold)
      y = output()
    end
    netlist
      D = sampler(u=u, y=y, Ts=1e-3)
    end
  end
end
`;
  const r = await runModel(evlmView(t).model, {}, {loader});
  assert.equal(r.rates.out ?? null, null, 'observable output on the continuous grid');
  const out = Array.from(r.signals.out);
  assert.deepEqual(out.slice(0, 7).map(Math.round), [7, 7, 7, 7, 7, 0, 0], 'the gate zeroes at 0.5 ms, not at the next tick');
  assert.ok(Math.abs(r.signals.z.at(-1) - 7 * 0.0005) < 5e-4, `${r.signals.z.at(-1)}`);   // trapezoidal integral of the 0.5 ms pulse
});

// inherited/auto/explicit clock inside enable(outputs=reset): the block keeps resolving its own clock, but its consumers read a continuous signal
const resetText = (inner, mode, down) => `evlm 1
model m
  simulation = transient(tStop=0.004, dt=1e-4, decimation=1)
  netlist
    R = constant(y=src, value=7)
    DS = sampler(u=src, y=ds, Ts=1e-3)
    E = step(y=en, t0=0.0015, before=1, after=0)
    S = acc(u=ds, en=en, y=out)
    ${down}
    P1 = probe(u=out, name='out')
    P2 = probe(u=z, name='z')
  end
  model acc
    ports
      u = input()
      en = enable(outputs=${mode}, states=hold)
      y = output()
    end
    netlist
      ${inner}
    end
  end
end
`;
test('outputs=reset: o relógio interno herdado resolve, mas o bloco a jusante com Ts herdado é recusado (com hold a herança continua)', async () => {
  const down = 'D2 = delay(u=out, y=z, Ts=-1, n=1)';
  for (const inner of ['G = delay(u=u, y=y, Ts=-1, n=1)', 'G = delay(u=u, y=y, Ts=1e-3, n=1)']) {
    await assert.rejects(() => runModel(evlmView(resetText(inner, 'reset', down)).model, {}, {loader}), /contínu/i, inner);
  }
  const keep = await runModel(evlmView(resetText('G = delay(u=u, y=y, Ts=-1, n=1)', 'hold', down)).model, {}, {loader});
  assert.deepEqual(keep.rates.z, {Ts: 1e-3, offset: 0}, 'com hold a herança é legítima');
  const own = await runModel(evlmView(resetText('G = delay(u=u, y=y, Ts=-1, n=1)', 'reset', 'D2 = delay(u=out, y=z, Ts=1e-3, n=1)')).model, {}, {loader});
  assert.deepEqual(own.rates.z, {Ts: 1e-3, offset: 0}, 'Ts explícito a jusante continua válido, e o relógio interno G herdou 1 ms');
});
