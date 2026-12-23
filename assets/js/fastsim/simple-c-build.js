// Compiling the Simple C blocks of a model before a run (docs/evlm/PLANO.md, "Contrato dos blocos programáveis"): a block whose stamp
// does not match its code, ports and parameter names is compiled from its source, with the compiler the caller gives (the page's
// worker compiler or, in Node, compileWithWcc). Same code, same stamp: the compiled module is taken from a cache, so a change of
// numbers only (a gain, a period) never compiles again. The module is the same for every instance; each run instantiates it anew.
import {simpleCSource, simpleCSignature, simpleCEntryPoints, simpleCDiagnostics, bytesToBase64} from './simple-c.js';
import {subKeyOf} from './submodel.js';

const cache = new Map();   // stamp -> base64 module
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/**
 * Every Simple C component that can run (the drawing and the netlist form alike): the ones of the model and of the definitions its instances reach. A disabled
 * component is out, and so is what only a disabled instance uses. A type is looked for as the engine does: in the submodels of the level, then in the outer ones.
 */
function* simpleCBlocks(model) {
  if (!isObj(model)) return;
  const seen = new Map(), found = new Set(), todo = [[model, []]];   // seen: definition -> the scopes it was read in
  while (todo.length) {
    const [m, outer] = todo.pop(), own = isObj(m.submodels) && Object.keys(m.submodels).length ? m.submodels : null;
    const libs = own ? [own, ...outer.filter((l) => l !== own)] : outer, before = seen.get(m) ?? [];
    if (before.some((x) => x.length === libs.length && x.every((l, i) => l === libs[i]))) continue;
    seen.set(m, [...before, libs]);
    for (const c of [...(m.diagram?.components ?? []), ...(m.netlist?.components ?? [])]) {
      if (!c || c.disabled === true) continue;
      if (c.type === 'simple_c') { if (isObj(c.params) && !found.has(c)) { found.add(c); yield c; } continue; }
      const key = subKeyOf(c.type) ?? c.type, def = libs.find((l) => Object.hasOwn(l, key))?.[key];
      if (isObj(def)) todo.push([def, libs]);
    }
  }
}
/**
 * Fills `cWasm` and `cStamp` of each Simple C block whose code changed (in place). `compile({files, entryPoints, noMain})` answers
 * {exitCode, wasm, stderr, stdout}. Returns the number of modules compiled; throws with the block's id and the line of its body.
 */
export async function buildSimpleC(model, compile) {
  let compiled = 0;
  for (const c of simpleCBlocks(model)) {
    const p = c.params, stamp = simpleCSignature(p.cSource ?? '', p.nin ?? 1, p.nout ?? 1, p.inNames, p.outNames, p.parNames);
    if (p.cWasm && p.cStamp === stamp) continue;
    let wasm = cache.get(stamp);
    if (!wasm) {
      let files;
      try { files = {'controller.c': simpleCSource(p.cSource ?? '', p.nin ?? 1, p.nout ?? 1, p.inNames, p.outNames, p.parNames)}; }
      catch (e) { throw new Error(`${c.id}: ${e.message}`); }
      const r = await compile({files, entryPoints: simpleCEntryPoints, noMain: true});
      if (r.exitCode !== 0 || !r.wasm) throw new Error(`${c.id}: ${simpleCDiagnostics(r.stderr || r.stdout || 'Compilation failed', p.cSource ?? '', p.nin ?? 1, p.nout ?? 1)}`);
      wasm = bytesToBase64(r.wasm);
      cache.set(stamp, wasm);
      compiled++;
    }
    p.cWasm = wasm; p.cStamp = stamp;
  }
  return compiled;
}
