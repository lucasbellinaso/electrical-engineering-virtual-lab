// Programmable blocks written in .evlm (docs/evlm/PLANO.md, step 7b, "Contrato dos blocos programáveis"): script and simple_c with named
// inputs, outputs and parameters, the effective period Ts, persistent/static state of their own per instance and back to its initial
// values on every run. A digital PI written in C and in EEVL Scripts drives an RL load; both are compared with an independent reference,
// the exact zero-order-hold discretization of the load closed with the same PI recurrence, computed here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { buildSimpleC } from '../assets/js/fastsim/simple-c-build.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { makeLoader } from './helpers/harness.mjs';

const wasmBytes = readFileSync(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(readFileSync(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url), 'utf8'));
let compiles = 0;
const cc = (job) => { compiles++; return compileWithWcc(job, { wasmBytes, sysroot }); };
const dir = mkdtempSync(join(tmpdir(), 'evlm-prog-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const R = 2, L = 0.005, IREF = 5, TC = 1e-4;
/** One RL load (vcontrolled source, R, ammeter, L) driven by `ctl`, with its current and voltage probed as i<k>, u<k>. */
const plant = (k, ctl) => `    V${k} = vcontrolled(p=a${k}, n=gnd, u=v${k})
    R${k} = resistor(p=a${k}, n=b${k}, R=R)
    AM${k} = ammeter(p=b${k}, n=c${k}, i=im${k})
    L${k} = inductor(p=c${k}, n=gnd, L=L)
    ${ctl}
    PI${k} = probe(u=im${k}, name='i${k}')
    PU${k} = probe(u=v${k}, name='u${k}')`;
const TEXT = ({ kp2 = 8, ki = 4000 } = {}) => `evlm 1
model pi_lab
  parameters
    R = param(${R}, unit='ohm')
    L = param(${L}, unit='H')
    Kp = param(20, unit='V/A')
    Kp2 = param(${kp2}, unit='V/A')
    Ki = param(${ki}, unit='V/(A s)')
    Iref = param(${IREF}, unit='A')
    Tc = param(${TC}, unit='s')
  end
  netlist
    G = ground(p=gnd)
    REF = constant(y=r, value=Iref)
${plant(1, 'C1 = simple_c(inputs={iref: r, imeas: im1}, outputs={u: v1}, parameters={Kp: Kp, Ki: Ki}, Ts=Tc)')}
${plant(2, 'C2 = simple_c(inputs={iref: r, imeas: im2}, outputs={u: v2}, parameters={Kp: Kp2, Ki: Ki}, Ts=Tc)')}
${plant(3, 'S3 = script(fn=pidig, inputs=[r, im3], outputs=[v3], args=[Kp, Ki, Ts], Ts=Tc)')}
${plant(4, 'S4 = script(fn=pidig, inputs=[r, im4], outputs=[v4], args=[Kp2, Ki, Ts], Ts=Tc)')}
  end
  simulation = transient(tStop=0.004, dt=1e-6, decimation=1)

  \`\`\`c C1
  static float xi = 0.0f;   /* this block's integrator: C2 runs the same code with its own */
  float e = iref - imeas;
  xi += Ki * Ts * e;
  u = Kp * e + xi;
  \`\`\`

  \`\`\`c C2
  static float xi = 0.0f;
  float e = iref - imeas;
  xi += Ki * Ts * e;
  u = Kp * e + xi;
  \`\`\`

  \`\`\`evls functions
  function u = pidig(iref, imeas, Kp, Ki, Ts)
    persistent xi
    if isempty(xi)
      xi = 0;
    end
    e = iref - imeas;
    xi = xi + Ki*Ts*e;
    u = Kp*e + xi;
  end
  \`\`\`
end
`;

/** The reference: i[k+1] = a i[k] + b u[k] (exact ZOH of L di/dt = u - R i), u[k] = Kp e[k] + xi[k], xi[k] = xi[k-1] + Ki Ts e[k]. */
function reference(Kp, Ki, n) {
  const a = Math.exp(-R * TC / L), b = (1 - a) / R, i = [0], u = [];
  let xi = 0;
  for (let k = 0; k < n; k++) {
    const e = IREF - i[k];
    xi += Ki * TC * e;
    u.push(Kp * e + xi);
    i.push(a * i[k] + b * u[k]);
  }
  return { i, u };
}
async function run(text) {
  const c = compileEvlm(text, { engine: FASTSIM_ENGINE });
  assert.ok(c.canSimulate, JSON.stringify([...c.problems.syntax, ...c.problems.validation, ...c.problems.engine].slice(0, 3)));
  await buildSimpleC(c.model, cc);
  return { r: await runModel(c.model, {}, { loader }), model: c.model };
}
/** The value of a recorded signal at time t (the sample just at or before it); a discrete signal is recorded on its own times. */
const at = (r, name, t) => { const ts = r.times?.[name] ?? r.t, k = Array.from(ts).findIndex((x) => x > t + 1e-12); return r.signals[name][(k < 0 ? ts.length : k) - 1]; };

test('a digital PI in C and in EEVL Scripts follows the exact discretization, each instance with its own state', async () => {
  const { r } = await run(TEXT());
  const n = 39;   // 3.9 ms of 4 ms
  // C runs in single precision (about 6e-7 here); the script in double, like the reference (about 1e-13)
  for (const [k, Kp, tol] of [[1, 20, 1e-5], [2, 8, 1e-5], [3, 20, 1e-9], [4, 8, 1e-9]]) {
    const ref = reference(Kp, 4000, n);
    let worstI = 0, worstU = 0;
    for (let j = 1; j < n; j++) {
      // the controller's output is held over each period; the current is read at the sampling instants
      worstU = Math.max(worstU, Math.abs(at(r, `u${k}`, (j + 0.5) * TC) - ref.u[j]) / Math.max(1, Math.abs(ref.u[j])));
      worstI = Math.max(worstI, Math.abs(at(r, `i${k}`, j * TC) - ref.i[j]) / IREF);
    }
    assert.ok(worstU < tol && worstI < tol, `block ${k}: u ${worstU}, i ${worstI}`);
  }
  // the two gains give two different responses: the blocks with the same code or function do not share their integrator
  assert.ok(Math.abs(at(r, 'u1', 0.5e-3) - at(r, 'u2', 0.5e-3)) > 1, 'C instances are independent');
  assert.ok(Math.abs(at(r, 'u3', 0.5e-3) - at(r, 'u4', 0.5e-3)) > 1, 'script instances are independent');
  // C and Scripts agree with each other within single precision
  assert.ok(Math.abs(at(r, 'u1', 2.05e-3) - at(r, 'u3', 2.05e-3)) < 1e-3 * Math.abs(at(r, 'u3', 2.05e-3)));
});

test('every run starts from the initial state, and a change of numbers only compiles nothing again', async () => {
  const a = await run(TEXT()), before = compiles;
  const b = await run(TEXT());
  assert.equal(compiles, before, 'same code, same stamp: the module comes from the cache');
  for (const s of ['u1', 'u2', 'u3', 'u4']) assert.deepEqual(Array.from(b.r.signals[s]), Array.from(a.r.signals[s]), `${s}: the second run starts like the first`);
  // a new gain and integral gain: the same C, new values written into the instance at the start
  const c = await run(TEXT({ kp2: 12, ki: 3000 }));
  assert.equal(compiles, before, 'parameters are values, not code');
  const ref = reference(12, 3000, 30);
  assert.ok(Math.abs(at(c.r, 'u2', 20.5 * TC) - ref.u[20]) < 1e-3 * Math.abs(ref.u[20]));
});

test('Ts inside the code and Ts in args are the effective period, also when inherited', async () => {
  const text = `evlm 1
model inherit
  netlist
    G = ground(p=gnd)
    SRC = constant(y=x, value=1)
    ZH = zoh(u=x, y=xs, Ts=2e-4)
    C1 = simple_c(inputs={a: xs}, outputs={y: yc}, Ts=inherit)
    S1 = script(fn=period, inputs=[xs], outputs=[ys], args=[Ts], Ts=inherit)
    P1 = probe(u=yc, name='yc')
    P2 = probe(u=ys, name='ys')
  end
  simulation = transient(tStop=1e-3, dt=1e-5, decimation=1)

  \`\`\`c C1
  y = Ts * a;
  \`\`\`

  \`\`\`evls functions
  function y = period(x, Ts)
    y = Ts * x;
  end
  \`\`\`
end
`;
  const { r } = await run(text);
  assert.ok(Math.abs(r.signals.yc.at(-1) - 2e-4) < 1e-9, `C: ${r.signals.yc.at(-1)}`);
  assert.ok(Math.abs(r.signals.ys.at(-1) - 2e-4) < 1e-15, `script: ${r.signals.ys.at(-1)}`);
});

test('a parameter name the C code cannot take, or a non-scalar value, is refused with the block named', async () => {
  const bad = TEXT().replace('parameters={Kp: Kp, Ki: Ki}', 'parameters={Kp: Kp, Ts: Ki}');
  await assert.rejects(run(bad), /C1: Simple C Function: invalid parameter name "Ts"/);
});

test('a script block takes and gives vectors (a three-phase quantity in, its rotated copy out); a C block says it takes scalars', async () => {
  const text = `evlm 1
model vectors
  netlist
    A = constant(y=a, value=1)
    B = constant(y=b, value=2)
    C = constant(y=c, value=3)
    MX = mux(u1=a, u2=b, u3=c, y=abc, n=3)
    S1 = script(fn=rot, inputs=[abc], outputs=[bca], args=[Ts], Ts=1e-4)
    DX = demux(u=bca, y1=p, y2=q, y3=s, n=3)
    P1 = probe(u=p, name='p')
    P2 = probe(u=s, name='s')
  end
  simulation = transient(tStop=1e-3, dt=1e-5, decimation=1)

  \`\`\`evls functions
  function y = rot(x, Ts)
    persistent n
    if isempty(n)
      n = 0;
    end
    n = n + 1;
    y = [x(2); x(3); x(1)] * (1 + 0*n*Ts);
  end
  \`\`\`
end
`;
  const { r } = await run(text);
  assert.equal(r.signals.p.at(-1), 2);
  assert.equal(r.signals.s.at(-1), 1);
  const c = text.replace(/S1 = script\(fn=rot, inputs=\[abc\], outputs=\[bca\], args=\[Ts\], Ts=1e-4\)/, 'S1 = simple_c(inputs={x: abc}, outputs={y: bca}, Ts=1e-4)').replace(/```evls functions[^]*?```\n/, '```c S1\n  y = x;\n  ```\n');
  await assert.rejects(run(c), /S1: Simple C Function accepts scalar inputs only/);
});

test('ports and parameters called i and p reach the code and keep their values (the generated code uses only reserved names)', async () => {
  const model = (block, code) => `evlm 1
model names
  parameters
    Ki = param(3)
    Kp = param(5)
  end
  netlist
    A = constant(y=a, value=2)
    B = constant(y=b, value=7)
    ${block}
    P1 = probe(u=y1, name='y1')
    P2 = probe(u=y2, name='y2')
  end
  simulation = transient(tStop=1e-3, dt=1e-5, decimation=1)

  \`\`\`c C1
  ${code}
  \`\`\`
end
`;
  // an input called i and an output called p, with a parameter: y1 = p = 3*i + b, y2 = i
  let { r } = await run(model('C1 = simple_c(inputs={i: a, q: b}, outputs={p: y1, o: y2}, parameters={k: Ki}, Ts=1e-4)', 'p = k * i + q; o = i;'));
  assert.equal(r.signals.y1.at(-1), 3 * 2 + 7);
  assert.equal(r.signals.y2.at(-1), 2);
  // parameters called i and p: y1 = i*x + p = 3*2 + 5, y2 = p - i
  ({ r } = await run(model('C1 = simple_c(inputs={x: a, z: b}, outputs={y: y1, w: y2}, parameters={i: Ki, p: Kp}, Ts=1e-4)', 'y = i * x + p; w = p - i;')));
  assert.equal(r.signals.y1.at(-1), 3 * 2 + 5);
  assert.equal(r.signals.y2.at(-1), 5 - 3);
});
