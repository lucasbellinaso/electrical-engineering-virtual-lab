import { ScriptError } from '../runtime/errors.js';
// Numeric-only transport and atomic merge. No generated code or browser dependency.
export const PARFOR_LIMITS = Object.freeze({ iterations: 100000, bytes: 16 * 1024 * 1024, workers: 2, maxWorkers: 32, timeoutMs: 30000, elements: 262144 });
export const parforError = detail => Object.assign(new ScriptError('parforFailed', { detail }), { message: detail });
export function validateParforWorkers(workers) {
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > PARFOR_LIMITS.maxWorkers) throw parforError('workers must be an integer from 1 to 32');
  return workers;
}
export function readPlan(text) {
  if (typeof text !== 'string' || text.length > 65536) throw parforError('plan size');
  const plan = JSON.parse(text), name = value => typeof value === 'string' && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(value);
  if (!plan || !name(plan.index) || typeof plan.body !== 'string' || !Array.isArray(plan.inputs) || !Array.isArray(plan.outputs) ||
      !plan.outputs.length || plan.outputs.length > 16 || ![...plan.inputs, ...plan.outputs].every(name) ||
      (plan.functions !== undefined && (!Array.isArray(plan.functions) || plan.functions.length > 128 || !plan.functions.every(fn => fn && name(fn.name) && typeof fn.source === 'string' && Number.isSafeInteger(fn.line) && fn.line > 0) || new Set(plan.functions.map(fn=>fn.name)).size !== plan.functions.length)) ||
      (plan.slices !== undefined && (!Array.isArray(plan.slices) || plan.slices.length !== plan.outputs.length || !plan.slices.every(s=>['scalar','row','column'].includes(s)))) ||
      !Number.isSafeInteger(plan.line) || !Number.isSafeInteger(plan.bodyLine)) throw parforError('invalid plan');
  return plan;
}
export function numericBytes(value) {
  if (typeof value === 'number' || typeof value === 'boolean') return 8;
  if (value?.type === 'matrix' && value.im === null && value.re instanceof Float64Array && Number.isSafeInteger(value.rows) &&
      Number.isSafeInteger(value.cols) && value.rows >= 0 && value.cols >= 0 && value.rows * value.cols === value.re.length) return value.re.byteLength;   // não .buffer: vetores pequenos do runtime são vistas de um bloco (value.js newReal)
  throw parforError('real numerical data required');
}
export function sliceLayout(plan, outputs, bounds) {
  return outputs.map((v,i)=>{
    numericBytes(v);
    const scalar=typeof v==='number', rows=scalar?1:v.rows, cols=scalar?1:v.cols;
    const slice=plan.slices?.[i] || 'scalar';
    if ((!scalar && (v.logical || v.dims != null)) || typeof v==='boolean' || !rows || !cols ||
        (slice==='scalar' && rows!==1 && cols!==1)) throw parforError('preallocated real output slices required');
    const extent=slice==='row'?rows:slice==='column'?cols:rows*cols;
    if(bounds[2]>=bounds[0] && bounds[2]>extent) throw parforError('output index exceeds preallocation');
    return slice==='row'?cols:slice==='column'?rows:1;
  });
}
export function resultWidths(plan,widths) {
  const w=widths ?? plan.outputs.map(()=>1);
  if(!Array.isArray(w)||w.length!==plan.outputs.length||!w.every((n,i)=>Number.isSafeInteger(n)&&n>0&&n<=PARFOR_LIMITS.elements&&((plan.slices?.[i]||'scalar')!=='scalar'||n===1))||(!widths&&plan.slices?.some(s=>s!=='scalar'))) throw parforError('invalid result layout');
  return w;
}
export function prepareParfor(text, bounds, inputs, outputs, workers = PARFOR_LIMITS.workers) {
  validateParforWorkers(workers);
  const plan = readPlan(text);
  if (!Array.isArray(bounds) || bounds.length !== 3 || !bounds.every(Number.isSafeInteger) || bounds[0] < 1 || bounds[1] !== 1 || bounds[2] < 0) throw parforError('positive consecutive integer range required');
  const count = Math.max(0, bounds[2] - bounds[0] + 1);
  if (count > PARFOR_LIMITS.iterations || !Array.isArray(inputs) || inputs.length !== plan.inputs.length || !Array.isArray(outputs) || outputs.length !== plan.outputs.length) throw parforError('iteration or data limit');
  const widths=sliceLayout(plan,outputs,bounds), stride=widths.reduce((a,b)=>a+b,0);
  let bytes=count*stride*8;
  for(const value of [...inputs,...outputs])bytes+=numericBytes(value);
  if(bytes>PARFOR_LIMITS.bytes)throw parforError('data exceeds 16 MiB');
  return {plan,count,widths};
}
export function mergeParfor(outputs,bounds,values,plan={outputs:outputs.map(()=>''),slices:outputs.map(()=>'scalar')}) {
  const count=Math.max(0,bounds[2]-bounds[0]+1), widths=sliceLayout(plan,outputs,bounds), stride=widths.reduce((a,b)=>a+b,0);
  if(!(values instanceof Float64Array)||values.length!==count*stride)throw parforError('invalid result length');
  let offset=0;
  return outputs.map((value,column)=>{
    const width=widths[column], base=offset;offset+=width;
    if(!count)return value;
    if(typeof value==='number')return values[base];
    const next={...value,re:value.re.slice(),owner:null}, slice=plan.slices?.[column]||'scalar';
    for(let i=0;i<count;i++){
      const index=bounds[0]+i-1, from=i*stride+base;
      for(let j=0;j<width;j++){
        const dst=slice==='row'?j*value.rows+index:slice==='column'?index*value.rows+j:index;
        next.re[dst]=values[from+j];
      }
    }
    return next;
  });
}
