// C8c: blocos com período próprio dentro do subsistema disparado: o disparo é o relógio deles; o Ts é um número escrito ou vem de uma origem cuja periodicidade se demonstra.
// A saída muda nas bordas aceitas e é gravada na grade contínua (retida), sem taxa periódica.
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
// a pulse of 5 kHz (period 10 steps of 20 us) drives the trigger; the input is a ramp of 1000/s
const text = ({inner = 'I = zoh(u=u, y=y, Ts=-1)', pulse = 'f=5000, duty=0.5', edge = 'rising', ports = '', conn = '', outside = '', sim = '', origin = null} = {}) => `evlm 1
model m
  simulation = transient(tStop=0.002, dt=2e-5, decimation=1${sim})
  netlist
    R = ramp(y=u1, slope=1000)
    ${origin ?? `P = pulse(y=clk, ${pulse})`}
    S = acc(u=u1, clk=clk, ${conn}y=out)
    P1 = probe(u=out, name='out')
    P2 = probe(u=clk, name='clk')${outside}
  end
  model acc
    ports
      u = input()
      clk = trigger(edge=${edge})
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
const steps = (a) => { const out = []; for (let i = 1; i < a.length; i++) if (a[i] !== a[i - 1]) out.push(i); return out; };   // the steps where a signal changes
/** The steps with an accepted edge of the recorded trigger signal (level 0.5). */
const edgesOf = (clk, edge) => { const out = []; for (let i = 1; i < clk.length; i++) { const was = clk[i - 1] > 0.5, is = clk[i] > 0.5; if (edge === 'both' ? was !== is : edge === 'falling' ? was && !is : !was && is) out.push(i); } return out; };

test('Ts = -1 herda 1/f de um pulse com uma borda por período; a saída muda só nas bordas aceitas e é gravada na grade, sem taxa periódica', async () => {
  const r = await run(text());
  assert.equal(r.rates.out ?? null, null, 'sem taxa periódica fictícia');
  const out = Array.from(r.signals.out), clk = Array.from(r.signals.clk);
  assert.equal(out.length, 101, 'gravada a cada passo dt (retida entre os disparos)');
  assert.deepEqual(steps(out), edgesOf(clk, 'rising'));
  const ref = await run(text({inner: 'I = zoh(u=u, y=y, Ts=2e-4)'}));
  assert.deepEqual(Array.from(r.signals.out), Array.from(ref.signals.out), 'herdado = o mesmo período escrito');
});

test('borda de descida, as duas bordas, runAtStart, enable e outro relógio fora da grade: cada execução aparece no passo da borda aceita', async () => {
  for (const [edge, pulse] of [['falling', 'f=5000, duty=0.25'], ['rising', 'f=5000, duty=0.25']]) {
    const r = await run(text({edge, pulse}));
    assert.deepEqual(steps(Array.from(r.signals.out)), edgesOf(Array.from(r.signals.clk), edge), `${edge}, duty 25%`);
  }
  const both = await run(text({edge: 'both', inner: 'I = zoh(u=u, y=y, Ts=1e-4)'}));
  const changes = steps(Array.from(both.signals.out));
  assert.deepEqual(changes, edgesOf(Array.from(both.signals.clk), 'both'));
  assert.ok(changes.length >= 18, 'duas execuções por período');
  const on = await run(text({ports: '      en = enable()\n', conn: 'en=e1, ', outside: '\n    E1 = step(y=e1, t0=0.001, before=1, after=0)'}));
  const oc = steps(Array.from(on.signals.out));
  assert.ok(oc.length >= 4 && oc.every((i) => i <= 50), `desligado a partir de 1 ms, nenhuma execução depois: ${oc}`);
  const free = await run(text({sim: ', switchingEvents=true', outside: '\n    SM = sampler(u=u1, y=sm, Ts=3.5e-5)\n    P3 = probe(u=sm, name=\'sm\')'}));
  assert.deepEqual(steps(Array.from(free.signals.out)), edgesOf(Array.from(free.signals.clk), 'rising'), 'um relógio desalinhado ao lado não muda as execuções');
  const start = await run(text({inner: 'I = zoh(u=u, y=y, Ts=1e-3)', pulse: 'f=5000, duty=0.5'}));
  assert.deepEqual(steps(Array.from(start.signals.out)), edgesOf(Array.from(start.signals.clk), 'rising'), 'Ts numérico diferente: as execuções continuam nas bordas');
});

test('Ts = -1 só herda quando a periodicidade se demonstra: duas bordas, duty 0 ou 1, disparos aninhados e origens sem período são recusados; o número escrito vale', async () => {
  const refuse = async (t, what) => { const v = evlmView(t); await assert.rejects(() => runModel(v.model, {}, {loader}), /I: Ts herdado dentro de subsistema disparado pede uma origem com período conhecido/, what); };
  await refuse(text({edge: 'both'}), 'edge=both: duas execuções por ciclo');
  await refuse(text({pulse: 'f=5000, duty=1'}), 'duty 100%: sem bordas');
  await refuse(text({pulse: 'f=5000, duty=0'}), 'duty 0%: sem bordas');
  await refuse(text({pulse: 'v1=0, v2=0.3, f=5000, duty=0.5'}), 'níveis do mesmo lado do limiar 0.5');
  await refuse(text({origin: "S2 = sine(y=w, amp=1, f=5000)\n    Z0 = constant(y=z0, value=0)\n    CP = compare(a=w, b=z0, y=clk, op='>')"}), 'comparador: sem período conhecido');
  const nested = evlmView(`evlm 1
model m
  simulation = transient(tStop=0.002, dt=2e-5, decimation=1)
  netlist
    R = ramp(y=u1, slope=1000)
    P = pulse(y=clk, f=5000, duty=0.5)
    S = outer(u=u1, clk=clk, y=out)
    P1 = probe(u=out, name='out')
  end
  model outer
    ports
      u = input()
      clk = trigger(edge=rising)
      y = output()
    end
    netlist
      X = inner(u=u, clk2=clk, y=y)
    end
  end
  model inner
    ports
      u = input()
      clk2 = trigger(edge=rising)
      y = output()
    end
    netlist
      I = zoh(u=u, y=y, Ts=-1)
    end
  end
end
`);
  await assert.rejects(() => runModel(nested.model, {}, {loader}), /S\/X\/I: Ts herdado dentro de subsistema disparado pede uma origem com período conhecido/, 'dois disparos acima do bloco: não é um relógio demonstrável');
  const logs = [];
  const ok = await run(text({origin: "S2 = sine(y=w, amp=1, f=5000)\n    Z0 = constant(y=z0, value=0)\n    CP = compare(a=w, b=z0, y=clk, op='>')", inner: 'I = zoh(u=u, y=y, Ts=2e-4)'}), logs);
  assert.equal(ok.rates.out ?? null, null);
  await run(text({inner: 'I = zoh(u=u, y=y, Ts=1e-3)'}), logs);
  assert.ok(logs.some((l) => /I: Ts=0.001 difere do período 0.0002 da origem do disparo/.test(String(l?.message ?? l))), JSON.stringify(logs).slice(0, 300));
});

test('PID e os outros blocos da lista precisam de Ts positivo (número ou herdado): contínuo (Ts = 0) é recusado em vez de integrar com dt', async () => {
  for (const ts of ['0', '-1']) {
    const t = text({inner: `C = pid(e=u, y=y, kind=pi, Kp=2, Ki=300, Ts=${ts})`, origin: "S2 = sine(y=w, amp=1, f=5000)\n    Z0 = constant(y=z0, value=0)\n    CP = compare(a=w, b=z0, y=clk, op='>')"});
    const v = evlmView(t);
    await assert.rejects(() => runModel(v.model, {}, {loader}), /C \(pid\) precisa de Ts positivo|C: Ts herdado dentro de subsistema disparado/, `Ts=${ts}`);
  }
  const zero = evlmView(text({inner: 'C = pid(e=u, y=y, kind=pi, Kp=2, Ki=300, Ts=0)'}));
  await assert.rejects(() => runModel(zero.model, {}, {loader}), /C \(pid\) precisa de Ts positivo/);
  const inherited = await run(text({inner: 'C = pid(e=u, y=y, kind=pi, Kp=2, Ki=300, Ts=-1)'}));
  const written = await run(text({inner: 'C = pid(e=u, y=y, kind=pi, Kp=2, Ki=300, Ts=2e-4)'}));
  assert.deepEqual(Array.from(inherited.signals.out), Array.from(written.signals.out));
});

test('o PI disparado dá, a cada borda, o mesmo valor que um PI com relógio próprio de mesmo período', async () => {
  const inside = await run(text({inner: 'C = pid(e=u, y=y, kind=pi, Kp=2, Ki=300, Ts=-1)'}));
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
  const a = Array.from(inside.signals.out), b = Array.from(outside.signals.out);   // b: only its samples, every 10 steps
  for (let k = 0; k < b.length; k++) assert.equal(a[10 * k], b[k], `amostra ${k}`);
});

test('quem lê a saída de um bloco com o disparo como relógio a vê como sinal contínuo: Ts = -1 depois dele é recusado; os blocos sem suporte continuam recusados com o nome', async () => {
  const v = evlmView(text({outside: '\n    D2 = delay(u=out, y=z, Ts=-1, n=1)\n    P3 = probe(u=z, name=\'z\')'}));
  await assert.rejects(() => runModel(v.model, {}, {loader}), /contínu/i);
  const rl = evlmView(text({inner: 'RL = relay(u=u, y=y, domain=discrete, Ts=2e-4)'}));
  await assert.rejects(() => runModel(rl.model, {}, {loader}), /RL \(relay\).*período próprio/);
});

test('o estimador do editor usa a origem do disparo: período demonstrável mostrado, origem não demonstrável "definida ao simular", saída vista a jusante como contínua; aviso para fase do pulso menor que dt', async () => {
  const {estimateInheritedTs} = await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const est = (t) => estimateInheritedTs(evlmView(t).model);
  const a = est(text());
  assert.deepEqual([a.get('S/I').Ts, a.get('S/I').offset, a.get('S/I').error], [2e-4, 0, undefined], 'um pulse periódico: 200 us, não o erro da entrada de dados');
  const cmp = "S2 = sine(y=w, amp=1, f=5000)\n    Z0 = constant(y=z0, value=0)\n    CP = compare(a=w, b=z0, y=clk, op='>')";
  const b = est(text({origin: cmp}));
  assert.equal(b.get('S/I').unknown, true, 'sem origem demonstrável: definido ao simular');
  assert.equal(b.get('S/I').error, undefined);
  assert.equal(est(text({edge: 'both'})).get('S/I').unknown, true, 'duas bordas: não é um relógio periódico');
  const down = est(text({outside: '\n    D2 = delay(u=out, y=z, Ts=-1, n=1)\n    P3 = probe(u=z, name=\'z\')'}));
  assert.equal(down.get('D2').error, 'continuous', 'a jusante a saída é contínua');
  const logs = [];
  await run(text({pulse: 'f=5000, duty=0.05', inner: 'I = zoh(u=u, y=y, Ts=2e-4)'}), logs);
  assert.ok(logs.some((l) => /P: uma fase do pulso que dispara o subsistema dura 0\.00001 s, menos que dt=0\.00002/.test(String(l?.message ?? l))), JSON.stringify(logs).slice(0, 400));
});
