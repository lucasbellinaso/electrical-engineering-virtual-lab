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
 * @returns {{kind:string, result:object, measures:object[], steps?:object}}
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
    return {text: dir.text, dir, params: expanded.params};
  };
  const solve = (text, dir) => {
    const o = {...options};
    if (kind === 'tran' && Object.keys(dir.ic).length) o.initialNodes = dir.ic;
    if (kind !== 'ac' && Object.keys(dir.nodeset).length) o.nodeset = dir.nodeset;
    let result;
    try {
      result = kind === 'op' ? solveNonlinearDC(text, o)
        : kind === 'dc' ? solveDCSweep(text, o)
        : kind === 'ac' ? solveSmallSignalAC(text, o)
        : solveNonlinearTransient(text, o);
    } catch (e) {
      if (o.initialNodes && /voltage-source\/inductor loop/.test(String(e?.message))) throw Object.assign(new Error('.ic holds a node that UIC or a capacitor IC= already fixes: use one or the other.'), {code: 'IC_CONFLICT'});
      throw e;
    }
    const mine = dir.measures.filter((m) => m.analysis === kind);
    const data = kind === 'ac' ? result : kind === 'dc' ? {...result, x: result.sweep} : {...result, x: result.time};
    const print=printResults(dir.prints??[],kind,result);
    return {result, measures: mine.length && kind !== 'op' ? evaluateMeasures(mine, kind, data) : [], ...(print?{print}: {})};
  };
  const first = prepare(null);
  if (!first.dir.step) { const r = solve(first.text, first.dir); return {kind, ...r}; }
  const step = first.dir.step;
  let asParam = step.kind === 'param';
  if (!asParam && !first.text.split('\n').some((l, i) => i > 0 && new RegExp(`^\\s*${step.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'i').test(l)) && first.params.includes(step.name.toLowerCase())) asParam = true;
  if (asParam && !first.params.includes(step.name.toLowerCase())) {
    fail({code: 'step-param-unknown', message: `.step param ${step.name}: the netlist has no .param ${step.name}. (The editor's diagram holds plain numbers: sweep an element instead, e.g. .step R1 1k 3k 1k.)`});
  }
  const runs = step.values.map((value) => {
    let text, dir;
    if (asParam) ({text, dir} = prepare({[step.name]: value}));
    else {
      ({text, dir} = first);
      try { text = setElementValue(text, step.name, value); } catch (e) { if (e?.code) fail({code: e.code, message: e.message}); throw e; }
    }
    return {value, ...solve(text, dir)};
  });
  return {kind, result: runs[0].result, measures: runs[0].measures, steps: {kind: asParam ? 'param' : 'element', name: step.name, sweep: step.sweep, values: step.values, runs}};
}
