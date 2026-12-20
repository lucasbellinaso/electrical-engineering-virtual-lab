// Isolamento entre execuções do núcleo .evlm (assets/js/evlm/run.js), o mesmo que simulate() do EEVL Scripts usa: cada execução
// começa do estado inicial. Blocos `script` (estado `persistent` por bloco) e `simple_c` (estado em static) não levam nada de uma
// execução para a outra, mesmo com outros parâmetros no meio (A, B, A: a primeira e a terceira são iguais bit a bit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runEvlm } from '../assets/js/evlm/run.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { makeLoader } from './helpers/harness.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'evlm-isolation-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const run = (model, params) => runModel(model, params, { loader });
const wasmBytes = readFileSync(join(root, 'assets/vendor/wcc/1/cc.wasm'));
const sysroot = JSON.parse(readFileSync(join(root, 'assets/vendor/wcc/1/sysroot.json'), 'utf8'));
const compileC = (job) => compileWithWcc(job, { wasmBytes, sysroot });
// Um PI digital em C (estado em static) e em EEVL Scripts (estado em persistent), cada um numa carga RL (como em
// tests/evlm-programmable.test.mjs): se o integrador passasse de uma execução para a outra, a terceira sairia diferente da primeira.
const plant = (k, ctl) => `    V${k} = vcontrolled(p=a${k}, n=gnd, u=v${k})
    R${k} = resistor(p=a${k}, n=b${k}, R=2)
    AM${k} = ammeter(p=b${k}, n=c${k}, i=im${k})
    L${k} = inductor(p=c${k}, n=gnd, L=0.005)
    ${ctl}
    PI${k} = probe(u=im${k}, name='i${k}')`;
const TEXT = `evlm 1
model pi_lab
  parameters
    Kp = param(20, unit='V/A')
    Ki = param(4000, unit='V/(A s)')
    Tc = param(1e-4, unit='s')
  end
  netlist
    G = ground(p=gnd)
    REF = constant(y=r, value=5)
${plant(1, 'C1 = simple_c(inputs={iref: r, imeas: im1}, outputs={u: v1}, parameters={Kp: Kp, Ki: Ki}, Ts=Tc)')}
${plant(2, 'S2 = script(fn=pidig, inputs=[r, im2], outputs=[v2], args=[Kp, Ki, Ts], Ts=Tc)')}
  end
  simulation = transient(tStop=0.002, dt=1e-6, decimation=1)

  \`\`\`c C1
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

function sameRun(a, b, label) {
  assert.ok(a.ok && b.ok, label);
  assert.deepEqual(Object.keys(a.signals), Object.keys(b.signals), label);
  assert.deepEqual(a.t, b.t, `${label}: t`);
  for (const k of Object.keys(a.signals)) assert.deepEqual(a.signals[k], b.signals[k], `${label}: ${k}`);
  assert.deepEqual(a.times, b.times, `${label}: times`);
  assert.deepEqual(a.checks.map((c) => c.measured), b.checks.map((c) => c.measured), `${label}: checks`);
}

test('A, B, A: a primeira e a terceira execução são iguais bit a bit (static do C e persistent do script)', async () => {
  const a1 = await runEvlm(TEXT, { values: { Kp: 20 }, run, compileC });
  const b = await runEvlm(TEXT, { values: { Kp: 8 }, run, compileC });
  const a2 = await runEvlm(TEXT, { values: { Kp: 20 }, run, compileC });
  sameRun(a1, a2, 'pi_lab');
  for (const k of ['i1', 'i2']) assert.notDeepEqual(b.signals[k], a1.signals[k], `${k}: outro Kp muda a resposta`);
  assert.deepEqual(a1.parameters.Kp, 20);
  assert.deepEqual(b.parameters.Kp, 8);
});
