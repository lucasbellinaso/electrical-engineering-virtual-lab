// Simple C Function: source is the body of a discrete controller, with one Wasm instance per block.
const MAX_PORTS = 16;
function count(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PORTS) throw new Error(`Simple C Function: expected 1–${MAX_PORTS} ports`);
  return n;
}
const C_WORDS=new Set('auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while _Bool _Complex _Imaginary in out'.split(' '));
/** Custom port names: a comma-separated list, one entry per port in order; an empty entry (or a missing one) keeps the default `x1…` / `y1…`. Throws on an invalid list. */
export function simpleCNames(list, n, prefix, other=[]) {
  const raw=String(list ?? '').trim()==='' ? [] : String(list).split(',').map(x=>x.trim());
  if (raw.length>n) throw new Error(`Simple C Function: ${raw.length} names for ${n} ports`);
  const names=Array.from({length:n},(_,i)=>raw[i]||`${prefix}${i+1}`);
  for (const [i,name] of names.entries()) {
    if (!raw[i]) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name.startsWith('__') || C_WORDS.has(name)) throw new Error(`Simple C Function: invalid name "${name}"`);
    if (/^[xy][0-9]+$/.test(name) && name!==`${prefix}${i+1}`) throw new Error(`Simple C Function: "${name}" is reserved for another port`);
  }
  const all=[...names,...other];
  for (const name of names) if (all.indexOf(name)!==all.lastIndexOf(name)) throw new Error(`Simple C Function: duplicate name "${name}"`);
  return names;
}
const hasNames=(a,b)=>String(a ?? '').trim()!=='' || String(b ?? '').trim()!=='';
/** Names of the pins for the symbol: tolerant (an invalid list shows the defaults, the compiler reports the error). */
export function simpleCPortNames(params) {
  const ni=count(params.nin), no=count(params.nout);
  try { const ins=simpleCNames(params.inNames,ni,'x'); return {ins, outs:simpleCNames(params.outNames,no,'y',ins)}; }
  catch { return {ins:Array.from({length:ni},(_,i)=>`x${i+1}`), outs:Array.from({length:no},(_,i)=>`y${i+1}`)}; }
}
export function simpleCSignature(source, nin, nout, inNames='', outNames='') {
  const base=[String(source), count(nin), count(nout)];
  return JSON.stringify(hasNames(inNames,outNames) ? [...base, String(inNames ?? '').trim(), String(outNames ?? '').trim()] : base);
}
export function simpleCSource(source, nin, nout, inNames='', outNames='') {
  nin=count(nin); nout=count(nout);
  const ins=simpleCNames(inNames,nin,'x'), outs=simpleCNames(outNames,nout,'y',ins);
  const inputs=ins.map((n,i)=>`#define ${n} in[${i}]`).join('\n');
  const outputs=outs.map((n,i)=>`#define ${n} out[${i}]`).join('\n');
  return `static float in[${nin}], out[${nout}];\n${inputs}\n${outputs}\nfloat *__eevl_inputs(void){return in;}\nfloat *__eevl_outputs(void){return out;}\nvoid __eevl_step(void){\n${String(source)}\n}\n`;
}
/** Translate only diagnostics that refer to the user body; wrapper diagnostics retain their actual line. */
export function simpleCDiagnostics(message, source, nin, nout) {
  const offset=count(nin)+count(nout)+4, lines=String(source).split('\n').length;
  return String(message).replace(/(\/work\/controller\.c\()([0-9]+)(\))/g, (all,prefix,n,suffix)=>{
    const line=Number(n)-offset; return line>=1 && line<=lines ? prefix+line+suffix : all;
  });
}
export const simpleCExports=['__eevl_inputs','__eevl_outputs','__eevl_step'];
export function bytesToBase64(bytes) { let s=''; for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000)); return btoa(s); }
export function createSimpleCInstance(params) {
  if (!params.cWasm || params.cStamp !== simpleCSignature(params.cSource,params.nin,params.nout,params.inNames,params.outNames)) throw new Error('Simple C Function: compile the current code and port configuration before simulation');
  let bytes; try { bytes=Uint8Array.from(atob(params.cWasm), c=>c.charCodeAt(0)); } catch { throw new Error('Simple C Function: invalid compiled code'); }
  const module=new WebAssembly.Module(bytes), inst=new WebAssembly.Instance(module,{}), e=inst.exports;
  if (!(e.memory instanceof WebAssembly.Memory) || simpleCExports.some(k=>typeof e[k] !== 'function')) throw new Error('Simple C Function: incompatible compiled module');
  const ni=count(params.nin), no=count(params.nout);
  const ip=e.__eevl_inputs(), op=e.__eevl_outputs();
  if (ip%4 || op%4 || ip<0 || op<0 || ip+ni*4>e.memory.buffer.byteLength || op+no*4>e.memory.buffer.byteLength) throw new Error('Simple C Function: invalid module memory');
  return {step(ins, outs) {
    let memory=new Float32Array(e.memory.buffer); for(let i=0;i<ni;i++) memory[ip/4+i]=ins[i][0];
    e.__eevl_step(); memory=new Float32Array(e.memory.buffer);
    for(let i=0;i<no;i++) outs[i][0]=memory[op/4+i];
  }};
}
