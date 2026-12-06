import { localizeError } from '../messages/index.js';
import { parse } from '../parser.js';
import { resolve } from '../translate/resolve.js';
import { analyzeParfors } from '../translate/parfor.js';
import { generateFast, scriptNameCollision, EMITTED_RT_FAST } from '../translate/codegen-fast.js';
import { validateGenerated } from '../translate/validate.js';
import { PARFOR_LIMITS, readPlan, numericBytes, parforError, resultWidths } from './parfor-data.js';

export async function executeParforTask(message, rt, loadCode) {
  const plan = readPlan(message.text), { start, end, inputs } = message;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end - start + 1 > PARFOR_LIMITS.iterations ||
      !Array.isArray(inputs) || inputs.length !== plan.inputs.length || inputs.reduce((n, v) => n + numericBytes(v), 0) > PARFOR_LIMITS.bytes) throw parforError('invalid chunk');
  const widths=resultWidths(plan,message.widths), stride=widths.reduce((a,b)=>a+b,0);
  if((end-start+1)*stride*8+inputs.reduce((n,v)=>n+numericBytes(v),0)>PARFOR_LIMITS.bytes)throw parforError('data exceeds 16 MiB');
  const functions = plan.functions || [];
  const source = `parfor ${plan.index}=1:1\n${plan.body}\nend` + functions.map(fn => '\n' + fn.source).join('');
  const parsed = parse(source, { knownVariables: plan.inputs.concat(plan.outputs) });
  if (!parsed.ok || parsed.ast.body.length !== 1 || parsed.ast.functions.length !== functions.length) throw parforError('invalid iteration source');
  const resolution = resolve(parsed.ast, { knownVariables: plan.inputs.concat(plan.outputs) });
  if (resolution.errors.length) throw resolution.errors[0];
  const analysis = analyzeParfors(parsed.ast, resolution.info, source), region = parsed.ast.body[0];
  const checked = analysis.plans.get(region);
  if (analysis.errors.length || !checked || JSON.stringify(checked.inputs) !== JSON.stringify(plan.inputs) || JSON.stringify(checked.outputs) !== JSON.stringify(plan.outputs) || JSON.stringify(checked.slices) !== JSON.stringify(plan.slices || plan.outputs.map(()=> 'scalar')) || JSON.stringify(checked.functions.map(fn=>[fn.name,fn.source])) !== JSON.stringify(functions.map(fn=>[fn.name,fn.source]))) throw parforError('iteration validation failed');
  // Replace sliced assignments only in the validated AST, never with JavaScript strings.
  for (const statement of region.body) {
    statement.targets=statement.targets.map(target=>target.type==='CallOrIndex'?{...target.callee}:target);
    statement.display = false;
  }
  const ast = { ...parsed.ast, body: region.body }, resolved = resolve(ast, { knownVariables: plan.inputs.concat(plan.index) });
  if (resolved.errors.length) throw resolved.errors[0];
  if (scriptNameCollision(resolved.info)) throw parforError('iteration name collision');
  const code = generateFast(ast, resolved.info, { source, knownVariables: plan.inputs.concat(plan.index) });
  if (!validateGenerated(code, { mode: 'fast', allowedRt: EMITTED_RT_FAST }).ok) throw parforError('iteration code rejected');
  const mod = await loadCode(code), values = new Float64Array((end - start + 1) * stride);
  const oldLimit = rt.limits.maxElements;
  rt.setLimits({ maxElements: PARFOR_LIMITS.elements });
  try {
    for (let index = start; index <= end; index++) {
      const env = Object.create(null);
      plan.inputs.forEach((name, i) => { const v=inputs[i]; env[name] = typeof v === 'object' ? {...v, owner:null} : v; }); env[plan.index] = index;
      try {
        mod.main(rt, env, { decls: Object.create(null), lang: message.lang || 'en' });
        let offset=(index-start)*stride;
        plan.outputs.forEach((name,column)=>{
          const v=env[name], width=widths[column];
          if(typeof v==='number')values.fill(v,offset,offset+width);
          else {
            const slice=plan.slices?.[column]||'scalar';
            if(slice==='scalar'||v?.type!=='matrix'||v.im!==null||v.logical||v.dims!=null||!(v.re instanceof Float64Array)||v.re.length!==width||(v.rows!==1&&v.cols!==1))throw parforError('real output slice shape mismatch');
            values.set(v.re,offset);
          }
          offset+=width;
        });
      } catch (error) {
        const fn = error.func && parsed.ast.functions.find(fn=>fn.name===error.func);
        const original = fn && functions.find(item=>item.name===fn.name);
        const line = original ? original.line + (error.line || fn.loc.line) - fn.loc.line : plan.bodyLine + (error.line || 2) - 2;
        throw Object.assign(parforError(`iteration ${index}: ${localizeError(error.code,error.params,message.lang||'en',error.message||'failed')}`), { line });
      }
    }
  } finally { rt.setLimits({ maxElements: oldLimit }); }
  return values;
}
