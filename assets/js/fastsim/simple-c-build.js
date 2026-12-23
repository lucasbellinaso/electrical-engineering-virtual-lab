// Compiling the Simple C blocks of a model before a run (docs/evlm/PLANO.md, "Contrato dos blocos programáveis"): a block whose stamp
// does not match its code, ports and parameter names is compiled from its source, with the compiler the caller gives (the page's
// worker compiler or, in Node, compileWithWcc). Same code, same stamp: the compiled module is taken from a cache, so a change of
// numbers only (a gain, a period) never compiles again. The module is the same for every instance; each run instantiates it anew.
import {simpleCSource, simpleCSignature, simpleCEntryPoints, simpleCDiagnostics, bytesToBase64} from './simple-c.js';

const cache = new Map();   // stamp -> base64 module
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Every Simple C component of a model and of its submodels (the drawing and the netlist form alike). */
function* simpleCBlocks(model) {
  if (!isObj(model)) return;
  for (const c of [...(model.diagram?.components ?? []), ...(model.netlist?.components ?? [])]) if (c?.type === 'simple_c' && isObj(c.params) && c.disabled !== true) yield c;
  for (const s of Object.values(model.submodels ?? {})) yield* simpleCBlocks(s);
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
