/**
 * Orquestração de uma simulação rápida (sem DOM; usada pelo Worker e por testes Node): init (EEVL Scripts) -> parâmetros avaliados ->
 * funções dos blocos de script -> compilação -> simulação -> post. Ver docs/FAST-SIM.md seções 3 a 6.
 * @module fastsim/runner
 */
import { signalTable, withFiles } from './signal-file.js?v=1.1.183';
import { compileScript, loadModule, createScriptContext, runMain, bindFunction } from '../script/exec/function-module.js';
import { lowerEquations } from './equation.js';
import { makeMatrix } from '../script/runtime/value.js';
import { injectSine, flattenModel, validateModel, compileModel, resolvedParams, pendingExpressions, parseLiteral, isLiteral, EFFECTIVE_TS } from './model.js';
/** Blocks whose `args` are expressions of the init workspace, one per argument (simple_c: the values of its named parameters). */
const ARG_BLOCKS = new Set(['script', 'nlss', 'simple_c']);
import { simulate, simulateSteps } from './engine.js';
import { evaluateChecks, checkSignalNames, CHECK_NUMBERS } from '../evlm/checks.js';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
/**
 * Um sinal gravado no workspace do `post`: escalar = vetor coluna, vetor de largura w = matriz n×w. Um sinal discreto (`tt`, instantes
 * de amostragem) chega só com as amostras e ganha `<id>_t` com os instantes (docs/FAST-SIM.md, "Tempo discreto e múltiplas taxas").
 */
function putSignal(pin, id, val, tt) {
  if (val instanceof Float64Array) pin[id] = val;
  else { const n = val[0]?.length ?? 0, d = new Float64Array(n * val.length); val.forEach((col, j) => d.set(col, j * n)); pin[id] = makeMatrix(n, val.length, d); }
  if (tt && !(`${id}_t` in pin)) pin[`${id}_t`] = tt;
}
const fmtErrors = (what, errors) => `${what}: ${errors.map((e) => `${e.line ? `linha ${e.line}: ` : ''}${e.message ?? e.code}`).join('; ')}`;

/** Valor do workspace (number | number[][] | {re,im}) -> number | number[][]; erro se complexo. */
function realValue(name, v) {
  if (v === undefined) throw new Error(`fastsim: '${name}' não foi definido pelo init`);
  if (v && typeof v === 'object' && !Array.isArray(v)) throw new Error(`fastsim: '${name}' é complexo; esperado real`);
  return v;
}
/** Parâmetros vetoriais de zpk / rpk que aceitam valores complexos do Scripts ({re, im}). */
const COMPLEX_VECTOR_PARAMS = new Set(['z', 'p', 'r']);
/** {re, im} do Scripts (escalar ou matriz) -> {re: number[], im: number[]} achatados; sem parte imaginária vira vetor real. */
function complexVector(name, v) {
  const flat = (x) => (typeof x === 'number' ? [x] : Array.from(x).flat(Infinity).map(Number));
  const re = flat(v.re), im = flat(v.im ?? 0);
  if (re.length !== im.length && im.length !== 1) throw new Error(`fastsim: '${name}': partes real e imaginária de tamanhos diferentes`);
  return im.every((x) => x === 0) ? [re] : { re, im: im.length === 1 ? re.map(() => im[0]) : im };
}
/** Divide `a, [1 2], f(x,y)` em expressões de nível superior (vírgulas fora de (), [], {} e aspas). */
export function splitArgs(text) {
  const out = []; let d = 0, q = '', cur = '';
  for (const ch of String(text ?? '')) {
    if (q) { cur += ch; if (ch === q) q = ''; continue; }
    if (ch === "'" && !/[\w)\]}.']\s*$/.test(cur)) { q = ch; cur += ch; continue; }
    if (ch === '"') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--;
    if (ch === ',' && d === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/** A parameter's value as an input of an init: a numeric literal, or a text in quotes ('srf', with '' for a quote), which the workspace keeps as text. */
const asInput = (v) => {
  if (typeof v === 'string') {
    const m = /^\s*'((?:[^']|'')*)'\s*$/s.exec(v);
    if (m) return m[1].replace(/''/g, "'");
    if (/^\s*(inherit|continuous)\s*$/.test(v)) return v.trim();   // a period parameter (param(inherit)) is the word itself
  }
  return isLiteral(v) ? parseLiteral(v) : undefined;
};

/**
 * Ponte síncrona entre blocos script e as funções compiladas do usuário. Cada instância de bloco chama por um contexto de
 * execução próprio (`host.bind()`): o estado `persistent` é por bloco e some quando a simulação termina. Chamadas sem
 * `opts.ctx` (sondagens, funções amostradas) usam um contexto compartilhado descartável.
 * `host.arity(fn)` = {nin, varargin, nout} declarados (undefined se desconhecido).
 */
function makeHost(mod, arity) {
  const bindOne = (ctx) => {
    const cache = new Map();
    return (fn, args, nout) => {
      const key = `${fn}/${nout}`;
      let f = cache.get(key);
      if (!f) { f = bindFunction(mod, ctx, fn, { nargin: args.length, nargout: nout }); cache.set(key, f); }
      return f(args);
    };
  };
  const shared = bindOne(createScriptContext());
  const host = {
    calls: 0,   // chamadas reais (sondagens {probe:true} não contam)
    arity: (fn) => arity?.[fn],
    /** `opts.probe`: chamada de sondagem de larguras (compilação), sem efeito nas estatísticas. */
    call(fn, args, nout, opts) {
      if (!opts?.probe) host.calls++;
      return (opts?.caller ?? shared)(fn, args, nout);
    },
    /** Chamador com contexto próprio (uma instância de bloco): passe em `opts.caller`. */
    bind: () => bindOne(createScriptContext()),
  };
  return host;
}

/**
 * The constants and the default values of a scope that read a parameter (`sc.derived`: name -> expression; `given` says the parameters the scope was given a
 * value for, which keep it), as assignments in the order they need one another. The
 * ones whose names are all known go `before` the init, with the parameter expressions they read; one that needs a variable of the init goes
 * `after` it. Their old values leave `inputs`.
 */
function derivedLines(sc, inputs, given) {
  const derived = Object.fromEntries(Object.entries(sc.derived).filter(([k]) => !(k in sc.params) || !given(k)));
  for (const k of Object.keys(derived)) delete inputs[k];
  const own = Object.entries(sc.params).filter(([k]) => !(k in inputs)).map(([k, p]) => [k, String(p.raw)]);
  const left = new Map([...own, ...Object.entries(derived)]), known = new Set([...Object.keys(inputs), ...KNOWN_WORDS]), before = [];
  const names = (e) => [...e.replace(/'(?:[^']|'')*'/g, '').matchAll(/(?<![\w.])[A-Za-z_]\w*(?!\w)(?!\s*\()/g)].map((m) => m[0]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [k, e] of left) if (names(e).every((n) => known.has(n))) { before.push(`${k} = ${e}; `); known.add(k); left.delete(k); grew = true; }
  }
  return { before: before.join(''), after: [...left].filter(([k]) => k in derived).map(([k, e]) => `${k} = ${e};`) };
}
const KNOWN_WORDS = ['pi', 'inf', 'Inf', 'nan', 'NaN', 'eps', 'true', 'false'];
/** Stage 1 of a run: init of every scope and the parameter / state expressions. Shared by runModel and runScriptRole. */
async function initStage(flat, params, { loader, log }) {
  const pend = pendingExpressions(flat);
  const resolved = { params: {}, states: {} };
  const rootScope = { tag: '', parent: null, init: flat.scripts.init, constants: flat.constants, post: flat.scripts.post, params: {}, derived: flat.derived };
  for (const [k, p] of Object.entries(flat.parameters)) {
    const raw = params[k] !== undefined ? params[k] : (p && typeof p === 'object' && !Array.isArray(p) ? p.value : p);
    rootScope.params[k] = { raw, from: 'self' };
  }
  const scopes = [rootScope, ...(flat.scopes ?? [])];
  const scopeVars = new Map();           // tag -> workspace do init
  const fromParent = new Map();          // tag -> {param: valor} avaliado no escopo do pai
  // Scan once for user-authored names in all scopes and argument expressions.
  const reserved = new Set(JSON.stringify([scopes, flat.scripts, flat.states, flat.components]).match(/__fs_internal_\d+/g) ?? []);
  for (const sc of scopes) {
    const inputs = {}, lines = [];
    const internalVars = new Set(), expressionTemps = new Map();
    let tempId = 0;
    const temp = () => {
      let name;
      do { name = `__fs_internal_${tempId++}`; } while (reserved.has(name));
      internalVars.add(name);
      return name;
    };
    for (const [k, v] of Object.entries(sc.constants ?? {})) inputs[k] = typeof v === 'object' && !Array.isArray(v) ? v.value : v;
    for (const [k, p] of Object.entries(sc.params)) {
      if (p.from === 'parent' && fromParent.get(sc.tag)?.has(k)) { inputs[k] = fromParent.get(sc.tag).get(k); continue; }
      const lit = asInput(p.raw);
      if (lit !== undefined) inputs[k] = lit; else lines.push(`${k} = ${p.raw};`);
    }
    // constants and defaults that read a parameter, when this scope changes one: calculated again before the init, on its first line so its line numbers stay
    const given = (k) => (sc.tag ? sc.params[k].from === 'parent' : params[k] !== undefined), changed = sc.derived && Object.keys(sc.params).some(given);
    const again = changed ? derivedLines(sc, inputs, given) : { before: '', after: [] };
    lines.push(...again.after);
    const childReq = [];                 // expressões de override dos filhos, avaliadas neste workspace
    for (const ch of scopes) {
      if (ch.parent !== sc.tag || ch === sc) continue;
      for (const [k, p] of Object.entries(ch.params)) {
        if (p.from !== 'parent') continue;
        const lit = asInput(p.raw);
        if (lit !== undefined) { if (!fromParent.has(ch.tag)) fromParent.set(ch.tag, new Map()); fromParent.get(ch.tag).set(k, lit); }
        else { const v = temp(); lines.push(`${v} = ${p.raw};`); childReq.push({ ch, k, v }); }
      }
    }
    const mine = pend.map((p, i) => ({ p, i })).filter(({ p }) => (p.scope ?? '') === sc.tag);
    for (const { p, i } of mine) { const v = temp(); expressionTemps.set(i, v); lines.push(`${v} = ${p.expr};`); }
    const argVars = [];                  // `args` dos blocos programáveis deste escopo (script, nlss, simple_c): uma expressão por argumento
    for (const c of flat.components) {
      if (!ARG_BLOCKS.has(c.type) || (c.scope ?? '') !== sc.tag || !String(c.params.args ?? '').trim()) continue;
      const exprs = splitArgs(c.params.args);
      // `Ts` sozinho é o período efetivo do bloco (já resolvido o herdado): fica marcado e o modelo o troca depois da herança
      argVars.push({ id: c.id, names: exprs.map((e) => { if (e.trim() === 'Ts' && c.type !== 'nlss') return null; const v = temp(); lines.push(`${v} = ${e};`); return v; }) });
    }
    const stateVars = [];
    for (const [sName, e] of Object.entries(flat.states)) {
      if ((flat.stateScope?.[sName] ?? '') !== sc.tag) continue;
      if (typeof e !== 'string' || isLiteral(e)) { resolved.states[sName] = typeof e === 'string' ? parseLiteral(e) : e; continue; }
      stateVars.push({ name: sName, temp: temp() }); lines.push(`${stateVars.at(-1).temp} = ${e};`);
    }
    const label = sc.tag ? `init (${sc.tag.replace(/\/$/, '')})` : 'init';
    // the root init also sees the `functions` script (appended, so error lines of the init stay put): linearization/design can call the plant functions
    const src = `${again.before}${sc.init ?? ''}\n${lines.join('\n')}\n${sc.tag === '' ? flat.scripts.functions ?? '' : ''}\n`;
    const ci = compileScript(src, { knownVariables: Object.keys(inputs), name: label });
    if (!ci.ok) throw new Error(fmtErrors(label, ci.errors));
    const ri = await runMain(await loadModule(ci.code, { loader }), createScriptContext(), { inputs });
    if (!ri.ok) throw new Error(fmtErrors(label, [ri.error]));
    Object.assign(ri.vars, ri.texts ?? {});   // a text parameter ('srf') reaches the submodels, the checks and the workspace as text
    for (const line of ri.output) log(typeof line === 'string' ? line : line.warning ?? '');
    const typeOf = new Map(flat.components.map((c) => [c.id, c.type]));
    mine.forEach(({ p, i }) => {
      const name = `${p.id}.${p.param}`, v = ri.vars[expressionTemps.get(i)];
      // raízes e resíduos de zpk / rpk podem ser complexos (como saem de roots, residue, tf2zpk): pares conjugados são validados no bloco
      const cx = (typeOf.get(p.id) === 'zpk' || typeOf.get(p.id) === 'rpk') && COMPLEX_VECTOR_PARAMS.has(p.param) && v && typeof v === 'object' && !Array.isArray(v);
      (resolved.params[p.id] ??= {})[p.param] = cx ? complexVector(name, v) : realValue(name, v);
    });
    for (const { id, names } of argVars) (resolved.params[id] ??= {}).args = names.map((v, j) => (v === null ? EFFECTIVE_TS : realValue(`${id}.args(${j + 1})`, ri.vars[v])));
    stateVars.forEach(({ name, temp: v }) => { resolved.states[name] = realValue(`states.${name}`, ri.vars[v]); });
    for (const { ch, k, v } of childReq) { if (!fromParent.has(ch.tag)) fromParent.set(ch.tag, new Map()); fromParent.get(ch.tag).set(k, realValue(`${ch.tag}${k}`, ri.vars[v])); }
    for (const name of internalVars) delete ri.vars[name];
    scopeVars.set(sc.tag, ri.vars);
  }
  const ri = { vars: scopeVars.get('') };
  const initVars = { ...ri.vars };
  /* constantes e parâmetros de cada instância de submodelo, com o valor já avaliado (para o Workspace: `pai/nome`) */
  const instances = scopes.slice(1).map((sc) => ({ tag: sc.tag, constants: Object.keys(sc.constants ?? {}), parameters: Object.keys(sc.params ?? {}), vars: scopeVars.get(sc.tag) ?? {} }));
  return { resolved, scopes, scopeVars, initVars, instances, vars: ri.vars };
}

/** What the output script of the root receives: the numbers of the init workspace, `t`, the name of the scenario and the recorded signals. */
function postInputs(vars, sim, scenario) {
  const pin = {};
  for (const [k, v] of Object.entries(vars)) if (typeof v === 'number' || Array.isArray(v)) pin[k] = v;
  pin.t = sim.t;
  if (!('scenario' in vars)) pin.scenario = String(scenario);   // the name of the scenario that ran ('' = none), to name a file or a title
  for (const [name, val] of Object.entries(sim.signals)) {
    const id = name.replace(/[^A-Za-z0-9_]/g, '_');
    if (IDENT.test(id)) putSignal(pin, id, val, sim.times?.[name]);
  }
  return pin;
}
/**
 * Stage 4 of a run: post of the root and of the submodel instances over the simulated signals `sim` ({t, signals, times}). Adds what post defined to `init.vars`.
 * `keep`: a script that fails does not throw: its message is in `error`, and what it had printed and drawn stays. The simulation is not lost for it.
 */
async function postStage(flat, init, sim, { loader, log, continuous = false, scenario = '', keep = false }) {
  const { vars, scopes, scopeVars } = init;
  let output = [], figureOps = [], figures = [], error = null;
  const stop = (text) => { if (!keep) throw new Error(text); error ??= text; };
  const files = {};      // what the scripts wrote (writematrix, writetable, csvwrite, dlmwrite), for the page to hand to the person
  /** Runs one post script and keeps the files it wrote: the parts already sent and what is left at the end. */
  const runScript = async (code, inputs) => {
    const ctx = createScriptContext(), r = await runMain(await loadModule(code, { loader }), ctx, { inputs });
    for (const m of ctx.messages) if (m.type === 'files-out') Object.assign(files, m.files);
    Object.assign(files, ctx.conductor.fileSess?.take() ?? {});
    return r;
  };
  const postVars = {};   // what post defined (not the variables and signals it received)
  if (!continuous && flat.scripts.post && flat.scripts.post.trim()) {
    const pin = postInputs(vars, sim, scenario);
    const cp = compileScript(flat.scripts.post, { knownVariables: Object.keys(pin), name: 'post' });
    if (!cp.ok) stop(fmtErrors('post', cp.errors));
    const rp = cp.ok ? await runScript(cp.code, pin) : { ok: true, output: [], figureOps: [], vars: {} };
    if (!rp.ok) stop(fmtErrors('post', [rp.error]));
    output = rp.output.map((l) => (typeof l === 'string' ? l : l.warning ?? ''));
    for (const l of output) log(l);
    figureOps = rp.figureOps;
    const last = figureOps.findLast((o) => o.op === 'set');
    if (figureOps.length) figures = [{ type: 'fig', ops: figureOps, current: last ? last.id : 0 }];
    for (const [k, v] of Object.entries(rp.vars)) if (!(k in vars)) vars[k] = v;
    for (const [k, v] of Object.entries(rp.vars)) if (!(k in pin) && !k.startsWith('__')) postVars[k] = v;
  }
  /* post dos submodelos: um por instância, no workspace do filho; sinais da instância sem o prefixo `pai/` */
  for (const sc of continuous ? [] : scopes.slice(1)) {
    if (!sc.post || !sc.post.trim()) continue;
    const pin = { t: sim.t };
    for (const [k, v] of Object.entries(scopeVars.get(sc.tag) ?? {})) if (typeof v === 'number' || Array.isArray(v)) pin[k] = v;
    for (const [name, val] of Object.entries(sim.signals)) {
      if (!name.startsWith(sc.tag)) continue;
      const id = name.slice(sc.tag.length).replace(/[^A-Za-z0-9_]/g, '_');
      if (!IDENT.test(id)) continue;
      putSignal(pin, id, val, sim.times?.[name]);
    }
    const label = `post (${sc.tag.replace(/\/$/, '')})`;
    const cp = compileScript(sc.post, { knownVariables: Object.keys(pin), name: label });
    if (!cp.ok) { stop(fmtErrors(label, cp.errors)); continue; }
    const rp = await runScript(cp.code, pin);
    if (!rp.ok) stop(fmtErrors(label, [rp.error]));
    for (const l of rp.output) { const t = typeof l === 'string' ? l : l.warning ?? ''; output.push(t); log(t); }
    if (rp.figureOps.length) { figureOps = [...figureOps, ...rp.figureOps]; figures = [{ type: 'fig', ops: figureOps, current: figureOps.findLast((o) => o.op === 'set')?.id ?? 0 }]; }
  }
  for (const k of Object.keys(sim.signals)) if (k.startsWith('__m')) delete sim.signals[k];   // internal meters of the `measure` option: only V_<id>, I_<id>, W_<id>, T_<id> are shown
  for (const k of Object.keys(sim.times ?? {})) if (!(k in sim.signals)) { delete sim.times[k]; delete sim.rates[k]; }
  return { output, figureOps, figures, postVars, ...(error ? { error } : {}), ...(Object.keys(files).length ? { files } : {}) };
}

/**
 * Checks (`model.checks`, from the `checks` of an .evlm; evlm/checks.js): a net or a pin they read gets a hidden wire probe, so it is
 * recorded without a probe of the person's own; `at` gives, for a net, a pin on it (a drawn model has no net names). Returns the name each
 * check reads by the hidden name of its probe (`__ck<k>`).
 */
function addCheckProbes(flat) {
  const hidden = new Map(), refs = [];
  if (!flat.checks?.length) return hidden;
  const nets = new Set(flat.components.flatMap((c) => Object.values(c.ports ?? {})));
  const ids = new Set(flat.components.map((c) => c.id));
  const recorded = new Set([...flat.probes.map((p) => p.name), ...flat.components.filter((c) => c.type === 'probe').map((c) => String(c.params?.name ?? ''))]);
  for (const c of flat.checks) {
    for (const name of checkSignalNames(c)) {
      if ([...hidden.values()].includes(name) || recorded.has(name)) continue;
      const ref = c.at?.[name] ?? name, dot = ref.lastIndexOf('.');
      if (!(dot > 0 && ids.has(ref.slice(0, dot))) && !(nets.has(ref) && ref !== '0')) continue;
      hidden.set(`__ck${hidden.size}`, name);
      refs.push(ref);
    }
  }
  if (hidden.size) flat.probes = [...flat.probes, ...[...hidden.keys()].map((name, k) => ({ name, net: refs[k] }))];
  return hidden;
}
/** Takes the hidden check probes out of the run's signals: {net or pin: {y, times}}. */
function takeCheckSignals(sim, hidden) {
  const out = {};
  for (const [name, net] of hidden) {
    if (!(name in sim.signals)) continue;
    out[net] = { y: sim.signals[name], times: sim.times?.[name] };
    delete sim.signals[name];
    if (sim.times) delete sim.times[name];
    if (sim.rates) delete sim.rates[name];
  }
  return out;
}
/** A discrete signal (samples at `tt`) on the run's instants `t`, each sample held until the next one (NaN before the first). */
function holdOn(t, tt, y) {
  const out = new Float64Array(t.length);
  let k = -1;
  for (let i = 0; i < t.length; i++) {
    while (k + 1 < tt.length && tt[k + 1] <= t[i] + 1e-12 * Math.max(1, Math.abs(t[i]))) k++;
    out[i] = k < 0 ? NaN : y[k];
  }
  return out;
}
/**
 * The checks of a run, evaluated after post (evlm/checks.js): an argument written as an expression and the expression of `expect` are
 * evaluated as EEVL Scripts in the init workspace (the parameters of this run), with `t` the run's instants and each recorded signal a
 * vector on them (a discrete one held between its samples); for `expect`, `t` and the signals are cut to its window. An argument that
 * cannot be evaluated fails its check with the error, prefixed by the argument. Returns [] when the model has none.
 */
async function runChecks(flat, init, sim, extra, { loader, files = {}, scenario = '' }) {
  const mine = (flat.checks ?? []).filter((c) => c.scenario === undefined || [c.scenario].flat().includes(scenario));   // a check of a scenario only counts in it
  if (!mine.length) return [];
  const read = (name) => {
    if (name in sim.signals) return { t: sim.times?.[name] ?? sim.t, y: sim.signals[name], held: !!sim.times?.[name] };
    if (extra[name]) return { t: extra[name].times ?? sim.t, y: extra[name].y, held: !!extra[name].times };
    return null;
  };
  // the workspace of the expressions: the init's numbers and matrices, `t`, and each recorded signal as a vector on `t` (a discrete
  // one held between its samples; a discrete vector signal is left out), built once
  let base = null;
  const baseOf = () => {
    if (base) return base;
    base = { vars: {}, sigs: new Map() };
    for (const [k, v] of Object.entries(init.initVars ?? {})) if (typeof v === 'number' || typeof v === 'string' || Array.isArray(v)) base.vars[k] = v;
    const put = (name, y, tt) => {
      const id = name.replace(/[^A-Za-z0-9_]/g, '_');
      if (!IDENT.test(id) || id === 't' || id in base.vars || base.sigs.has(id)) return;
      if (y instanceof Float64Array) base.sigs.set(id, tt ? holdOn(sim.t, tt, y) : y);
      else if (!tt && Array.isArray(y)) base.sigs.set(id, y);
    };
    for (const [name, y] of Object.entries(sim.signals)) put(name, y, sim.times?.[name]);
    for (const [name, x] of Object.entries(extra)) put(name, x.y, x.times);
    return base;
  };
  /** The workspace over the window after ≤ t ≤ before (the whole run when both are left out): `t` and every signal cut to it, or null when no instant is in it. */
  const inputs = (after, before) => {
    const b = baseOf(), t = sim.t, lo = after ?? -Infinity, hi = before ?? Infinity;
    const tol = 1e-12 * Math.max(1, ...[lo, hi].filter(Number.isFinite).map(Math.abs));
    let i0 = 0, i1 = t.length;
    while (i0 < t.length && t[i0] < lo - tol) i0++;
    while (i1 > i0 && t[i1 - 1] > hi + tol) i1--;
    if (i1 <= i0) return null;
    const cut = (v) => (i0 === 0 && i1 === t.length ? v : v.subarray(i0, i1));
    const pin = { ...b.vars };
    for (const [id, y] of b.sigs) { if (y instanceof Float64Array) pin[id] = cut(y); else putSignal(pin, id, y.map(cut)); }
    pin.t = cut(t);
    return pin;
  };
  const evaluate = async (expr, wrap, pin) => {
    const cp = compileScript(`__ck_v = ${wrap(`(${expr})`)};`, { knownVariables: Object.keys(pin), name: 'checks' });
    if (!cp.ok) throw new Error(cp.errors.map((e) => e.message ?? e.code).join('; '));
    const rp = await runMain(await loadModule(cp.code, { loader }), createScriptContext(), { inputs: pin });
    if (!rp.ok) throw new Error(rp.error?.message ?? String(rp.error));
    return rp.vars.__ck_v;
  };
  const ready = [];
  for (const c of mine) {
    const x = { ...c };
    let at = '';
    try {
      // the arguments first (limits and the window may use the parameters), with the whole run
      for (const k of CHECK_NUMBERS) {
        if (typeof x[k] !== 'string') continue;
        at = `${k} = ${x[k]}: `;
        const v = await evaluate(x[k], (e) => e, inputs());
        x[k] = typeof v === 'number' ? v : NaN;   // a vector or a text: "not a number", never a limit
      }
      if (x.type === 'expect' && CHECK_NUMBERS.every((k) => typeof x[k] !== 'number' || !Number.isNaN(x[k]))) {
        // the expression over the window: t and every signal cut to after ≤ t ≤ before, so a transient outside it is not read
        at = '';
        const pin = inputs(x.after, x.before);
        if (pin) x.ok = (await evaluate(String(x.signal ?? ''), (e) => `all(all(${e}))`, pin)) === 1;
        else x.emptyWindow = true;
      }
      if (x.type === 'match') {
        try {
          if (!Object.hasOwn(files ?? {}, x.reference)) throw new Error('?');
          const { t, rows, width } = signalTable(files[x.reference]), k = x.column ?? 1;
          if (!(Number.isInteger(k) && k >= 1 && k <= width)) throw new Error(`column = ${k} (1..${width})`);
          x.table = { t, y: rows.map((r) => r[k - 1]) };
        } catch (e) { x.tableError = String(e?.message ?? e); }
      }
    } catch (e) { x.error = `${at}${String(e?.message ?? e)}`; }
    ready.push(x);
  }
  return evaluateChecks(ready, { signal: read });
}

/**
 * @param {object} model  eevl-fastsim-model (diagram ou netlist)
 * @param {Record<string, any>} [params]  valores dos `parameters` (substituem o valor da tabela)
 * @param {{loader?:Function, onProgress?:(f:number)=>void, onLog?:(s:string)=>void, signal?:{aborted:boolean}, onChunk?:Function, chunkSignals?:string[]|((recorded:string[])=>string[]), chunkMs?:number}} [opts]
 *   `keepResult`: a script final que falha não derruba a simulação: o resultado volta com a mensagem em `postError`
 *   `chunkSignals` pode ser função dos nomes gravados (modo ao vivo)
 */
export async function runModel(model, params = {}, { loader, onProgress, onLog, signal, onChunk, chunkSignals, chunkMs, continuous = false, yieldMs = 0, onYield, inject = null, scenario = '', keepResult = false } = {}) {   // continuous / yieldMs / onYield: scope mode and a cooperative driver (Worker pause), see simulateSteps
  const log = (s) => { if (onLog) onLog(String(s)); };
  const chk = validateModel(withFiles(model, params));
  if (!chk.ok) throw new Error(`modelo inválido: ${chk.errors.join('; ')}`);
  const flat = lowerEquations(inject ? injectSine(chk.flat, inject) : chk.flat);   // `inject`: AC sweep input (see analysis.js)

  const checksOn = !inject && !continuous && flat.checks?.length > 0;   // a sweep's runs and the scope have no checks
  const hidden = checksOn ? addCheckProbes(flat) : new Map();

  /* 1) init + expressões: um workspace por escopo (raiz e uma instância de submodelo cada), pai antes do filho */
  const init = await initStage(flat, params, { loader, log });
  const { resolved, initVars, instances } = init;

  /* 2) funções dos blocos de script */
  const SAMPLED = new Set(['nl_resistor', 'sat_inductor', 'nl_capacitor']);   // `mode: 'fn'` amostra uma função de scripts.functions na compilação
  const fnNames = [...new Set([...flat.components.filter((c) => c.type === 'script' || (SAMPLED.has(c.type) && c.params.mode === 'fn')).map((c) => String(c.params.fn ?? 'myfn')),
    ...flat.components.filter((c) => c.type === 'nlss').flatMap((c) => [String(c.params.fn ?? 'f'), String(c.params.gn ?? 'g')].filter((n) => n.trim()))])];
  let scriptHost = null;
  if (fnNames.length) {
    const cf = compileScript(flat.scripts.functions, { exportFunctions: fnNames, name: 'functions' });
    if (!cf.ok) throw new Error(fmtErrors('functions', cf.errors));
    scriptHost = makeHost(await loadModule(cf.code, { loader }), cf.functionArity);
  }

  /* 3) compilar e simular */
  const plan = compileModel(flat, resolved, { scriptHost });
  for (const w of plan.warnings ?? []) log(`aviso: ${w}`);
  log(`compilado: ${plan.blocks.length} blocos, ${plan.signals.length} sinais, dt=${plan.sim.dt}`);
  const csig = typeof chunkSignals === 'function' ? chunkSignals(plan.records.flatMap((r) => r.names)) : chunkSignals;
  const it = simulateSteps(plan, { scriptHost, onProgress, signal, onLog, onChunk, chunkSignals: csig, chunkMs, continuous, analysisReservedNames: Object.keys(initVars), yieldMs: onYield ? (yieldMs || 30) : 0 });
  let step = it.next();
  while (!step.done) { await onYield?.(step.value); step = it.next(); }
  const sim = step.value;
  log(`simulado: ${sim.stats.steps} passos em ${sim.stats.wallMs.toFixed(0)} ms`);

  /* 4) post, then the checks */
  const { vars } = init;
  const checkSignals = takeCheckSignals(sim, hidden);
  const { output, figureOps, figures, postVars, files, error } = await postStage(flat, init, sim, { loader, log, continuous, scenario, keep: keepResult });
  const checks = checksOn ? await runChecks(flat, init, sim, checkSignals, { loader, files: model.files, scenario }) : [];
  return { t: sim.t, signals: sim.signals, times: sim.times ?? {}, rates: sim.rates ?? {}, figures, figureOps, output, stats: sim.stats, vars, initVars, postVars, instances, sigInfo: plan.sigInfo, checks, ...(files ? { files } : {}), ...(error ? { postError: error } : {}) };
}
export { flattenModel };


/**
 * The flat components of a model with every parameter as a number, matrix or text: init and expressions evaluated as in a run, nothing compiled or
 * simulated. Used by the algebraic analyses (power flow of a drawn SEP region, sep-flow.js).
 */
export async function resolveComponents(model, params = {}, { loader, onLog } = {}) {
  const chk = validateModel(withFiles(model, params), undefined, { flow: true });
  if (!chk.ok) throw new Error(`modelo inválido: ${chk.errors.join('; ')}`);
  const flat = lowerEquations(chk.flat);
  const { resolved } = await initStage(flat, params, { loader, log: (s) => { if (onLog) onLog(String(s)); } });
  return flat.components.map((c) => ({ ...c, params: resolvedParams(c, resolved) }));
}

/**
 * Host das funções de `scripts.functions` para os blocos `script` de um modelo (a RMS da SEP os roda no motor de blocos); `null` se o modelo não tem bloco script.
 * @returns {Promise<object|null>}
 */
export async function scriptHostOf(model, params = {}, { loader } = {}) {
  const chk = validateModel(withFiles(model, params), undefined, { flow: true });
  if (!chk.ok) throw new Error(`modelo inválido: ${chk.errors.join('; ')}`);
  const flat = lowerEquations(chk.flat), names = [...new Set(flat.components.filter((c) => c.type === 'script').map((c) => String(c.params.fn ?? 'myfn')))];
  if (!names.length) return null;
  const cf = compileScript(flat.scripts.functions, { exportFunctions: names, name: 'functions' });
  if (!cf.ok) throw new Error(fmtErrors('functions', cf.errors));
  const host = makeHost(await loadModule(cf.code, { loader }), cf.functionArity);
  host.modelStates = (await initStage(flat, params, { loader, log: () => {} })).resolved.states ?? {};   // valores iniciais dos `states` (blocos script com estado), para o motor de blocos da RMS
  return host;
}

/**
 * Runs only the init (role `init`) or only the post (role `post`, over the signals of an earlier run: `result` = {t, signals, times}) of a model,
 * for the ▶ of the script tabs. Answers what a normal run would show for that script: {output, vars, initVars, postVars, instances, figures, figureOps}.
 */
export async function runScriptRole(model, role, params = {}, { loader, onLog, result = null, scenario = '' } = {}) {
  const log = (s) => { if (onLog) onLog(String(s)); };
  const chk = validateModel(withFiles(model, params));
  if (!chk.ok) throw new Error(`modelo inválido: ${chk.errors.join('; ')}`);
  const flat = lowerEquations(chk.flat);
  const init = await initStage(flat, params, { loader, log });
  const base = { initVars: { ...init.vars }, instances: init.instances, output: [], figures: [], figureOps: [], postVars: {} };
  if (role !== 'post') return { ...base, vars: init.vars };
  if (!result?.t) throw new Error('post: no simulation result');
  const post = await postStage(flat, init, { t: result.t, signals: result.signals ?? {}, times: result.times ?? {} }, { loader, log, scenario });
  return { ...base, ...post, vars: init.vars };
}
const sameData = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' ? a !== a && b !== b : Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameData(x, b[i])));
/** Whether running the scripts of the model again may give other values: a draw, or the clock. The rest is always the same. */
export const changesByRun = (model) => /\b(?:rand\w*|shuffle|tic|toc)\b/.test([model, ...Object.values(model.submodels ?? {})].flatMap((m) => Object.values(m.scripts ?? {})).join('\n'));
/**
 * The analysis of who reads the model (`code`), over an earlier run, apart from the scripts of the author: it starts from the workspace the author's output script
 * leaves (run again here, with nothing of it shown or saved) and has its own figures, so `clear`, `close all` or a new value reach only what is the reader's.
 * Answers {output, figureOps, files, vars: what is new, changed: what has another value than the author's, error}; it never throws for an error of the reader's code.
 */
export async function runReaderScript(model, code, params = {}, { loader, onLog, result = null, scenario = '' } = {}) {
  const log = (s) => { if (onLog) onLog(String(s)); }, quiet = () => {};
  if (!result?.t) throw new Error('post: no simulation result');
  const chk = validateModel(withFiles(model, params));
  if (!chk.ok) throw new Error(`modelo inválido: ${chk.errors.join('; ')}`);
  const flat = lowerEquations(chk.flat), init = await initStage(flat, params, { loader, log: quiet });
  const run = async (text, inputs, name) => {
    const cp = compileScript(text, { knownVariables: Object.keys(inputs), name });
    if (!cp.ok) return { error: fmtErrors(name, cp.errors), vars: {}, texts: {}, output: [], figureOps: [], files: {} };
    const ctx = createScriptContext(), r = await runMain(await loadModule(cp.code, { loader }), ctx, { inputs }), files = {};
    for (const m of ctx.messages) if (m.type === 'files-out') Object.assign(files, m.files);
    return { ...r, error: r.ok ? null : fmtErrors(name, [r.error]), files: Object.assign(files, ctx.conductor.fileSess?.take() ?? {}) };
  };
  // a script that draws or reads the clock may give other values when it runs again: the ones of the result are used (`scriptVars`)
  Object.assign(init.vars, result.scriptVars?.init);
  const pin = postInputs(init.vars, { t: result.t, signals: result.signals ?? {}, times: result.times ?? {} }, scenario);
  const author = await run(flat.scripts.post?.trim() ? flat.scripts.post : ';', pin, 'post');   // a script that fails leaves what it had made
  for (const [k, v] of Object.entries(result.scriptVars?.post ?? {})) { if (typeof v === 'string') author.texts[k] = v; else author.vars[k] = v; }
  const own = await run(String(code), { ...pin, ...author.vars, ...author.texts }, 'análise');
  const output = own.output.map((l) => (typeof l === 'string' ? l : l.warning ?? '')); for (const l of output) log(l);
  const names = Object.keys(own.vars).filter((k) => !k.startsWith('__')), known = (k) => Object.hasOwn(author.vars, k);
  return { output, figureOps: own.figureOps, vars: Object.fromEntries(names.filter((k) => !known(k)).map((k) => [k, own.vars[k]])),
    changed: Object.fromEntries(names.filter((k) => known(k) && !sameData(own.vars[k], author.vars[k])).map((k) => [k, own.vars[k]])), error: own.error, ...(Object.keys(own.files).length ? { files: own.files } : {}) };
}
