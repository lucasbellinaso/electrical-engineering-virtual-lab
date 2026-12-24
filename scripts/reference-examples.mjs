// The official FastSim examples as a reference (docs/FAST-SIM.md, "Exemplos de referência"): the digest of each file and numbers of its simulation, in data/reference-examples.json.
// A test (tests/reference-examples.test.mjs) simulates them again and compares. An example does not change to hide a regression: a new content is a new version, with the reason,
// and the digest of the one before stays in its history (the file itself is in the Git history).
// Usage: node scripts/reference-examples.mjs                                         compares and says what differs
//        node scripts/reference-examples.mjs --update <id> --reason "por que mudou"   records the example as it is now
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXAMPLES } from '../experiments/fast-sim/examples.js';
import { checkModel } from '../experiments/fast-sim/model-core.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { resolveComponents, runModel } from '../assets/js/fastsim/runner.js';
import { solveRegionRms } from '../assets/js/fastsim/sep-rms.js';
import { regionsOfState } from '../assets/js/editor/region-component.js';
import { buildSimpleC } from '../assets/js/fastsim/simple-c-build.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { localDay } from '../assets/js/eevl-version.js';
import { makeLoader } from '../tests/helpers/harness.mjs';

const RMS_ONLY = new Set(['sep_shunt_current', 'sep_shunt_voltage', 'sep_phasor_meter']);
const at = (p) => new URL(`../${p}`, import.meta.url), FILE = at('data/reference-examples.json');
export const readReference = () => JSON.parse(readFileSync(FILE, 'utf8'));
export const exampleText = (ex) => readFileSync(at(`experiments/fast-sim/${ex.path}`), 'utf8').replace(/\r\n/g, '\n');
/** A signal with several components (a vector output) as one signal each: `dq(1)`, `dq(2)`. */
const columns = (name, v) => (typeof v[0] === 'object' ? Array.from(v, (c, i) => [`${name}(${i + 1})`, c]) : [[name, v]]);
/** Eight equal stretches of the simulation, the mean of each: the five numbers do not say when things happen, these do. A mean and not a sample, which would depend on one switching instant. */
const WINDOWS = 8;
function windows(v) {
  return Array.from({ length: WINDOWS }, (_, w) => { const from = Math.floor((w * v.length) / WINDOWS), to = Math.max(from + 1, Math.floor(((w + 1) * v.length) / WINDOWS)); let sum = 0; for (let i = from; i < to; i++) sum += Number(v[Math.min(i, v.length - 1)]); return Number((sum / (to - from)).toPrecision(10)); });
}
/** Five numbers of a signal and its means in time: enough to notice another behaviour, small enough to read in a diff. */
export function numbers(v) {
  let min = Infinity, max = -Infinity, sum = 0, square = 0; for (const y of v) { const x = Number(y); min = Math.min(min, x); max = Math.max(max, x); sum += x; square += x * x; }
  return { ...Object.fromEntries(Object.entries({ min, max, mean: sum / v.length, rms: Math.sqrt(square / v.length), last: Number(v[v.length - 1]) }).map(([k, x]) => [k, Number(x.toPrecision(10))])), windows: windows(v) };
}
/** Simulates an example as it opens and returns {points, signals: {name: {min, max, mean, rms, last, windows: [8 means]}}}. */
export async function measureExample(ex) {
  const text = exampleText(ex), r = checkModel(ex.format === 'text' ? createEvlmDocument(text).view.model : JSON.parse(text)); if (!r.ok) throw new Error(`${ex.id}: ${r.message}`);
  const model = structuredClone(r.model), loader = makeLoader(mkdtempSync(join(tmpdir(), 'reference-')));
  // an example that only the RMS dynamics of the SEP region simulates (phasor sources and meters have no time-domain model): its reference is the RMS run
  if ((model.diagram?.components ?? model.netlist?.components ?? []).some((c) => RMS_ONLY.has(c.type))) {
    const run = solveRegionRms(await resolveComponents(model, {}, { loader }), regionsOfState(model.diagram ?? model.netlist).regions[0], {});
    if (!run.ok) throw new Error(`${ex.id}: ${JSON.stringify(run.diagnostics.filter((d) => d.severity === 'error'))}`);
    return { points: run.time.length, signals: Object.fromEntries(Object.entries(run.signals).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, numbers(v)])) };
  }
  await buildSimpleC(model, (job) => compileWithWcc(job, { wasmBytes: readFileSync(at('assets/vendor/wcc/1/cc.wasm')), sysroot: JSON.parse(readFileSync(at('assets/vendor/wcc/1/sysroot.json'), 'utf8')) }));
  const result = await runModel(model, Object.fromEntries(Object.entries(model.parameters ?? {}).map(([k, p]) => [k, p.value])), { loader });
  return { points: result.t.length, signals: Object.fromEntries(Object.entries(result.signals).flatMap(([k, v]) => columns(k, v)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, numbers(v)])) };
}
/** The file, with each signal on one line. */
export const format = (all) => JSON.stringify(all, null, 1).replace(/\{\n\s+("min"[^}]*?)\n\s+\}/g, (_, t) => `{ ${t.replace(/\n\s+/g, ' ')} }`) + '\n';
/** What is not as recorded, one line each. The difference is against the size of the signal (its largest value), so that a mean near zero does not count as an error. */
export function compareExample(reference, now) {
  const out = []; if (reference.points !== now.points) out.push(`${now.points} points, ${reference.points} in the reference`);
  for (const k of new Set([...Object.keys(reference.signals), ...Object.keys(now.signals)])) {
    const a = reference.signals[k], b = now.signals[k]; if (!a || !b) { out.push(`${k}: ${a ? 'missing' : 'new'}`); continue; }
    const size = Math.max(Math.abs(a.min), Math.abs(a.max), 1e-12);
    const flat = ({ windows: w = [], ...rest }) => ({ ...rest, ...Object.fromEntries(w.map((x, i) => [`window ${i + 1}`, x])) }), x = flat(a), y = flat(b);
    for (const n of Object.keys(x)) if (!(Math.abs(x[n] - y[n]) <= reference.tolerance * size)) out.push(`${k}, ${n}: ${y[n]}, ${x[n]} in the reference`);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const option = (name) => { const i = process.argv.indexOf(name); return i < 0 ? '' : process.argv[i + 1] ?? ''; }, id = option('--update'), reason = option('--reason').trim(), all = readReference();
  if (process.argv.includes('--update')) {
    const ex = EXAMPLES.find((e) => e.id === id); if (!ex) throw new Error(`--update: one of ${EXAMPLES.map((e) => e.id).join(', ')}`); if (!reason) throw new Error('--reason: say why the example changed');
    const old = all.examples[id], sha256 = sha256Text(exampleText(ex)), version = (old?.version ?? 0) + 1;
    all.examples[id] = { version, sha256, tolerance: old?.tolerance ?? 1e-6, ...(await measureExample(ex)), history: [...(old?.history ?? []), { version, date: localDay(), sha256, reason }] };
    all.examples = Object.fromEntries(EXAMPLES.filter((e) => all.examples[e.id]).map((e) => [e.id, all.examples[e.id]]));
    writeFileSync(FILE, format(all)); console.log(`${id}: version ${version}`);
  } else for (const ex of EXAMPLES) {
    const r = all.examples[ex.id], t0 = Date.now(), out = !r ? ['not in the reference'] : [...(r.sha256 === sha256Text(exampleText(ex)) ? [] : ['the file changed']), ...compareExample(r, await measureExample(ex))];
    console.log(`${ex.id}: ${out.length ? out.join('; ') : 'ok'} (${Date.now() - t0} ms)`); if (out.length) process.exitCode = 1;
  }
}
