import { localizeError } from '../messages/index.js';
import { parse } from '../parser.js';
import { resolve } from '../translate/resolve.js';
import { analyzeParfors } from '../translate/parfor.js';
import { generateFast, scriptNameCollision, EMITTED_RT_FAST } from '../translate/codegen-fast.js';
import { validateGenerated } from '../translate/validate.js';
import { analyzeAsync } from '../translate/async.js';
import { mangle } from '../translate/resolve.js';
import { PARFOR_LIMITS, readPlan, inputBytes, parforError, resultWidths, readEvlmPayload } from './parfor-data.js';
import { decodeModelInput, evlmFileSession } from './parfor-evlm.js';

/**
 * Um bloco de iterações num Worker de cálculo. `options.evlm` é o io.evlm da iteração (parfor-simulate.js, createIterationEvlm): sem ele, uma
 * região que simula dá erro na primeira chamada (noEnvironment), como no Node sem executor.
 */
export async function executeParforTask(message, rt, loadCode, options = {}) {
  const plan = readPlan(message.text), { start, end, inputs } = message;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end - start + 1 > PARFOR_LIMITS.iterations ||
      !Array.isArray(inputs) || inputs.length !== plan.inputs.length || inputs.reduce((n, v) => n + inputBytes(v), 0) > PARFOR_LIMITS.bytes) throw parforError('invalid chunk');
  const widths=resultWidths(plan,message.widths), stride=widths.reduce((a,b)=>a+b,0), files = readEvlmPayload(message.evlm);
  if((end-start+1)*stride*8+inputs.reduce((n,v)=>n+inputBytes(v),0)+files.bytes>PARFOR_LIMITS.bytes)throw parforError('data exceeds 16 MiB');
  const values_in = inputs.map(v => v && typeof v === 'object' && (v.models || v.table) ? decodeModelInput(v) : v);
  const functions = plan.functions || [];
  const source = `parfor ${plan.index}=1:1\n${plan.body}\nend` + functions.map(fn => '\n' + fn.source).join('');
  const parsed = parse(source, { knownVariables: plan.inputs.concat(plan.outputs) });
  if (!parsed.ok || parsed.ast.body.length !== 1 || parsed.ast.functions.length !== functions.length) throw parforError('invalid iteration source');
  const resolution = resolve(parsed.ast, { knownVariables: plan.inputs.concat(plan.outputs) });
  if (resolution.errors.length) throw resolution.errors[0];
  const analysis = analyzeParfors(parsed.ast, resolution.info, source), region = parsed.ast.body[0];
  const checked = analysis.plans.get(region);
  if (analysis.errors.length || !checked || JSON.stringify(checked.inputs) !== JSON.stringify(plan.inputs) || JSON.stringify(checked.outputs) !== JSON.stringify(plan.outputs) || JSON.stringify(checked.slices) !== JSON.stringify(plan.slices || plan.outputs.map(()=> 'scalar')) || JSON.stringify(checked.functions.map(fn=>[fn.name,fn.source])) !== JSON.stringify(functions.map(fn=>[fn.name,fn.source])) ||
      JSON.stringify(checked.evlm ?? null) !== JSON.stringify(plan.evlm ?? null) || (checked.waits ?? false) !== (plan.waits ?? false)) throw parforError('iteration validation failed');
  // Replace sliced assignments only in the validated AST, never with JavaScript strings.
  for (const statement of region.body) {
    statement.targets=statement.targets.map(target=>target.type==='CallOrIndex'?{...target.callee}:target);
    statement.display = false;
  }
  const ast = { ...parsed.ast, body: region.body }, resolved = resolve(ast, { knownVariables: plan.inputs.concat(plan.index) });
  if (resolved.errors.length) throw resolved.errors[0];
  if (scriptNameCollision(resolved.info)) throw parforError('iteration name collision');
  // simulate/validate esperam (translate/async.js): main e as funções que simulam ficam async, como no Fast Run da sessão
  resolved.info.parfors = new Map();
  const waits = analyzeAsync(ast, resolved.info, 'fast');
  if (waits.errors.length) throw waits.errors[0];
  resolved.info.async = waits;
  const code = generateFast(ast, resolved.info, { source, knownVariables: plan.inputs.concat(plan.index) });
  const asyncFunctions = [...[...waits.functions].map(n => `uf_${mangle(n)}`), ...[...(waits.variants?.keys() ?? [])].map(n => `ufw_${mangle(n)}`)];
  if (!validateGenerated(code, { mode: 'fast', allowedRt: EMITTED_RT_FAST, asyncFunctions }).ok) throw parforError('iteration code rejected');
  const mod = await loadCode(code), values = new Float64Array((end - start + 1) * stride);
  const oldLimit = rt.limits.maxElements, outerSession = rt.getSession();
  // a simulação roda com os limites e os ganchos de fora da iteração; o núcleo do .evlm instala os seus (scripts do modelo) e eles
  // voltam ao estado da iteração depois de cada chamada
  const evlmCall = typeof options.evlm === 'function' ? async (request) => {
    const saved = { session: rt.getSession(), warn: rt.getWarningSink(), out: rt.getOutputSink() };
    rt.setLimits({ maxElements: oldLimit });
    try { return await options.evlm(request); }
    finally { rt.setSession(saved.session); rt.setWarningSink(saved.warn); rt.setOutputSink(saved.out); rt.setLimits({ maxElements: PARFOR_LIMITS.elements }); }
  } : null;
  const io = { decls: Object.create(null), lang: message.lang || 'en', ...(evlmCall ? { evlm: evlmCall } : {}) };
  if (files.evlm || plan.waits) rt.setSession(evlmFileSession(files.evlm));
  rt.setLimits({ maxElements: PARFOR_LIMITS.elements });
  try {
    for (let index = start; index <= end; index++) {
      const env = Object.create(null);
      plan.inputs.forEach((name, i) => { const v=values_in[i]; env[name] = v && typeof v === 'object' && v.type !== 'struct' ? {...v, owner:null} : v; }); env[plan.index] = index;
      io.decls = Object.create(null);
      try {
        await mod.main(rt, env, io);
        let offset=(index-start)*stride;
        plan.outputs.forEach((name,column)=>{
          const v=env[name], width=widths[column];
          if(typeof v==='number')values.fill(v,offset,offset+width);
          else if(typeof v==='boolean')values.fill(v?1:0,offset,offset+width);   // y(i) = ok, como no for (lógico vira 1 ou 0 na matriz real)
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
  } finally { rt.setLimits({ maxElements: oldLimit }); if (files.evlm || plan.waits) rt.setSession(outerSession); }
  return values;
}
