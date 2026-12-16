// Simple C Function: source is the body of a discrete controller, with one Wasm instance per block.
const MAX_PORTS = 16;
function count(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PORTS) throw new Error(`Simple C Function: expected 1–${MAX_PORTS} ports`);
  return n;
}
export function simpleCSignature(source, nin, nout) { return JSON.stringify([String(source), count(nin), count(nout)]); }
export function simpleCSource(source, nin, nout) {
  nin=count(nin); nout=count(nout);
  const inputs=Array.from({length:nin},(_,i)=>`#define x${i+1} in[${i}]`).join('\n');
  const outputs=Array.from({length:nout},(_,i)=>`#define y${i+1} out[${i}]`).join('\n');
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
  if (!params.cWasm || params.cStamp !== simpleCSignature(params.cSource,params.nin,params.nout)) throw new Error('Simple C Function: compile the current code and port configuration before simulation');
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
