// Single entry point for editor analyses: op (nonlinear DC), ac (small-signal, linearised at the operating point when the circuit has diodes/MOSFETs/BJTs) and tran (transient with Newton at every step when the circuit has diodes/MOSFETs/BJTs).
// Pure and synchronous so Node tests and the Worker (analysis-worker.js) share one code path. Results are plain
// structured-clone data (objects, arrays, typed arrays); the caller never receives functions or class instances.
import {solveNonlinearDC} from './nonlinear-dc.js';
import {solveSmallSignalAC} from './nonlinear-ac.js';
import {solveNonlinearTransient} from './nonlinear-transient.js';
import {solveDCSweep} from './dc-sweep.js';
import {expandNetlistText,evaluateExpression} from './netlist-expand.js';
import {extractDirectives, setElementValue} from './netlist-directives.js';
import {evaluateMeasures} from './measure.js';
import {expandLaplaceSources, applyLaplaceStateIC} from './laplace-source.js';

export const ANALYSIS_KINDS = Object.freeze(['op', 'ac', 'tran', 'dc']);

function printResults(prints, kind, result) {
  const matching=prints.filter(p=>p.analysis===kind);
  if(!matching.length)return undefined;
  if(kind!=='tran'&&kind!=='dc')throw Object.assign(new RangeError(`.print ${kind} expressions are not supported`),{code:'PRINT_ANALYSIS_UNSUPPORTED'});
  const x=kind==='tran'?result.time:result.sweep,count=x?.length??0;
  if(!count)throw Object.assign(new RangeError(`.print ${kind} requires sampled analysis output`),{code:'PRINT_DATA_UNAVAILABLE'});
  const lookup=(table,name,i)=>{
    const key=Object.keys(table??{}).find(k=>k.toLowerCase()===name.trim().toLowerCase());
    if(key===undefined)throw new RangeError(`.print references unavailable result ${name}`);
    return table[key][i];
  };
  return matching.flatMap(p=>p.expressions.map(expression=>{
    const values=new Float64Array(count);
    for(let i=0;i<count;i++){
      const code=expression.replace(/\b([vi])\(\s*([^()]+?)\s*\)/gi,(match,type,args)=>{
        const [first,second]=args.split(',').map(s=>s.trim());
        if(type.toLowerCase()==='v')return String(lookup(result.nodeVoltages,first,i)-(second?lookup(result.nodeVoltages,second,i):0));
        if(second)throw new RangeError(`.print current probe I(${args}) takes one branch name`);
        return String(lookup(result.branchCurrents,first,i));
      }).replace(/\btime\b/gi,String(x[i]));
      try{values[i]=evaluateExpression(code,new Map());}
      catch(e){throw Object.assign(new RangeError(`Unsupported .print expression "${expression}": ${e.message}`),{code:'PRINT_EXPRESSION_UNSUPPORTED'});}
      if(!Number.isFinite(values[i]))throw Object.assign(new RangeError(`Nonfinite .print result for "${expression}"`),{code:'PRINT_EXPRESSION_UNSUPPORTED'});
    }
    return {analysis:kind,expression,values};
  }));
}

/**
 * The netlist may use `.param` (with expressions), `.subckt` / `X` instances, `.global`, `.include` and `.lib`: they are expanded to plain
 * cards first (netlist-expand.js). `files` ({name: text}, looked up by base name) holds the library files that `.include` / `.lib` name.
 * @param {{kind:'op'|'ac'|'tran'|'dc', netlist:string, options?:object, files?:Object<string,string>}} request
 * `.step`, `.meas`, `.ic` and `.nodeset` cards (netlist-directives.js, measure.js) wrap the run: with a `.step` the answer also carries `steps`
 * ({kind, name, sweep, values, runs:[{value, result, measures}]}; `result` / `measures` are those of the first value), `measures` lists the
 * `.meas` values of this analysis kind ([{name, value, error?, message?}]), `.ic` holds nodes at t = 0 of a transient, `.nodeset` seeds the DC Newton.
 * @returns {{kind:string, result:object, measures:object[], steps?:object, diagnostics?:object[]}} Non-error expansion diagnostics are returned when present.
 */
export function runCircuitAnalysis(request) {
  const {kind, options = {}, files = null} = request ?? {};
  const original = request?.netlist;
  if (!ANALYSIS_KINDS.includes(kind)) throw Object.assign(new TypeError(`Unknown analysis kind: ${String(kind)}`), {code: 'ANALYSIS_KIND'});
  if (typeof original !== 'string') throw Object.assign(new TypeError('netlist must be a string'), {code: 'ANALYSIS_INPUT'});
  const fail = (d) => { throw Object.assign(new Error(d.message), {code: 'PARSE_ERROR', subcode: d.code, ...(d.line ? {lineNumber: d.line} : {})}); };
  /** Expand (.param/.subckt/.include/.lib, with `.step param` overrides) and split off the run directives. */
  const prepare = (overrides) => {
    const expanded = expandNetlistText(original, {files, overrides});
    const err = expanded.diagnostics.find((d) => d.severity === 'error');
    if (err) fail(err);
    const dir = extractDirectives(expanded.text);
    if (dir.diagnostics.length) fail(dir.diagnostics[0]);
    const laplace = expandLaplaceSources(dir.text);   // E … LAPLACE -> linear state-space realization (laplace-source.js)
    return {text: laplace.text, dir, params: expanded.params, laplace: laplace.sources, diagnostics: expanded.diagnostics};
  };
  /** A singular DC system with a LAPLACE pole at s = 0 is reported as such, never replaced by an invented value. */
  const laplaceSingular = (e, sources, o) => {
    const integrators = (sources ?? []).filter((x) => x.originPoles > 0);
    if (!integrators.length || kind === 'ac') return e;
    const singular = e?.code === 'SINGULAR_MATRIX' || /singular|zero pivot/i.test(String(e?.message)) || (e?.code === 'DC_NOT_CONVERGED' && /singular/i.test(String(e?.message)));
    if (!singular) return e;
    const names = integrators.map((x) => x.name).join(', ');
    const hint = kind === 'tran' ? (o.initialNodes ? '' : ' For a transient, start the states at zero with .tran ... UIC, or fix them with .ic V(<state node>)=...') : '';
    return Object.assign(new Error(`The DC operating point is undefined: LAPLACE source ${names} has a pole at s = 0 (integrator) and no feedback fixes its input.${hint}`), {code: 'LAPLACE_DC_SINGULAR', sources: integrators.map((x) => x.name), stateNodes: integrators.flatMap((x) => x.stateNodes), cause: e});
  };
  const solve = (text, dir, laplace) => {
    const o = {...options};
    const uic=kind==='tran' && (options.tran?.uic ?? /^\s*\.tran\b[^;\r\n$]*\suic(?:\s|;|\$|$)/im.test(text));
    if(uic){
      const cards=text.split(/\r?\n/).map(line=>line.trim().split(/\s+/)[0]?.toLowerCase()??'');
      const names=new Set(cards);
      for(const name of cards){
        const match=/^c_eevl_ddt_(\d+(?:_[a-z0-9_]+)?)$/i.exec(name);
        if(match && names.has(`e_eevl_ddt_${match[1]}`) && names.has(`f_eevl_ddt_${match[1]}`))
          throw Object.assign(new Error('UIC is not supported for buffered constant-DDT sources; their initialization requires a consistent auxiliary capacitor voltage.'),{code:'DDT_CONTROLLED_UIC_UNSUPPORTED'});
      }
    }
    let ic = dir.ic;
    // .ic on a LAPLACE state node with UIC: IC= of its state capacitor (SPICE semantics; laplace-source.js applyLaplaceStateIC)
    if (kind === 'tran' && laplace?.length && Object.keys(ic).length && (options.tran?.uic ?? /^\s*\.tran\b[^\n]*\suic\s*$/im.test(text))) ({text, ic} = applyLaplaceStateIC(text, laplace, ic));
    if (kind === 'tran' && Object.keys(ic).length) o.initialNodes = ic;
    if (kind !== 'ac' && Object.keys(dir.nodeset).length) o.nodeset = dir.nodeset;
    // AC: the .nodeset seeds the operating point the circuit is linearised at (as in SPICE; a bistable latch needs it to converge)
    if (kind === 'ac' && Object.keys(dir.nodeset).length) o.op = {...(o.op ?? {}), nodeset: dir.nodeset};
    if (kind === 'tran' && dir.tsave > 0) o.tsave = dir.tsave;
    let result;
    try {
      result = kind === 'op' ? solveNonlinearDC(text, o)
        : kind === 'dc' ? solveDCSweep(text, o)
        : kind === 'ac' ? solveSmallSignalAC(text, o)
        : solveNonlinearTransient(text, o);
    } catch (e) {
      if (o.initialNodes && /voltage-source\/inductor loop/.test(String(e?.message))) throw Object.assign(new Error('.ic holds a node that UIC or a capacitor IC= already fixes: use one or the other.'), {code: 'IC_CONFLICT'});
      throw laplaceSingular(e, laplace, o);
    }
    const mine = dir.measures.filter((m) => m.analysis === kind);
    const data = kind === 'ac' ? result : kind === 'dc' ? {...result, x: result.sweep} : {...result, x: result.time};
    const print=printResults(dir.prints??[],kind,result);
    return {result, measures: mine.length && kind !== 'op' ? evaluateMeasures(mine, kind, data) : [], ...(print?{print}: {}), ...(laplace?.length ? {laplace: laplace.map((x) => ({...x}))} : {})};
  };
  const first = prepare(null);
  if (!first.dir.step) { const r = solve(first.text, first.dir, first.laplace); return {kind, ...r, ...(first.diagnostics.length?{diagnostics:first.diagnostics}:{})}; }
  const step = first.dir.step;
  let asParam = step.kind === 'param';
  if (!asParam && !first.text.split('\n').some((l, i) => i > 0 && new RegExp(`^\\s*${step.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'i').test(l)) && first.params.includes(step.name.toLowerCase())) asParam = true;
  if (asParam && !first.params.includes(step.name.toLowerCase())) {
    fail({code: 'step-param-unknown', message: `.step param ${step.name}: the netlist has no .param ${step.name}. (The editor's diagram holds plain numbers: sweep an element instead, e.g. .step R1 1k 3k 1k.)`});
  }
  const runs = step.values.map((value) => {
    let text, dir, laplace, diagnostics;
    if (asParam) ({text, dir, laplace, diagnostics} = prepare({[step.name]: value}));
    else {
      ({text, dir, laplace, diagnostics} = first);
      try { text = setElementValue(text, step.name, value); } catch (e) { if (e?.code) fail({code: e.code, message: e.message}); throw e; }
    }
    return {value, ...solve(text, dir, laplace), ...(diagnostics.length?{diagnostics}:{})};
  });
  return {kind, result: runs[0].result, measures: runs[0].measures, ...(first.diagnostics.length?{diagnostics:first.diagnostics}:{}), steps: {kind: asParam ? 'param' : 'element', name: step.name, sweep: step.sweep, values: step.values, runs}};
}
