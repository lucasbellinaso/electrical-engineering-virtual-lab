/**
 * Orquestração de uma simulação rápida (sem DOM; usada pelo Worker e por testes Node): init (Script Studio) -> parâmetros avaliados ->
 * funções dos blocos de script -> compilação -> simulação -> post. Ver docs/FAST-SIM.md seções 3 a 6.
 * @module fastsim/runner
 */
import { compileScript, loadModule, createScriptContext, runMain, bindFunction } from '../script/exec/function-module.js';
import { makeMatrix } from '../script/runtime/value.js';
import { flattenModel, validateModel, compileModel, pendingExpressions, parseLiteral, isLiteral } from './model.js';
import { simulate } from './engine.js';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const fmtErrors = (what, errors) => `${what}: ${errors.map((e) => `${e.line ? `linha ${e.line}: ` : ''}${e.message ?? e.code}`).join('; ')}`;

/** Valor do workspace (number | number[][] | {re,im}) -> number | number[][]; erro se complexo. */
function realValue(name, v) {
  if (v === undefined) throw new Error(`fastsim: '${name}' não foi definido pelo init`);
  if (v && typeof v === 'object' && !Array.isArray(v)) throw new Error(`fastsim: '${name}' é complexo; esperado real`);
  return v;
}
const asInput = (v) => (isLiteral(v) ? parseLiteral(v) : undefined);

/** Ponte síncrona entre blocos script e as funções compiladas do usuário. */
function makeHost(mod, ctx) {
  const cache = new Map();
  return {
    call(fn, args, nout) {
      const key = `${fn}/${nout}`;
      let f = cache.get(key);
      if (!f) { f = bindFunction(mod, ctx, fn, { nargin: args.length, nargout: nout }); cache.set(key, f); }
      return f(args);
    },
  };
}

/**
 * @param {object} model  eevl-fastsim-model (diagram ou netlist)
 * @param {Record<string, any>} [params]  valores dos `parameters` (substituem o valor da tabela)
 * @param {{loader?:Function, onProgress?:(f:number)=>void, onLog?:(s:string)=>void, signal?:{aborted:boolean}}} [opts]
 */
export async function runModel(model, params = {}, { loader, onProgress, onLog, signal } = {}) {
  const log = (s) => { if (onLog) onLog(String(s)); };
  const chk = validateModel(model);
  if (!chk.ok) throw new Error(`modelo inválido: ${chk.errors.join('; ')}`);
  const flat = chk.flat;

  /* 1) init + expressões */
  const inputs = {};
  for (const [k, v] of Object.entries(flat.constants)) inputs[k] = typeof v === 'object' && !Array.isArray(v) ? v.value : v;
  const lines = [];
  for (const [k, p] of Object.entries(flat.parameters)) {
    const raw = params[k] !== undefined ? params[k] : (p && typeof p === 'object' && !Array.isArray(p) ? p.value : p);
    const lit = asInput(raw);
    if (lit !== undefined) inputs[k] = lit; else lines.push(`${k} = ${raw};`);
  }
  const pend = pendingExpressions(flat);
  const stateNames = Object.keys(flat.states);
  const resolved = { params: {}, states: {} };
  const names = [];
  pend.forEach((p, i) => { names.push(`fsp_${i}`); lines.push(`fsp_${i} = ${p.expr};`); });
  const stateVars = [];
  for (const sName of stateNames) {
    const e = flat.states[sName];
    if (typeof e !== 'string' || isLiteral(e)) { resolved.states[sName] = typeof e === 'string' ? parseLiteral(e) : e; continue; }
    stateVars.push(sName); lines.push(`fss_${stateVars.length - 1} = ${e};`);
  }
  const src = `${flat.scripts.init}\n${lines.join('\n')}\n`;
  const ctxI = createScriptContext();
  const ci = compileScript(src, { knownVariables: Object.keys(inputs), name: 'init' });
  if (!ci.ok) throw new Error(fmtErrors('init', ci.errors));
  const ri = await runMain(await loadModule(ci.code, { loader }), ctxI, { inputs });
  if (!ri.ok) throw new Error(fmtErrors('init', [ri.error]));
  for (const line of ri.output) log(typeof line === 'string' ? line : line.warning ?? '');
  pend.forEach((p, i) => { (resolved.params[p.id] ??= {})[p.param] = realValue(`${p.id}.${p.param}`, ri.vars[`fsp_${i}`]); });
  stateVars.forEach((s, i) => { resolved.states[s] = realValue(`states.${s}`, ri.vars[`fss_${i}`]); });

  /* 2) funções dos blocos de script */
  const fnNames = [...new Set(flat.components.filter((c) => c.type === 'script').map((c) => String(c.params.fn ?? 'myfn')))];
  let scriptHost = null;
  if (fnNames.length) {
    const cf = compileScript(flat.scripts.functions, { exportFunctions: fnNames, name: 'functions' });
    if (!cf.ok) throw new Error(fmtErrors('functions', cf.errors));
    scriptHost = makeHost(await loadModule(cf.code, { loader }), createScriptContext());
  }

  /* 3) compilar e simular */
  const plan = compileModel(flat, resolved, { scriptHost });
  log(`compilado: ${plan.blocks.length} blocos, ${plan.signals.length} sinais, dt=${plan.sim.dt}`);
  const sim = simulate(plan, { scriptHost, onProgress, signal });
  log(`simulado: ${sim.stats.steps} passos em ${sim.stats.wallMs.toFixed(0)} ms`);

  /* 4) post */
  const vars = ri.vars;
  let output = [], figureOps = [], figures = [];
  if (flat.scripts.post && flat.scripts.post.trim()) {
    const pin = {};
    for (const [k, v] of Object.entries(vars)) if (!/^fs[ps]_\d+$/.test(k) && (typeof v === 'number' || Array.isArray(v))) pin[k] = v;
    const n = sim.t.length;
    pin.t = sim.t;
    for (const [name, val] of Object.entries(sim.signals)) {
      const id = name.replace(/[^A-Za-z0-9_]/g, '_');
      if (!IDENT.test(id)) continue;
      if (val instanceof Float64Array) pin[id] = val;
      else { const d = new Float64Array(n * val.length); val.forEach((col, j) => d.set(col, j * n)); pin[id] = makeMatrix(n, val.length, d); }
    }
    const cp = compileScript(flat.scripts.post, { knownVariables: Object.keys(pin), name: 'post' });
    if (!cp.ok) throw new Error(fmtErrors('post', cp.errors));
    const rp = await runMain(await loadModule(cp.code, { loader }), createScriptContext(), { inputs: pin });
    if (!rp.ok) throw new Error(fmtErrors('post', [rp.error]));
    output = rp.output.map((l) => (typeof l === 'string' ? l : l.warning ?? ''));
    for (const l of output) log(l);
    figureOps = rp.figureOps;
    const last = figureOps.findLast((o) => o.op === 'set');
    if (figureOps.length) figures = [{ type: 'fig', ops: figureOps, current: last ? last.id : 0 }];
    for (const [k, v] of Object.entries(rp.vars)) if (!(k in vars)) vars[k] = v;
  }
  return { t: sim.t, signals: sim.signals, figures, figureOps, output, stats: sim.stats, vars };
}
export { flattenModel };
