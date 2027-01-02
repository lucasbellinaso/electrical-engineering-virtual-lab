// Ts herdado visto pelo editor do FastSim, antes de simular: o mesmo algoritmo do motor (inherit-ts.js) sobre o modelo salvo achatado, avaliando
// apenas números, pi, + - * / ^ e as constantes/parâmetros numéricos do modelo (como min-ts.js, estimateMinTs). Um Ts que depende de scripts fica
// desconhecido ("definido ao simular"); o motor dá o valor exato. Sem DOM.
import { flattenModel, portSpecs, CLOCKED_TRIGGER_TYPES } from './model.js';
import { triggerPeriod } from './sub-controls.js';
import { BLOCKS, inheritsTs, sampleRate, autoDomain, DOMAIN_TS, wrapOnly, carriesRate } from './blocks.js';
import { evalConstant } from './sample-rate.js';
import { resolveInheritedTs, isInheritTs } from './inherit-ts.js';

/** Valores escalares numéricos de constantes/parâmetros de um modelo. */
function scalarsOf(m) {
  const vars = {};
  for (const group of [m?.constants, m?.parameters]) {
    for (const [k, v] of Object.entries(group ?? {})) {
      const x = group === m?.parameters ? v?.value : v;
      const n = typeof x === 'number' ? x : evalConstant(x);
      if (Number.isFinite(n)) vars[k] = n;
    }
  }
  return vars;
}

/** Nó das entradas sem fonte conhecida no editor. */
const UNKNOWN = '?';
/** Tipos que só existem antes da compilação e também herdam (o `expression` vira `script` no motor). */
const inheritsBefore = (type, p) => inheritsTs(type, p) || (type === 'expression' && isInheritTs(p?.Ts));

/**
 * Ts herdado de cada bloco com Ts = -1 do modelo (ids do modelo achatado: dentro de submodelos, `X1/D1`).
 * @param {object} model  modelo do FastSim (diagrama ou netlist)
 * @param {object} [library]  biblioteca de submodelos (a mesma de flattenModel)
 * @returns {Map<string, {Ts:number, offset:number, from:string, unknown?:true} | {error:'continuous'|'const'|'loop', input?:number, from?:string}>}
 */
export function estimateInheritedTs(model, library) {
  const flat = flattenModel(model, library);
  const vars = scalarsOf(model);
  const ev = (v) => (typeof v === 'number' ? v : evalConstant(v, vars));
  const driver = new Map(), comps = [];
  for (const c of flat.components) {   // already in the engine form (flattenModel normalizes, as for the simulation)
    let specs;
    try { specs = portSpecs(c.type, c.params ?? {}); } catch { continue; }
    comps.push({ c, specs });
    for (const s of specs) if (s.dir === 'out' && c.ports?.[s.id] !== undefined) driver.set(String(c.ports[s.id]), c.id);
  }
  // a block inside a subsystem with a wired enable or trigger (and the ones above it) does not carry the rate of its inputs (model.js, applyEnableGates)
  const scopes = new Map((flat.scopes ?? []).map((s) => [s.tag, s]));
  const gated = (c, reset = false) => { for (let s = scopes.get(c.scope); s; s = scopes.get(s.parent)) if ((s.enable?.net !== undefined && (!reset || s.enable.outputs === 'reset')) || (!reset && s.trigger)) return true; return false; };
  const trig = (c) => { for (let s = scopes.get(c.scope); s; s = scopes.get(s.parent)) if (s.trigger) return true; return false; };   // the trigger is the clock of a block with a period of its own (C8c): its output is not a periodic signal
  // the triggers above a block (its scope and the ones that hold it), and the component that drives each one
  const triggersOf = (c) => { const out = []; for (let s = scopes.get(c.scope); s; s = scopes.get(s.parent)) if (s.trigger) out.push(s.trigger); return out; };
  const byId = new Map(flat.components.map((x) => [x.id, x]));
  /** The period of the origin of the trigger of a block (`triggerPeriod`, the rule of the compiler), or null when it cannot be shown from the model. */
  const originOf = (c) => {
    const trs = triggersOf(c), src = trs.length === 1 ? byId.get(driver.get(String(trs[0].net))) : null;
    const num = (v, d) => { if (v === undefined || v === '') return d; const r = ev(v); return r === null || r === undefined ? NaN : r; };   // present but not resolvable: unknown (NaN), never the default
    const p = src?.params ?? {};
    return triggerPeriod(trs.map((t) => t.edge), src ? { type: src.type, sync: src.type === 'carrier' && String(src.ports?.sync) === String(trs[0].net), params: { timing: p.timing ?? 'freq', f: num(p.f), duty: num(p.duty, 0.5), v1: num(p.v1, 0), v2: num(p.v2, 1) } } : null);
  };
  const nodes = [], obsOf = new Map();
  for (const { c, specs } of comps) {
    const p = c.params ?? {};
    // pino solto ou rede sem bloco produtor (porta de entrada de um submodelo aberto sozinho): taxa desconhecida até simular
    const ins = specs.filter((s) => s.dir === 'in').map((s) => (c.ports?.[s.id] === undefined ? UNKNOWN : driver.get(String(c.ports[s.id])) ?? UNKNOWN));
    let kind = 'continuous', rate;
    if (autoDomain(c.type, p)) kind = 'auto';
    else if (inheritsBefore(c.type, p)) kind = 'inherit';
    else if (c.type === 'constant') kind = 'const';
    else if (BLOCKS[c.type] || c.type === 'expression') {
      const type = c.type === 'expression' ? 'script' : c.type;
      const raw = wrapOnly(c.type, p) || (DOMAIN_TS.has(c.type) && c.type !== 'nlss' && p.domain !== 'discrete') ? undefined : p.Ts;
      const Ts = raw === undefined || raw === '' ? 0 : ev(raw);
      if (Ts === null || Ts === undefined || !Number.isFinite(Ts)) kind = BLOCKS[type]?.sampleTime ? 'unknown' : carriesRate(type) && ins.length ? 'pure' : 'continuous';
      else {
        const off = p.offset === undefined || p.offset === '' ? 0 : ev(p.offset);
        const r = sampleRate(type, { ...p, Ts, offset: Number.isFinite(off) ? off : 0 });
        if (r) { kind = 'sampled'; rate = r; }
        else if (carriesRate(type) && ins.length) kind = 'pure';
      }
    } else continue;   // componente físico: não produz sinal de bloco (sensores ficam fora de `nodes` e contam como contínuos)
    if ((kind === 'const' || kind === 'pure') && gated(c)) kind = 'continuous';
    // a block with the trigger as its clock (C8c): `Ts = -1` / auto takes the period of the origin when it can be shown, and is unknown until the run when it cannot
    let feeds = ins;
    if (CLOCKED_TRIGGER_TYPES.has(c.type) && trig(c) && (kind === 'inherit' || kind === 'auto')) {
      const Ts = originOf(c);
      nodes.push({ id: `${c.id}#origin`, ...(Ts === null ? { kind: 'unknown' } : { kind: 'sampled', rate: { Ts, offset: 0 } }), ins: [] });
      kind = 'inherit'; feeds = [`${c.id}#origin`];   // the block inherits from the origin of the trigger, not from its data inputs
    }
    nodes.push({ id: c.id, kind, ...(rate ? { rate } : {}), ins: feeds });
    if ((kind === 'sampled' || kind === 'inherit' || kind === 'auto') && (gated(c, true) || trig(c))) {   // outputs=reset: the block keeps its own clock, but whoever reads its output sees a continuous signal
      nodes.push({ id: `${c.id}#out`, kind: 'continuous', ins: [] });
      obsOf.set(c.id, `${c.id}#out`);
    }
  }
  for (const n of nodes) n.ins = n.ins.map((i) => obsOf.get(i) ?? i);
  nodes.push({ id: UNKNOWN, kind: 'unknown', ins: [] });
  const { rates, errors } = resolveInheritedTs(nodes);
  const out = new Map(rates);
  for (const e of errors) out.set(e.id, { error: e.reason, ...(e.input !== undefined ? { input: e.input } : {}), ...(e.from !== undefined ? { from: e.from } : {}) });
  return out;
}
