// Semantic validator of .evlm (assets/js/evlm/validate.js): the examples give no error; a model with each error of the table gives the right
// code, line and suggestion; requirements are evaluated with the default values; warnings W201 to W204; messages in three languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { validateEvlm, validateMessage } from '../assets/js/evlm/validate.js';
import { portSpecs, optionalPorts } from '../assets/js/fastsim/model.js';

const engine = { portSpecs, optionalPorts };
const EX = new URL('../docs/evlm/examples/', import.meta.url);
const examples = readdirSync(EX).filter((n) => n.endsWith('.evlm')).map((n) => [n, readFileSync(new URL(n, EX), 'utf8')]);

/** A small valid model; `edit(text)` returns a variant with one problem. */
const BASE = `evlm 1
model t
  parameters
    Vin = param(12, unit='V')
    R = param(10, unit='ohm')
  end
  netlist
    V1 = vdc(p=a, n=gnd, V=Vin)
    R1 = resistor(p=a, n=gnd, R=R)
    VM = voltmeter(p=a, n=gnd, v=va)
    G = gain(u=va, y=vb, K=2)
  end
  checks
    c1 = steady(vb, min=23, max=25)
  end
end
`;
const run = (text, opts = {}) => validateEvlm(text, { engine, ...opts });
const codes = (r) => r.issues.map((i) => i.code);
/** The only issue of a model, with code and line. */
function only(text, code, line, opts) {
  const r = run(text, opts);
  assert.deepEqual(codes(r), [code], JSON.stringify(r.issues.map((i) => `${i.code} ${i.line}: ${i.message}`)));
  if (line) assert.equal(r.issues[0].line, line);
  return r.issues[0];
}
const swap = (from, to) => { assert.ok(BASE.includes(from), from); return BASE.replace(from, to); };

test('the examples give no error (the future sketch only E114)', () => {
  for (const withEngine of [true, false]) {
    for (const [name, text] of examples) {
      const r = validateEvlm(text, withEngine ? { engine } : {});
      const errors = r.issues.filter((i) => i.severity === 'error').map((i) => `${i.code} ${i.line}: ${i.message}`);
      if (name.includes('futuro')) assert.deepEqual(r.issues.map((i) => i.code), ['E114'], name);
      else if (name === 'pll_lab.evlm') assert.deepEqual(r.issues.map((i) => i.code), ['W211'], name);   // the drawing of its symbol is not shown yet
      else assert.deepEqual(r.issues, [], `${name}: ${errors.join('; ')}`);
    }
  }
  assert.deepEqual(run(BASE).issues, []);
  const md = readFileSync(new URL('../docs/evlm/README.md', import.meta.url), 'utf8');
  const minimal = md.slice(md.indexOf('## 5. Exemplo mínimo completo')).split('````')[1].replace(/^\n/, '');
  assert.deepEqual(run(minimal).issues, [], 'exemplo mínimo do README');
});

test('E101 to E105: components, sections, pins and arguments', () => {
  let i = only(swap('R1 = resistor(', 'R1 = resistr('), 'E101', 9);
  assert.equal(i.params.did, 'resistor');
  assert.match(i.message, /resistr.*Você quis dizer resistor\?/);
  i = only(swap("    R = param(10, unit='ohm')\n", "    R = const(10, unit='ohm')\n"), 'E102', 5);
  assert.equal(i.params.target, 'constants');
  only(swap('    G = gain(', '    K = param(2)\n    G = gain('), 'E102', 11);
  only(swap('  checks\n', '  x = 3\n  checks\n'), 'E102', 13);
  i = only(swap('R1 = resistor(p=a, n=gnd, R=R)', 'R1 = resistor(p=a, R=R)'), 'E103', 9);
  assert.equal(i.params.pin, 'n');
  only(swap('G = gain(u=va, y=vb, K=2)', 'G = gain(u=2, y=vb, K=2)'), 'E103', 11);
  // pins the engine lets stay open (thermal pin of a MOSFET, command inputs of a latch) are not required
  assert.deepEqual(codes(run(swap('    G = gain(', '    Q1 = mosfet(d=a, s=gnd, g=vb)\n    LT = latch(q=q1)\n    G = gain('))), []);
  i = only(swap('R1 = resistor(p=a, n=gnd, R=R)', 'R1 = resistor(p=a, n=gnd, r=R)'), 'E104', 9);
  assert.equal(i.params.did, 'R');
  assert.match(i.params.available, /p, n, R/);
  only(swap('R1 = resistor(p=a, n=gnd, R=R)', 'R1 = resistor(a, gnd, R=R)'), 'E105', 9);
  only(swap('    VM = voltmeter(', '    R1 = capacitor(p=a, n=gnd, C=1e-6)\n    VM = voltmeter('), 'E105', 10);
  assert.deepEqual(codes(run(swap("Vin = param(12, unit='V')", "Vin = param(unit='V', 12)"))), ['E105']);
});

test('E106 to E111: names, signal nets, domains, vectors, reference, period', () => {
  let i = only(swap('K=2)', 'K=Vinn)'), 'E106', 11);
  assert.equal(i.params.did, 'Vin');
  i = only(swap('G = gain(u=va,', 'G = gain(u=vx,'), 'E106', 11);
  assert.equal(i.kind, 'noSource');
  only(swap('steady(vb,', 'steady(vbb,'), 'E106', 14);
  only(swap('    G = gain(u=va, y=vb, K=2)\n', '    G = gain(u=va, y=vb, K=2)\n    H = gain(u=va, y=vb, K=3)\n'), 'E107', 12);
  i = only(swap('G = gain(u=va, y=vb, K=2)', 'G = gain(u=a, y=vb, K=2)'), 'E108', 11);
  assert.match(i.message, /elétrica.*sinal/);
  const vec = BASE.replace('    G = gain(u=va, y=vb, K=2)\n', '    G = gain(u=va, y=vb, K=2)\n    T1 = constant(y=th, value=0)\n    P1 = abc2dq(abc=x3, theta=th, dq=dq1)\n    P2 = abc2dq(abc=x3, theta=dq1, dq=dq2)\n    X = constant(y=x3, value=[1 2 3])\n');
  only(vec, 'E109', 14);
  only(swap('R1 = resistor(p=a, n=gnd, R=R)', 'R1 = resistor(p=a, n=gnd, R=R)\n    R2 = resistor(p=f1, n=f2, R=R)\n    R3 = resistor(p=f1, n=f2, R=R)'), 'E110', 10);
  const sampled = BASE.replace('    G = gain(u=va, y=vb, K=2)\n', '    G = gain(u=va, y=vb, K=2)\n    Z = zoh(u=vb, y=vz, Ts=inherit)\n');
  only(sampled, 'E111', 12);
  assert.deepEqual(codes(run(sampled.replace('Z = zoh(u=vb, y=vz, Ts=inherit)', 'S = sampler(u=vb, y=vs, Ts=1e-3)\n    Z = zoh(u=vs, y=vz, Ts=inherit)'))), []);
});

test('structural counts are whole numbers; bus fields must exist', () => {
  const arr = BASE.replace("    R = param(10, unit='ohm')\n", "    R = param(10, unit='ohm')\n    N = param(3.5, structural=true)\n")
    .replace('    G = gain(u=va, y=vb, K=2)\n', '    G = gain(u=va, y=vb, K=2)\n    for k = 1:N\n      RL(k) = resistor(p=a, n=gnd, R=R)\n    end\n');
  const r = run(arr);
  assert.deepEqual(r.issues.map((i) => [i.code, i.kind, i.line]), [['E102', 'forNotInteger', 6], ['E102', 'forNotInteger', 13]]);
  assert.deepEqual(codes(run(arr.replace('param(3.5,', 'param(3,'))), []);
  const bus = BASE.replace('    G = gain(u=va, y=vb, K=2)\n', '    G = gain(u=va, y=vb, K=2)\n    M = bus(v=va, w=vb)\n    H = gain(u=M.vv, y=vc, K=1)\n');
  const i = only(bus, 'E106', 13);
  assert.equal(i.params.did, 'v');
  assert.deepEqual(codes(run(bus.replace('M.vv', 'M.v'))), []);
});

test('E117 limits and kinds; values given for a run', () => {
  only(swap("Vin = param(12, unit='V')", "Vin = param(12, unit='V', min=0, max=10)"), 'E117', 4);
  assert.deepEqual(codes(run(swap("Vin = param(12, unit='V')", "Vin = param(12, unit='V', min=0, max=100)"))), []);
  assert.deepEqual(codes(run(BASE, { values: { Vin: 5 } })), []);
  assert.deepEqual(run(BASE, { values: { Vin: true, Vx: 1 } }).issues.map((i) => [i.code, i.kind]), [['E106', 'unknownValue'], ['E117', 'wrongType']]);
});

test('E112 variants and E115 requirements', () => {
  const variants = BASE.replace("    R = param(10, unit='ohm')\n", "    R = param(10, unit='ohm')\n    mode = param('a', choices=['a', 'b'])\n")
    .replace('  checks\n', "  variants mode\n    case 'a'\n      netlist\n        R2 = resistor(p=a, n=gnd, R=R)\n      end\n  end\n  checks\n");
  const i = only(variants, 'E112', 14);
  assert.match(i.message, /'b'/);
  assert.deepEqual(codes(run(variants.replace("  end\n  checks", "    case 'b'\n      netlist\n        R2 = resistor(p=a, n=gnd, R=2*R)\n      end\n  end\n  checks"))), []);
  assert.deepEqual(run(variants.replace("case 'a'", "case 'c'")).issues.map((x) => [x.code, x.kind]), [['E112', 'variantMissing'], ['E112', 'variantUnknown']]);
  const req = BASE.replace('  netlist\n', "  requirements\n    r1 = require(Vin > 0, message='Vin positiva')\n    r2 = require(R < 5, message='R pequeno')\n    r3 = require(k > 1)\n  end\n  netlist\n");
  const r = run(req);
  assert.deepEqual(codes(r), ['E115', 'E106']);
  assert.deepEqual(r.requirements.map((q) => [q.name, q.ok]), [['r1', true], ['r2', false], ['r3', null]]);
  assert.match(r.issues[0].message, /R pequeno/);
});

test('warnings W201 to W204', () => {
  let i = only(swap("    R = param(10, unit='ohm')\n", "    R = param(10, unit='ohm')\n    Kp = param(3)\n"), 'W201', 6);
  assert.equal(i.severity, 'warning');
  only(swap('R1 = resistor(p=a, n=gnd, R=R)', 'R1 = resistor(p=a, n=gnd, R=R)\n    R2 = resistor(p=a, n=lonely, R=R)'), 'W202', 10);
  const similar = run(swap("    R = param(10, unit='ohm')\n", "    R = param(10, unit='ohm')\n    Vref = param(5)\n    Vrf = param(5)\n").replace('K=2)', 'K=Vref*Vrf)'));
  assert.deepEqual(codes(similar), ['W203']);
  const ccode = BASE.replace("    R = param(10, unit='ohm')\n", "    R = param(10, unit='ohm')\n    Kp = param(0.05)\n")
    .replace('    G = gain(u=va, y=vb, K=2)\n', '    G = simple_c(inputs={x: va}, outputs={y: vb}, parameters={Kp: Kp}, Ts=1e-4)\n')
    .replace(/end\n$/, '  ```c G\n  y = 0.05f*x;  /* Kp */\n  ```\nend\n');
  only(ccode, 'W204', 18);
});

test('pins that depend on parameters need the engine', () => {
  const sum = BASE.replace('G = gain(u=va, y=vb, K=2)', "G = sum(u1=va, u2=va, u3=va, y=vb, signs='+++')");
  assert.deepEqual(run(sum).issues, []);
  assert.deepEqual(codes(validateEvlm(sum, {})), []);
  only(sum.replace("signs='+++'", "signs='++'"), 'E104', 11);
});

test('syntax errors stop the semantic check; messages in three languages', () => {
  const r = run(BASE.replace('K=2', 'K=2k'));
  assert.deepEqual(codes(r), ['E113']);
  assert.equal(r.ok, false);
  const typo = swap('R1 = resistor(', 'R1 = resistr(');
  assert.match(run(typo, { lang: 'en' }).issues[0].message, /Unknown component: resistr\. Did you mean resistor\?/);
  assert.match(run(typo, { lang: 'es' }).issues[0].message, /Componente desconocido: resistr\. ¿Quiso decir resistor\?/);
  assert.equal(validateMessage('unused', { name: 'x' }, 'en'), 'x is declared and never used.');
});

/** Phasor domain (docs/evlm/FASORIAL.md): ports, size, representation, system settings and the checks of the nets. */
const PH = `evlm 1
model top
  system = power_system(f_nom=60, S_base=10e6, frame=synchronous, angle_ref=sub)
  ports
    abc = electrical(size=3)
  end
  netlist
    S = source(bus=sub)
    L = line(a=sub, b=b2)
    D = der(bus=b2)
  end
  model source
    ports
      bus = phasor(V_base=13.8e3)
    end
  end
  model line
    ports
      a = phasor(V_base=13.8e3)
      b = phasor(V_base=13.8e3)
    end
  end
  model der
    ports
      bus = phasor(V_base=13.8e3)
    end
  end
end
`;
const phSwap = (from, to) => { assert.ok(PH.includes(from), from); return PH.replace(from, to); };

test('phasor domain: ports with size and representation, system settings', () => {
  assert.deepEqual(run(PH).issues, []);
  const ports = `evlm 1\nmodel m\n  ports\n    abc = electrical(size=3)\n    grid = phasor()\n    buses = phasor(size=4)\n    grid_abc = phasor(size=3, representation='abc')\n    grid_seq = phasor(size=3, representation='012')\n    neg = phasor(representation=negative)\n  end\nend\n`;
  assert.deepEqual(run(ports).issues, [], 'size is independent of the representation: phasor(size=4) are four positive-sequence terminals');
  let i = only(phSwap('phasor(V_base=13.8e3)\n    end\n  end\n  model line', "phasor(V_base=13.8e3, representation='abd')\n    end\n  end\n  model line"), 'E106', 14);
  assert.equal(i.params.did, 'abc');
  only(phSwap("abc = electrical(size=3)", "abc = phasor(size=2, representation='012')"), 'E118', 5);
  only(phSwap("abc = electrical(size=3)", 'abc = electrical(size=1.5)'), 'E117', 5);
  only(phSwap('S_base=10e6', 'S_base=0'), 'E117', 3);
  i = only(phSwap('frame=synchronous', 'frame=rotating'), 'E106', 3);
  assert.match(i.message, /synchronous/);
  only(phSwap('angle_ref=sub', 'angle_ref=nowhere'), 'E106', 3);
  only(phSwap('  model der\n    ports', '  model der\n    system = power_system(f_nom=50)\n    ports'), 'E102', 24);
});

test('phasor domain: a phasor port does not join an instantaneous electrical one; size, representation and base voltage must agree', () => {
  let i = only(phSwap('D = der(bus=b2)', 'D = der(bus=b2)\n    R1 = resistor(p=b2, n=gnd, R=1)'), 'E108', 11);
  assert.match(i.message, /fasorial.*elétrica instantânea/);
  assert.match(run(phSwap('D = der(bus=b2)', 'D = der(bus=b2)\n    R1 = resistor(p=b2, n=gnd, R=1)'), { lang: 'en' }).issues[0].message, /phasor port \(L\.b\).*instantaneous electrical port \(R1\.p\)/);
  i = only(phSwap('      bus = phasor(V_base=13.8e3)\n    end\n  end\nend', '      bus = phasor(size=3, V_base=13.8e3)\n    end\n  end\nend'), 'E118', 10);
  assert.deepEqual([i.kind, i.params.a, i.params.b], ['sizeMismatch', 1, 3]);
  i = only(phSwap('      bus = phasor(V_base=13.8e3)\n    end\n  end\nend', "      bus = phasor(representation=negative, V_base=13.8e3)\n    end\n  end\nend"), 'E118', 10);
  assert.deepEqual([i.kind, i.params.a, i.params.b], ['representationMismatch', 'positive', 'negative']);
  i = only(phSwap('      bus = phasor(V_base=13.8e3)\n    end\n  end\nend', '      bus = phasor(V_base=380)\n    end\n  end\nend'), 'W207', 10);
  assert.equal(i.severity, 'warning');
  // a sized electrical port joined to a one-terminal pin of the catalog
  only(BASE.replace('model t\n', 'model t\n  ports\n    a = electrical(size=3)\n  end\n'), 'E118');
});

test('a wire can end on a pin of one instance of an array: S(2).p', () => {
  const text = readFileSync(new URL('buck_interleaved.evlm', EX), 'utf8').replace('  simulation =', '  layout\n    S(2) = place(x=100, y=40)\n  end\n  wires\n    W1 = wire(S(2).n, IND(2).p, via=[1 2])\n  end\n  simulation =');
  assert.deepEqual(codes(run(text)), []);
  const i = only(text.replace('wire(S(2).n,', 'wire(S(2).q,'), 'E106');
  assert.match(i.message, /S não tem o pino q\. Você quis dizer p\?|S não tem o pino q/);
  only(text.replace('wire(S(2).n,', 'wire(SS(2).n,'), 'E106');
  // a script's pins u1.. and y1.. follow its inputs and outputs lists
  const pll = readFileSync(new URL('pll_lab.evlm', EX), 'utf8').replace(/\nend\n$/, '\n  wires\n    W1 = wire(CTL.y3, CTL.u1)\n  end\nend\n');
  assert.deepEqual(codes(run(pll)), ['W211']);
});

test('system with another call is reported, not a crash', () => {
  const r = run(PH.replace('power_system(f_nom=60, S_base=10e6, frame=synchronous, angle_ref=sub)', 'bogus(f_nom=60)'));
  assert.deepEqual(codes(r), ['E102']);
});
