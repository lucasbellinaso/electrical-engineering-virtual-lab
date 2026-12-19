// Structural expansion of .evlm into the simulator-independent IR (assets/js/evlm/expand.js): every example expands; the `for` unrolls
// with the structural values (default or given); `variants` keeps only the chosen case; pins become nets with endpoint kinds; the sample
// period of each block is resolved (discrete, inherited from its source, triggered); invalid models do not expand; the IR is plain JSON.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { expandEvlm, IR_FORMAT } from '../assets/js/evlm/expand.js';
import { portSpecs, optionalPorts } from '../assets/js/fastsim/model.js';

const engine = { portSpecs, optionalPorts };
const EX = new URL('../docs/evlm/examples/', import.meta.url);
const read = (n) => readFileSync(new URL(n, EX), 'utf8');
const rootOf = (r) => r.ir.models[r.ir.root];

test('every example expands into plain JSON', () => {
  for (const n of readdirSync(EX).filter((x) => x.endsWith('.evlm'))) {
    const r = expandEvlm(read(n), { engine });
    assert.ok(r.ok, `${n}: ${r.errors.map((e) => e.message).join('; ')}`);
    assert.equal(r.ir.format, IR_FORMAT);
    assert.deepEqual(JSON.parse(JSON.stringify(r.ir)), r.ir, n);
  }
  assert.deepEqual(expandEvlm(read('supervisor_futuro.evlm')).ir.reserved, ['statemachine']);
});

test('for unrolls with the structural parameter, default or given', () => {
  const text = read('buck_interleaved.evlm');
  const four = rootOf(expandEvlm(text, { engine }));
  assert.equal(four.components.filter((c) => c.array === 'S').length, 4);
  const two = rootOf(expandEvlm(text, { engine, values: { N: 2 } }));
  assert.deepEqual(two.components.filter((c) => c.array).map((c) => c.name), ['CAR(1)', 'PWM(1)', 'S(1)', 'SL(1)', 'AM(1)', 'IND(1)', 'CAR(2)', 'PWM(2)', 'S(2)', 'SL(2)', 'AM(2)', 'IND(2)']);
  const car2 = two.components.find((c) => c.name === 'CAR(2)');
  assert.deepEqual(car2.pins.y, { net: 'c(2)', kind: 'out' });
  assert.deepEqual(car2.params.phase, { expr: '360*(2 - 1)/N', value: 180 });
  assert.deepEqual(two.nets['sw(2)'].endpoints.map((e) => `${e.component}.${e.pin}`), ['S(2).n', 'SL(2).p', 'AM(2).p']);
  assert.deepEqual(two.requirements.map((q) => q.ok), [true, true]);
});

test('variants keep only the case of the parameter value', () => {
  const text = read('pll_lab.evlm');
  const srf = rootOf(expandEvlm(text, { engine }));
  assert.deepEqual(srf.variants, { method: 'srf' });
  assert.equal(srf.components[0].fn, 'srf_pll');
  assert.match(srf.code.functions, /function \[th, f, lk\] = srf_pll/);
  assert.doesNotMatch(srf.code.functions, /dsogi_pll/);
  assert.deepEqual(srf.components[0].params.args.items.map((x) => x.expr), ['Kp', 'Ki', 'w0', 'Vpk', 'Ts']);
  const dsogi = rootOf(expandEvlm(text, { engine, values: { method: 'dsogi' } }));
  assert.equal(dsogi.components[0].fn, 'dsogi_pll');
  const { source, ...locked } = dsogi.ports.find((p) => p.name === 'locked');
  assert.deepEqual(locked, { name: 'locked', kind: 'out', net: 'locked', when: 'showLock', active: true });
  assert.equal(read('pll_lab.evlm').slice(...source.span).split('=')[0].trim(), 'locked');
});

test('nets, submodels, libraries, code and periods', () => {
  const r = expandEvlm(read('buck_isr.evlm'), { engine });
  const top = rootOf(r), isr = r.ir.models.isr;
  assert.equal(top.components.find((c) => c.name === 'X1').origin, 'library');
  assert.equal(top.libraries.conv, 'lib/conversores.evlm');
  const ISR = top.components.find((c) => c.name === 'ISR');
  assert.equal(ISR.origin, 'submodel');
  assert.deepEqual(ISR.pins.duty, { net: 'duty', kind: 'out' });
  assert.deepEqual(top.nets.tick.endpoints.map((e) => `${e.component}.${e.pin}:${e.kind}`), ['CAR.sync:out', 'ISR.sync:in']);
  assert.equal(top.components.find((c) => c.name === 'RX').disabled, true);
  assert.ok(!top.nets.vo.endpoints.some((e) => e.component === 'RX'), 'um componente desabilitado não liga nada');
  const pi = isr.components.find((c) => c.name === 'PI1');
  assert.deepEqual(pi.period, { kind: 'triggered' });
  assert.match(pi.code, /d = Kp \* e \+ xi;/);
  assert.deepEqual(pi.lists.inputs, [{ name: 'vo', net: 'adc', kind: 'in' }, { name: 'vref', net: 'ref', kind: 'in' }]);
  assert.match(top.code.files['limit.c'], /float limit\(float x\)/);
  assert.equal(top.simulation.type, 'transient');
  assert.equal(top.analysis.input, 'REF.y');
  assert.deepEqual({ ...top.checks[3], source: undefined }, { source: undefined, name: 'c4', type: 'mean', signal: 'duty', target: { expr: 'Vref/Vdc', value: 0.25 }, tol: 0.1, after: 5e-3, label: 'Razão cíclica perto de Vref/Vdc' });
  assert.equal(top.checks[3].source.line, 55, 'a check knows its line (the page marks it there)');

  const sampled = `evlm 1
model rates
  parameters
    T = param(1e-3)
  end
  netlist
    V = constant(y=u, value=1)
    S = sampler(u=u, y=us, Ts=T)
    Z = zoh(u=us, y=uz, Ts=inherit)
  end
end
`;
  const m = rootOf(expandEvlm(sampled, { engine }));
  assert.deepEqual(m.components.find((c) => c.name === 'S').period, { kind: 'discrete', Ts: 1e-3 });
  assert.deepEqual(m.components.find((c) => c.name === 'Z').period, { kind: 'discrete', Ts: 1e-3, inherited: true });
});

test('a model with errors does not expand', () => {
  const r = expandEvlm('evlm 1\nmodel m\n  netlist\n    R1 = resistr(p=a, n=gnd)\n  end\nend\n');
  assert.equal(r.ok, false);
  assert.equal(r.ir, null);
  assert.deepEqual(r.errors.map((e) => e.code), ['E101']);
});

test('values given for the run are validated like the defaults', () => {
  const buck = read('buck_interleaved.evlm'), pll = read('pll_lab.evlm');
  const errs = (text, values) => { const r = expandEvlm(text, { engine, values }); return r.ok ? [] : r.errors.map((e) => [e.code, e.kind]); };
  assert.deepEqual(errs(buck, { N: 2 }), []);
  assert.deepEqual(errs(buck, { N: 3.5 }), [['E102', 'forNotInteger'], ['E102', 'forNotInteger']]);
  assert.deepEqual(errs(buck, { N: 20 }), [['E117', 'outOfRange']]);
  assert.deepEqual(errs(buck, { N: 'four' }), [['E117', 'wrongType']]);
  assert.deepEqual(errs(buck, { D: 1.5 }), [['E115', 'requirementFailed'], ['E117', 'outOfRange']]);
  const unknown = expandEvlm(buck, { engine, values: { Nn: 3 } });
  assert.deepEqual(unknown.errors.map((e) => [e.code, e.kind, e.params.did]), [['E106', 'unknownValue', 'N']]);
  assert.deepEqual(errs(pll, { method: 'inexistente' }), [['E106', 'badChoice']]);
  assert.deepEqual(errs(pll, { method: 'dsogi' }), []);
});

test('an inherited period from several discrete sources: the smallest, with a warning', () => {
  const model = (tb) => `evlm 1
model rates
  netlist
    V = constant(y=u, value=1)
    A = sampler(u=u, y=ua, Ts=1e-4)
    B = sampler(u=u, y=ub, Ts=${tb})
    S = script(fn=f, inputs=[ua, ub], outputs=[y], Ts=inherit)
  end
  \`\`\`evls functions
  function y = f(a, b, t)
    y = a + b;
  end
  \`\`\`
end
`;
  const at = (tb) => { const r = expandEvlm(model(tb), { engine }); return [rootOf(r).components.find((c) => c.name === 'S').period, r.issues.map((i) => [i.code, i.line])]; };
  assert.deepEqual(at('1e-4'), [{ kind: 'discrete', Ts: 1e-4, inherited: true }, []]);
  assert.deepEqual(at('2e-4'), [{ kind: 'discrete', Ts: 1e-4, inherited: true, from: [1e-4, 2e-4] }, [['W205', 7]]]);
  const [p, w] = at('1.5e-4');
  assert.deepEqual([p.Ts, w], [1e-4, [['W206', 7]]]);
  assert.match(expandEvlm(model('1.5e-4'), { engine, lang: 'en' }).issues[0].message, /not whole multiples \(0\.0001 s, 0\.00015 s\)/);
});

test('phasor domain in the IR: port kind ph, size, representation, base voltage, net domain and system settings', () => {
  const r = expandEvlm(read('geracao_distribuida.evlm'));
  assert.ok(r.ok, JSON.stringify(r.errors));
  const top = r.ir.models[r.ir.root];
  assert.deepEqual(top.system, { type: 'power_system', frame: 'synchronous', f_nom: 60, S_base: 10e6, angle_ref: 'sub' });
  assert.equal(top.nets.b3.domain, 'ph');
  assert.deepEqual(top.nets.b3.endpoints.map((e) => e.kind), ['ph', 'ph', 'ph']);
  assert.deepEqual(r.ir.models.transformer.ports.map((p) => [p.name, p.kind, p.representation, p.V_base]), [['hv', 'ph', 'positive', 69e3], ['lv', 'ph', 'positive', 13.8e3]]);
  const t = expandEvlm("evlm 1\nmodel m\n  ports\n    g = phasor(size=3, representation='abc')\n    v = electrical(size=3)\n  end\n  netlist\n    U = u(bus=g)\n  end\n  model u\n    ports\n      bus = phasor(size=3, representation='abc')\n    end\n  end\nend\n");
  assert.ok(t.ok, JSON.stringify(t.errors));
  const m = t.ir.models.m;
  assert.deepEqual(m.ports.map((p) => [p.name, p.kind, p.size, p.representation]), [['g', 'ph', 3, 'abc'], ['v', 'e', 3, undefined]]);
  assert.deepEqual(m.components[0].pins.bus, { net: 'g', kind: 'ph', size: 3, representation: 'abc' });
  assert.equal(m.nets.v.domain, 'e');
});

test('tolerant expansion (the editor): errors of meaning still give an IR, a syntax error does not, nothing throws', () => {
  const text = read('buck_interleaved.evlm');
  const wrong = text.replace('R1 = resistor(p=vo, n=gnd, R=R)', 'R1 = resistr(p=vo, n=gnd, R=R)');
  assert.equal(expandEvlm(wrong).ir, null);
  const t = expandEvlm(wrong, { tolerant: true });
  assert.equal(t.ok, false);
  assert.ok(t.ir);
  const r1 = t.ir.models[t.ir.root].components.find((c) => c.name === 'R1');
  assert.deepEqual([r1.origin, r1.pins.p.net], ['unknown', 'vo']);
  assert.equal(expandEvlm(text.replace('C=C)', 'C='), { tolerant: true }).ir, null);
  // every line of every example broken in a few ways: never throws
  for (const n of readdirSync(EX).filter((x) => x.endsWith('.evlm'))) {
    const lines = read(n).split('\n');
    lines.forEach((l, i) => {
      for (const m of [l.replace(/=\s*(\w+)\(/, '= bogus('), l.replace(/(\w+)=(\w+)/, '$1=undefined_x'), '']) {
        if (m === l) continue;
        const copy = [...lines]; copy[i] = m;
        assert.doesNotThrow(() => expandEvlm(copy.join('\n'), { tolerant: true }), `${n}:${i + 1}`);
      }
    });
  }
});
