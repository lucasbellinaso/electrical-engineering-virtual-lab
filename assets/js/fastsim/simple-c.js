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
/**
 * Names of the block's parameters (`parameters={Kp: Kp}` in .evlm): a comma-separated list. Each becomes a `static float` the engine
 * writes once, before the first step, from the value of its expression (`args`, in the same order); none may repeat a port name or `Ts`.
 */
export function simpleCParamNames(list, ports=[]) {
  const names=String(list ?? '').trim()==='' ? [] : String(list).split(',').map(x=>x.trim());
  if (names.length>MAX_PORTS) throw new Error(`Simple C Function: at most ${MAX_PORTS} parameters`);
  for (const name of names) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name.startsWith('__') || C_WORDS.has(name) || name==='Ts') throw new Error(`Simple C Function: invalid parameter name "${name}"`);
    if (ports.includes(name) || names.indexOf(name)!==names.lastIndexOf(name)) throw new Error(`Simple C Function: duplicate name "${name}"`);
  }
  return names;
}
export function simpleCSignature(source, nin, nout, inNames='', outNames='', parNames='') {
  const base=[String(source), count(nin), count(nout)];
  const pars=String(parNames ?? '').trim();
  return JSON.stringify(hasNames(inNames,outNames) || pars ? [...base, String(inNames ?? '').trim(), String(outNames ?? '').trim(), ...(pars ? [pars] : [])] : base);
}
/**
 * The C file of a block: the body becomes `__eevl_step`, the ports `in[]`/`out[]` (with their names), and the program contract of the
 * Fast Sim's compiled blocks (docs/evlm/PLANO.md, "Contrato dos blocos programáveis"): `__eevl_inputs`, `__eevl_outputs`, `__eevl_step`,
 * and, from this version, `__eevl_period` (the effective period `Ts`, written before the first step) and `__eevl_param(i)` (the address
 * of parameter i). The wrapper keeps its line count, so diagnostics of the body keep their offset.
 */
export function simpleCSource(source, nin, nout, inNames='', outNames='', parNames='') {
  nin=count(nin); nout=count(nout);
  const ins=simpleCNames(inNames,nin,'x'), outs=simpleCNames(outNames,nout,'y',ins);
  if (ins.includes('Ts') || outs.includes('Ts')) throw new Error('Simple C Function: "Ts" is the effective period, not a port name');
  const pars=simpleCParamNames(parNames,[...ins,...outs]);
  const inputs=ins.map((n,i)=>`#define ${n} in[${i}]`).join('\n');
  const outputs=outs.map((n,i)=>`#define ${n} out[${i}]`).join('\n');
  const decl=`static float in[${nin}], out[${nout}], Ts${pars.map((n)=>`, ${n}`).join('')};`;
  // only names with the reserved prefix inside the generated code: a port or parameter called i or p (and its #define) cannot reach it
  const param=`float *__eevl_param(int __eevl_i){${pars.length ? `float *__eevl_p[${pars.length}]={${pars.map((n)=>`&${n}`).join(',')}};return __eevl_i>=0&&__eevl_i<${pars.length}?__eevl_p[__eevl_i]:0;` : 'return 0;'}}`;
  return `${decl}\n${inputs}\n${outputs}\nfloat *__eevl_inputs(void){return in;} float *__eevl_period(void){return &Ts;} ${param}\nfloat *__eevl_outputs(void){return out;}\nvoid __eevl_step(void){\n${String(source)}\n}\n`;
}
/** Translate only diagnostics that refer to the user body; wrapper diagnostics retain their actual line. */
export function simpleCDiagnostics(message, source, nin, nout) {
  const offset=count(nin)+count(nout)+4, lines=String(source).split('\n').length;
  return String(message).replace(/(\/work\/controller\.c\()([0-9]+)(\))/g, (all,prefix,n,suffix)=>{
    const line=Number(n)-offset; return line>=1 && line<=lines ? prefix+line+suffix : all;
  });
}
export const simpleCExports=['__eevl_inputs','__eevl_outputs','__eevl_step'];
/** Exports a module may add to the three required ones (older compilations and black boxes may have none of them). */
export const simpleCOptionalExports=['__eevl_period','__eevl_param'];
/** What the compiler keeps of a Simple C wrapper: the required and the optional exports. */
export const simpleCEntryPoints=[...simpleCExports, ...simpleCOptionalExports];
export function bytesToBase64(bytes) { let s=''; for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000)); return btoa(s); }

/**
 * One running instance of a compiled block: its own WebAssembly.Instance, so its statics belong to it alone and a new run starts from
 * the code's initial values. `values` are the parameters (in the order of `parNames`) and `Ts` the effective period, written once.
 */
export function createSimpleCInstance(params, {values=[], Ts=Number(params.Ts)}={}) {
  if (!params.cWasm || params.cStamp !== simpleCSignature(params.cSource,params.nin,params.nout,params.inNames,params.outNames,params.parNames)) throw new Error('Simple C Function: compile the current code and port configuration before simulation');
  let bytes; try { bytes=Uint8Array.from(atob(params.cWasm), c=>c.charCodeAt(0)); } catch { throw new Error('Simple C Function: invalid compiled code'); }
  const module=new WebAssembly.Module(bytes), inst=new WebAssembly.Instance(module,{}), e=inst.exports;
  if (!(e.memory instanceof WebAssembly.Memory) || simpleCExports.some(k=>typeof e[k] !== 'function')) throw new Error('Simple C Function: incompatible compiled module');
  const ni=count(params.nin), no=count(params.nout), pars=simpleCParamNames(params.parNames);
  if (values.length!==pars.length) throw new Error(`Simple C Function: ${pars.length} parameters (${pars.join(', ')}), ${values.length} values`);
  const ip=e.__eevl_inputs(), op=e.__eevl_outputs(), size=e.memory.buffer.byteLength;
  if (ip%4 || op%4 || ip<0 || op<0 || ip+ni*4>size || op+no*4>size) throw new Error('Simple C Function: invalid module memory');
  const write=(ptr, v, what)=>{ if (!Number.isInteger(ptr) || ptr<=0 || ptr%4 || ptr+4>size) throw new Error(`Simple C Function: invalid address of ${what}`); new Float32Array(e.memory.buffer)[ptr/4]=v; };
  if (typeof e.__eevl_period==='function') write(e.__eevl_period(), Ts, 'Ts');
  if (pars.length && typeof e.__eevl_param!=='function') throw new Error('Simple C Function: compile the current code and port configuration before simulation');
  pars.forEach((n,i)=>{ const v=Number(values[i]); if (!Number.isFinite(v)) throw new Error(`Simple C Function: parameter ${n} is not a finite number`); write(e.__eevl_param(i), v, n); });
  return {step(ins, outs) {
    let memory=new Float32Array(e.memory.buffer); for(let i=0;i<ni;i++) memory[ip/4+i]=ins[i][0];
    e.__eevl_step(); memory=new Float32Array(e.memory.buffer);
    for(let i=0;i<no;i++) outs[i][0]=memory[op/4+i];
  }};
}
