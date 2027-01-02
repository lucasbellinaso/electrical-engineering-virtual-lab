import {requireElectricalReferences} from './reference.js';
import {subControls, controlConflicts, conflictText, legacyControlFields, triggerPeriod} from './sub-controls.js';
/**
 * Modelo do simulador rápido: validação, achatamento hierárquico e compilação para um plano executável
 * (docs/FAST-SIM.md, seções 3 e 5). Aceita o diagrama do editor (`model.diagram`) ou um `model.netlist`
 * `{components:[{id,type,params,ports:{porta:nome-da-rede}}]}`; redes chamadas '0' ou 'gnd' são a referência de qualquer domínio.
 * @module fastsim/model
 */
import { createRegistry, fromJSON, computeNets, descriptorPorts, bypassPins } from '../editor/document.js?v=1.1.183';
import { resolvePuFields, puFieldsOf, regionsOf } from '../editor/region-pu-fields.js?v=1.1.183';
import { isDrawingType } from '../editor/drawing.js?v=1.1.183';
import { parseBundleDomain } from '../editor/conductors.js?v=1.1.183';
import { groupsOf, hasUniProfile, expandGroupPins, returnPin, dcLinePins, DC_LINE_SETS } from '../editor/port-profile.js?v=1.1.183';
import { dcLineMatrices } from '../editor/dc-line-parameters.js?v=1.1.183';
import { clockPlan } from './clock.js';
import { bankConnection, isLateral, legTerminals, PHASE_SETS, phaseList, phaseSet, presentPins, switchPoles, windingPhases } from '../editor/phase-sets.js?v=1.1.183';
import { plateModelParams } from '../editor/transformer-nameplate.js?v=1.1.183';
import { controlledStyle, timedSwitch, validateControlledParams } from '../editor/controlled-source-symbols.js?v=1.1.183';
import { createFastSimRegistry, subKeyOf, fmtValue, functionNames, renameFunctions, STRING_PARAMS } from './submodel.js';
export { STRING_PARAMS };
import { fastsimDomain, FASTSIM_ALIASES, FASTSIM_MODEL_TYPES, isUnifiedBox, normalizeComponent, pwmChannels, LABEL_TYPES, isBundleBlock, MEASURE_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { widgetSignalNames } from '../editor/domains/fastsim-widgets.js?v=1.1.183';
import { BLOCKS, WIDGET_SINKS, widgetConfigText, toVec, sineTiming, INTEGRATION_METHODS, sampleRate, inheritsTs, timerBlockConfig, DOMAIN_TS, LATCH_MODES, COUNTER_MODES, fsmPins, autoDomain, wrapOnly, carriesRate } from './blocks.js';
import { isInheritTs, resolveInheritedTs, inheritErrorText } from './inherit-ts.js';
import {traceTimerCuts} from './timer.js';
import { createNetwork } from './network.js';
import { INTERNAL_CURRENT, PROBE_VARS, PROBE_FLOW_VARS } from './probe-vars.js';
import { expandPowerMeters } from './meter-expand.js';
import { expandCplAc } from './cpl-ac.js';
import { capacitanceFromQ, inductanceFromQ, resistanceFromP } from '../editor/shunt-equivalents.js?v=1.1.183';
import { gridImpedances } from '../editor/grid-equivalent.js?v=1.1.183';
import { lineGroundPin, lineMatrices, lineNeutral, sequenceToPhase } from '../editor/line-parameters.js?v=1.1.183';
import { createInductionMotor, createDcMachine, createPmsm } from './devices.js';
import { cplDcCurve, cplDcBank } from './cpl.js';
import { curveSource } from '../core/photovoltaic.js';
import { regulatorParams } from './voltage-regulator.js';

export const MODEL_FORMAT = 'eevl-fastsim-model';
export const DEFAULT_SIM = Object.freeze({ tStop: 0.1, dt: 1e-6, mechDecimation: 10, thermalDecimation: 1000, decimation: 10, recordInterval: 0, maxSwitchIter: 8, cacheLimit: 4096, switchingEvents: false, diodeLocalization: 'fast', autoEventQuant: false, physicalCoupling: 'explicit', eventQuant: 1 / 64, eventCacheLimit: 8192, autoDecimation: false, steadyStart: false, integration: 'tustin' });
const GROUND_NAMES = new Set(['0', 'gnd', 'GND']);
/** An argument written as `Ts` alone: the block's effective period, known only once inherited periods are resolved (programmable blocks). */
export const EFFECTIVE_TS = Object.freeze({ effectiveTs: true });

const registry = createRegistry([fastsimDomain]);
const DESC = FASTSIM_MODEL_TYPES;   // editor types + the canonical voltage sensor voltmeter (p, n, v; grounded=1: p, v)
/** Canonical voltmeter referred to ground (`grounded` = 1 / '1' / true): no port n, it reads V(p) - V(0). */
/** Boolean option of a component (true | 1 | '1' | 'true'). */
const isOn = (v) => v === true || v === 1 || v === '1' || v === 'true';
/** Period analyses a meter can ask for (properties `analysis*` of the voltmeter / ammeter): [parameter, result field]. */
const ANALYSIS_FIELDS = [['analysisMean', 'mean'], ['analysisRms', 'rms'], ['analysisIntegral', 'integral'], ['analysisIntegral2', 'integralSquared']];
export const meterGrounded = (params) => { const v = params?.grounded; return v === true || v === 1 || v === '1' || v === 'true'; };

/* ----------------------------- literais ----------------------------- */
const SCALAR_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
function scalarLiteral(t) {
  const x = t.trim();
  if (SCALAR_RE.test(x)) return Number(x);
  if (/^[+-]?(inf|Inf)$/.test(x)) return x[0] === '-' ? -Infinity : Infinity;
  if (/^[+-]?pi$/.test(x)) return x[0] === '-' ? -Math.PI : Math.PI;
  throw new RangeError(x);
}
/** "12", "1e-3", "-inf", "[1 2; 3 4]", "[1,2,3]" -> number | number[][]. Lança RangeError se não for literal. */
export function parseLiteral(v) {
  if (typeof v === 'number' || Array.isArray(v) || typeof v === 'boolean') return typeof v === 'boolean' ? (v ? 1 : 0) : v;
  const s = String(v).trim();
  if (!s) throw new RangeError('vazio');
  if (s[0] !== '[') return scalarLiteral(s);
  if (/^\[\s*\]$/.test(s)) return [];   // vetor vazio (zeros, polos e resíduos opcionais de zpk / rpk)
  if (s.at(-1) !== ']') throw new RangeError(s);
  const rows = s.slice(1, -1).split(/;|\n/).map((r) => r.trim()).filter(Boolean).map((r) => r.split(/[\s,]+/).filter(Boolean).map(scalarLiteral));
  if (!rows.length || rows.some((r) => r.length !== rows[0].length)) throw new RangeError(s);
  return rows;
}
export function isLiteral(v) { try { parseLiteral(v); return true; } catch { return false; } }

/* ----------------------------- portas ----------------------------- */
const DIR = (p) => (p.kind === 'signal-in' ? 'in' : p.kind === 'signal-out' ? 'out' : p.domain === 'mechanical' ? 'm' : p.domain === 'thermal' ? 'th' : 'e');
const seq = (pre, n) => Array.from({ length: n }, (_, i) => `${pre}${i + 1}`);
/** Valor de parâmetro estrutural (n, nin, nout, signs), literal. */
const structural = (params, k, dflt) => { const v = params?.[k]; if (v === undefined) return dflt; const x = typeof v === 'number' ? v : Number(v); return Number.isFinite(x) ? x : dflt; };
/** Portas de um tipo canônico: [{id, dir:'e'|'m'|'th'|'in'|'out'}]. Lança Error se o tipo for desconhecido. */
export function portSpecs(type, params = {}) {
  const base = portSpecsOf(type, params), sides = groupsOf(type, params);
  if (!sides.length) return base;
  // unifilar profile (`view` = 'uni', written by net names: `S=bus`): the group ports and the neutral port stand for the physical pins of their sides (expandGroupPins)
  const gone = new Set(sides.flatMap((x) => [...x.pins, ...(x.neutral ? x.neutral.pins : [])]));
  const own = sides.flatMap((x) => [x.group, ...(x.neutral ? [x.neutral.id] : [])]);
  return [...own.map((id) => ({ id, dir: 'e' })), ...base.filter((p) => !gone.has(p.id) && !own.includes(p.id))];
}
function portSpecsOf(type, params = {}) {
  const I = (id) => ({ id, dir: 'in' }), O = (id) => ({ id, dir: 'out' });
  if (params.phases !== undefined && !PHASE_SETS.includes(String(params.phases))) throw new Error(`phases inválido (${params.phases}); use ${PHASE_SETS.join(', ')}`);
  switch (type) {
    case 'sum': return [...seq('u', String(params.signs ?? '+-').length).map(I), O('y')];
    case 'vcontrolled': case 'icontrolled': return [{ id: 'p', dir: 'e' }, { id: 'n', dir: 'e' }, I('u')];   // `name` style: u is the written signal (toNetlist)
    case 'switch': case 'switch_nc': return [...switchPoles(params).filter((k) => k === 0).flatMap(polePins), ...(timedSwitch(params) ? [] : [I('g')]),   // `name` style: g is the written signal (toNetlist); `timed`: no command input (timedContacts)
      ...switchPoles(params).filter((k) => k > 0).flatMap(polePins)];
    case 'switch_spdt': return [{ id: 'p', dir: 'e' }, { id: 'n', dir: 'e' }, I('g'), { id: 'q', dir: 'e' }];
    case 'product': return [...seq('u', structural(params, 'n', 2)).map(I), O('y')];
    case 'divide': return [I('n'), I('d'), O('y')];   // layout (symbolStyle) only moves the pins in the editor
    case 'mux': return [...seq('u', structural(params, 'n', 2)).map(I), O('y')];
    case 'selector': return [I('u'), ...(params.mode === 'port' ? [I('idx')] : []), O('y')];
    case 'pwm': { const ch = pwmChannels(params); return [...ch.map((x) => I(x.m)), ...(params.carrier === 'triangle' || params.carrier === 'sawtooth' ? [] : [I('c')]), ...ch.flatMap((x) => [O(x.g), O(x.gn)])]; }
    case 'logic': case 'minmax': return [...seq('u', structural(params, 'n', 2)).map(I), O('y')];
    case 'integrator': case 'dintegrator': return [I('u'), ...(['reset', 'reset-pause'].includes(params.layout) ? [I('r')] : []), ...(['reset-pause', 'wrap-pause'].includes(params.layout) ? [I('h')] : []), ...(params.layout === 'ext-limits' ? [I('lo'), I('hi')] : []), O('y')];   // r: reset, h: pausa (hold), lo / hi: limites inferior e superior externos
    case 'filter': case 'dfilter': return [I('u'), ...(String(params.kind ?? 'lpf') === 'lpf' && (params.hold === true || params.hold === 'true') ? [I('h')] : []), O('y')];   // h: pausa (hold) externa, opcional (hold=true), só no passa-baixas
    case 'pid': { const meas = params.derivOn === 'measurement' && params.entry !== 'tf', on = (v) => v === true || v === 'true'; return [...(meas ? [I('r'), I('m')] : [I('e')]), ...(on(params.awin) ? [I('aw')] : []), ...(on(params.hold) ? [I('h')] : []), O('y')]; }   // e (ou r e m: derivativo sobre a medida), aw: anti-windup externo, h: hold
    case 'tf': case 'ss': case 'dtf': case 'dss': case 'zpk': case 'rpk': return [I('u'), O('y')];   // resizable boxes (cols x rows): the pins do not change
    case 'lut': return [I('u'), ...(String(params.dimension ?? 1) === '2' ? [I('v')] : []), O('y')];
    case 'fsm': { const f = fsmPins(params); return [I('reset'), ...seq('c', f.nin).map(I), O('st'), ...seq('y', f.nout).map(O)]; }
    case 'counter': return [...(COUNTER_MODES[params.mode ?? 'up'] ?? COUNTER_MODES.up).map(I), O('y')];
    case 'latch': return [...(LATCH_MODES[params.mode ?? 'latch'] ?? LATCH_MODES.latch).map(I), O('q'), O('qn')];
    case 'mathfn': return [I('u'), ...(params.fn === 'atan2' || params.fn === 'mod' ? [I('v')] : []), O('y')];
    case 'demux': return [I('u'), ...seq('y', structural(params, 'n', 2)).map(O)];
    case 'expression': return [...seq('u', structural(params, 'nin', 1)).map(I), ...seq('y', structural(params, 'nout', 1)).map(O)];
    case 'script': case 'nlss': case 'simple_c': case 'sim_dsp': { const k = Math.max(0, Number(params.npwm ?? 0) || 0), nd = Math.max(0, structural(params, 'nout', 1) - k); return [...seq('u', structural(params, 'nin', 1)).map(I), ...seq('y', nd).map(O), ...Array.from({ length: k }, (_, j) => [O('g' + (j + 1)), O('gn' + (j + 1))]).flat()]; }
    case 'c_function': case 'blackbox': return [...seq('u', structural(params, 'nin', 1)).map(I), ...seq('y', structural(params, 'nout', 1)).map(O)];
    case 'port': { const k = params.portKind ?? 'e'; return k === 'in' ? [O('y')] : k === 'out' ? [I('u')] : [{ id: 'p', dir: k }]; }
    case 'diode': return [{ id: 'a', dir: 'e' }, { id: 'k', dir: 'e' }, { id: 'j', dir: 'th' }];   // j is optional (thermal = pin | label)
    case 'igbt': return [{ id: 'c', dir: 'e' }, { id: 'e', dir: 'e' }, I('g'), { id: 'j', dir: 'th' }];   // j is optional (thermal = pin | label; none: ignored)
    case 'mosfet': return [{ id: 'd', dir: 'e' }, { id: 's', dir: 'e' }, I('g'), { id: 'j', dir: 'th' }];
    case 'gearbox': return ['p', 'n', ...(params.angle === 'planetary' || params.angle === 'split' ? ['q'] : [])].map((id) => ({ id, dir: 'm' }));   // `angle` = topology
    case 'sep_phasor_meter': case 'sep_shunt_current': case 'sep_shunt_voltage': {   // RMS phasor measurement and commanded shunt sources (docs/SEP-RMS-INVERTER.md)
      const cmd = type === 'sep_phasor_meter' ? [] : type === 'sep_shunt_current' ? (params.frame === 'voltage' ? ['ip', 'iq'] : ['ire', 'iim']) : (params.frame === 'voltage' ? ['ed', 'eq'] : ['ere', 'eim']);
      const out = type === 'sep_phasor_meter' ? ['vre', 'vim', 'vmag', 'vang'] : ['itre', 'itim', 'ipt', 'iqt', 'P', 'Q'];
      return [...['a', 'b', 'c'].map((id) => ({ id, dir: 'e' })), ...cmd.map(I), ...out.map(O)];
    }
    case 'gatedelay': return [I('u'), O('y')];   // internal block of the switches (switchBank)
    case 'opamp': return [{ id: 'p', dir: 'e' }, { id: 'n', dir: 'e' }, { id: 'o', dir: 'e' }];
    case 'equivalent_grid': return ['a', 'b', 'c', ...(returnPin(params) ? ['n'] : [])].map((id) => ({ id, dir: 'e' }));   // Thévenin equivalent (gridBank)
    case 'voltage_regulator': return [...presentPins(params, ['a', 'b', 'c']), ...presentPins(params, ['a2', 'b2', 'c2']), ...(returnPin(params) ? ['n'] : [])].map((id) => ({ id, dir: 'e' }));   // step voltage regulator (voltage-regulator.js)
    case 'phase_tap': return ['a', 'b', 'c', ...presentPins(params, ['a2', 'b2', 'c2'])].map((id) => ({ id, dir: 'e' }));   // start of a lateral (lineElements)
    case 'line': return [...presentPins(params, ['a', 'b', 'c']), ...presentPins(params, ['a2', 'b2', 'c2']), ...(lineGroundPin(params) ? ['g'] : []), ...(lineNeutral(params) ? ['pn', 'qn'] : [])].map((id) => ({ id, dir: 'e' }));   // three-phase line (lineElements)
    case 'line_dc': { const q = dcLinePins(params); return [...q.end1, ...q.end2, ...(q.g ? [q.g] : [])].map((id) => ({ id, dir: 'e' })); }   // DC line (dcLineElements)
    case 'fault_dc': return [...dcLinePins(params).end1, 'g'].map((id) => ({ id, dir: 'e' }));   // DC fault (faultDcBank)
    case 'converter_station': return ['a', 'b', 'c', ...dcLinePins(params).end1].map((id) => ({ id, dir: 'e' }));   // power-flow converter station (hybrid-flow.js); no EMT model
    case 'breaker_dc': { const q = dcLinePins(params); return [...q.end1.map((id) => ({ id, dir: 'e' })), ...q.end2.map((id) => ({ id, dir: 'e' })), ...(params.control === 'signal' ? [{ id: 'cmd', dir: 'in' }] : [])]; }   // DC breaker (breakerDcBank)
    case 'capacitor3ph': case 'inductor3ph': case 'resistor3ph': return [...shuntPins(params)].map((id) => ({ id, dir: 'e' }));   // three-phase R/L/C bank (shuntBank)
    case 'transformer3ph': return [...windingPins(params, 0, ['A', 'B', 'C']), 'N', ...windingPins(params, 1, ['a', 'b', 'c']), 'n', ...(String(params.windings) === '3' ? [...windingPins(params, 2, ['t1', 't2', 't3']), 'tn'] : [])].map((id) => ({ id, dir: 'e' }));   // the editor drops N / n on a delta side; the model keeps them (optional, ignored there)
    case 'voltmeter': return meterGrounded(params) ? [{ id: 'p', dir: 'e' }, O('v')] : [{ id: 'p', dir: 'e' }, { id: 'n', dir: 'e' }, O('v')];
    default: {
      const d = DESC[type];
      if (!d) throw new Error(`fastsim: tipo de componente desconhecido '${type}'`);
      const ports = typeof d.ports === 'function' ? d.ports(params) : d.ports;
      return ports.map((p) => ({ id: p.id, dir: DIR(p) }));
    }
  }
}
/** Pins of pole k of a switch and of the phases on one side of a three-phase transformer (phase-sets.js). */
const polePins = (k) => ['p', 'n'].map((x) => ({ id: k ? `${x}${k + 1}` : x, dir: 'e' }));
const windingPins = (params, side, pins) => pins.filter((_, k) => windingPhases(params, side).includes('ABC'[k]));
// the editor's domain / Ts of a measurement block are not engine defaults: without Ts the block reads every step (continuous), as before
const MEASURE_EDITOR_ONLY = new Set(['domain', 'Ts', 'offset']);
const defaultParams = (type) => Object.fromEntries(Object.entries(DESC[type]?.params ?? {}).filter(([k]) => !(MEASURE_TYPES.includes(type) && MEASURE_EDITOR_ONLY.has(k))).map(([k, s]) => [k, s.default]));

/* ----------------------------- netlist ----------------------------- */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const normComp = (c) => {
  // Preserve inactive editor settings (including Timer Ts/offset) on round trips.
  // pendingExpressions and resolvedParams ignore them when compiling a continuous Timer.
  const alias = FASTSIM_ALIASES[c.type];
  const n = alias || isUnifiedBox(c.type) || c.type === 'quantizer' || MEASURE_TYPES.includes(c.type) ? normalizeComponent(c) : { ...c };
  return { id: String(n.id), type: n.type, params: { ...(n.params ?? {}) }, ports: n.ports ? { ...n.ports } : {}, ...(c.disabled === true ? { disabled: true } : {}), ...(c.bypass === true ? { bypass: true } : {}), ...(c.group ? { group: c.group } : {}) };
};
/**
 * bypass=true, in the circuit that runs: the block becomes a gain of 1 from its input to its output, so its output is its input (docs/evlm/PLANO.md, etapa 10).
 * Only a block of one signal input and one signal output can be bypassed (editor/document.js bypassPins). With either pin unconnected, nothing passes and the
 * block is left out, as a disabled one.
 */
/** The parameters of a netlist written as numbers or matrices (a JSON model, a compiled text), as the text the editor's descriptor reads, for the shape of the block only. */
const asParamText = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : Array.isArray(v) ? `[${Array.isArray(v[0]) ? v.map((r) => r.join(' ')).join('; ') : v.join(' ')}]` : v);
const shapeParams = (d, params) => Object.fromEntries(Object.entries(params ?? {}).filter(([k]) => Object.hasOwn(d.params ?? {}, k)).map(([k, v]) => [k, d.params[k]?.type === 'string' ? asParamText(v) : v]));
function runBypassed(c, reg) {
  if (c.bypass !== true) return c;
  const d = reg.hasType(c.type) ? reg.getType(c.type) : reg.hasType(`sub.${c.type}`) ? reg.getType(`sub.${c.type}`) : null;
  const pins = d && bypassPins(d, { ...c, params: shapeParams(d, c.params) });
  if (!pins) throw new Error(`fastsim: ${c.id}: bypass só vale para um bloco de uma entrada e uma saída de sinal`);
  const u = c.ports[pins.input], y = c.ports[pins.output];
  if (u === undefined || y === undefined) return null;
  return { id: c.id, type: 'gain', params: { K: 1 }, ports: { u, y }, bypass: true, ...(c.group ? { group: c.group } : {}) };
}
const registryOf = (lib) => (lib && typeof lib.getType === 'function' ? lib : lib && Object.keys(lib).length ? createFastSimRegistry(lib) : registry);
/**
 * model -> {components:[{id,type,params,ports:{porta:rede}}]} (diagrama do editor ou netlist). `lib` (submodelos) permite instâncias `sub.<chave>` no diagrama.
 * Um componente desabilitado vem com `disabled: true` (é o que se escreve e se compara); com `live`, fica de fora: é o circuito que se simula.
 */
export function toNetlist(model, lib, { keepGroups = false, resolvePu = false, live = false } = {}) {
  if (isObj(model.netlist)) {
    if (!Array.isArray(model.netlist.components)) throw new Error('fastsim: netlist.components deve ser array');
    // components of the unifilar profile written by net names (EVLM): `S=bus` is `a=bus.A, b=bus.B, c=bus.C` (expandGroupPins), the conventional netlist the engine runs
    // (also the grouped pin of a submodel instance and of its port component, D12: `bus=g` is `bus.A=g.A, ...` and the port's `p=bus` is `p.A=bus.A, ...`)
    // the grouped pins of an instance are those of its submodel in THIS scope (`lib`), never of another submodel of the same name; without `lib` the instance keeps
    // `bus=g`, and the flattening joins `bus.A` with `g.A` all the same (flattenModel)
    const subReg = lib && model.netlist.components.some((c) => String(c.type).startsWith('sub.')) ? registryOf(lib) : null;
    const expand = (c) => (c.params?.view === 'uni' || groupsOf(c.type, c.params, subReg).length ? { ...c, ...expandGroupPins(c.type, c.params, c.ports ?? {}, subReg) } : c);
    // (`keepGroups`: the group ports stay as written, and `groupNets` names the scalar net of each conductor, as for a diagram)
    const normed = model.netlist.components.filter((c) => !live || c.disabled !== true).map(normComp);
    const grouped = live && normed.some((c) => c.bypass === true) ? normed.map((c) => runBypassed(c, registryOf(lib))).filter(Boolean) : normed;
    const comps = attachNamedMeters((keepGroups ? grouped : grouped.map(expand)).map((c) => writtenSignal(c)).map((c) => writtenThermal(c)));
    // text models: a value in pu or % needs the regions the compiled model carries in `drawings` (docs/SEP-BASES.md, B5)
    if (resolvePu && puFieldsOf(comps).length) {
      const isElectrical = (type, pin, params) => portSpecs(type, params).some((p) => p.id === pin && p.dir === 'e');
      return { components: resolvePuFields({ components: comps }, regionsOf(model.drawings), { isElectrical }).components };
    }
    if (keepGroups) {
      const groupNets = new Map();
      for (const c of comps) for (const s of groupsOf(c.type, c.params, subReg)) if (c.ports[s.group] !== undefined) for (const cond of s.set) groupNets.set(`${c.ports[s.group]}.${cond}`, { net: String(c.ports[s.group]), cond });
      return { components: comps, groupNets, ambiguous: false };
    }
    return { components: comps };
  }
  if (!isObj(model.diagram)) throw new Error('fastsim: modelo sem diagram nem netlist');
  const reg = lib && typeof lib.getType === 'function' ? lib : lib && Object.keys(lib).length ? createFastSimRegistry(lib) : registry;
  const { state } = fromJSON(model.diagram, reg);
  const nets = computeNets(state, reg), off = new Set(live ? state.components.filter((c) => c.disabled === true).map((c) => c.id) : []);
  if (off.size) for (const n of nets) n.ports = n.ports.filter((p) => !off.has(p.componentId));
  const isBundle = (c) => (c.type === 'mux' || c.type === 'demux') && isBundleBlock(c.params ?? {});   // Agrupar/Separar carrying a bundle (visual)
  const isTie = (c) => reg.getType(c.type).tie === true;   // busbar: computeNets already made its pins one net
  const comps = state.components.filter((c) => !LABEL_TYPES.includes(c.type) && !isDrawingType(c.type) && !isBundle(c) && !isTie(c) && c.type !== 'phase_order' && c.type !== 'phase_select' && !off.has(c.id));
  let out = comps.map((c) => { const n = normalizeComponent({ id: c.id, type: c.type, params: c.params }); return { id: n.id, type: n.type, params: { ...n.params }, ports: {}, ...(c.disabled === true ? { disabled: true } : {}), ...(c.bypass === true ? { bypass: true } : {}), ...(c.group ? { group: c.group } : {}) }; });
  const byId = new Map(out.map((c) => [c.id, c]));
  for (const n of nets) for (const p of n.ports) if (byId.has(p.componentId)) byId.get(p.componentId).ports[p.portId] = n.id;
  // bundles are visual: line i of a bundle net is one net, i.e. the nets on member `m<i>` of every bundle/unbundle block of that bundle net are the same net
  const parent = new Map(), find = (a) => { while (parent.has(a) && parent.get(a) !== a) a = parent.get(a); return a; };
  const netOf = new Map(); for (const n of nets) for (const p of n.ports) netOf.set(`${p.componentId}.${p.portId}`, n.id);
  const kindOfComp = new Map(state.components.map((c) => [c.id, c]));
  let merged = false;
  for (const n of nets) {
    if (n.kind !== 'bundle') continue;
    const blocks = n.ports.map((p) => kindOfComp.get(p.componentId)).filter((c) => c && isBundle(c));
    // an identified bundle ("b.e#ABC", docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md 5.4) has one scalar net per NAMED conductor, in canonical order: pin u<i>/y<i> of every block is
    // conductor i, so the same name is the same net. An anonymous bundle (legacy "b.eee") keeps the positional rule.
    const dom = parseBundleDomain(n.domain), width = dom?.identified ? dom.size : Math.max(0, ...blocks.map((c) => Number(c.params.n)));
    for (let i = 1; i <= width; i++) {
      const ids = blocks.map((c) => netOf.get(`${c.id}.${c.type === 'mux' ? 'u' : 'y'}${i}`)).filter(Boolean);
      for (const x of ids.slice(1)) { const a = find(ids[0]), b = find(x); if (a !== b) { parent.set(b, a); merged = true; } }
    }
  }
  // Ordem das fases: conductor i of the bundle on `u` is conductor `order[i]` of the bundle on `y`. The conductor nets of a bundle are those of its Agrupar / Separar pins; a bundle with none
  // (between two Ordem das fases) still has its conductors, so each (bundle, conductor) is a node of its own that the pins and the permutations join.
  const orderBlocks = state.components.filter((c) => c.type === 'phase_order' || c.type === 'phase_select');
  if (orderBlocks.length) {
    const node = (n, i) => `~bk${n}#${i}`;
    for (const n of nets) {
      if (n.kind !== 'bundle') continue;
      const blocks = n.ports.map((p) => kindOfComp.get(p.componentId)).filter((c) => c && isBundle(c));
      for (const c of blocks) for (let i = 1; i <= Number(c.params.n); i++) { const x = netOf.get(`${c.id}.${c.type === 'mux' ? 'u' : 'y'}${i}`); if (x !== undefined) { const a = find(node(n.id, i)), b = find(x); if (a !== b) parent.set(a.startsWith?.('~bk') ? a : b, a.startsWith?.('~bk') ? b : a); } }
    }
    for (const c of orderBlocks) {
      const nu = netOf.get(`${c.id}.u`), ny = netOf.get(`${c.id}.y`), order = String(c.params.order ?? 'ACB');
      if (nu === undefined || ny === undefined) continue;
      if (c.type === 'phase_select') {   // conductor `phase` of the ABC bundle is the only conductor of the one-conductor bundle
        const a = find(node(nu, 'ABC'.indexOf(String(c.params.phase ?? 'A')) + 1)), b = find(node(ny, 1));
        if (a !== b) { parent.set(String(b).startsWith('~bk') ? b : a, String(b).startsWith('~bk') ? a : b); merged = true; }
        continue;
      }
      for (let i = 0; i < 3; i++) { const a = find(node(nu, i + 1)), b = find(node(ny, 'ABC'.indexOf(order[i]) + 1)); if (a !== b) { parent.set(String(b).startsWith('~bk') ? b : a, String(b).startsWith('~bk') ? a : b); merged = true; } }
    }
  }
  // ports of the unifilar profile (`view` = 'uni', editor/port-profile.js) are flattened into the physical pins of the conventional profile: conductor k of a group port is the scalar
  // net of conductor k of its bundle net (the same one the Agrupar/Separar pins give), a neutral port is its physical pin. The netlist is then the conventional one.
  const groupKeys = [];   // [net of conductor, bundle net, conductor] of every group port kept (keepGroups)
  for (const c of out) {
    const sides = groupsOf(c.type, c.params, reg);
    if (hasUniProfile(c.type) && !sides.length) { delete c.params.view; continue; }   // `view` only chooses the pins in the editor: it is not an engine parameter
    if (!sides.length) continue;
    for (const s of sides) {
      if (s.neutral && c.ports[s.neutral.id] !== undefined && !keepGroups) { for (const pin of s.neutral.pins) c.ports[pin] = c.ports[s.neutral.id]; delete c.ports[s.neutral.id]; }   // several return pins (3-phase source in Y) are one net
      const bn = c.ports[s.group];
      if (bn === undefined) continue;
      if (!keepGroups) delete c.ports[s.group];
      const bundleNet = nets.find((x) => x.id === bn);
      const blocks = bundleNet ? bundleNet.ports.map((p) => kindOfComp.get(p.componentId)).filter((q) => q && isBundle(q)) : [];
      [...s.set].forEach((cond, i) => {
        const key = `${bn}#${cond}`;
        if (!keepGroups) c.ports[s.pins[i]] = key;
        groupKeys.push([key, bn, cond]);
        for (const q of blocks) { const x = netOf.get(`${q.id}.${q.type === 'mux' ? 'u' : 'y'}${i + 1}`); if (x === undefined) continue; const a = find(key), b = find(x); if (a !== b) parent.set(b, a); }
        merged = true;
      });
    }
    if (!keepGroups) delete c.params.view;   // keepGroups (printing): the group port and `view` are written as they are
  }
  if (merged) for (const c of out) for (const [k, v] of Object.entries(c.ports)) c.ports[k] = find(v);
  // `output=1` of a canonical meter only tells that the pin exists with nothing on v / i: a connected pin already says it
  for (const c of out) if (METER_SIGNAL_PORT[c.type] && c.ports[METER_SIGNAL_PORT[c.type]] !== undefined) delete c.params.output;
  // named meters (voltmeter name / signs, ammeter arrow / named hall) publish their reading as the net of the labels with their name: that net takes
  // the name. A named Hall sensor also has its pin: the pin's net takes the name too (and is the same net as the labels).
  const pdesc = nets._portDescriptors, rename = new Map();
  const labelNames = new Set(nets.flatMap((n) => n.labels.map((l) => l.name)));
  for (const c of out) {
    const name = meterSignalName(c), sp = METER_SIGNAL_PORT[c.type], what = c.type === 'ammeter' ? 'do amperímetro' : 'do voltímetro';
    if (!name || (c.type === 'voltmeter' && c.ports.v !== undefined)) continue;
    const near = [...labelNames].find((l) => l !== name && l.toLowerCase() === name.toLowerCase());
    if (near) throw new Error(`fastsim: ${c.id}: o rótulo '${near}' difere do sinal '${name}' ${what} só em maiúsculas/minúsculas (use o mesmo nome ou outro)`);
    const ln = nets.filter((n) => n.labels.some((l) => l.name === name));
    const own = c.ports[sp] !== undefined ? nets.find((n) => n.id === c.ports[sp] || find(n.id) === c.ports[sp]) : null;   // the Hall pin's net
    if (own) {
      const other = own.labels.find((l) => l.name !== name);
      if (other) throw new Error(`fastsim: ${c.id}: a saída ${what} tem o rótulo '${other.name}', diferente do seu nome '${name}' (use o mesmo nome ou retire o rótulo)`);
    }
    for (const n of ln) {
      const kinds = n.ports.map((p) => pdesc.get(p.componentId)?.get(p.portId)).filter((q) => q && q.kind !== 'any');
      if (kinds.some((q) => q.kind === 'electrical')) throw new Error(`fastsim: ${c.id}: o sinal '${name}' ${what} tem rótulos numa rede física (use outro nome)`);
      const drv = n.ports.find((p) => pdesc.get(p.componentId)?.get(p.portId)?.kind === 'signal-out' && !(p.componentId === c.id && p.portId === sp));
      if (drv) throw new Error(`fastsim: ${c.id}: o sinal '${name}' ${what} já é produzido por ${drv.componentId}.${drv.portId} (dois produtores no mesmo rótulo)`);
    }
    for (const n of ln) rename.set(find(n.id), name);
    if (own) rename.set(c.ports[sp], name);
  }
  // controlled sources with the signal written inside (`name` style, no pin): u is the net of the labels with that name, or the name itself (a named
  // meter then publishes its reading there, attachNamedMeters)
  for (const c of out) if (CONTROLLED.has(c.type) && c.ports[CONTROL_PIN[c.type]] === undefined && controlledStyle(c.params) === 'name') {
    const n = nets.find((x) => x.labels.some((l) => l.name === c.params.signal));
    c.ports[CONTROL_PIN[c.type]] = n ? find(n.id) : String(c.params.signal ?? '');
  }
  for (const c of out) if (THERMAL_TYPES.has(c.type) && c.params?.thermal === 'label' && c.ports.j === undefined && String(c.params.thermalNet ?? '').trim() !== '') {
    const name = String(c.params.thermalNet).trim(), n = nets.find((x) => x.labels.some((l) => l.name === name));
    c.ports.j = n ? find(n.id) : name;
  }
  for (const c of out) if (THERMAL_TYPES.has(c.type) && c.params?.thermal === 'none') delete c.ports.j;
  if (rename.size) {
    const used = new Set(out.flatMap((c) => Object.values(c.ports)));
    for (const [, to] of rename) if (used.has(to) && ![...rename.keys()].includes(to)) throw new Error(`fastsim: o sinal '${to}' de um medidor coincide com o nome de outra rede`);
    for (const c of out) for (const [k, v] of Object.entries(c.ports)) if (rename.has(v)) c.ports[k] = rename.get(v);
  }
  if (live && out.some((c) => c.bypass === true)) out = out.map((c) => runBypassed(c, reg)).filter(Boolean);
  // scalar net of a conductor of a grouped net -> {net, cond}. When two different (bundle net, conductor) pairs share one scalar net (e.g. phase A of two bundles joined by Separar),
  // the written group names could not say it: `ambiguous` tells the printer to write the conventional pins instead.
  let groupNets = null, ambiguous = false;
  if (keepGroups) {
    groupNets = new Map();
    for (const [key, bn, cond] of groupKeys) {
      const root = find(key), prev = groupNets.get(root);
      if (prev && (prev.net !== bn || prev.cond !== cond)) ambiguous = true;
      else groupNets.set(root, { net: bn, cond });
    }
  }
  // values written in pu or % in the field of an R, L or C (docs/SEP-BASES.md, B5) become SI with the base of the component's zone in its SEP region
  if (resolvePu && puFieldsOf(out).length) {
    const regions = regionsOf(state.components);
    const isElectrical = (type, pin, params) => { const d = reg.hasType(type) ? reg.getType(type) : null; return !!d && descriptorPorts(d, params).some((p) => p.id === pin && p.domain === 'electrical'); };
    return { components: attachNamedMeters(resolvePuFields({ components: out }, regions, { isElectrical }).components) };
  }
  return { components: attachNamedMeters(out), ...(groupNets ? { groupNets, ambiguous } : {}) };
}

/** Sources of a control signal that can have it written inside (`name` style, no pin) -> their control pin: the controlled sources (`u`) and the switch (`g`). */
/** Phases of the AC sources with external control (block `acgen`). */
const CONTROLLED_AC = { vsinec: 1, isinec: 1, vsine2pc: 2, isine2pc: 2, vsine3pc: 3, isine3pc: 3 };
/** Lag of each following phase (radians): the `shift` of a two-phase source, 120 degrees otherwise. */
const phaseStep = (params, phases) => (phases === 2 ? Number(params.shift ?? 90) * Math.PI / 180 : 2 * Math.PI / 3);
/**
 * Thévenin equivalent network (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 7): a balanced `vsine3` source (line voltage Vn, f, phase) behind R1 + L1 per phase (grid-equivalent.js:
 * Z1 = Vn²/Scc, X/R = xr). Zero sequence: Z0 = z0z1·|Z1| (X/R `xr0`, negative = xr). With R0 ≥ R1 and X0 ≥ X1 it is carried by a neutral impedance Zn = (Z0 − Z1)/3 between the internal
 * neutral and pin `n` (then Zs = Z1 + Zn and Zm = Zn, exactly the phase matrix of a transposed network). Otherwise Zm has a negative part, which no neutral impedance gives: the phases become a
 * coupled series branch (`coupled_series`) with the same Zs and Zm. It needs X0 > 0 (the inductance matrix must be positive definite).
 */
const SERIES_TAU = 1e-8;   // s
export function gridBank(c) {
  if (c.type !== 'equivalent_grid') return [c];
  if (!returnPin(c.params)) c = { ...c, ports: { ...c.ports, n: '0' } };
  const p = c.params, lit = (k, dflt) => { const raw = p[k] === undefined || p[k] === '' ? dflt : p[k], v = Number(raw); if (!Number.isFinite(v)) throw new Error(`fastsim: ${c.id}: ${k} deve ser um número (valor: ${p[k]})`); return v; };
  const xr = lit('xr', 8);
  let g;
  try { g = gridImpedances({ Vn: lit('Vn', 13800), Scc: lit('Scc', 250e6), xr, fn: lit('f', 60), z0z1: lit('z0z1', 1), xr0: lit('xr0', -1) < 0 ? xr : lit('xr0', -1) }); } catch (e) { throw new Error(`fastsim: ${c.id}: ${e.message}`); }
  const eps = 1e-9 * Math.max(g.Z1.R, g.Z1.X, 1e-12), dR = g.Z0.R - g.Z1.R, dX = g.Z0.X - g.Z1.X;
  if (dR < -eps || dX < -eps) {
    if (!(g.Z0.X > eps && g.Z1.X > eps)) throw new Error(`fastsim: ${c.id}: Z0 menor que Z1 (em R ou em X) exige X1 > 0 e X0 > 0 (use xr > 0 e xr0 > 0)`);
    const n = c.ports.n ?? `${c.id}.n`, inner = ['a', 'b', 'c'].map((k) => `${c.id}.e${k}`);
    return [{ id: `${c.id}_src`, type: 'vsine3', params: { Vll: lit('Vn', 13800), f: lit('f', 60), phase: lit('phase', 0), startTime: 0, beforeStart: 'initial' }, ports: { a: inner[0], b: inner[1], c: inner[2], n } },
      { id: c.id, type: 'coupled_series', from: inner, to: ['a', 'b', 'c'].map((k) => c.ports[k]), R: sequenceToPhase(g.Z1.R, g.Z0.R), L: sequenceToPhase(g.Z1.L, g.Z0.L), params: {}, ports: {} }];
  }
  const Rn = Math.max(0, dR) / 3, Xn = Math.max(0, dX) / 3, w = 2 * Math.PI * lit('f', 60), nn = Rn > 0 || Xn > 0 ? `${c.id}.nn` : (c.ports.n ?? `${c.id}.n`);
  const out = [{ id: `${c.id}_src`, type: 'vsine3', params: { Vll: lit('Vn', 13800), f: lit('f', 60), phase: lit('phase', 0), startTime: 0, beforeStart: 'initial' }, ports: { a: `${c.id}.ea`, b: `${c.id}.eb`, c: `${c.id}.ec`, n: nn } }];
  // rpar = L/SERIES_TAU across each phase inductor: without it an inductive load, line or transformer on the bus is a cut of inductors (singular network); the error is about 2πf·SERIES_TAU.
  // The neutral inductor gets 1 GΩ: at t = 0 it is an open current source and would leave the internal neutral without a DC path
  const series = (tag, from, to, R, X) => {   // R and/or L in series from `from` to `to` (a zero element is left out)
    const mid = R > 0 && X > 0 ? `${c.id}.m${tag}` : to;
    if (R > 0) out.push({ id: `${c.id}_R${tag}`, type: 'resistor', params: { R }, ports: { p: from, n: mid } });
    if (X > 0) out.push({ id: `${c.id}_L${tag}`, type: 'inductor', params: { L: X / w, i0: 0, rpar: tag === 'n' ? 1e9 : X / w / SERIES_TAU }, ports: { p: R > 0 ? mid : from, n: to } });
  };
  for (const k of ['a', 'b', 'c']) series(k, `${c.id}.e${k}`, c.ports[k], g.Z1.R, g.Z1.X);
  if (nn === `${c.id}.nn`) series('n', nn, c.ports.n ?? `${c.id}.n`, Rn, Xn);
  return out;
}
/**
 * Controlled path that opens at a zero of its own current, as an arc does (faultBank, switchBank): a switch and a pair of antiparallel SCRs that take the current over when it opens.
 * `out` receives the components, whose ids are `pre` + tag; `dt`: the simulation step.
 */
function arcPaths(out, pre, dt) {
  const block = (tag, btype, params, ports, y = 'y') => { const id = `${pre}${tag}`; out.push({ id, type: btype, params, ports: { ...ports, [y]: `${id}.${y}` }, recordAs: '' }); return `${id}.${y}`; };
  const minus = (tag, u1, u2) => block(tag, 'sum', { signs: '+-' }, { u1, u2 });
  let halfNet = null;
  const half = () => (halfNet ??= block('half', 'constant', { value: '0.5' }, {}));
  // one path of resistance R (Roff when open) from a to b: the switch and, when it can clear, the SCRs, gated by `arc` (`via`: node of their anode side; `main`: id and parameters of the switch)
  const path = (k, R, Roff, a, b, closed, arc, via = a, main = {}) => {
    // With the SCRs there are three elements in parallel: each one blocks with 3·Roff and conducts with a resistance that discounts the two blocked ones, so the path as a whole has exactly R or Roff.
    const sw = arc ? { Ron: String(1 / (1 / R - 2 / (3 * Roff))), Roff: String(3 * Roff) } : { Ron: String(R), Roff: String(Roff) }, scr = { ...sw, Vf: '0', Ih: '0', initialState: 'off' };
    out.push({ id: main.id ?? `${pre}S${k}`, type: 'switch', params: { ...sw, ...main.params }, ports: { p: a, n: b, g: closed } });
    if (arc) out.push({ id: `${pre}P${k}`, type: 'thyristor', params: scr, ports: { a: via, k: b, g: arc } }, { id: `${pre}N${k}`, type: 'thyristor', params: scr, ports: { a: b, k: via, g: arc } });
  };
  // The same path under a command `on` (0 / 1). A command that falls gates the SCRs for two steps. If it comes back before the current zero, the arc is still there: the switch waits for the SCRs
  // to stop (their current, read one step before, so there is no algebraic loop), otherwise two paths in parallel would halve the resistance. The reading only counts with the switch open: with it
  // closed, both |i| and |v| of the SCRs can be rounding noise (a current that is zero at the start) and a false arc would open the switch for one step.
  const late = (tag, u, N) => block(tag, 'delayn', { N: String(N), Ts: String(dt) }, { u }), abs = (tag, u) => block(tag, 'mathfn', { fn: 'abs' }, { u }), greater = (tag, a, b) => block(tag, 'compare', { op: '>' }, { a, b });
  const commanded = (k, R, Roff, a, b, on, main) => {
    const via = `${pre}v${k}`, i = block(`A${k}`, 'ammeter', {}, { p: a, n: via }, 'i'), v = block(`V${k}`, 'voltmeter', {}, { p: via, n: b }, 'v');
    // the pair of SCRs has the conductance 1/R − 1/(3·Roff) when one conducts and 2/(3·Roff) when both block (see `path`): the limit is the geometric mean of the two, whatever the voltage level
    const limit = 1 / Math.sqrt((1 / R - 1 / (3 * Roff)) * (2 / (3 * Roff)));
    const conducts = greater(`conducts${k}`, block(`drop${k}`, 'gain', { K: String(limit) }, { u: abs(`iabs${k}`, i) }), abs(`vabs${k}`, v)), was = `${pre}was_arc${k}.y`;
    const closed = minus(`closed${k}`, on, was), open = greater(`open${k}`, half(), closed);
    late(`was_arc${k}`, block(`arcing${k}`, 'logic', { op: 'and', n: 2 }, { u1: conducts, u2: open }), 1);
    path(k, R, Roff, a, b, closed, minus(`arc${k}`, late(`was${k}`, on, 2), on), via, main);
  };
  return { block, minus, greater, half, path, commanded };
}
/**
 * Three-phase fault (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 7, `fault`): each faulted phase goes through its own controlled path of resistance Rf to a common fault node
 * `${id}.f`; the grounded types join that node to pin `n` through Rg (Rg = 0: the fault node is `n`). Rf is the on-resistance of the path itself, so no hidden resistance is added.
 * The path is a switch closed from `t_on` on. With clearing (`t_off` > `t_on`) the switch opens at `t_off` and hands its current over to a pair of antiparallel SCRs, gated only for the two
 * steps after `t_off`: the SCR of the present current direction latches and stops conducting at the next zero of that phase current, as an arc does. Opening only the switch would chop the
 * current of the line and source inductances and create an artificial overvoltage (tens of times the rated voltage). `dt`: the simulation step (width of the gate pulse).
 * `control`: time (t_on, t_off), signal (pin `cmd`, scalar: the fault `faultType` is applied while it is > 0.5) or vector (cmd = [A, B, C, ground], on a lateral only the phases it has: one path per phase and one of resistance Rg
 * to the ground, each with its own command and its own current zero; `faultType` is not read).
 * `Lf`, `Lg` ≥ 0: inductances in series with Rf (each phase) and with Rg (common return); 0 = none, no element.
 * It adds signal blocks, so it runs on the flat model before the signal graph is built (expandFaults).
 */
const FAULT_CONTROLS = ['time', 'signal', 'vector'];
const FAULT_ROFF = 1e9;   // Ω, open path: leakage of 10 µA at 10 kV
export function faultBank(c, dt = DEFAULT_SIM.dt) {
  if (c.type !== 'fault') return [c];
  if (!returnPin(c.params)) c = { ...c, ports: { ...c.ports, n: '0' } };
  const p = c.params, lit = (k, d) => { const v = Number(p[k] === undefined || p[k] === '' ? d : p[k]); if (!Number.isFinite(v)) throw new Error(`fastsim: ${c.id}: ${k} deve ser um número (valor: ${p[k]})`); return v; };
  const control = String(p.control ?? 'time'), vector = control === 'vector';
  if (!FAULT_CONTROLS.includes(control)) throw new Error(`fastsim: ${c.id}: control inválido (${control})`);
  // the vector command names its own paths (every phase present and the ground): faultType, hidden in the editor, keeps whatever value it had and is not read
  const type = vector ? 'abcg' : String(p.faultType ?? 'abcg'), m = /^(?:(abc|ab|bc|ca)(g?)|([abc])g)$/.exec(type);
  if (!m) throw new Error(`fastsim: ${c.id}: faultType inválido (${type})`);
  // on a lateral `abc` stands for all the phases it has; a fault on a phase that is not there is an error
  const there = [...phaseSet(p).toLowerCase()], phases = m[1] === 'abc' ? there : [...(m[1] ?? m[3])], grounded = Boolean(m[2] || m[3]), absent = phases.filter((k) => !there.includes(k));
  if (absent.length) throw new Error(`fastsim: ${c.id}: a falta ${type} envolve fases que o ramal não tem (phases = ${phaseSet(p)})`);
  if (phases.length < 2 && !grounded) throw new Error(`fastsim: ${c.id}: uma falta sem terra precisa de duas fases (phases = ${phaseSet(p)})`);
  const Rf = lit('Rf', 0.01), Rg = lit('Rg', 0.01), Lf = lit('Lf', 0), Lg = lit('Lg', 0), earthPath = vector || grounded;
  if (!(Rf > 0)) throw new Error(`fastsim: ${c.id}: Rf deve ser > 0 (use um valor pequeno, como 1e-3, para uma falta franca)`);
  if (earthPath && !(vector ? Rg > 0 : Rg >= 0)) throw new Error(`fastsim: ${c.id}: Rg deve ser ${vector ? '> 0 no comando vetorial (é a resistência do caminho de terra)' : '≥ 0'}`);
  for (const [k, v] of [['Lf', Lf], ['Lg', Lg]]) if (!(v >= 0)) throw new Error(`fastsim: ${c.id}: ${k} deve ser ≥ 0`);
  if (earthPath && c.ports.n === undefined) throw new Error(`fastsim: modelo inválido: ${c.id}.n: porta não conectada (${vector ? 'o comando vetorial' : `a falta ${type}`} exige o retorno de terra: ligue o pino n, ou Fn no perfil unifilar)`);
  if (control !== 'time' && c.ports.cmd === undefined) throw new Error(`fastsim: modelo inválido: ${c.id}.cmd: porta não conectada (o comando externo da falta)`);
  const earth = c.ports.n, fx = grounded && !vector && Rg === 0 && Lg === 0 ? earth : `${c.id}.f`, out = [];
  const { block, minus, greater, half, path, commanded } = arcPaths(out, `${c.id}_`, dt);
  const step = (tag, t0) => block(`t${tag}`, 'step', { t0: String(t0), before: '0', after: '1' }, {});
  // series inductance of a path: from the switch side (node returned) to `to`; rpar as in the other inductors of the network, so it never makes a singular cut
  const reactor = (k, L, to) => { if (!(L > 0)) return to; const from = `${c.id}.l${k}`; out.push({ id: `${c.id}_L${k}`, type: 'inductor', params: { L: String(L), i0: '0', rpar: String(L / SERIES_TAU) }, ports: { p: from, n: to } }); return from; };
  if (control === 'time') {
    const tOn = lit('t_on', 0.1), tOff = lit('t_off', -1), clears = tOff > tOn, on = step('on', tOn), off = clears ? step('off', tOff) : null;
    const closed = clears ? minus('closed', on, off) : on, arc = clears ? minus('arc', off, step('arc', tOff + 2 * dt)) : null;
    for (const k of phases) path(k, Rf, FAULT_ROFF, c.ports[k], reactor(k, Lf, fx), closed, arc);
  } else {
    // external command: applied while > 0.5
    const under = (k, R, a, b, u) => commanded(k, R, FAULT_ROFF, a, b, greater(`on${k}`, u, half()));
    if (vector) {
      out.push({ id: `${c.id}_cmd`, type: 'demux', params: { n: there.length + 1 }, ports: { u: c.ports.cmd, ...Object.fromEntries([...there, 'g'].map((_, q) => [`y${q + 1}`, `${c.id}_cmd.y${q + 1}`])) } });   // one command per phase present, then the ground
      there.forEach((k, q) => under(k, Rf, c.ports[k], reactor(k, Lf, fx), `${c.id}_cmd.y${q + 1}`));
      under('g', Rg, fx, reactor('g', Lg, earth), `${c.id}_cmd.y${there.length + 1}`);
    } else for (const k of phases) under(k, Rf, c.ports[k], reactor(k, Lf, fx), c.ports.cmd);
  }
  if (!vector && grounded && (Rg > 0 || Lg > 0)) {
    if (Rg > 0) out.push({ id: `${c.id}_Rg`, type: 'resistor', params: { R: String(Rg) }, ports: { p: fx, n: reactor('g', Lg, earth) } });
    else out.push({ id: `${c.id}_Lg`, type: 'inductor', params: { L: String(Lg), i0: '0', rpar: String(Lg / SERIES_TAU) }, ports: { p: fx, n: earth } });
  }
  return out;
}
/**
 * Normally open / closed switch whose poles do not all follow the plain element: `poleControl` = vector (pin `g` carries one command per pole, in the order of the poles) and / or `opening` = zero (each
 * pole opens at the first zero of its own current after the command, arcPaths). One switch per wired pole, ids `id`, `id_p2`...; the plain case returns the component as it is.
 * With `opening` = zero the command (inverted in the normally closed type) goes through the delay block first: tdOff counts until the opening starts.
 */
export function switchBank(c, dt = DEFAULT_SIM.dt) {
  if (c.type !== 'switch' && c.type !== 'switch_nc') return [c];
  if (timedSwitch(c.params)) return timedContacts(c, dt);
  const { poles, poleControl, opening, phases, ...params } = c.params, order = switchPoles(c.params), n = order.length, vector = poleControl === 'vector' && n > 1, zero = opening === 'zero', contacts = switchContacts(c);
  if ((!vector && !zero) || !contacts.length || c.ports.g === undefined) return [c];   // incomplete wiring: validateFlat reports it
  const out = [], { block, greater, half, commanded } = arcPaths(out, `${c.id}.`, dt), nc = c.type === 'switch_nc';
  const lit = (k, d) => { const v = Number(params[k] === undefined || params[k] === '' ? d : params[k]); if (!Number.isFinite(v)) throw new Error(`fastsim: ${c.id}: ${k} deve ser um número (valor: ${params[k]})`); return v; };
  const Ron = lit('Ron', DESC.switch.params.Ron.default), Roff = lit('Roff', DESC.switch.params.Roff.default), tdOn = lit('tdOn', 0), tdOff = lit('tdOff', 0);
  if (zero && !(Ron > 0 && Roff > Ron)) throw new Error(`fastsim: ${c.id}: a abertura no zero de corrente exige 0 < Ron < Roff`);
  if (vector) out.push({ id: `${c.id}.g`, type: 'demux', params: { n }, ports: { u: c.ports.g, ...Object.fromEntries(seq('y', n).map((y) => [y, `${c.id}.g.${y}`])) } });
  const delayed = tdOn > 0 || tdOff > 0, command = new Map();
  for (const q of contacts) {
    const k = q.a === 'p' ? 1 : Number(q.a.slice(1)), u = vector ? `${c.id}.g.y${order.indexOf(k - 1) + 1}` : c.ports.g, id = c.id + q.id, a = c.ports[q.a], b = c.ports[q.b];
    if (!zero) { out.push({ ...c, id, params, ports: { p: a, n: b, g: u }, expanded: true }); continue; }
    if (!command.has(u)) command.set(u, delayed ? block(`on${k}`, 'gatedelay', { tdOn, tdOff, invert: nc }, { u }) : block(`on${k}`, 'compare', { op: nc ? '<=' : '>' }, { a: u, b: half() }));
    commanded(String(k), Ron, Roff, a, b, command.get(u), { id, params: { analysisSwitch: params.analysisSwitch } });
  }
  for (const x of out) x.expanded = true;
  return out;
}
/** Switch with its own command (`symbolStyle` = timed): the contacts start as `contact0`, change at `tFlip` and return at `tBack` (> tFlip). An instant < 0 = never. The command becomes signal blocks at pin `g`, one for all the poles. */
function timedContacts(c, dt) {
  const { contact0, tFlip, tBack, symbolStyle, poleControl, ...params } = c.params, lit = (k, v) => { const x = v === undefined || v === '' ? -1 : Number(v); if (!Number.isFinite(x)) throw new Error(`fastsim: ${c.id}: ${k} deve ser um número (valor: ${v})`); return x; };
  const t1 = lit('tFlip', tFlip), t2 = lit('tBack', tBack), start = (String(contact0 ?? 'closed') === 'closed') !== (c.type === 'switch_nc') ? 1 : 0, y = (k) => `${c.id}.cmd${k}.y`, out = [];
  if (t2 >= 0 && !(t1 >= 0 && t2 > t1)) throw new Error(`fastsim: ${c.id}: tBack (${t2}) deve ser maior que tFlip (${t1}); use um valor negativo para não voltar`);
  const block = (k, type, p, ports = {}) => { out.push({ id: `${c.id}.cmd${k}`, type, params: p, ports: { ...ports, y: y(k) }, expanded: true }); return y(k); };
  const step = (k, t, to) => block(k, 'step', { t0: String(t), before: String(1 - to), after: String(to) });
  // back: the first step falls to 1 − start at tFlip; the second, 0 → 1, adds or removes the difference
  const g = t1 < 0 ? block('', 'constant', { value: String(start) }) : t2 < 0 ? step('', t1, 1 - start)
    : block('', 'sum', { signs: start ? '++' : '+-' }, { u1: step('1', t1, 1 - start), u2: step('2', t2, 1) });
  return [...out, ...switchBank({ ...c, params, ports: { ...c.ports, g }, expanded: true }, dt)];
}
/**
 * DC fault (HVDC, slice 4, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md section 12.1): each faulted conductor goes through its own switch of on-resistance Rf to a common fault node `${id}.f`, closed from
 * `t_on` on; the grounded types (pg, ng, mg, png) join that node to pin `g` through Rg (Rg = 0: the fault node is `g`). A pole-to-pole fault (pn, pm, nm, pr) has two paths in series, 2·Rf between the poles.
 * There is no clearing: a DC current has no natural zero, so the path never opens by itself (a DC breaker or the converters remove the fault). Rf is the on-resistance of the path, so no hidden resistance is added.
 */
const DC_FAULT = { pg: ['p', true], ng: ['n', true], mg: ['m', true], pn: ['pn', false], pm: ['pm', false], nm: ['nm', false], pr: ['pr', false], png: ['pn', true] };
/** Pins of a DC fault that it does not use: the conductors outside `faultType` and `g` in the types without ground (optionalPorts; faultDcBank reports the ones it needs). */
export function dcFaultUnused(params = {}) {
  const [who, grounded] = DC_FAULT[String(params.faultType ?? 'pg')] ?? [[], true], set = DC_LINE_SETS.includes(params.conductors) ? params.conductors : 'PN';
  return [...[...set.toLowerCase()].filter((k) => !who.includes(k)), ...(grounded ? [] : ['g'])];
}
export function faultDcBank(c) {
  if (c.type !== 'fault_dc') return [c];
  const p = c.params, lit = (k, d) => { const v = Number(p[k] === undefined || p[k] === '' ? d : p[k]); if (!Number.isFinite(v)) throw new Error(`fastsim: ${c.id}: ${k} deve ser um número (valor: ${p[k]})`); return v; };
  const set = String(p.conductors ?? 'PN'), type = String(p.faultType ?? 'pg');
  if (!DC_LINE_SETS.includes(set)) throw new Error(`fastsim: ${c.id}: conductors inválido (${set}; use PN, PR ou PMN)`);
  if (!DC_FAULT[type]) throw new Error(`fastsim: ${c.id}: faultType inválido (${type})`);
  const [who, grounded] = DC_FAULT[type], there = [...set.toLowerCase()], absent = [...who].filter((k) => !there.includes(k));
  if (absent.length) throw new Error(`fastsim: ${c.id}: a falta ${type} envolve condutores que o conjunto ${set} não tem`);
  const Rf = lit('Rf', 0.01), Rg = lit('Rg', 0.01), tOn = lit('t_on', 0.1);
  if (!(Rf > 0)) throw new Error(`fastsim: ${c.id}: Rf deve ser > 0 (use um valor pequeno, como 1e-3, para uma falta franca)`);
  if (grounded && !(Rg >= 0)) throw new Error(`fastsim: ${c.id}: Rg deve ser ≥ 0`);
  for (const k of who) if (c.ports[k] === undefined) throw new Error(`fastsim: modelo inválido: ${c.id}.${k}: porta não conectada (a falta ${type} usa esse condutor)`);
  if (grounded && c.ports.g === undefined) throw new Error(`fastsim: modelo inválido: ${c.id}.g: porta não conectada (a falta ${type} exige a terra: ligue o pino g, ou G no perfil unifilar)`);
  const fx = grounded && Rg === 0 ? c.ports.g : `${c.id}.f`, out = [];
  const on = `${c.id}_ton.y`;
  out.push({ id: `${c.id}_ton`, type: 'step', params: { t0: String(tOn), before: '0', after: '1' }, ports: { y: on }, recordAs: '' });
  for (const k of who) out.push({ id: `${c.id}_S${k}`, type: 'switch', params: { Ron: String(Rf), Roff: String(FAULT_ROFF) }, ports: { p: c.ports[k], n: fx, g: on } });
  if (grounded && Rg > 0) out.push({ id: `${c.id}_Rg`, type: 'resistor', params: { R: String(Rg) }, ports: { p: fx, n: c.ports.g } });
  return out;
}
/**
 * DC breaker (HVDC, slice 5, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md section 12.1): per conductor k of the set, a switch of on-resistance Ron from `k` to `k2` (closed while the command is > 0.5) in parallel with
 * a surge arrester: a clamp of voltage Vc and slope resistance Rc in each direction (an ideal diode, Vf = 0, in series with a source Vc and the resistance Rc) and the leakage. So the open pole (switch, blocked
 * diodes and leakage resistor together) passes Ileak·v/Vc below Vc and (|v| − Vc)/Rc more above it. The knee is a diode and not a segment of a piecewise linear resistor because the engine checks the segment of a nonlinear resistor only at the end of
 * a step: an inductive current cut into the leakage region would cross Vc and come back inside one step, unseen, while a diode turning on is located inside the step.
 * The command is a step from 1 to 0 at `t_open` (control = time) or the signal on `cmd`. When the switch opens, the line current flows into the clamp, which holds about Vc across the pole: with Vc above the
 * system voltage the current falls to zero and then only the leakage flows.
 */
// The open switch (Roff) and the two blocked diodes (Roff) are in parallel with the leakage: their resistances are 1000·Vc/Ileak each, and the leakage resistor is sized for the rest, so that the open pole passes
// exactly Ileak·v/Vc below Vc (the parasitic paths are counted, not added). Ideal enough otherwise: the diode conducts with 1 µΩ in series with Rc and no forward drop.
const ARRESTER_OFF = 1e3, ARRESTER_DIODE_ON = '1e-6';
export function breakerDcBank(c) {
  if (c.type !== 'breaker_dc') return [c];
  const p = c.params, lit = (k, d) => { const v = Number(p[k] === undefined || p[k] === '' ? d : p[k]); if (!Number.isFinite(v)) throw new Error(`fastsim: ${c.id}: ${k} deve ser um número (valor: ${p[k]})`); return v; };
  const set = String(p.conductors ?? 'PN'), control = String(p.control ?? 'time');
  if (!DC_LINE_SETS.includes(set)) throw new Error(`fastsim: ${c.id}: conductors inválido (${set}; use PN, PR ou PMN)`);
  if (control !== 'time' && control !== 'signal') throw new Error(`fastsim: ${c.id}: control inválido (${control})`);
  const Ron = lit('Ron', 1e-3), Vc = lit('Vc', 1.5e5), Rc = lit('Rc', 1), Il = lit('Ileak', 1e-3);
  if (!(Ron > 0)) throw new Error(`fastsim: ${c.id}: Ron deve ser > 0`);
  if (!(Vc > 0)) throw new Error(`fastsim: ${c.id}: Vc deve ser > 0`);
  if (!(Rc > 0)) throw new Error(`fastsim: ${c.id}: Rc deve ser > 0`);
  if (!(Il > 0)) throw new Error(`fastsim: ${c.id}: Ileak deve ser > 0`);
  if (control === 'signal' && c.ports.cmd === undefined) throw new Error(`fastsim: modelo inválido: ${c.id}.cmd: porta não conectada (o comando do disjuntor)`);
  // leakage conductance Ileak/Vc = 1/rLeak + 1/roff (switch) + 2/(roff + Rc) (blocked diodes, each in series with its source and Rc; the sources cancel in the pair)
  const roff = ARRESTER_OFF * Vc / Il, rLeak = 1 / (Il / Vc - 1 / roff - 2 / (roff + Rc));
  const out = [];
  let closed = c.ports.cmd;
  if (control === 'time') { closed = `${c.id}_topen.y`; out.push({ id: `${c.id}_topen`, type: 'step', params: { t0: String(lit('t_open', 0.1)), before: '1', after: '0' }, ports: { y: closed }, recordAs: '' }); }
  for (const k of [...set.toLowerCase()]) {
    const a = c.ports[k], b = c.ports[`${k}2`];
    if (a === undefined || b === undefined) throw new Error(`fastsim: modelo inválido: ${c.id}.${a === undefined ? k : `${k}2`}: porta não conectada (os dois lados de cada polo)`);
    out.push({ id: `${c.id}_S${k}`, type: 'switch', params: { Ron: String(Ron), Roff: String(roff) }, ports: { p: a, n: b, g: closed } });
    out.push({ id: `${c.id}_RL${k}`, type: 'resistor', params: { R: String(rLeak) }, ports: { p: a, n: b } });
    // the clamp in each direction: diode → source Vc → Rc
    for (const [tag, from, to] of [['F', a, b], ['B', b, a]]) {
      const d = `${c.id}.${tag}${k}d`, v = `${c.id}.${tag}${k}v`;
      out.push({ id: `${c.id}_D${tag}${k}`, type: 'diode', params: { Ron: ARRESTER_DIODE_ON, Roff: String(roff), Vf: '0' }, ports: { a: from, k: d } },
        { id: `${c.id}_V${tag}${k}`, type: 'vdc', params: { V: String(Vc) }, ports: { p: d, n: v } },
        { id: `${c.id}_R${tag}${k}`, type: 'resistor', params: { R: String(Rc) }, ports: { p: v, n: to } });
    }
  }
  return out;
}
/** The flat model with every `fault` (faultBank) and every switch with vector command or opening at the current zero (switchBank) replaced by elementary components. Their parameters come already evaluated in `resolved`, as in compileModel. */
export function expandFaults(flat, resolved = {}) {
  const bank = { fault: faultBank, fault_dc: faultDcBank, breaker_dc: breakerDcBank, switch: switchBank, switch_nc: switchBank };
  if (!flat?.components?.some((c) => bank[c.type])) return flat;
  const dt = Number(flat.simulation?.dt) || DEFAULT_SIM.dt, parts = flat.components.map((c) => { const x = bank[c.type]?.({ ...c, params: { ...c.params, ...resolved.params?.[c.id] } }, dt); return !x || (x.length === 1 && x[0].id === c.id && !x[0].expanded) ? [c] : x; });
  if (parts.every((x, k) => x[0] === flat.components[k])) return flat;
  const components = parts.flat(), known = new Set((flat.nets ?? []).map((n) => n.id)), nets = [...(flat.nets ?? [])];
  for (const c of components) for (const n of Object.values(c.ports)) if (!known.has(n)) { known.add(n); nets.push({ id: n, ports: [] }); }
  return { ...flat, components, nets };
}
/**
 * Elements of a coupled series branch: `from[k]` → R, L (n×n, symmetric) → `to[k]`, `names[k]` = the letter of phase k. One inductor per phase, mutual inductances (M) and the resistance matrix inside the inductor
 * branches (MR: no extra node, no extra state). `tau` > 0 adds rpar = Lkk/tau across each branch.
 */
function coupledSeries(id, from, to, R, L, tau = 0, names = 'abc') {
  const n = from.length, el = from.map((_, k) => ({ id: `${id}_L${names[k]}`, kind: 'L', a: from[k], b: to[k], value: L[k][k], i0: 0, ...(tau > 0 ? { rpar: L[k][k] / tau } : {}) }));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    if (j < i && L[i][j] !== 0) el.push({ kind: 'M', l1: el[j].id, l2: el[i].id, value: L[i][j] });
    if (R[i][j] !== 0) el.push({ kind: 'MR', l1: el[j].id, l2: el[i].id, value: R[i][j] });
  }
  return el;
}
/**
 * Three-phase line (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 7 and decision R8): `sections` equal π cells in cascade with the 3×3 matrices of line-parameters.js. Each cell has the
 * coupled series branch R/N, L/N; the shunt capacitance is C/2N at the two ends and C/N between cells, one capacitor per phase to pin `g` with the coupling between phases as MC terms.
 * `lineModel` = series: a short line, no capacitance and no pin `g`; impedance: the same branch from the total R + jX (without reactance: three resistors; all zero: three ideal connections, each a 0 V source
 * on input `zero`, as in the ammeter). `grounding` = solid: no pin `g` either, the capacitances return to the ground net. No reference frequency: L and C are physical.
 * `neutral` = wire: a neutral conductor of its own between pins `pn` and `qn`, one more coupled branch (4×4 matrices).
 * `phases`: a lateral has only the conductors of its phases (n×n matrices, `reduceLine`); `phase_tap` is the ideal connection of those phases to the ones with the same name on the three-phase side.
 * `tau` (s): numerical regularization, so that lines, transformers and sources can share a bus (two inductors in series or two capacitors in parallel are singular for the network solver):
 * rpar = Lkk/tau across each phase inductor and rser = tau/Ckk in series with each capacitor. The relative error in steady state is about 2πf·tau (4·10⁻⁶ at 60 Hz with 10 ns); 0 = ideal elements.
 */
export function lineElements(c, { zero } = {}) {
  const p = c.params, id = c.id, N = Number(p.sections ?? 1), tau = Number(p.tau ?? SERIES_TAU), lineModel = String(p.lineModel ?? 'pi');
  if (!(Number.isInteger(N) && N >= 1 && N <= 20)) throw new Error(`fastsim: ${id}: sections deve ser um inteiro de 1 a 20 (valor: ${p.sections})`);
  if (!(Number.isFinite(tau) && tau >= 0)) throw new Error(`fastsim: ${id}: tau deve ser finito e ≥ 0 (valor: ${p.tau})`);
  let m;
  try { m = lineMatrices({ ...p, model: lineModel, input: String(p.input ?? 'sequence') }); } catch (e) { throw new Error(`fastsim: ${id}: ${e.message}`); }
  const names = [...presentPins(p, ['a', 'b', 'c']), ...(lineNeutral(p) ? ['n'] : [])], n = names.length;   // n: the neutral conductor, the last row and column
  if (lineModel === 'impedance' && m.L[0][0] === 0) return names.map((tag, k) => {
    const a = c.ports[tag], b = c.ports[`${tag}2`];
    return m.R[k][k] > 0 ? { id: `${id}_R${tag}`, kind: 'R', a, b, value: m.R[k][k] } : { id: `${id}_W${tag}`, kind: 'V', a, b, gain: 0, input: zero?.() ?? 0 };
  });
  const div = (M, q) => M.map((r) => r.map((x) => x / q)), R = div(m.R, N), L = div(m.L, N), earth = lineGroundPin(p) ? c.ports.g : '0', el = [];
  const at = (s, k) => (s === 0 ? c.ports[names[k] === 'n' ? 'pn' : names[k]] : s === N ? c.ports[names[k] === 'n' ? 'qn' : `${names[k]}2`] : `${id}.s${s}${names[k]}`);
  for (let s = 1; s <= N; s++) el.push(...coupledSeries(`${id}_${s}`, names.map((_, k) => at(s - 1, k)), names.map((_, k) => at(s, k)), R, L, tau, names));
  if (m.C) for (let s = 0; s <= N; s++) {
    const C = div(m.C, s === 0 || s === N ? 2 * N : N), caps = names.map((x, k) => ({ id: `${id}_C${s}${x}`, kind: 'C', a: at(s, k), b: earth, value: C[k][k], v0: 0, ...(tau > 0 ? { rser: tau / C[k][k] } : {}) }));
    el.push(...caps);
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (C[i][j] !== 0) el.push({ kind: 'MC', c1: caps[j].id, c2: caps[i].id, value: C[i][j] });
  }
  return el;
}

/**
 * DC line (HVDC, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 12.1): `sections` equal π cells, one series branch per conductor of the DC set with the coupled L (Lm between conductors) and R of
 * dc-line-parameters.js; the pole capacitances C/2N at the ends and C/N between cells go to pin `g` (the return has none and is NOT grounded by the line). `lineModel` = series drops C and `g`.
 * Same regularization `tau` as the AC line. No frequency reference: L and C are physical.
 */
export function dcLineElements(c) {
  const p = c.params, id = c.id, N = Number(p.sections ?? 1), tau = Number(p.tau ?? SERIES_TAU), lineModel = String(p.lineModel ?? 'pi');
  if (!(Number.isInteger(N) && N >= 1 && N <= 20)) throw new Error(`fastsim: ${id}: sections deve ser um inteiro de 1 a 20 (valor: ${p.sections})`);
  if (!(Number.isFinite(tau) && tau >= 0)) throw new Error(`fastsim: ${id}: tau deve ser finito e ≥ 0 (valor: ${p.tau})`);
  if (p.conductors !== undefined && p.conductors !== '' && !DC_LINE_SETS.includes(p.conductors)) throw new Error(`fastsim: ${id}: conductors inválido (${JSON.stringify(p.conductors)}); use ${DC_LINE_SETS.join(', ')}`);
  const q = dcLinePins(p), n = q.end1.length, num = (k) => (p[k] === undefined || p[k] === '' ? undefined : Number(p[k]));
  let m;
  try { m = dcLineMatrices({ conductors: q.set, model: lineModel, len: num('len'), R: num('R'), L: num('L'), Lm: num('Lm') ?? 0, C: num('C'), Rr: num('Rr'), Lr: num('Lr') }); } catch (e) { throw new Error(`fastsim: ${id}: ${e.message}`); }
  const div = (M, k) => M.map((r) => r.map((x) => x / k)), R = div(m.R, N), L = div(m.L, N), el = [];
  const at = (s, k) => (s === 0 ? c.ports[q.end1[k]] : s === N ? c.ports[q.end2[k]] : `${id}.s${s}${m.list[k]}`);
  for (let s = 1; s <= N; s++) el.push(...coupledSeries(`${id}_${s}`, m.list.map((_, k) => at(s - 1, k)), m.list.map((_, k) => at(s, k)), R, L, tau));
  if (m.C) for (let s = 0; s <= N; s++) for (let k = 0; k < n; k++) {
    if (!(m.C[k] > 0)) continue;   // the metallic return / return conductor has no capacitance
    const Cv = m.C[k] / (s === 0 || s === N ? 2 * N : N);
    el.push({ id: `${id}_C${s}${m.list[k]}`, kind: 'C', a: at(s, k), b: c.ports.g, value: Cv, v0: 0, ...(tau > 0 ? { rser: tau / Cv } : {}) });
  }
  return el;
}

/** Pins of a three-phase R/L/C bank: shunt `a b c` (+ `n` when grounded wye, `connection` = Yg), series `a b c` to `a2 b2 c2`. */
const shuntPins = (params = {}) => [...presentPins(params, ['a', 'b', 'c']), ...(String(params.role) === 'series' ? presentPins(params, ['a2', 'b2', 'c2']) : bankConnection(params) === 'Yg' ? ['n'] : [])];
const SHUNT_ELEMENT = { capacitor3ph: ['capacitor', 'C'], inductor3ph: ['inductor', 'L'], resistor3ph: ['resistor', 'R'] };
/** The nets that carry the terminal current of an inductor, or of each inductor of a bank (withProbes): [[id of the element, net], ...]. */
const terminalNetsOf = (c) => [...(c.terminalNet ? [[c.id, c.terminalNet]] : []), ...Object.entries(c.terminalNets ?? {}).map(([ph, net]) => [`${c.id}_${ph}`, net])];
const bankLegs = (p) => { const there = phaseList(p); return there.filter((k) => String(p.role) === 'series' || bankConnection(p) !== 'D' || there.includes((k + 1) % 3)); };
/** The current that enters the bank by pin `pid`, from the currents of its elements: [[phase, +1 or -1], ...]; null when the bank has no such pin. */
function bankPinCurrent(p, pid) {
  const legs = bankLegs(p), one = legs.filter((k) => 'abc'[k] === pid[0]).map((k) => ['abc'[k], pid.length > 1 ? -1 : 1]);
  if (!shuntPins(p).includes(pid)) return null;
  if (String(p.role) === 'series') return one;
  if (pid === 'n') return legs.map((k) => ['abc'[k], -1]);
  return bankConnection(p) === 'D' ? [...one, ...legs.filter((k) => 'abc'[(k + 1) % 3] === pid).map((k) => ['abc'[k], -1])] : one;   // delta: element k goes from phase k to the next one
}
/**
 * Three-phase R/L/C bank (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 9): three identical single-phase elements. `role` = shunt (`connection` Y: star with an isolated
 * neutral, Yg: star with the neutral on pin `n`, D: delta) or series (phase k from `a`/`b`/`c` to `a2`/`b2`/`c2`). `input` = element (the value C, L or R of ONE element, kept as
 * written, so an expression still works) or power (shunt only: Qn for C and L, Pn for R, with the line voltage `Vn` and the nominal frequency `fnom`, converted with shunt-equivalents;
 * literal numbers only). `phases`: only the elements of the phases present (in delta, those with both ends present; with one phase the element goes from it to `n`); the rated power is then shared by them.
 * The other parameters (v0, i0, rser, rpar) are copied to each element.
 */
export function shuntBank(c) {
  const spec = SHUNT_ELEMENT[c.type];
  if (!spec) return [c];
  const [type, key] = spec, p = c.params, series = String(p.role) === 'series', connection = bankConnection(p), legs = bankLegs(p);
  if (!series && !['Y', 'Yg', 'D'].includes(connection)) throw new Error(`fastsim: ${c.id}: ligação desconhecida "${connection}" (use Y, Yg ou D)`);
  let value = p[key];
  if (String(p.input) === 'power') {
    if (series) throw new Error(`fastsim: ${c.id}: a entrada por potência vale só para o banco em derivação`);
    const pk = c.type === 'resistor3ph' ? 'Pn' : 'Qn', lit = (k) => { const v = Number(p[k]); if (!(Number.isFinite(v) && v > 0)) throw new Error(`fastsim: ${c.id}: ${k} deve ser um número positivo (valor: ${p[k]}); na entrada por potência só vale número literal`); return v; };
    // the formulas are those of the full bank: the rated power that gives the same element (an incomplete isolated star is two elements in series between two phases)
    const a = { VL: lit('Vn'), connection }, full = legs.length === 3 ? 1 : connection === 'Y' ? 2 : 3 / legs.length;
    try {
      value = c.type === 'capacitor3ph' ? capacitanceFromQ({ ...a, Qn: full * lit('Qn'), fn: lit('fnom'), Rs: Number(p.rser ?? 0) || 0 })
        : c.type === 'inductor3ph' ? inductanceFromQ({ ...a, Qn: full * lit('Qn'), fn: lit('fnom') }) : resistanceFromP({ ...a, Pn: full * lit('Pn') });
    } catch (e) { throw new Error(`fastsim: ${c.id}: ${e.message}`); }
  }
  const { role, connection: _c, input, Qn, Pn, Vn, fnom, view, phases: _p, [key]: _v, ...rest } = p;
  const neutral = c.ports.n ?? `${c.id}.n`;   // an unconnected neutral of a wye bank is an isolated node
  return legs.map((k) => {
    const ph = 'abc'[k], nx = 'abc'[(k + 1) % 3];
    const pair = series ? [c.ports[ph], c.ports[`${ph}2`]] : connection === 'D' ? [c.ports[ph], c.ports[nx]] : [c.ports[ph], neutral];
    return { ...c, id: `${c.id}_${ph}`, type, params: { ...rest, [key]: value }, ports: { p: pair[0], n: pair[1] } };
  });
}
/**
 * Three-phase transformer = bank of three two-winding transformers (no zero-sequence coupling between the legs). `conn1` / `conn2`: 'Y' (winding k from the
 * phase to the neutral N / n; an unconnected neutral is a floating node) or 'D' (winding k from phase k to phase k+1). n1 : n2 is the ratio of one winding.
 * `lm0` > 0 couples the three legs through a shared core (zero-sequence magnetizing inductance, referred to winding 1, like `lm`): each leg gets `zs` and the magnetizing
 * inductances of the legs become one symmetric matrix (self a = (lm0 + 2 lm) / 3, mutual b = (lm0 - lm) / 3: positive sequence a - b = lm, zero sequence a + 2 b = lm0).
 * `lm0` = 0 (default): independent legs. `phases`: only the units (legs) of those phases, each connected as in the full bank: open star or delta, or a single unit; there is then no shared core (`lm0` is not used). `dd`: both sides in delta (see the ideal branch of `transformer`).
 */
export function transformerBank(c) {
  if (c.type !== 'transformer3ph') return [c];
  const three = String(c.params.windings ?? '2') === '3';   // three windings per leg: primary P (A B C N), secondary S (a b c n), tertiary T (t1 t2 t3 tn)
  const sides = [[['A', 'B', 'C'], 'N', c.params.conn1, c.params.grounding1], [['a', 'b', 'c'], 'n', c.params.conn2, c.params.grounding2], ...(three ? [[['t1', 't2', 't3'], 'tn', c.params.conn3, c.params.grounding3]] : [])];
  // `clock` (hour 0..11, two windings only): connection variants that give that phase shift (clock.js); 'auto' / absent = the legacy connection. `tap` = residual ratio of winding 2.
  const hour = String(c.params.clock ?? 'auto'), plan = !three && hour !== 'auto' ? clockPlan(c.params.conn1, c.params.conn2, hour) : null;
  if (!three && hour !== 'auto' && !plan) throw new Error(`fastsim: ${c.id}: o relógio ${hour} não existe na ligação ${c.params.conn1}–${c.params.conn2} (Y–Y e Δ–Δ: pares; Y–Δ: ímpares)`);
  const side = ([phases, neutral, conn, grounding], k, which = 0) => {
    const [m, to, flipped] = legTerminals(c.params, which, k), pair = conn === 'D' ? [c.ports[phases[m]], c.ports[phases[to]]] : [c.ports[phases[m]], grounding === 'solid' ? '0' : grounding === 'open' ? `${c.id}.${neutral}` : c.ports[neutral] ?? `${c.id}.${neutral}`];   // `grounding` (star): solid = ground net, open = own floating node, pin (default) = the neutral pin (floating when unconnected)
    return flipped ? [pair[1], pair[0]] : pair;
  };
  const tap = Number(c.params.tap ?? 1), lm0 = isLateral(c.params) ? 0 : Number(c.params.lm0 ?? 0), deltas = sides.filter((x) => x[2] === 'D').length;
  return phaseList(c.params).map((k) => {
    const [[p1, p2], [s1, s2], [t1, t2]] = [side(sides[0], k, 0), side(sides[1], k, 1), three ? side(sides[2], k, 2) : []];
    const ports = three ? { w1a: p1, w1b: p2, w2a: s1, w2b: s2, w3a: t1, w3b: t2 } : { p1, p2, s1, s2 };
    return { ...c, ...(tap !== 1 ? { params: { ...c.params, n2: Number(c.params.n2 ?? 1) * tap } } : {}), id: `${c.id}_${'abc'[k]}`, type: three ? 'transformer3' : 'transformer', ports, ...(lm0 !== 0 ? { zs: { lm0, base: c.id, leg: k } } : {}), ...(deltas >= 2 ? { dd: true } : {}) };
  });
}
/** Shaft pins that may be left open: the far side of an inertia; either side of a bearing; the second side of a damper (`friction`) or of an old torque source (then grounded). */
/** Command inputs that may stay unconnected: an open one reads 0 (compileModel feeds a constant 0), so the block simply does not receive that command. */
const COMMAND_PINS = { integrator: ['r', 'h'], dintegrator: ['r', 'h'], filter: ['h'], dfilter: ['h'], pid: ['aw', 'h'], latch: ['s', 'r', 'd', 'j', 'k', 'clk'], deadtime: ['u'] };
const OPTIONAL_SHAFT = { inertia: ['p2'], speed_meter: ['p2'], shaft_torque: ['p', 'p2'], bearing: ['p', 'n'], friction: ['n'], torque_source: ['n'] };
/**
 * A rigid shaft that carries two or more inertias through its own links (the far side of a wheel, a torque meter, a gear pair) or in parallel is singular for the network
 * solver (two states, one speed). Each of those inertias gets a torsional compliance whose time constant is one mechanical step: the speeds differ by less
 * than one step of acceleration and the meter reads the true torque.
 */
function stiffShafts(elements, step) {
  const parent = new Map();
  const find = (n) => { while (parent.has(n)) n = parent.get(n); return n; };
  const link = (x, y) => { if (x === '0' || y === '0') return; const a = find(x), b = find(y); if (a !== b) parent.set(a, b); };
  for (const e of elements) { if (e.kind === 'V' && e.gain === 0) link(e.a, e.b); if (e.kind === 'XF') { if (e.b === '0') link(e.a, e.sa); else { link(e.a, e.b); link(e.sa, e.b); } } }   // shaft links, gear pairs and planetary sets
  const groups = new Map();
  for (const e of elements) if (e.kind === 'C') { const g = find(e.a); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(e); }
  for (const inertias of groups.values()) if (inertias.length > 1) for (const e of inertias) if (!e.rser && e.value > 0) e.rser = step / e.value;
}
/** Poles of a normally open / closed switch (1 to 4, those of the phases present); the changeover has one. */
const poleCount = (params) => switchPoles(params).length;
/** Wired contacts of a switch component: {a, b, inv, id} (element id suffix). */
function switchContacts(c) {
  const list = c.type === 'switch_spdt' ? CONTACTS[c.type].map(([b, inv], k) => ({ a: 'p', b, inv, id: k ? '_nc' : '' }))
    : switchPoles(c.params).map((k) => ({ a: k ? `p${k + 1}` : 'p', b: k ? `n${k + 1}` : 'n', inv: CONTACTS[c.type][0][1], id: k ? `_p${k + 1}` : '' }));
  return list.filter((q) => c.ports[q.a] !== undefined && c.ports[q.b] !== undefined);
}
/** Contacts of each switch: [output pin, closed when the command is 0]; the other side of every contact is `p`. */
const CONTACTS = { switch: [['n', false]], switch_nc: [['n', true]], switch_spdt: [['n', false], ['q', true]] };
const CONTROL_PIN = { vcontrolled: 'u', icontrolled: 'u', switch: 'g', switch_nc: 'g', switch_spdt: 'g' };
/**
 * Model level of the diode, IGBT and MOSFET (`level`: `basic` = the written parameters, `ideal` = level 1): no voltage, no conduction resistance and
 * no switching energy, with a negligible on-resistance and a huge off-resistance for the solver. Returns the component with those parameters.
 */
const IDEAL = { Ron_2: 1e-6, Vce0_2: 0, rce_2: 0, Vf_2: 0, rf_2: 0, Eon_2: 0, Eoff_2: 0, Err_2: 0, Ron: 1e-6, Roff: 1e9, Vf: 0, Vce0: 0, rce: 0, rf: 0, Eon: 0, Eoff: 0, Err: 0, alphaR: 0, kVce0: 0, kVf: 0, alphaE: 0 };
export const atLevel = (c) => (c.params?.level === 'ideal' ? { ...c, params: { ...c.params, ...IDEAL } } : c);
const CONTROLLED = new Set(Object.keys(CONTROL_PIN));
/**
 * Controlled source of a netlist / text model with the signal written inside (`symbolStyle=name signal=<s>`) and no `u`: `u` is the net named <s>.
 * A written signal must be a signal name (FastSim has no I(X) / V(X) measurements as signals). Returns the component (ports updated).
 */
function writtenSignal(c) {
  if (!CONTROLLED.has(c.type) || controlledStyle(c.params) !== 'name') return c;
  const bad = validateControlledParams(c.params, { measures: false });
  if (bad) throw new Error(`fastsim: ${c.id}: ${bad.message}`);
  const pin = CONTROL_PIN[c.type];
  if (c.ports[pin] === undefined) c.ports[pin] = String(c.params.signal);
  else if (c.ports[pin] !== c.params.signal) throw new Error(`fastsim: ${c.id}: o sinal escrito '${c.params.signal}' difere da rede de ${pin} ('${c.ports[pin]}')`);
  return c;
}
/**
 * Thermal connection of the IGBT / MOSFET written as a name (`thermal = label`, no pin on the symbol): the pin `j` is the thermal net named `thermalNet`
 * (the net of the labels with that name in the editor, or the name itself in a text model). `thermal = none`: no thermal dynamics (pin `j` ignored).
 */
const THERMAL_TYPES = new Set(['igbt', 'mosfet', 'diode']);
function writtenThermal(c) {
  if (!THERMAL_TYPES.has(c.type)) return c;
  if (c.params?.thermal === 'none' && c.ports.j !== undefined) { const { j, ...rest } = c.ports; return { ...c, ports: rest }; }
  if (c.params?.thermal === 'label' && c.ports.j === undefined && String(c.params.thermalNet ?? '').trim() !== '') return { ...c, ports: { ...c.ports, j: String(c.params.thermalNet).trim() } };
  return c;
}
/** Signal port of the canonical meters: the reading of a voltmeter is `v`, of an ammeter `i` (FAST-SIM.md section 4). */
export const METER_SIGNAL_PORT = Object.freeze({ voltmeter: 'v', ammeter: 'i' });
const NAMED_STYLES = { voltmeter: ['name', 'signs'], ammeter: ['arrow', 'hall'] };
/** Signal name published by a named meter (voltmeter styles name / signs; ammeter styles arrow / hall with a name), or null. */
export const meterSignalName = (c) => (NAMED_STYLES[c.type]?.includes(c.params?.symbolStyle) && typeof c.params.name === 'string' && c.params.name ? c.params.name : null);
/**
 * Named meters act as remote connections: the reading is published as the net named after the meter (`v` / `i` = name) when some other port uses that
 * net (a label with the name in a diagram, the net name in a text model); otherwise it is only recorded under the name. Voltmeters and ammeters share
 * one space of names. Errors: two meters with one name, a name equal to a component id, a net whose name differs from it only in case (names compare
 * without case, as in the Inspector), a named net that is physical or already has a signal producer, a signal pin on another net (a named voltmeter
 * and the arrow have no pin; a named Hall sensor's pin is the net with its name). Returns the same array (ports updated).
 */
export function attachNamedMeters(comps) {
  const named = comps.filter((c) => meterSignalName(c));
  if (!named.length) return comps;
  // names compare without case, as in the Inspector (`unique`): vmid and VMid are the same signal name
  const seen = new Map(), ids = new Map(comps.map((c) => [c.id.toLowerCase(), c.id]));
  for (const c of named) {
    const name = meterSignalName(c), key = name.toLowerCase(), sp = METER_SIGNAL_PORT[c.type], what = c.type === 'ammeter' ? 'do amperímetro' : 'do voltímetro';
    if (c.disabled && seen.has(key)) continue;   // the one in the circuit has the name
    if (seen.has(key) && !seen.get(key).disabled) throw new Error(`fastsim: os medidores ${seen.get(key).id} e ${c.id} publicam o mesmo sinal '${seen.get(key).name}'${seen.get(key).name === name ? '' : ` / '${name}' (maiúsculas/minúsculas não distinguem)`}`);
    seen.set(key, { id: c.id, name, disabled: c.disabled === true });
    if (ids.has(key)) throw new Error(`fastsim: ${c.id}: o sinal '${name}' ${what} tem o nome de um componente (${ids.get(key)})`);
    if (c.ports[sp] !== undefined && c.ports[sp] !== name) throw new Error(c.params.symbolStyle === 'hall'
      ? `fastsim: ${c.id}: um sensor Hall com nome publica o sinal na rede com o seu nome (${sp} = '${c.ports[sp]}', nome '${name}')`
      : `fastsim: ${c.id}: um medidor com nome não tem pino de sinal (${sp} = '${c.ports[sp]}')`);
    const users = [];
    for (const o of comps) if (o !== c) for (const [pid, n] of Object.entries(o.ports)) {
      if (n === name) users.push([o, pid]);
      else if (typeof n === 'string' && n.toLowerCase() === key) throw new Error(`fastsim: ${c.id}: a rede '${n}' (${o.id}.${pid}) difere do sinal '${name}' ${what} só em maiúsculas/minúsculas`);
    }
    if (!users.length) continue;
    for (const [o, pid] of users) {
      let dir = null; try { dir = portSpecs(o.type, { ...defaultParams(o.type), ...o.params }).find((x) => x.id === pid)?.dir ?? null; } catch { dir = null; }
      if (dir === 'out') throw new Error(`fastsim: ${c.id}: o sinal '${name}' ${what} já é produzido por ${o.id}.${pid} (dois produtores)`);
      if (dir && dir !== 'in') throw new Error(`fastsim: ${c.id}: o sinal '${name}' ${what} está ligado a uma porta física (${o.id}.${pid})`);
    }
    c.ports[sp] = name;
  }
  return comps;
}

/* ----------------------------- achatamento ----------------------------- */
/** Codificação injetiva do caminho da instância em identificador: [A-Za-z0-9] literais, o resto (inclusive '_') vira `_xHH`/`_uHHHH`;
 *  assim `a_b` e `a/b` não colidem (o terminador '__' nunca ocorre dentro do código). */
const encodeTag = (s) => String(s).replace(/[^A-Za-z0-9]/g, (ch) => { const n = ch.charCodeAt(0); return n < 256 ? `_x${n.toString(16).padStart(2, '0')}` : `_u${n.toString(16).padStart(4, '0')}`; });

/**
 * Achata submodelos recursivamente. Retorna
 * `{name, constants, parameters, states, stateScope, scopes, scripts, simulation, components:[{id,type,params,ports,scope?}], nets:[{id,ports}]}`.
 * Um componente cujo `type` é chave de `submodels` (netlist) ou `sub.<chave>` (diagrama do editor) é expandido; ids de filhos viram `pai/filho`,
 * nomes de `probe` ganham o prefixo `pai/`, `states` do filho viram `pai__nome` (escopo em `stateScope`).
 * **Escopos de init:** cada instância tem seu próprio escopo `{tag:'pai/', parent, key, init, constants, params:{nome:{raw, from:'parent'|'self'}}, post}`;
 * o runner roda o `init` do filho num workspace separado, com constantes e parâmetros injetados (override da instância avaliado no escopo do pai;
 * valor padrão avaliado no do filho). As expressões dos componentes filhos (`scope` = tag) são avaliadas nesse workspace. Não há renomeação de variáveis.
 * **Bibliotecas aninhadas:** `submodels` dentro de um submodelo valem para as instâncias dele (e dos seus descendentes): a busca do tipo vai da biblioteca do próprio
 * submodelo (a que contém a instância) para a do pai, e assim até a do modelo raiz; o primeiro que define o nome vence. Ciclos (um submodelo que se instancia, direta ou
 * indiretamente) são erro; a detecção é por definição, não por nome.
 * **Funções:** `scripts.functions` de cada submodelo entra uma vez no texto final com os nomes das suas funções prefixados por `<chave>__` (`ctrl` em `buck` vira
 * `buck__ctrl`; chaves repetidas em escopos distintos ganham `<chave>_<n>__`), reescrevendo definições, chamadas e `@nome` no código (lexer do EEVL Scripts, nunca em strings
 * ou comentários) e o parâmetro `fn` dos blocos do submodelo; o do modelo raiz não muda. Dois submodelos podem definir `ctrl` sem conflito.
 * @param {object} model @param {Record<string, object>} [library] submodelos extras (padrão: model.submodels)
 */
export function flattenModel(model, library) {
  const rootLib = { ...(model.submodels ?? {}), ...(library ?? {}) }, build = model.elaboration ?? {};
  const flat = {
    name: model.name ?? 'model', constants: { ...(model.constants ?? {}) }, parameters: structuredCloneSafe(model.parameters ?? {}), states: { ...(model.states ?? {}) }, stateScope: {}, scopes: [],
    scripts: { init: model.scripts?.init ?? '', functions: model.scripts?.functions ?? '', post: model.scripts?.post ?? '' },
    simulation: { ...DEFAULT_SIM, ...(model.simulation ?? {}) }, components: [], nets: [],
    probes: Array.isArray(model.probes) ? model.probes.map((p) => ({ net: String(p?.net ?? ''), name: String(p?.name ?? ''), ...(p?.at ? { at: String(p.at) } : {}), ...(Array.isArray(p?.vars) && p.vars.length ? { vars: p.vars.map(String) } : {}) })) : [],
    checks: Array.isArray(model.checks) ? structuredCloneSafe(model.checks) : [],   // read after the run (runner.js, evlm/checks.js); the root's only
  };
  if (build.constants?.['']) flat.derived = { ...build.constants[''] };
  if ('motorCoupling' in flat.simulation && !('physicalCoupling' in model.simulation)) flat.simulation.physicalCoupling = flat.simulation.motorCoupling;
  delete flat.simulation.motorCoupling;
  let parent = new Map();
  const joined = new Map();   // pin of a submodel instance -> [net outside, net inside]
  const find = (k) => { let r = k; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r); return r; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const comps = [];
  const netKey = (prefix, net) => (GROUND_NAMES.has(String(net)) ? '0' : `${prefix}${net}`);

  /* bibliotecas em escopo: `libs` = [própria do submodelo, ..., do pai, ..., raiz]; o tipo é procurado nessa ordem (mescla com a mais próxima vencendo) */
  const objId = new WeakMap(); let objSeq = 0;
  const idOf = (o) => { let i = objId.get(o); if (i === undefined) { i = ++objSeq; objId.set(o, i); } return i; };
  const scopeCache = new Map();
  const scopeOf = (libs) => {
    const key = libs.map(idOf).join(',');
    let sc = scopeCache.get(key);
    if (!sc) {
      const merged = Object.assign({}, ...libs.slice().reverse());
      sc = { key, lib: merged, reg: Object.keys(merged).length ? createFastSimRegistry(merged) : registry };
      scopeCache.set(key, sc);
    }
    return sc;
  };
  const defs = new Map();         // definição de submodelo (objeto) -> {prefix, map:Map(nome->nome prefixado)}; escrita uma vez
  const usedPrefix = new Set(), claimed = new Map();
  const claim = (text, owner) => {
    for (const n of functionNames(text)) {
      if (claimed.has(n) && claimed.get(n) !== owner) throw new Error(`fastsim: função '${n}' definida em '${claimed.get(n) || 'modelo'}' e em '${owner}' (nomes de função devem ser únicos)`);
      claimed.set(n, owner);
    }
  };
  claim(flat.scripts.functions, '');
  const defOf = (sub, key) => {
    let d = defs.get(sub);
    if (d) return d;
    const names = functionNames(sub.scripts?.functions), map = new Map();
    let prefix = `${key}__`;
    for (let n = 2; usedPrefix.has(prefix); n++) prefix = `${key}_${n}__`;
    usedPrefix.add(prefix);
    for (const n of names) map.set(n, prefix + n);
    d = { prefix, map };
    defs.set(sub, d);
    if (sub.scripts?.functions) {
      const text = renameFunctions(sub.scripts.functions, map);
      claim(text, key);
      flat.scripts.functions += `\n${text}`;
    }
    return d;
  };
  const netlists = new Map();
  const fmt = (v) => fmtValue(isObj(v) && !Array.isArray(v) ? v.value : v);

  function expand(netlist, prefix, scopeTag, stag, stateSet, depth, chain, libs, fnMap) {
    if (depth > 16) throw new Error('fastsim: hierarquia de submodelos profunda demais');
    const scope = scopeOf(libs);
    for (const c of netlist.components) {
      const key = scope.lib[c.type] ? c.type : (subKeyOf(c.type) && scope.lib[subKeyOf(c.type)] ? subKeyOf(c.type) : null);
      if (key) {
        const version = build.use?.[chain.at(-1)?.version ?? chain.at(-1)?.key ?? '']?.[c.id], sub = build.versions?.[version] ?? scope.lib[key];   // the submodel as this instance builds it (compile-fastsim.js, elaborationOf)
        if (chain.some((x) => x.sub === sub)) throw new Error(`fastsim: submodelos em ciclo: ${[...chain.map((x) => x.key), key].join(' > ')}`);
        const cp = `${prefix}${c.id}/`, ctag = encodeTag(cp.replace(/\/$/, '')) + '__';
        const sc = { tag: cp, parent: scopeTag, key, init: sub.scripts?.init ?? '', post: sub.scripts?.post ?? '', constants: {}, params: {}, ...(build.constants?.[key] ? { derived: build.constants[key] } : {}) };
        for (const [k, v] of Object.entries(sub.constants ?? {})) sc.constants[k] = isObj(v) && !Array.isArray(v) ? v.value : v;
        for (const [k, p] of Object.entries(sub.parameters ?? {})) {
          const dflt = isObj(p) && !Array.isArray(p) ? p.value : p, over = c.params?.[k];
          const follows = Object.hasOwn(sc.derived ?? {}, k);   // `b = param(a)`: a `b` the instance gives counts, even equal to the default
          sc.params[k] = over !== undefined && (follows || String(over).trim() !== fmt(p)) ? { raw: over, from: 'parent' } : { raw: dflt, from: 'self' };
        }
        flat.scopes.push(sc);
        { const old = legacyControlFields(sub); if (old.length) throw new Error(`fastsim: ${cp}: ${old.join(' e ')} não é mais campo do submodelo: use a porta de entrada com control = ${old[0]} (e as suas opções) no diagrama`); }
        { const bad = controlConflicts(sub)[0]; if (bad) throw new Error(`fastsim: ${cp}: ${conflictText(bad)}`); }
        const ctl = subControls(sub);
        if (ctl.enable) {   // enabled subsystem (C8a): the pin that turns it on, and what the outputs and the states do while it is off
          const en = ctl.enable, modes = ['hold', 'reset'];
          if (!isObj(en) || typeof en.port !== 'string') throw new Error(`fastsim: ${cp}: enable deve nomear a porta de habilitação (enable.port)`);
          for (const k of ['outputs', 'states']) if (en[k] !== undefined && !modes.includes(en[k])) throw new Error(`fastsim: ${cp}: enable.${k} deve ser 'hold' ou 'reset' (recebido '${en[k]}')`);
          const pn = c.ports[en.port];   // an unconnected enable pin leaves the subsystem always on
          sc.enable = { port: en.port, outputs: en.outputs ?? 'hold', states: en.states ?? 'hold', ...(pn !== undefined ? { pin: netKey(prefix, pn) } : {}) };
        }
        if (ctl.trigger) {   // triggered subsystem (C8b): the pin whose edge runs it once, and the edge
          const tr = ctl.trigger, edges = ['rising', 'falling', 'both'];
          if (!isObj(tr) || typeof tr.port !== 'string') throw new Error(`fastsim: ${cp}: trigger deve nomear a porta de disparo (trigger.port)`);
          if (tr.edge !== undefined && !edges.includes(tr.edge)) throw new Error(`fastsim: ${cp}: trigger.edge deve ser 'rising', 'falling' ou 'both' (recebido '${tr.edge}')`);
          const pn = c.ports[tr.port];   // an unconnected trigger pin never fires (the subsystem only runs at the start with runAtStart)
          sc.trigger = { port: tr.port, edge: tr.edge ?? 'rising', runAtStart: tr.runAtStart === true || tr.runAtStart === 'true', ...(pn !== undefined ? { pin: netKey(prefix, pn) } : {}) };
        }
        for (const [k, e] of Object.entries(sub.states ?? {})) { flat.states[ctag + k] = e; flat.stateScope[ctag + k] = cp; }
        const def = defOf(sub, key);
        const childLibs = sub.submodels && Object.keys(sub.submodels).length ? [sub.submodels, ...libs] : libs;
        const nkey = `${idOf(sub)}|${scopeOf(childLibs).key}`;
        if (!netlists.has(nkey)) netlists.set(nkey, toNetlist(sub, scopeOf(childLibs).reg, { resolvePu: true, live: true }));
        const subNet = netlists.get(nkey);
        for (const sp of subNet.components) {
          if (sp.type !== 'port') continue;
          const name = sp.params.name;
          // a grouped port (D12) joins conductor by conductor: its pin `p.A` with the instance's `bus.A` (or `bus` + `.A`, when the instance's pin was not expanded)
          const set = groupsOf('port', sp.params)[0]?.set, pins = set ? [...set].map((k) => [`.${k}`, sp.ports[`p.${k}`] ?? (sp.ports.p !== undefined ? `${sp.ports.p}.${k}` : undefined)]) : [['', sp.ports[Object.keys(sp.ports)[0]]]];
          for (const [suffix, inner] of pins) {
            const pn = c.ports[name + suffix] ?? (suffix && c.ports[name] !== undefined ? `${c.ports[name]}${suffix}` : undefined);
            if (pn !== undefined && inner !== undefined) { const pair = [netKey(prefix, pn), netKey(cp, inner)]; union(...pair); joined.set(`${prefix}${c.id}.${name}${suffix}`, pair); if (sp.params.portKind === 'out') (sc.outNets ??= []).push({ name, pin: pair[0] }); }
          }
        }
        expand({ components: subNet.components.filter((sp) => sp.type !== 'port') }, cp, cp, ctag, new Set(Object.keys(sub.states ?? {})), depth + 1, [...chain, { sub, key, ...(version ? { version } : {}) }], childLibs, def.map);
        continue;
      }
      const params = { ...c.params };
      if (typeof params.state === 'string' && stateSet?.has(params.state)) params.state = stag + params.state;
      if (fnMap?.size && typeof params.fn === 'string' && fnMap.has(params.fn)) params.fn = fnMap.get(params.fn);
      if (fnMap?.size && c.type === 'nlss' && typeof params.gn === 'string' && fnMap.has(params.gn)) params.gn = fnMap.get(params.gn);
      if (scopeTag && c.type === 'probe') params.name = prefix + String(params.name || c.id);
      if (scopeTag && c.type === 'to_file') params.file = prefix.replace(/[\\/]/g, '_') + String(params.file || c.id);
      if (scopeTag && METER_SIGNAL_PORT[c.type] && params.name) params.name = prefix + String(params.name);   // signal name of a named meter
      const ports = {};
      for (const [p, n] of Object.entries(c.ports)) ports[p] = netKey(prefix, n);
      comps.push({ id: prefix + c.id, type: c.type, params, ports, ...(scopeTag ? { scope: scopeTag } : {}) });
    }
  }
  const rootLibs = [rootLib];
  expand(toNetlist(model, scopeOf(rootLibs).reg, { resolvePu: true, live: true }), '', '', '', null, 0, [], rootLibs, null);

  const nets = new Map();
  for (const c of comps) {
    const ports = {};
    for (const [p, k] of Object.entries(c.ports)) {
      const r = find(k);
      ports[p] = r;
      if (!nets.has(r)) nets.set(r, { id: r, ports: [] });
      nets.get(r).ports.push({ componentId: c.id, portId: p });
    }
    flat.components.push({ ...c, ports });
  }
  flat.nets = [...nets.values()];
  for (const sc of flat.scopes) { for (const k of ['enable', 'trigger']) if (sc[k]) { if (sc[k].pin !== undefined) sc[k].net = find(sc[k].pin); delete sc[k].pin; } for (const o of sc.outNets ?? []) { o.net = find(o.pin); delete o.pin; } }
  // pins of submodel instances that a probe reads (they are not components of the flat model): the net, and the component pins on the inner side of the pin,
  // which is where a series sensor goes. No inner side: another path joins both sides, or the pin is grounded inside, so its current is not one branch.
  const whole = parent;
  for (const ref of new Set(flat.probes.flatMap((p) => [p.net, p.at]))) {
    if (!joined.has(ref)) continue;
    const [outer, inner] = joined.get(ref), pin = { net: find(outer) };
    if (flat.probes.some((p) => p.net === ref && p.vars)) {
      parent = new Map();
      for (const [k, pair] of joined) if (k !== ref) union(...pair);
      const side = find(inner);
      if (side !== find(outer) && side !== find('0')) pin.inner = comps.flatMap((c) => Object.entries(c.ports).filter(([, k]) => find(k) === side).map(([port]) => [c.id, port]));
      parent = whole;
    }
    (flat.instancePins ??= {})[ref] = pin;
  }
  return flat;
}
function structuredCloneSafe(o) { return JSON.parse(JSON.stringify(o)); }

/* ----------------------------- validação ----------------------------- */
/** Verificações estruturais de um modelo achatado. Retorna {ok, errors:[string], warnings:[string]}. */
/**
 * Pins of a component that may stay unconnected (docs/FAST-SIM.md): thermal pin of the semiconductors, amplitude/frequency/phase inputs of the
 * controlled AC sources, the neutrals of the three-phase transformer, the optional shaft sides, the contacts of a changeover or multi-pole switch
 * (at least one must be wired: validateFlat checks it) and the command inputs that read 0 when open. `specs`: the pins (portSpecs) when known.
 */
export function optionalPorts(type, params = {}, specs = null) {
  if (type === 'igbt' || type === 'mosfet' || type === 'diode') return new Set(['j']);
  if (CONTROLLED_AC[type]) return new Set(['amp', 'f', 'ph']);
  if (type === 'transformer3ph') return new Set(['N', 'n', 'tn']);
  if (type === 'fault') return new Set(params.control === 'vector' || /g$/.test(String(params.faultType ?? 'abcg')) ? [] : ['n']);   // the grounded types need the return (faultBank reports it: expandFaults runs before this check)
  if (type === 'fault_dc') return new Set(dcFaultUnused(params));   // only the faulted conductors (and g in the grounded types) must be wired
  if (type === 'equivalent_grid') return new Set(['n']);   // without Z0 ≠ Z1 the reference pin may stay open (floating wye source)
  if (OPTIONAL_SHAFT[type]) return new Set(OPTIONAL_SHAFT[type]);
  if (type === 'switch_spdt') return new Set(['n', 'q']);
  if (COMMAND_PINS[type]) return new Set(COMMAND_PINS[type]);
  if (poleCount(params) > 1 && CONTACTS[type]) return new Set((specs ?? portSpecs(type, params)).filter((p) => p.dir === 'e').map((p) => p.id));
  return new Set();
}
/** Pinos que o ponto de operação de uma Região SEP não lê (docs/SEP-FLOW-CANVAS.md): nele podem ficar sem ligação. */
/** Fontes shunt comandadas e medidor de fasor: componentes fasoriais da RMS (docs/SEP-RMS-INVERTER.md), sem modelo na simulação no tempo. */
const RMS_ONLY = new Set(['sep_shunt_current', 'sep_shunt_voltage', 'sep_phasor_meter']);
const FLOW_UNREAD = Object.freeze({ induction_motor: ['shaft'], pmsm: ['shaft'], wfsm: ['shaft', 'f', 'fn'], cpl_ac3: ['theta'], switch: ['g'], switch_nc: ['g'] });
/** `flow`: o modelo só será usado no ponto de operação de Regiões SEP. */
export function validateFlat(flat, { flow = false } = {}) {
  const errors = [], warnings = [];
  const ids = new Set();
  const netInfo = new Map(flat.nets.map((n) => [n.id, { drivers: [], sinks: [], dirs: new Set() }]));
  for (const c of flat.components) {
    if (ids.has(c.id)) errors.push(`id duplicado '${c.id}'`);
    ids.add(c.id);
    if (!flow && RMS_ONLY.has(c.type)) { errors.push(`${c.id}: ${c.type} só existe na análise de dinâmica RMS da Região SEP (não tem modelo no tempo)`); continue; }
    if (!flow && c.type === 'converter_station') { errors.push(`${c.id}: a estação conversora só existe no fluxo de potência da Região SEP (não tem modelo no tempo); em EMT, use a vsc_station da biblioteca eevl.hvdc`); continue; }
    let specs;
    try { specs = portSpecs(c.type, { ...defaultParams(c.type), ...c.params }); } catch (e) { errors.push(`${c.id}: ${e.message}`); continue; }
    { const e = widgetConfigText(c.type, c.params); if (e) errors.push(`${c.id}: ${e}`); }
    const optional = optionalPorts(c.type, c.params, specs);
    for (const p of specs) {
      const net = c.ports[p.id];
      if (net === undefined) {
        if (optional.has(p.id) || (flow && FLOW_UNREAD[c.type]?.includes(p.id))) continue;
        if (p.dir === 'out') continue;
        if (c.type === 'port') continue;
        errors.push(`${c.id}.${p.id}: porta não conectada`);
        continue;
      }
      const info = netInfo.get(net);
      info.dirs.add(p.dir);
      if (p.dir === 'out') info.drivers.push(`${c.id}.${p.id}`);
      else if (p.dir === 'in') info.sinks.push(`${c.id}.${p.id}`);
    }
    for (const [id, net] of terminalNetsOf(c)) netInfo.get(net)?.drivers.push(`${id}.iTerminal`);   // read by a probe (withProbes)
    if (c.type === 'shaft_torque' && c.ports.p === undefined && c.ports.p2 === undefined) errors.push(`${c.id}.p: porta não conectada`);
    // with several poles a spare one may stay open, but at least one must be wired
    if (CONTACTS[c.type] && poleCount(c.params) > 1 && !switchContacts(c).length) errors.push(`${c.id}.p: porta não conectada`);
    if (c.type === 'switch_spdt' && c.ports.n === undefined && c.ports.q === undefined) errors.push(`${c.id}.n: porta não conectada`);
    if (c.type === 'bearing' && c.ports.p === undefined && c.ports.n === undefined) errors.push(`${c.id}.p: porta não conectada`);
    for (const pid of Object.keys(c.ports)) if (!specs.some((s) => s.id === pid)) errors.push(`${c.id}: porta desconhecida '${pid}'`);
  }
  for (const [id, info] of netInfo) {
    const physical = [...info.dirs].filter((d) => d !== 'in' && d !== 'out');
    if (physical.length > 1 && id !== '0') errors.push(`rede ${id}: mistura domínios (${physical.join(', ')})`);
    if (physical.length && (info.dirs.has('in') || info.dirs.has('out'))) errors.push(`rede ${id}: mistura porta física e de sinal`);
    if (info.drivers.length > 1) errors.push(`rede ${id}: várias saídas de sinal (${info.drivers.join(', ')})`);
    if (info.sinks.length && !info.drivers.length) errors.push(`rede ${id}: entrada sem fonte (${info.sinks.join(', ')})`);
  }
  return { ok: errors.length === 0, errors, warnings };
}
/** validateModel(model, library?, {flow}?) -> {ok, errors, warnings, flat?}; `flow` as in validateFlat. */
export function validateModel(model, library, options) {
  const errors = [], warnings = [];
  if (!isObj(model)) return { ok: false, errors: ['modelo não é objeto'], warnings };
  if (model.format !== MODEL_FORMAT) errors.push(`format deve ser "${MODEL_FORMAT}"`);
  if (model.version !== 1) errors.push(`versão ${model.version} não suportada`);
  if (errors.length) return { ok: false, errors, warnings };
  let flat;
  try { flat = flattenModel(model, library); } catch (e) { return { ok: false, errors: [String(e.message ?? e)], warnings }; }
  const r = validateFlat(flat, options);
  const sim = flat.simulation;
  const full = { ...DEFAULT_SIM, ...sim };
  if (!(full.dt > 0) || !Number.isFinite(full.dt) || !(full.tStop > 0) || !Number.isFinite(full.tStop)) r.errors.push('simulation.dt e tStop devem ser finitos e > 0');
  else if (full.tStop / full.dt > 1e9) r.errors.push(`simulation: tStop/dt = ${(full.tStop / full.dt).toExponential(2)} passos excede o máximo de 1e9`);
  if (!Number.isFinite(full.recordInterval) || full.recordInterval < 0) r.errors.push('simulation.recordInterval deve ser finito e ≥ 0');
  const posInt = (k) => { const v = full[k]; if (!Number.isInteger(v) || v < 1) r.errors.push(`simulation.${k} deve ser inteiro positivo (recebido ${JSON.stringify(v)})`); };
  for (const k of ['decimation', 'mechDecimation', 'thermalDecimation', 'cacheLimit', 'eventCacheLimit']) posInt(k);
  if (!INTEGRATION_METHODS.includes(String(full.integration))) r.errors.push(`simulation.integration deve ser um de ${INTEGRATION_METHODS.join(', ')} (recebido ${JSON.stringify(full.integration)})`);
  if (!['off', 'fast', 'precise'].includes(full.diodeLocalization)) r.errors.push('simulation.diodeLocalization deve ser off, fast ou precise');
  if (!['explicit', 'predictive'].includes(full.physicalCoupling)) r.errors.push('simulation.physicalCoupling deve ser explicit ou predictive');
  if (typeof full.autoEventQuant !== 'boolean') r.errors.push('simulation.autoEventQuant deve ser booleano');
  if (typeof full.steadyStart !== 'boolean') r.errors.push('simulation.steadyStart deve ser booleano');
  if (!(full.eventQuant > 0 && full.eventQuant <= 1)) r.errors.push(`simulation.eventQuant deve estar em (0, 1] (recebido ${JSON.stringify(full.eventQuant)})`);
  return { ok: r.errors.length === 0, errors: r.errors, warnings: r.warnings, flat };
}

/* ----------------------------- parâmetros ----------------------------- */
/**
 * Expressões não literais de parâmetros numéricos: [{key:'<id>.<param>', id, param, expr}] e dos `states`.
 * O runner as avalia no workspace do init e devolve `resolved`.
 */
const inactiveTimerParam = (c, k) => (wrapOnly(c.type, c.params) && (k === 'domain' || k === 'Ts' || k === 'offset')) || DOMAIN_TS.has(c.type) && c.type !== 'nlss' && ['continuous', 'auto'].includes(c.params.domain ?? 'continuous') && (k === 'Ts' || k === 'offset');   // auto: Ts and offset come from the inputs (inheritSampleTimes), whatever is stored
export function pendingExpressions(flat) {
  const out = [];
  for (const c of flat.components) {
    for (const [k, v] of Object.entries(c.params)) if (!inactiveTimerParam(c, k) && typeof v === 'string' && v.trim() && !STRING_PARAMS.has(k) && !isLiteral(v)) out.push({ id: c.id, param: k, expr: v, scope: c.scope ?? '' });
  }
  return out;
}

/* ----------------------------- compilação ----------------------------- */
const SIGNAL_SOURCE_SENSORS = new Set(['voltmeter', 'ammeter', 'speed_sensor', 'torque_sensor', 'torque_meter', 'speed_meter', 'temp_sensor', 'heat_meter']);
const SENSOR_PORT = { voltmeter: 'v', ammeter: 'i', speed_sensor: 'w', torque_sensor: 'T', torque_meter: 'T', speed_meter: 'w', temp_sensor: 'T', heat_meter: 'q' };
const GROUND_TYPE = { ground: 'e', mech_ground: 'm', thermal_ground: 'th' };

/** Parameters of a flat component as the engine reads them: type defaults, literals parsed and the expressions already evaluated by the runner (`resolved`).
 *  An optional parameter (its default is empty) left empty stays ''. */
export function resolvedParams(c, resolved = {}) {
  const params = {}, dflt = defaultParams(c.type);
  for (const k of new Set([...Object.keys(dflt), ...Object.keys(c.params)])) {
    if (inactiveTimerParam(c, k)) continue;
    let val = c.expanded ? undefined : resolved.params?.[c.id]?.[k];   // expandFaults already merged them
    if (val === undefined) {
      val = c.params[k] ?? dflt[k];
      if (c.params[k] === undefined && val === '2*pi') val = 2 * Math.PI;   // the default of `unwrap.period`: an expression that is not a literal
      if (typeof val === 'string' && !STRING_PARAMS.has(k) && !(dflt[k] === '' && !val.trim())) {
        try { val = parseLiteral(val); } catch { throw new Error(`fastsim: ${c.id}.${k} = '${val}' não foi avaliado`); }
      }
    }
    params[k] = val;
  }
  // transformer3ph in plate form (`inputMode = plate`): the nameplate is the source, so n, R, L, lm and rpar are derived here for every origin (diagram, EVLM text, JSON) from the evaluated values and
  // never read stale; an invalid plate is an error naming the field
  if (c.type === 'transformer3ph' && params.inputMode === 'plate') {
    if (String(params.windings ?? '2') === '3') throw new Error(`fastsim: ${c.id}: inputMode = plate vale só com dois enrolamentos (windings = 2)`);
    const q = plateModelParams(params, (v) => v);
    if (!q.ok) throw new Error(`fastsim: ${c.id}: ${q.error}`);
    Object.assign(params, q.set);
  }
  return params;
}

/** Gerador fotovoltaico: mensagens dos erros do modelo compartilhado (`assets/js/core/photovoltaic.js`) e condutância mínima somada à tabela (inclinação estritamente positiva na cauda limitada). */
const PV_ERRORS = { invalid: 'parâmetros inválidos (todos devem ser números finitos; Rd de 0 a 100000 Ω)', datasheet: 'dados de catálogo inconsistentes (0 < Vmp < Voc e 0 < Imp < Isc)',
  coefficients: 'coeficientes fora da faixa (alpha de 0 a 1 %/°C, beta de −2 a 0 %/°C)', cells: 'cells deve ser inteiro de 1 a 300', environment: 'G deve estar em 0–1400 W/m² e T em −40–100 °C',
  array: 'Ns e Np devem ser inteiros de 1 a 100', fit: 'o ajuste De Soto não convergiu para estes dados de catálogo', iec: 'as equações IEC não têm solução para estes dados', curve: 'a curva I–V não é finita ou monótona para estes dados' };
const PV_GMIN = 1e-9;

/* ----------------------------- tabelas PWL (elementos não lineares) ----------------------------- */
/** Amostra `f` em n+1 pontos uniformes de [lo, hi] (n segmentos). */
function sampleGrid(c, f) {
  const r = toVec(c.params.range), n = Number(typeof c.params.n === 'number' ? c.params.n : toVec(c.params.n ?? c.params.segments)[0]);
  if (r.length !== 2 || !(r[0] < r[1]) || !r.every(Number.isFinite)) throw new Error(`fastsim: ${c.id}: range deve ser [min max] finito com min < max`);
  if (!Number.isInteger(n) || n < 1 || n > 100000) throw new Error(`fastsim: ${c.id}: número de segmentos deve ser inteiro em [1, 100000]`);
  const x = new Float64Array(n + 1), y = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) { x[k] = k === n ? r[1] : r[0] + (r[1] - r[0]) * k / n; y[k] = f(x[k]); if (!Number.isFinite(y[k])) throw new Error(`fastsim: ${c.id}: função não finita em x = ${x[k]}`); }
  return { x, y };
}
/**
 * Tabela (x, y) de um componente não linear: `mode` = 'table' (parâmetros `xKey`, `yKey`, números ou expressões já avaliadas), 'fn' (função `fn`
 * de scripts.functions amostrada em `range`/`n` na compilação, via scriptHost) ou 'simple' (sat_inductor: λ = Lunsat·i até ±Isat, Lsat além).
 */
function tableOf(c, xKey, yKey, scriptHost) {
  const mode = String(c.params.mode ?? 'table');
  if (mode === 'fn') {
    if (!scriptHost) throw new Error(`fastsim: ${c.id}: mode 'fn' exige scriptHost (função '${c.params.fn}' em scripts.functions)`);
    return sampleGrid(c, (x) => { const v = scriptHost.call(String(c.params.fn), [x], 1, { probe: true })[0]; if (typeof v !== 'number') throw new Error(`fastsim: ${c.id}: '${c.params.fn}' deve devolver escalar`); return v; });
  }
  if (mode === 'simple') {
    const Lu = Number(toVec(c.params.Lunsat)[0]), Ls = Number(toVec(c.params.Lsat)[0]), Is = Number(toVec(c.params.Isat)[0]);
    if (!(Lu > 0 && Ls > 0 && Is > 0)) throw new Error(`fastsim: ${c.id}: Lunsat, Lsat e Isat devem ser > 0`);
    const K = 100 * Is, l1 = Lu * Is;   // pontos extremos afastados: além deles a extrapolação mantém a inclinação Lsat
    return { x: Float64Array.of(-K, -Is, Is, K), y: Float64Array.of(-l1 - Ls * (K - Is), -l1, l1, l1 + Ls * (K - Is)) };
  }
  if (mode !== 'table') throw new Error(`fastsim: ${c.id}: mode '${mode}' desconhecido`);
  const x = toVec(c.params[xKey]), y = toVec(c.params[yKey]);
  if (x.length !== y.length) throw new Error(`fastsim: ${c.id}: ${xKey} e ${yKey} devem ter o mesmo número de pontos (${x.length} e ${y.length})`);
  return { x, y };
}

/**
 * AC analysis input: adds `amp·sin(2π f t)` to the signal produced by output port `ref` ("Componente.porta"): the driver is rewired to a new net and a `sine` + `sum` pair
 * puts the sum on the original net. Returns the new flat model; throws when `ref` is not a connected signal output.
 */
export function injectSine(flat, { ref, amp, f }) {
  const i = String(ref).lastIndexOf('.');
  const comp = i > 0 ? flat.components.find((c) => c.id === ref.slice(0, i)) : null;
  const port = i > 0 ? ref.slice(i + 1) : '';
  let spec = null;
  try { spec = comp ? portSpecs(comp.type, { ...defaultParams(comp.type), ...comp.params }).find((s) => s.id === port) : null; } catch { spec = null; }
  if (!comp || !spec || spec.dir !== 'out' || comp.ports[port] === undefined) throw new Error(`fastsim: entrada AC '${ref}': esperado Componente.porta de uma saída de sinal conectada`);
  const net = comp.ports[port], pre = '__ac_pre', add = '__ac_s';
  const comps = flat.components.map((c) => (c === comp ? { ...c, ports: { ...c.ports, [port]: pre } } : c));
  comps.push({ id: '__ac_sine', type: 'sine', params: { amp, f, phase: 0, offset: 0 }, ports: { y: add } },
    { id: '__ac_sum', type: 'sum', params: { signs: '++' }, ports: { u1: pre, u2: add, y: net } });
  return { ...flat, components: comps, nets: [...(flat.nets ?? []), { id: pre, ports: [] }, { id: add, ports: [] }] };
}

/**
 * Medidas nos componentes (parâmetro `measure`, como as sondas V/I das propriedades do editor SPICE): `v` tensão entre os terminais (primeiro menos segundo) -> `V_<id>`;
 * `i` corrente do primeiro para o segundo terminal, lida por um amperímetro inserido em série no primeiro terminal -> `I_<id>`; `w` velocidade e `T` temperatura do primeiro
 * terminal -> `W_<id>` / `T_<id>`. Sensores e blocos `probe` sintéticos, sem alterar o diagrama. Retorna o modelo achatado novo ou null (nada a medir).
 */
function withMeasures(flat, warnings) {
  if (!flat.components.some((c) => typeof c.params?.measure === 'string' && c.params.measure)) return null;
  const extra = [], seen = new Set(flat.components.map((c) => c.id));
  const safe = (id) => String(id).replace(/[^A-Za-z0-9_]/g, '_');
  const comps = flat.components.map((c) => {
    const m = typeof c.params?.measure === 'string' ? c.params.measure : '';
    if (!m) return c;
    let specs;
    try { specs = portSpecs(c.type, { ...defaultParams(c.type), ...c.params }); } catch { return c; }
    const p1 = specs[0]?.id, p2 = specs[1]?.id, n1 = c.ports[p1], n2 = c.ports[p2];
    const tag = safe(c.id), add = (comp) => { if (seen.has(comp.id)) return false; seen.add(comp.id); extra.push(comp); return true; };
    const rec = (kind, net) => add({ id: `__m${kind}_${tag}`, type: 'probe', params: { name: `${kind}_${tag}` }, ports: { u: net } });
    if (n1 === undefined) { warnings.push(`medida ${c.id}: terminal ${p1} não conectado`); return c; }
    let out = c;
    if (m.includes('v')) {
      if (n2 === undefined) warnings.push(`medida ${c.id}: terminal ${p2} não conectado`);
      else { add({ id: `__mvm_${tag}`, type: 'voltmeter', params: {}, ports: { p: n1, n: n2, v: `__m_v_${tag}` } }); rec('V', `__m_v_${tag}`); }
    }
    if (m.includes('i')) {
      const mid = `__m_n_${tag}`;
      add({ id: `__mam_${tag}`, type: 'ammeter', params: {}, ports: { p: n1, n: mid, i: `__m_i_${tag}` } });
      rec('I', `__m_i_${tag}`);
      out = { ...c, ports: { ...c.ports, [p1]: mid } };
    }
    if (m === 'w') { add({ id: `__msw_${tag}`, type: 'speed_sensor', params: {}, ports: { p: n1, w: `__m_w_${tag}` } }); rec('W', `__m_w_${tag}`); }
    if (m === 'T') { add({ id: `__mst_${tag}`, type: 'temp_sensor', params: {}, ports: { p: n1, T: `__m_t_${tag}` } }); rec('T', `__m_t_${tag}`); }
    return out;
  });
  const nets = [...(flat.nets ?? [])], known = new Set(nets.map((n) => n.id));
  for (const c of extra) for (const n of Object.values(c.ports)) if (!known.has(n)) { known.add(n); nets.push({ id: n, ports: [] }); }
  return { ...flat, components: [...comps, ...extra], nets };
}

/**
 * Sondas de fio (`model.probes: [{net, name}]`, docs/FAST-SIM.md seção 13): cada uma vira um sensor sintético na rede, sem alterar o diagrama.
 * `net` é `Componente.porta` (qualquer porta da rede, também o pino de uma instância de submodelo) ou o nome de uma rede do texto, com um pino dela em `at`; o domínio da rede decide o sensor:
 * elétrica -> `voltmeter` com `grounded=1` (tensão em relação à rede 0), mecânica -> `speed_sensor`, térmica -> `temp_sensor`, sinal -> bloco `probe`.
 * Sondas inválidas, repetidas ou de rede inexistente viram aviso. @returns {{flat:object, warnings:string[]}}
 */
export function withProbes(flat, resolved = {}) {   // eslint-disable-line no-param-reassign
  const list = flat.probes ?? [], warnings = [];
  const mres = withMeasures(flat, warnings);
  if (mres) flat = mres;
  const pmx = expandPowerMeters(flat, warnings);
  if (pmx) flat = pmx;
  const cpx = expandCplAc(flat, resolved);
  if (cpx) flat = cpx;
  if (!list.length) return { flat, warnings };
  const comps = [...flat.components], extra = [], used = new Set(flat.components.map((c) => c.id)), names = new Set(), midNets = [];
  const pins = flat.instancePins ?? {};
  const netOfPort = (ref) => {
    const i = ref.lastIndexOf('.');
    if (i <= 0) return undefined;
    const c = comps.find((x) => x.id === ref.slice(0, i));
    return c ? c.ports?.[ref.slice(i + 1)] : pins[ref]?.net;
  };
  const safe = (id) => String(id).replace(/[^A-Za-z0-9_]/g, '_');
  /**
   * Where a series sensor goes for the current into a set of component pins (one pin, or all those inside a pin of a submodel). A sensor already in series with
   * part of the set stands for that part, so sensors on the same pin, on a component and on the submodel around it stack instead of undoing each other.
   * Null when the set is not on one net any more, or a component of it was replaced by others: no sensor there would read that current.
   */
  const cuts = [];   // {set: Set of 'component\nport', sensor}
  const cutAround = (members) => {
    const set = new Set(members.map(([id, port]) => `${id}\n${port}`)), ends = new Map();
    const within = cuts.filter((c) => [...c.set].every((k) => set.has(k)));
    for (const [id, port] of members) {
      let last = null;   // the outermost one: the largest set, and of equal sets the last placed
      for (const c of within) if (c.set.has(`${id}\n${port}`) && (!last || c.set.size >= last.set.size)) last = c;
      const at = last ? -1 : comps.findIndex((x) => x.id === id);
      if (!last && comps[at]?.ports?.[port] === undefined) return null;
      if (last) ends.set(last.sensor, { net: last.sensor.ports.p, move: (n) => { last.sensor.ports = { ...last.sensor.ports, p: n }; } });
      else ends.set(`${id}\n${port}`, { net: comps[at].ports[port], move: (n) => { comps[at] = { ...comps[at], ports: { ...comps[at].ports, [port]: n } }; } });
    }
    const nets = new Set([...ends.values()].map((e) => e.net));
    return nets.size === 1 ? { set, net: [...nets][0], move: (n) => { for (const e of ends.values()) e.move(n); } } : null;
  };
  /** Variables of a pin probe (`vars`): potentials read on the pin's net, flows read by a series sensor between the net and the component pin (`Componente.porta`). */
  const pinVars = (p, k, name, ref, net, dir) => {
    const allowed = PROBE_VARS[dir], flows = PROBE_FLOW_VARS[dir];
    const vars = [...new Set(p.vars.map(String))];
    const bad = vars.filter((v) => !allowed.includes(v));
    if (bad.length) warnings.push(`sonda '${name}': variável '${bad.join("', '")}' não existe neste domínio (válidas: ${allowed.join(', ')})`);
    const good = vars.filter((v) => allowed.includes(v));
    const i = ref.lastIndexOf('.'), ci = i > 0 ? comps.findIndex((x) => x.id === ref.slice(0, i)) : -1, pid = ref.slice(i + 1);
    const tag = `__mp${k}_${safe(name)}`;   // `__m` prefix: the runner drops these internal sensor signals
    const rec = (v, sig) => {
      const nm = `${name}_${v}`;
      if (names.has(nm) || used.has(nm)) { warnings.push(`sonda '${name}': nome '${nm}' repetido`); return; }
      names.add(nm); extra.push({ id: `${tag}_${v}_rec`, type: 'probe', params: { name: nm }, ports: { u: sig } });
    };
    const series = (type, outPort, v) => {   // sensor in series: net -> sensor -> the pins on the component's side
      const inside = ci < 0 ? pins[ref] : null;
      const refuse = () => warnings.push(`sonda '${name}': '${v}' não pode ser medida no pino '${ref}' do submodelo: a corrente dele não passa por um ramo só; meça num componente`);
      if (inside && !inside.inner?.length) { refuse(); return; }
      if (!inside && (ci < 0 || comps[ci].ports?.[pid] === undefined)) { warnings.push(`sonda '${name}': '${v}' precisa de um pino Componente.porta (recebeu '${ref}')`); return; }
      const cut = cutAround(inside ? inside.inner : [[comps[ci].id, pid]]);
      if (!cut) { refuse(); return; }
      const mid = `${tag}_${v}_n`, sig = `${tag}_${v}_s`, sensor = { id: `${tag}_${v}`, type, params: {}, ports: { p: cut.net, n: mid, [outPort]: sig } };
      cut.move(mid); cuts.push({ set: cut.set, sensor });
      extra.push(sensor); midNets.push(mid);
      rec(v, sig);
    };
    for (const v of good) {
      const sig = `${tag}_${v}_s`;
      if (v === 'v') { extra.push({ id: `${tag}_v`, type: 'voltmeter', params: { grounded: 1 }, ports: { p: net, v: sig } }); rec(v, sig); }
      else if (v === 'w') { extra.push({ id: `${tag}_w`, type: 'speed_sensor', params: {}, ports: { p: net, w: sig } }); rec(v, sig); }
      else if (v === 'theta') {
        const w = `${tag}_theta_w`;
        extra.push({ id: `${tag}_theta_w`, type: 'speed_sensor', params: {}, ports: { p: net, w } }, { id: `${tag}_theta`, type: 'integrator', params: {}, ports: { u: w, y: sig } }); rec(v, sig);
      } else if (v === 'T' && dir === 'th') { extra.push({ id: `${tag}_T`, type: 'temp_sensor', params: {}, ports: { p: net, T: sig } }); rec(v, sig); }
      else if (v === 'i' && ci >= 0 && comps[ci].type !== 'inductor3ph' && INTERNAL_CURRENT.includes(comps[ci].type) && ['p', 'n'].includes(pid)) {   // read inside the engine, positive p -> n: no sensor, so the circuit does not change
        const inner = comps[ci].terminalNet ?? `__mt_${safe(comps[ci].id)}_${ci}`;
        comps[ci] = { ...comps[ci], terminalNet: inner };
        if (pid === 'p') rec(v, inner);
        else { extra.push({ id: `${tag}_i`, type: 'gain', params: { K: -1 }, ports: { u: inner, y: sig } }); rec(v, sig); }
      }
      else if (v === 'i' && ci >= 0 && comps[ci].type === 'inductor3ph' && bankPinCurrent({ ...defaultParams('inductor3ph'), ...comps[ci].params }, pid)?.length) {   // the same for a three-phase bank: the current of the pin is a sum of those of its inductors
        const parts = bankPinCurrent({ ...defaultParams('inductor3ph'), ...comps[ci].params }, pid), at = ci, nets = { ...comps[at].terminalNets };
        for (const [ph] of parts) nets[ph] ??= `__mt_${safe(comps[at].id)}_${at}_${ph}`;
        comps[at] = { ...comps[at], terminalNets: nets };
        if (parts.length === 1 && parts[0][1] > 0) rec(v, nets[parts[0][0]]);
        else { extra.push({ id: `${tag}_i`, type: 'sum', params: { signs: parts.map(([, s]) => (s > 0 ? '+' : '-')).join('') }, ports: { ...Object.fromEntries(parts.map(([ph], j) => [`u${j + 1}`, nets[ph]])), y: sig } }); rec(v, sig); }
      }
      else if (flows.includes(v)) series(dir === 'e' ? 'ammeter' : dir === 'm' ? 'torque_meter' : 'heat_meter', dir === 'e' ? 'i' : dir === 'm' ? 'T' : 'q', v);
    }
  };
  list.forEach((p, k) => {
    const name = String(p.name ?? ''), ref = String(p.net ?? '');
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) { warnings.push(`sonda '${name}': nome inválido`); return; }
    if (names.has(name) || used.has(name)) { warnings.push(`sonda '${name}': nome repetido`); return; }
    let net = netOfPort(ref) ?? (p.at ? netOfPort(p.at) : undefined);   // `at`: a pin of the net the text names; a drawn model has no such names
    if (net === undefined) net = comps.some((c) => Object.values(c.ports).includes(ref)) ? ref : (GROUND_NAMES.has(ref) ? '0' : undefined);
    if (net === undefined) { warnings.push(`sonda '${name}': rede '${ref}' não existe`); return; }
    let dir = null;
    for (const c of comps) {
      for (const [pid, n] of Object.entries(c.ports)) {
        if (n !== net) continue;
        try { dir = portSpecs(c.type, { ...defaultParams(c.type), ...c.params }).find((x) => x.id === pid)?.dir ?? null; } catch { dir = null; }
        if (dir) break;
      }
      if (dir) break;
    }
    if (!dir) { warnings.push(`sonda '${name}': domínio da rede '${ref}' desconhecido`); return; }
    if (Array.isArray(p.vars) && p.vars.length) {   // all variables of the port of a pin (electrical: v and i; mechanical: w, T and theta; thermal: T and q)
      if (!PROBE_VARS[dir]) { warnings.push(`sonda '${name}': sinais não têm variáveis de porta (vars ignorado)`); }
      else { pinVars(p, k, name, ref, net, dir); return; }
    }
    names.add(name);
    const comp = dir === 'e' ? { id: name, type: 'voltmeter', params: { grounded: 1 }, ports: { p: net } }
      : dir === 'm' ? { id: name, type: 'speed_sensor', params: {}, ports: { p: net } }
      : dir === 'th' ? { id: name, type: 'temp_sensor', params: {}, ports: { p: net } }
      : { id: `__probe${k}`, type: 'probe', params: { name }, ports: { u: net } };
    extra.push(comp);
  });
  if (!extra.length) return { flat, warnings };
  const nets = [...(flat.nets ?? [])], known = new Set(nets.map((n) => n.id));
  for (const c of extra) for (const n of Object.values(c.ports)) if (!known.has(n)) { known.add(n); nets.push({ id: n, ports: [] }); }
  for (const n of midNets) if (!known.has(n)) { known.add(n); nets.push({ id: n, ports: [] }); }
  return { flat: { ...flat, components: [...comps, ...extra], nets }, warnings };
}

/** Blocks that a subsystem with `enable` cannot hold or reset yet: they run their own clock, events or external code (C8a). */
const ENABLE_UNSUPPORTED = new Set(['timer', 'pwm', 'carrier', 'acgen', 'gatedelay', 'deadtime', 'c_function', 'blackbox', 'simple_c', 'sim_dsp']);

/** Blocks a triggered subsystem may hold (C8b): algebra and event logic, with no time step of their own; the ones that integrate over dt or keep a sample period need the period of the trigger (not in the first delivery). */
const TRIGGER_TYPES = new Set(['counter', 'latch', 'sample_hold', 'edge_detect', 'fsm', 'relay', 'backlash', 'unwrap', 'lut', 'sigswitch', 'logic', 'not', 'compare', 'minmax', 'mathfn', 'selector', 'mux', 'demux', 'gain', 'sum', 'product', 'divide', 'saturation', 'deadzone', 'quantizer', 'expression']);

/**
 * Blocks with their own sample period that a triggered subsystem takes (C8c): the trigger is their clock (enable-gate.js, `clock.trig`), and the `Ts` they carry is
 * the period their equations use: written as a number or inherited from the origin of the trigger (`triggerOrigin`).
 */
export const CLOCKED_TRIGGER_TYPES = new Set(['delay', 'delayn', 'dintegrator', 'dtf', 'dss', 'dfilter', 'pid', 'zoh', 'sampler']);
/**
 * The period `Ts` of the origin of the trigger above a block, only when it can be shown: ONE trigger above the block, on one edge (`rising` or `falling`, not `both`), from a
 * `pulse` by frequency with a duty cycle strictly between 0 and 1 and levels on the two sides of the threshold 0.5 (then there is one accepted edge per period 1/f).
 * Null for anything else (a comparator, a logic block, an input, nested triggers, both edges, duty 0 or 1): the period is not known and `Ts = -1` is refused.
 */
function triggerOrigin(b, blocks) {
  const gates = b.gate?.filter((x) => x.kind === 'trigger') ?? [];
  const src = gates.length === 1 ? blocks.find((o) => o.outSig.includes(gates[0].sig)) : null;
  return triggerPeriod(gates.map((g) => g.edge), src && src.type === 'carrier' ? { type: 'carrier', params: src.params, sync: src.outSig[1] === gates[0].sig } : src);
}
const isTriggered = (b) => !!b.gate?.some((g) => g.kind === 'trigger');
/**
 * Conditioned subsystems (C8a `enable`, C8b `trigger`; scopes of flattenModel): each signal block inside one gets `gate` = [{sig, kind, ...}] (the signals of its scope
 * and of the scopes that hold it; it runs when all allow). The engine holds its outputs and state while it does not run (enable-gate.js). The first delivery is
 * for signal and control blocks: a physical component inside, or a block with its own clock or external code, is refused here with its name; a triggered
 * subsystem takes only the blocks of TRIGGER_TYPES (and the sinks that record).
 */
function applyEnableGates(flat, comps, blocks, sigOfNet, sim, warnings) {
  const scopes = new Map((flat.scopes ?? []).map((s) => [s.tag, s]));
  const wired = (s) => s.enable?.net !== undefined || s.trigger !== undefined;
  if (![...scopes.values()].some(wired)) return;
  for (const s of scopes.values()) if (s.trigger && s.trigger.net === undefined) throw new Error(`fastsim: ${s.tag}: o pino de disparo '${s.trigger.port}' não está ligado`);
  const chain = (tag) => { const out = []; for (let s = scopes.get(tag); s; s = scopes.get(s.parent)) if (wired(s)) out.push(s); return out; };   // an unconnected enable pin leaves it always on
  const refuse = (c, why, what = 'enable') => { throw new Error(`fastsim: subsistema com ${what} só aceita blocos de sinais e controle; ${c.id} (${c.type}) ${why}`); };
  const sink = (type) => type === 'probe' || type === 'to_file' || WIDGET_SINKS.has(type);
  const kindOf = (list) => (list.some((s) => s.trigger) ? 'trigger' : 'enable');
  for (const c of comps.values()) {
    if (!c.scope || !chain(c.scope).length) continue;
    if (c.specs.some((s) => s.dir !== 'in' && s.dir !== 'out')) refuse(c, 'é um componente físico (elétrico, mecânico ou térmico)', kindOf(chain(c.scope)));
    if (ENABLE_UNSUPPORTED.has(c.type)) refuse(c, 'tem relógio, eventos ou código externo próprios', kindOf(chain(c.scope)));
  }
  // an output of the subsystem must come from a block inside it: a pin wired straight to an input, or to a net of the outside, has no block to hold or reset
  const inside = (tag, of) => { for (let s = scopes.get(tag); s; s = scopes.get(s.parent)) if (s.tag === of) return true; return false; };
  for (const s of scopes.values()) {
    if (s.enable?.net === undefined && !s.trigger) continue;
    for (const o of s.outNets ?? []) {
      const sg = sigOfNet.get(o.net), driver = sg === undefined ? undefined : blocks.find((b) => b.outSig.includes(sg));
      if (!driver || !driver.comp?.scope || !inside(driver.comp.scope, s.tag)) throw new Error(`fastsim: subsistema com enable ou trigger só segura saídas produzidas por um bloco dentro dele; a saída '${o.name}' de ${s.tag} vem direto de uma entrada ou de fora do subsistema`);
    }
  }
  let gridNote = false;
  for (const b of blocks) {
    const list = b.comp?.scope ? chain(b.comp.scope) : [];
    if (!list.length || sink(b.type)) continue;
    const what = kindOf(list);
    if (ENABLE_UNSUPPORTED.has(b.type)) refuse(b.comp, 'tem relógio, eventos ou código externo próprios', what);
    if ((b.type === 'integrator' && ['heun', 'rk4', 'rosenbrock'].includes(sim.integration)) || b.type === 'nlss') refuse(b.comp, `usa integração de vários estágios (${b.type === 'nlss' ? 'nlss' : sim.integration})`, what);
    if (b.type === 'script' && list.some((s) => s.enable?.states === 'reset')) refuse(b.comp, "guarda o estado no script e não pode voltar ao inicial (states=reset)", what);
    if (what === 'trigger' && !CLOCKED_TRIGGER_TYPES.has(b.type) && (!TRIGGER_TYPES.has(b.type) || BLOCKS[b.type].sampleTime(b.params) > 0 || ['discrete', 'auto'].includes(String(b.params?.domain ?? '').toLowerCase()))) refuse(b.comp, `depende do passo de tempo ou tem período próprio (domain discrete ou auto, Ts herdado); o subsistema disparado aceita lógica algébrica e de eventos no domínio contínuo e, com o disparo como relógio, ${[...CLOCKED_TRIGGER_TYPES].join(', ')}`, 'trigger');
    b.gate = list.flatMap((s) => {
      const out = [];
      if (s.enable?.net !== undefined) {
        const sig = sigOfNet.get(s.enable.net);
        if (sig === undefined) throw new Error(`fastsim: ${s.tag}: o pino de habilitação '${s.enable.port}' está ligado à terra ou a uma rede sem fonte de sinal`);
        out.push({ sig, kind: 'enable', outputs: s.enable.outputs, states: s.enable.states });
      }
      if (s.trigger) {
        const sig = sigOfNet.get(s.trigger.net);
        if (sig === undefined) throw new Error(`fastsim: ${s.tag}: o pino de disparo '${s.trigger.port}' está ligado à terra ou a uma rede sem fonte de sinal`);
        out.push({ sig, kind: 'trigger', edge: s.trigger.edge, runAtStart: s.trigger.runAtStart });
        gridNote = true;
      }
      return out;
    });
  }
  for (const b of blocks) {   // a number written as Ts that is not the period of the origin of the trigger: the equations use it, the samples come at the trigger
    if (!isTriggered(b) || !CLOCKED_TRIGGER_TYPES.has(b.type)) continue;
    const Ts = Number(b.params?.Ts), origin = triggerOrigin(b, blocks);
    if (Ts > 0 && origin !== null && Math.abs(Ts - origin) > 1e-9 * origin) warnings.push(`${b.id}: Ts=${Ts} difere do período ${origin} da origem do disparo; as amostras vêm a cada disparo e as equações usam Ts=${Ts}`);
  }
  const seenPhase = new Set();   // a phase of the pulse that drives a trigger lasts less than a step: the edge is seen on the grid of dt and may be lost
  for (const b of blocks) for (const g of b.gate ?? []) {
    if (g.kind !== 'trigger' || seenPhase.has(g.sig)) continue;
    seenPhase.add(g.sig);
    const src = blocks.find((o) => o.outSig.includes(g.sig));
    if (src?.type === 'carrier' && src.outSig[1] === g.sig) {   // the sync pulse lasts one step: it needs at least two steps per period to have an edge
      const f = Number(src.params.f), dt = Number(sim.dt);
      if (f > 0 && dt > 0 && 1 / f >= 2 * dt * (1 - 1e-9) && Math.abs(1 / (f * dt) - Math.round(1 / (f * dt))) > 1e-6) warnings.push(`${src.id}: o período da portadora (${Number((1 / f).toPrecision(4))} s) não é múltiplo de dt=${dt}: o pulso sync cai na grade de passos e os disparos alternam entre ${Math.floor(1 / (f * dt))} e ${Math.ceil(1 / (f * dt))} passos; o Ts herdado é o período nominal`);
      if (f > 0 && dt > 0 && 1 / f < 2 * dt * (1 - 1e-9)) warnings.push(`${src.id}: o período da portadora (${Number((1 / f).toPrecision(4))} s) tem menos de 2 passos de dt=${dt}: o pulso sync não tem borda e o subsistema disparado não roda`);
      continue;
    }
    if (src?.type !== 'pulse' || String(src.params.timing ?? 'freq') !== 'freq') continue;
    const f = Number(src.params.f), duty = Number(src.params.duty ?? 0.5), dt = Number(sim.dt);
    if (f > 0 && duty > 0 && duty < 1 && dt > 0 && Math.min(duty, 1 - duty) / f < dt * (1 - 1e-9)) warnings.push(`${src.id}: uma fase do pulso que dispara o subsistema dura ${Number((Math.min(duty, 1 - duty) / f).toPrecision(4))} s, menos que dt=${dt}: a borda é vista na grade de dt e pode ser perdida`);
  }
  if (gridNote) warnings.push('subsistema disparado: o disparo é visto na grade do passo dt; duas bordas dentro de um mesmo passo contam uma só vez');
}

/**
 * Compila o modelo achatado em um plano executável.
 * @param {object} flat  resultado de flattenModel
 * @param {{params?:Record<string,Record<string,any>>, states?:Record<string,any>}} [resolved]  valores avaliados de parâmetros
 *   por componente (`params[id][param]`) e de `states` (nome -> number | number[][])
 * @param {{scriptHost?:{call:Function}}} [opts]  necessário para inferir a largura das saídas de blocos script
 */
export function compileModel(flat0, resolved = {}, opts = {}) {
  const pr = withProbes(expandFaults(flat0, resolved), resolved), flat = pr.flat;
  const v = validateFlat(flat);
  if (!v.ok) throw new Error(`fastsim: modelo inválido: ${v.errors.join('; ')}`);
  const sim = { ...DEFAULT_SIM, ...flat.simulation };
  const warnings = [...pr.warnings];
  const comps = new Map();
  for (const c of flat.components) {
    const params = resolvedParams(c, resolved);
    comps.set(c.id, { ...c, params, specs: portSpecs(c.type, params) });
  }

  /* referências */
  const groundNet = new Set();
  for (const c of comps.values()) {
    const d = GROUND_TYPE[c.type];
    if (d) { const n = c.ports.p; if (n !== undefined) groundNet.add(n); }
  }
  groundNet.add('0');
  const netDomain = new Map();
  for (const c of comps.values()) for (const s of c.specs) { const n = c.ports[s.id]; if (n !== undefined && !netDomain.has(n)) netDomain.set(n, s.dir); }
  const node = (c, port) => { const n = c.ports[port]; if (n === undefined) throw new Error(`fastsim: ${c.id}.${port} não conectado`); return groundNet.has(n) ? '0' : String(n); };

  /* sinais */
  const signals = [];
  const newSig = (name, width) => { signals.push({ name, width, dtype: undefined }); return signals.length - 1; };
  const sigOfNet = new Map();
  const outSigOf = (c, port) => {   // sinal que a porta de saída produz (rede ou privado)
    const n = c.ports[port];
    if (n === undefined) return newSig(`${c.id}.${port}`, undefined);
    if (!sigOfNet.has(n)) sigOfNet.set(n, newSig(`${c.id}.${port}`, undefined));
    return sigOfNet.get(n);
  };
  const inSigOf = (c, port) => {
    const n = c.ports[port];
    if (n === undefined || !sigOfNet.has(n)) throw new Error(`fastsim: entrada ${c.id}.${port} sem fonte de sinal`);
    return sigOfNet.get(n);
  };
  const wantsInternalCurrent = (c) => typeof c.params.measure === 'string' && c.params.measure.includes('l');
  const records = [];
  const recordNames = new Set();
  const record = (names, sig) => {
    for (const n of names) { if (recordNames.has(n)) throw new Error(`fastsim: nome de sinal registrado duplicado '${n}'`); recordNames.add(n); }
    records.push({ names, sig });
  };

  // 1) saídas de sinal de todos os produtores (blocos e sensores) antes de resolver entradas
  const blocks = [];
  const thetaSig = new Map();
  const scalarSigs = [];
  const sensorSig = new Map(), terminalSig = new Map();
  const analyses = [];   // period analyses asked on the meters (voltmeter / ammeter properties): {sig, name, id, period, fields}
  for (const c of comps.values()) {
    for (const [id, net] of terminalNetsOf(c)) {   // terminal current of an inductor read by a probe (withProbes)
      const s = newSig(`${id}.iTerminal`, undefined);
      sigOfNet.set(net, s); scalarSigs.push(s); terminalSig.set(id, s);
    }
    // command inputs left open read 0 (a constant block feeds the pin)
    for (const pin of COMMAND_PINS[c.type] ?? []) {
      if (c.ports[pin] !== undefined || !c.specs.some((s) => s.id === pin)) continue;
      const net = `${c.id}.${pin}`, k = { id: `${c.id}_${pin}0`, type: 'constant', params: { value: 0 }, ports: { y: net }, specs: [{ id: 'y', dir: 'out' }] };
      blocks.push({ id: k.id, type: 'constant', comp: k, outSig: [outSigOf(k, 'y')], inSig: [] });
      c.ports = { ...c.ports, [pin]: net };
    }
    if (CONTROLLED_AC[c.type]) {   // AC source with external amplitude / frequency / phase: an `acgen` block writes the value of each phase
      const n = CONTROLLED_AC[c.type], amp = c.type.startsWith('v') ? 'Vpk' : 'Ipk';
      const ports = {};
      for (const [pin, key] of [['amp', amp], ['f', 'f'], ['ph', 'phase']]) {
        if (c.ports[pin] !== undefined && sigOfNet.has(c.ports[pin])) { ports[pin] = c.ports[pin]; continue; }
        const k = { id: `${c.id}_${pin}`, type: 'constant', params: { value: c.params[key] }, ports: { y: `${c.id}.${pin}` }, specs: [{ id: 'y', dir: 'out' }] };   // open pin: the property
        blocks.push({ id: k.id, type: 'constant', comp: k, outSig: [outSigOf(k, 'y')], inSig: [] });
        ports[pin] = `${c.id}.${pin}`;
      }
      const gen = { id: `${c.id}_gen`, type: 'acgen', params: { n, offset: c.params.offset, step: phaseStep(c.params, n) }, ports, specs: [{ id: 'amp', dir: 'in' }, { id: 'f', dir: 'in' }, { id: 'ph', dir: 'in' }] };
      for (let i = 0; i < n; i++) gen.ports['y' + i] = `${c.id}.y${i}`;
      c._acSig = Array.from({ length: n }, (_, i) => outSigOf(gen, 'y' + i));
      blocks.push({ id: gen.id, type: 'acgen', comp: gen, outSig: c._acSig, inSig: [] });
    }
    // turn-on / turn-off delay: a gatedelay block between the command and each contact (the normally closed contact delays the inverted command)
    if (CONTACTS[c.type] && (Number(c.params.tdOn) > 0 || Number(c.params.tdOff) > 0) && c.ports.g !== undefined) {
      c._gateSig = CONTACTS[c.type].map(([, inv], k) => {
        const id = `${c.id}_gd${k ? k : ''}`;
        const gd = { id, type: 'gatedelay', params: { tdOn: c.params.tdOn, tdOff: c.params.tdOff, invert: inv }, ports: { u: c.ports.g, y: `${id}.y` }, specs: [{ id: 'u', dir: 'in' }, { id: 'y', dir: 'out' }] };
        const sig = outSigOf(gd, 'y');
        blocks.push({ id, type: 'gatedelay', comp: gd, outSig: [sig], inSig: [] });
        return sig;
      });
    }
    // PWM with an internal carrier or several inputs: one `carrier` block (if internal) and one two-input `pwm` per modulating signal
    if (c.type === 'pwm' && ((c.params.carrier ?? 'external') !== 'external' || pwmChannels(c.params).length > 1)) {
      let carrierNet = c.ports.c;
      if ((c.params.carrier ?? 'external') !== 'external') {
        const { f, min, max, phase } = c.params;
        const car = { id: `${c.id}_car`, type: 'carrier', params: { f, min, max, phase, duty: c.params.carrier === 'sawtooth' ? 1 : 0.5 }, ports: { y: `${c.id}.car` }, specs: [{ id: 'y', dir: 'out' }] };
        blocks.push({ id: car.id, type: 'carrier', comp: car, outSig: [outSigOf(car, 'y')], inSig: [] });
        carrierNet = car.ports.y;
      }
      pwmChannels(c.params).forEach((ch, k) => {
        const id = k ? `${c.id}_p${k + 1}` : c.id;
        const one = { id, type: 'pwm', params: { deadTime: c.params.deadTime, timingMode: c.params.timingMode }, ports: { m: c.ports[ch.m], c: carrierNet }, specs: [{ id: 'm', dir: 'in' }, { id: 'c', dir: 'in' }] };
        blocks.push({ id, type: 'pwm', comp: one, outSig: [outSigOf(c, ch.g), outSigOf(c, ch.gn)], inSig: [] });
      });
    } else if (BLOCKS[c.type]) {
      const outs = c.specs.filter((s) => s.dir === 'out').map((s) => outSigOf(c, s.id));
      blocks.push({ id: c.id, type: c.type, comp: c, outSig: outs, inSig: [] });
    } else if (c.type === 'port') {
      const k = c.params.portKind;
      if (k === 'in') {   // porta de entrada no topo: constante 0
        const s = outSigOf(c, 'y');
        blocks.push({ id: c.id, type: 'constant', comp: { ...c, params: { value: 0 } }, outSig: [s], inSig: [] });
      }
    } else if (c.type === 'pmsm' || c.type === 'wfsm') {   // ângulo elétrico do rotor (saída de sinal opcional)
      const s = outSigOf(c, 'theta');
      scalarSigs.push(s); thetaSig.set(c.id, s); record([`${c.id}.theta`], s);
    } else if ((c.type === 'inductor' || c.type === 'sat_inductor') && wantsInternalCurrent(c)) {   // measure `l`: internal current iL of the inductive branch (apart from the terminal current)
      const s = outSigOf(c, 'iL');
      scalarSigs.push(s); sensorSig.set(c.id, s); record([`${c.id}.iL`], s);
    } else if (SIGNAL_SOURCE_SENSORS.has(c.type)) {
      const port = SENSOR_PORT[c.type];
      const s = outSigOf(c, port);
      sensorSig.set(c.id, s); scalarSigs.push(s);
      // a named meter (voltmeter `name` / `signs`, ammeter `arrow` / named `hall`) is also recorded under its signal name
      const named = METER_SIGNAL_PORT[c.type] && typeof c.params.name === 'string' && c.params.name !== '' && c.params.name !== c.id ? [c.params.name] : [];
      const recName = named.length ? named[0] : c.recordAs || c.id;
      if (c.recordAs !== '') record([recName], s);   // `recordAs` of a sensor made by an expansion: its name in the results, or '' = inner detail, not recorded
      const fields = ANALYSIS_FIELDS.filter(([k]) => isOn(c.params[k])).map(([, f]) => f);
      if (fields.length && (c.type === 'voltmeter' || c.type === 'ammeter')) {
        analyses.push({ sig: s, name: recName, id: c.id, comp: c, fields });   // the period is read once the parameters can be evaluated (plan)
      }   // ONE name per signal: the name given by the user, else the component id (no `<id>.<port>` alias)
    }
  }
  const sinkOnly = (c) => c.type === 'port' && (c.params.portKind === 'out' || c.params.portKind === 'in');
  for (const b of blocks) {
    const c = b.comp;
    if (sinkOnly(c) && c.params.portKind === 'in') continue;
    b.inSig = c.specs.filter((s) => s.dir === 'in').map((s) => inSigOf(c, s.id));
  }
  for (const b of blocks) {
    if (b.type === 'probe') record([String(b.comp.params.name || b.id)], b.inSig[0]);
    if (b.type === 'to_file') record([String(b.comp.params.file || b.id).replace(/\.csv$/i, '')], b.inSig[0]);
    if (WIDGET_SINKS.has(b.type)) widgetSignalNames({type: b.type, id: String(b.id)}).forEach((name, i) => record([name], b.inSig[i]));   // a visualization widget of the Canvas records its signals under its id
    b.params = b.comp.params;
    if (b.type === 'integrator') b.params = { ...b.params, method: sim.integration };   // the method is a simulation setting (simulation.integration), not a block parameter
    b.S0 = undefined;
    b.A = Array.isArray(b.params.args) ? b.params.args.map((v) => (v === EFFECTIVE_TS ? v : toArgValue(v))) : [];   // `args` dos blocos programáveis (avaliados pelo runner)
    if (b.type === 'script') {
      const st = String(b.params.state ?? '');
      if (st) {
        if (!resolved.states || resolved.states[st] === undefined) throw new Error(`fastsim: ${b.id}: estado '${st}' não definido em states`);
        b.S0 = toVecOrNum(resolved.states[st]);
      }
    }
  }

  applyEnableGates(flat, comps, blocks, sigOfNet, sim, warnings);

  /* 1b) período herdado (Ts = -1): resolvido antes da ordenação, pois a passagem direta de alguns blocos depende de Ts (zpk/rpk, nlss) */
  inheritSampleTimes(blocks, signals);
  for (const b of blocks) if (b.type === 'timer') {
    const config = timerBlockConfig(b.params, b.id);
    if (config.warning) warnings.push(config.warning);
  }
  for (const b of blocks) {   // the period a block got by inheritance (Ts = -1, domain auto) is still its own clock: refused inside a triggered subsystem too, but the blocks whose clock is the trigger
    if (isTriggered(b) && CLOCKED_TRIGGER_TYPES.has(b.type) && !sampleRate(b.type, b.params)) throw new Error(`fastsim: subsistema com trigger só aceita blocos de sinais e controle; ${b.id} (${b.type}) precisa de Ts positivo (número ou herdado da origem do disparo): sem ele não há período nas equações`);
    if (isTriggered(b) && !CLOCKED_TRIGGER_TYPES.has(b.type) && (BLOCKS[b.type].sampleTime(b.params) > 0 || String(b.params?.domain ?? '').toLowerCase() === 'discrete')) throw new Error(`fastsim: subsistema com trigger só aceita blocos de sinais e controle; ${b.id} (${b.type}) ficou com período próprio por herança (Ts ou domain auto); o subsistema disparado ainda só aceita lógica no domínio contínuo`);
  }
  for (const b of blocks) if (b.A.includes(EFFECTIVE_TS)) b.A = b.A.map((v) => (v === EFFECTIVE_TS ? Number(b.params.Ts) || 0 : v));

  markRegisteredInputs(blocks);
  /* 2) ordenação topológica */
  const driverBlock = new Map();
  blocks.forEach((b, i) => b.outSig.forEach((s) => driverBlock.set(s, i)));
  let order;
  for (;;) {
    const indeg = blocks.map(() => 0), succ = blocks.map(() => []);
    blocks.forEach((b, i) => {
      const deps = [];
      if (BLOCKS[b.type].feedthrough(b.params)) {
        const only = BLOCKS[b.type].feedIns?.(b.params);   // entradas com passagem direta (o resto, como reset e pausa do integrador, age pelo estado)
        deps.push(...(only ? only.map((k) => b.inSig[k]).filter((x) => x !== undefined) : b.inSig));
      }
      if (b.gate) deps.push(...b.gate.map((g) => g.sig));   // the enable signal is read before the block runs
      for (const s of deps) { const j = driverBlock.get(s); if (j !== undefined && j !== i) { succ[j].push(i); indeg[i]++; } else if (j === i) { indeg[i]++; } }
    });
    order = []; const q = [];
    indeg.forEach((d, i) => { if (d === 0) q.push(i); });
    while (q.length) { const i = q.shift(); order.push(i); for (const j of succ[i]) if (--indeg[j] === 0) q.push(j); }
    if (order.length === blocks.length) break;
    const rest = blocks.filter((_, i) => !order.includes(i));
    // a Tustin integrator has a feedthrough of dt/2: inside a feedback loop it uses the predictive rule (current input estimated as 2u_{k-1} - u_{k-2}), one note per block
    const demote = rest.filter((b) => b.type === 'integrator' && BLOCKS.integrator.method(b.params) === 'tustin');
    if (!demote.length) throw new Error(`fastsim: laço algébrico entre blocos: ${rest.map((b) => b.id).join(', ')} (quebre o laço com integrator, tf, delay ou zoh)`);
    for (const b of demote) { b.params = { ...b.params, method: 'predictive' }; warnings.push(`${b.id}: integrador em laço de realimentação usa Tustin preditivo (entrada atual estimada por 2u[k-1]-u[k-2]); defina method=predictive ou euler para silenciar`); }
  }
  const sorted = order.map((i) => blocks[i]);

  /* 3) larguras */
  for (const s of scalarSigs) { signals[s].width = 1; signals[s].dtype = 'real'; }
  const winfo = (b) => ({ id: b.id, scriptHost: opts.scriptHost, warn: (m) => warnings.push(m), S0: b.S0, A: b.A, inT: b.inSig.map((s) => signals[s].dtype) });
  /** dtypes: complexo só em blocos que o aceitam; bool não vale como número complexo (portas `complexPorts`). */
  const checkTypes = (b, B, inT) => {
    inT.forEach((t, k) => {
      if (t === 'complex' && !B.complex) throw new Error(`fastsim: ${b.id} (${b.type}): a entrada ${k + 1} é complexa, o bloco só aceita sinais reais/bool/int (use complex2real ou abs_angle)`);
      if (t === 'bool' && B.complexPorts?.includes(k)) throw new Error(`fastsim: ${b.id} (${b.type}): a entrada ${k + 1} é bool; esperado número real, int ou complexo`);
    });
  };
  const pending = new Set(sorted);
  const assign = (b, ow) => {
    const inT = b.inSig.map((s) => signals[s].dtype);
    const B = BLOCKS[b.type];
    if (inT.every((t) => t !== undefined)) checkTypes(b, B, inT);
    const outT = ow.dtypes ?? (inT.every((t) => t !== undefined) && B.types ? B.types(b.params, inT, winfo(b)) : ow.map(() => 'real'));
    ow.forEach((w, k) => {
      const s = signals[b.outSig[k]];
      if (s.width !== undefined && s.width !== w) throw new Error(`fastsim: ${b.id}: largura de saída ${k + 1} conflitante (${s.width} e ${w})`);
      s.width = w; s.dtype = outT[k] ?? 'real';
    });
    pending.delete(b);
  };
  while (pending.size) {
    let progress = false;
    for (const b of [...pending]) {
      const inW = b.inSig.map((s) => signals[s].width);
      const ow = BLOCKS[b.type].widths(b.params, inW, winfo(b));
      if (ow) { assign(b, ow); progress = true; }
    }
    if (!progress) {
      const b = [...pending].find((x) => BLOCKS[x.type].defaultWidth);
      if (!b) throw new Error(`fastsim: não foi possível inferir larguras de sinal em: ${[...pending].map((x) => x.id).join(', ')}`);
      assign(b, b.outSig.map(() => BLOCKS[b.type].defaultWidth));
    }
  }
  for (const b of sorted) {
    b.inW = b.inSig.map((s) => signals[s].width);
    b.outW = b.outSig.map((s) => signals[s].width);
    b.inT = b.inSig.map((s) => signals[s].dtype ?? 'real');
    b.outT = b.outSig.map((s) => signals[s].dtype ?? 'real');
    if (b.inW.some((w) => w === undefined)) throw new Error(`fastsim: ${b.id}: largura de entrada indefinida`);
    const ow = BLOCKS[b.type].widths(b.params, b.inW, winfo(b));
    if (ow && ow.length === b.outW.length && ow.some((w, k) => w !== b.outW[k])) throw new Error(`fastsim: ${b.id}: larguras de entrada incompatíveis com a saída (${b.inW.join(',')} -> ${b.outW.join(',')})`);
    delete b.comp;
  }
  for (const s of signals) { if (s.width === undefined) s.width = 1; if (s.dtype === undefined) s.dtype = 'real'; }
  for (const r of records) { r.width = signals[r.sig].width; r.dtype = signals[r.sig].dtype; }
  const cutTrace = sim.switchingEvents ? traceTimerCuts(sorted) : null;
  const why = sim.switchingEvents ? 'origem não rastreável' : 'eventos desligados';
  for (const b of sorted) if (b.type === 'sample_hold' && b.params.domain !== 'discrete' && !cutTrace?.consumers.has(b.id)) {
    warnings.push(`${b.id}: Sample and Hold contínuo captura na grade/cortes aceitos; a borda de trigger subpasso não é localizada (${why}; use o domínio discreto para um instante de amostragem definido)`);
  }
  for (const b of sorted) if (b.type === 'latch' && b.params.mode && b.params.mode !== 'latch' && b.params.domain !== 'discrete' && !cutTrace?.consumers.has(b.id)) {
    warnings.push(`${b.id}: flip-flop contínuo vê as bordas de clk na grade/cortes aceitos; bordas subpasso não são localizadas (${why}; use o domínio discreto para um instante de amostragem definido)`);
  }
  for (const b of sorted) if ((b.type === 'edge_detect' || b.type === 'counter') && b.params.domain !== 'discrete' && !cutTrace?.consumers.has(b.id)) {
    warnings.push(`${b.id}: ${b.type === 'counter' ? 'contador' : 'detector de bordas'} contínuo vê as bordas na grade/cortes aceitos; bordas subpasso não são localizadas (${why}; use o domínio discreto para um instante de amostragem definido)`);
  }
  for (const b of sorted) if (b.type === 'fsm' && b.params.domain !== 'discrete' && /\bafter\s/.test(String(b.params.stateTrans ?? ''))) {
    warnings.push(`${b.id}: sequenciador contínuo avalia os tempos de permanência (after) no primeiro passo aceito que os vence; o passo não é cortado no vencimento (use o domínio discreto para um tempo efetivo definido pelo Ts)`);
  }
  for (const b of sorted) if (cutTrace?.partial.has(b.id) && b.params.domain !== 'discrete') {
    warnings.push(`${b.id}: só parte dos pinos de evento tem origem rastreável; as bordas dos demais pinos são vistas na grade/cortes aceitos e podem ser perdidas entre passos (use o domínio discreto para um instante de amostragem definido)`);
  }
  const timerTrace = cutTrace?.timers ?? new Set();
  for (const b of sorted) if (b.type === 'timer' && b.params.domain !== 'discrete' && !timerTrace.has(b.id)) {
    warnings.push(`${b.id}: Timer contínuo avaliado na grade/cortes aceitos; bordas e vencimentos subpasso não localizados (${sim.switchingEvents ? 'origem não rastreável' : 'eventos desligados'})`);
  }

  assignRates(sorted, signals, sim.switchingEvents);

  /* 4) redes físicas */
  const E = { elements: [], probes: [], inputs: [], swSig: [], sensors: [], motors: [], igbts: [], pvs: [], regs: [], ctls: [] };
  const M = { elements: [], probes: [], inputs: [], sensors: [] };
  const T = { elements: [], probes: [], inputs: [], sensors: [] };
  const needSig = (c, port) => {
    const sg = inSigOf(c, port), w = signals[sg].width;
    if (w !== 1) throw new Error(`fastsim: ${c.id}.${port}: entrada física exige sinal escalar (largura 1), recebeu largura ${w}; use demux/seleção de um elemento`);
    return sg;
  };
  const addIn = (dom, spec) => { dom.inputs.push(spec); return dom.inputs.length - 1; };
  const zeroIn = {};
  const zero = (dom, key) => (zeroIn[key] ??= addIn(dom, { kind: 'dc', value: 0 }));
  const motors = [];
  const igbtList = [];
  const opt1 = (c, k) => (c.params[k] === undefined ? 1 : num(c, k));
  const num = (c, k) => { const x = c.params[k]; if (typeof x !== 'number') throw new Error(`fastsim: ${c.id}.${k} deve ser escalar`); return x; };
  // parasitic resistance of a passive element (`rser`, `rpar`): omitted, '' or 0 = none; negative, NaN or infinite is refused with instance, parameter and value (never corrected)
  const passive = (c, k) => {
    const x = c.params[k];
    if (x === undefined || x === '') return 0;
    if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) throw new Error(`fastsim: ${c.id}.${k} deve ser finito e ≥ 0 (valor: ${x})`);
    return x;
  };
  /** Viscous friction coefficient B (N·m·s/rad) of a bearing / damper: finite and >= 0 (0 = no friction). */
  const viscous = (c) => { const B = num(c, 'B'); if (!(Number.isFinite(B) && B >= 0)) throw new Error(`fastsim: ${c.id}: o atrito B deve ser >= 0`); return B; };
  const optNum = (c, k) => (c.params[k] === undefined ? 0 : num(c, k));   // parâmetro opcional (ausente = 0 = "sem efeito")
  /**
   * Value of a resistor, inductor or capacitor (`q` = R, L or C). With the external control on (`extR`, `extL`, `extC`), the value is the signal on pin `u`, read at the
   * start of each step (docs/FAST-SIM.md, "Valor por controle externo"); the written value, when it is a positive number, is only the placeholder of the checks before
   * the first step (1 otherwise) and never reaches the results.
   */
  const ctlValue = (c, q) => {
    if (!isOn(c.params[`ext${q}`])) return { value: num(c, q) };
    const w = c.params[q];
    E.ctls.push({ id: c.id, sig: needSig(c, 'u') });
    return { value: typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 1, ctl: true };
  };

  for (const c0 of [...comps.values()].flatMap(transformerBank).flatMap(shuntBank).flatMap(gridBank)) {
    let c = c0;   // `let`: the semiconductors take their model level (atLevel)
    let t = c.type;
    const id = c.id;
    // diode with a thermal connection (pin j, level 2): the IGBT machinery with the gate always off. Its antiparallel diode is this diode, from `a` (the IGBT's
    // emitter) to `k` (the collector): conduction Vf·i + Ron·i², reverse-recovery energy Err and the junction heating come out of the same code.
    if (t === 'diode' && c.ports.j !== undefined && c.params.level !== 'ideal') {
      const p = c.params, g0 = newSig(`${id}.off`, 1), two = (k) => (p[`${k}_2`] === undefined ? {} : { [`${k}_2`]: p[`${k}_2`] });
      c = { ...c, type: 'igbt', _gate: g0, ports: { c: c.ports.k, e: c.ports.a, j: c.ports.j },
        params: { level: 'basic', Ron: p.Ron, Roff: p.Roff, Vf: p.Vf, Vce0: 0, rce: p.Ron, rf: p.Ron, Eon: 0, Eoff: 0, Err: p.Err, Vref: p.Vref, Iref: p.Iref, bRr: p.bRr,
          Rth_jc: p.Rth_jc, Cth_j: p.Cth_j, Tj0: p.Tj0, measureP: p.measureP, measureTj: p.measureTj, T1: p.T1, T2: p.T2, ...two('Vf'), Ron_2: p.Ron_2, rf_2: p.Ron_2, Err_2: p.Err_2, Vce0_2: 0, rce_2: p.Ron_2, Eon_2: 0, Eoff_2: 0 } };
      t = 'igbt';
    }
    switch (t) {
      case 'resistor': E.elements.push({ id, kind: 'R', a: node(c, 'p'), b: node(c, 'n'), ...ctlValue(c, 'R') }); break;
      case 'inductor': {   // `rser` = series resistance (DCR, a single value, no temperature dependence): a resistor between p and the coil's first terminal
        const rs = passive(c, 'rser'), rpi = passive(c, 'rpar');
        let a = node(c, 'p');
        if (rs > 0) { E.elements.push({ id: `${id}_Rs`, kind: 'R', a, b: `${id}.x`, value: rs }); a = `${id}.x`; }
        E.elements.push({ id, kind: 'L', a, b: node(c, 'n'), ...ctlValue(c, 'L'), i0: num(c, 'i0'), ...(rpi ? { rpar: rpi } : {}) });
        if (terminalSig.has(id)) E.sensors.push({ sig: terminalSig.get(id), probe: `${id}.iTerminal` });
        if (wantsInternalCurrent(c)) { E.probes.push({ id: `${id}.iL`, type: 'i', element: id }); E.sensors.push({ sig: sensorSig.get(id), probe: `${id}.iL` }); }
        break;
      }
      case 'capacitor': E.elements.push({ id, kind: 'C', a: node(c, 'p'), b: node(c, 'n'), ...ctlValue(c, 'C'), v0: num(c, 'v0'), ...(passive(c, 'rser') ? { rser: passive(c, 'rser') } : {}) }); break;
      case 'vdc': E.elements.push({ id, kind: 'V', a: node(c, 'p'), b: node(c, 'n'), input: addIn(E, { kind: 'dc', value: num(c, 'V') }) }); break;
      case 'vsine': E.elements.push({ id, kind: 'V', a: node(c, 'p'), b: node(c, 'n'), input: addIn(E, { kind: 'sine', ...sineTiming(c.params, id), amp: num(c, 'Vpk'), w: 2 * Math.PI * num(c, 'f'), ph: num(c, 'phase') * Math.PI / 180, off: num(c, 'offset') }) }); break;
      case 'vsine2p': case 'isine2p': {   // two sources, the second `shift` degrees behind
        const volt = c.type === 'vsine2p', timing = sineTiming(c.params, id), amp = num(c, volt ? 'Vpk' : 'Ipk'), w = 2 * Math.PI * num(c, 'f'), ph = num(c, 'phase') * Math.PI / 180, off = num(c, 'offset');
        ['a', 'b'].forEach((p, k) => E.elements.push({ id: `${id}_${p}`, kind: volt ? 'V' : 'I', a: node(c, p), b: node(c, p + 'n'), input: addIn(E, { kind: 'sine', ...timing, amp, w, ph: ph - k * phaseStep(c.params, 2), off }) }));
        break;
      }
      case 'vsine2pc': case 'isine2pc':
      case 'vsinec': case 'isinec': case 'vsine3pc': case 'isine3pc': {
        const volt = c.type.startsWith('v'), phases = c._acSig.length > 1 ? ['a', 'b', 'c'] : null;
        c._acSig.forEach((sig, k) => E.elements.push({ id: phases ? `${id}_${phases[k]}` : id, kind: volt ? 'V' : 'I', a: node(c, phases ? phases[k] : 'p'), b: node(c, phases ? phases[k] + 'n' : 'n'), gain: 1, input: addIn(E, { kind: 'sig', sig }) }));
        break;
      }
      case 'vsine3': {
        const timing = sineTiming(c.params, id), vp = num(c, 'Vll') * Math.sqrt(2 / 3), ph = num(c, 'phase') * Math.PI / 180;
        ['a', 'b', 'c'].forEach((p, k) => E.elements.push({ id: `${id}_${p}`, kind: 'V', a: node(c, p), b: node(c, 'n'), input: addIn(E, { kind: 'sine', ...timing, amp: vp, w: 2 * Math.PI * num(c, 'f'), ph: ph - k * 2 * Math.PI / 3, off: 0 }) }));
        break;
      }
      case 'pv_generator': case 'pv_generatorc': {   // docs/FAST-SIM.md, gerador fotovoltaico: resistor não linear i(v) = -I_pv(v), curva do modelo compartilhado do aplicativo fotovoltaico
        const model = String(c.params.pvModel ?? 'desoto'), withInputs = t === 'pv_generatorc';
        if (model !== 'desoto' && model !== 'iec') throw new Error(`fastsim: ${id}: pvModel deve ser desoto ou iec`);
        const input = { voc: num(c, 'Voc'), isc: num(c, 'Isc'), vmp: num(c, 'Vmp'), imp: num(c, 'Imp'), alpha: num(c, 'alpha'), beta: num(c, 'beta'), cells: num(c, 'cells'),
          series: num(c, 'Ns'), parallel: num(c, 'Np'), rd: num(c, 'Rd'), irradiance: withInputs ? 1000 : num(c, 'G'), temperature: withInputs ? 25 : num(c, 'T') };
        let src, y0;
        try { src = curveSource(model, input); y0 = withInputs ? src.curveOfBin(src.binOf(input.irradiance, input.temperature)) : src.exact(input.irradiance, input.temperature); }
        catch (e) { throw new Error(`fastsim: ${id}: ${PV_ERRORS[e?.message] ?? e?.message ?? e}`); }
        E.elements.push({ id, kind: 'NR', a: node(c, 'p'), b: node(c, 'n'), x: src.x, y: y0, gmin: PV_GMIN, ...(withInputs ? { bank: true } : {}) });
        if (withInputs) E.pvs.push({ id, sigs: [needSig(c, 'G'), needSig(c, 'T')], source: src });
        break;
      }
      case 'cpl_dc': {   // docs/FASTSIM-PLANO-MELHORIAS.md, Item 3: carga/gerador de potência constante, resistor não linear i(v) por tabela (cpl.js), com inclinação negativa permitida (`signed`)
        const pdir = String(c.params.pdir ?? 'load'), ext = c.params.extP === true || c.params.extP === 'true', sigma = pdir === 'gen' ? -1 : 1;
        if (pdir !== 'load' && pdir !== 'gen') throw new Error(`fastsim: ${id}: pdir deve ser load ou gen`);
        const Imax = num(c, 'Imax'), Vmax = num(c, 'Vmax'), Vmin = num(c, 'Vmin'), vneg = String(c.params.vneg ?? 'block'), startup = String(c.params.startup ?? 'cc');
        if (!(Imax > 0) || !Number.isFinite(Imax)) throw new Error(`fastsim: ${id}: Imax deve ser > 0`);
        if (!(Vmax > 0) || !Number.isFinite(Vmax)) throw new Error(`fastsim: ${id}: Vmax deve ser > 0`);
        if (!(Vmin >= 0) || !Number.isFinite(Vmin)) throw new Error(`fastsim: ${id}: Vmin deve ser >= 0`);
        if (vneg !== 'block' && vneg !== 'cc') throw new Error(`fastsim: ${id}: vneg deve ser block ou cc`);
        if (startup !== 'cc' && startup !== 'soft') throw new Error(`fastsim: ${id}: startup deve ser cc ou soft`);
        const opts = { Imax, Vmax, Vmin, vneg, startup };
        if (ext) {   // power from the signal pin `P` (W): the configured direction gives the sign (a negative input reverses it); quantized bank of tables, each identical to the constant-power model's for the quantized power
          const bank = cplDcBank(opts), t0 = bank.curveOfBin(0);
          E.elements.push({ id, kind: 'NR', a: node(c, 'p'), b: node(c, 'n'), x: t0.x, y: t0.y, gmin: 0, signed: true, bank: true });
          E.pvs.push({ id, sigs: [needSig(c, 'P')], source: { binOf: (P) => bank.binOf(sigma * P), curveOfBin: (b) => bank.curveOfBin(b) } });
        } else {
          const Pm = num(c, 'P');
          if (!Number.isFinite(Pm) || Pm < 0) throw new Error(`fastsim: ${id}: P deve ser finito e >= 0 (magnitude; o sentido vem de pdir)`);
          const t = cplDcCurve({ P: sigma * Pm, ...opts });
          E.elements.push({ id, kind: 'NR', a: node(c, 'p'), b: node(c, 'n'), x: t.x, y: t.y, gmin: 0, signed: true });
        }
        break;
      }
      case 'idc': E.elements.push({ id, kind: 'I', a: node(c, 'p'), b: node(c, 'n'), input: addIn(E, { kind: 'dc', value: num(c, 'I') }) }); break;
      case 'isine': E.elements.push({ id, kind: 'I', a: node(c, 'p'), b: node(c, 'n'), input: addIn(E, { kind: 'sine', ...sineTiming(c.params, id), amp: num(c, 'Ipk'), w: 2 * Math.PI * num(c, 'f'), ph: num(c, 'phase') * Math.PI / 180, off: num(c, 'offset') }) }); break;
      case 'vsine3p': case 'isine3p': {   // three independent sources, 120 degrees apart
        const volt = c.type === 'vsine3p', timing = sineTiming(c.params, id), amp = num(c, volt ? 'Vpk' : 'Ipk'), w = 2 * Math.PI * num(c, 'f'), ph = num(c, 'phase') * Math.PI / 180, off = num(c, 'offset');
        ['a', 'b', 'c'].forEach((p, k) => E.elements.push({ id: `${id}_${p}`, kind: volt ? 'V' : 'I', a: node(c, p), b: node(c, p + 'n'), input: addIn(E, { kind: 'sine', ...timing, amp, w, ph: ph - k * 2 * Math.PI / 3, off }) }));
        break;
      }
      case 'nl_resistor': { const tb = tableOf(c, 'v', 'i', opts.scriptHost); E.elements.push({ id, kind: 'NR', a: node(c, 'p'), b: node(c, 'n'), x: tb.x, y: tb.y, gmin: num(c, 'gmin') }); break; }
      case 'diode_curve': {   // Shockley i = Is (e^{v/(n Vt)} − 1) amostrado em PWL (n segmentos uniformes em range)
        const Is = num(c, 'Is'), nn = num(c, 'n'), Vt = num(c, 'Vt');
        if (!(Is > 0 && nn > 0 && Vt > 0)) throw new Error(`fastsim: ${id}: Is, n e Vt devem ser > 0`);
        const tb = sampleGrid({ id, params: { range: c.params.range, n: c.params.segments } }, (v) => Is * Math.expm1(v / (nn * Vt)));
        E.elements.push({ id, kind: 'NR', a: node(c, 'a'), b: node(c, 'k'), x: tb.x, y: tb.y, gmin: num(c, 'gmin') }); break;
      }
      case 'sat_inductor': { const tb = tableOf(c, 'i', 'lambda', opts.scriptHost); E.elements.push({ id, kind: 'NL', a: node(c, 'p'), b: node(c, 'n'), x: tb.x, y: tb.y, i0: num(c, 'i0'), ...(passive(c, 'rpar') ? { rpar: passive(c, 'rpar') } : {}) });
        if (terminalSig.has(id)) E.sensors.push({ sig: terminalSig.get(id), probe: `${id}.iTerminal` });
        if (wantsInternalCurrent(c)) { E.probes.push({ id: `${id}.iL`, type: 'i', element: id }); E.sensors.push({ sig: sensorSig.get(id), probe: `${id}.iL` }); }
        break; }
      case 'nl_capacitor': { const tb = tableOf(c, 'v', 'q', opts.scriptHost); E.elements.push({ id, kind: 'NC', a: node(c, 'p'), b: node(c, 'n'), x: tb.x, y: tb.y, v0: num(c, 'v0'), ...(passive(c, 'rser') ? { rser: passive(c, 'rser') } : {}) }); break; }
      case 'vcontrolled': E.elements.push({ id, kind: 'V', a: node(c, 'p'), b: node(c, 'n'), gain: num(c, 'gain'), input: addIn(E, { kind: 'sig', sig: needSig(c, 'u') }) }); break;
      case 'icontrolled': E.elements.push({ id, kind: 'I', a: node(c, 'p'), b: node(c, 'n'), gain: num(c, 'gain'), input: addIn(E, { kind: 'sig', sig: needSig(c, 'u') }) }); break;
      case 'switch': case 'switch_nc': case 'switch_spdt': {
        const ron = num(c, 'Ron'), roff = num(c, 'Roff');
        E.gates = E.gates || {}; E.inverted = E.inverted || new Set();
        for (const q of switchContacts(c)) {
          const eid = id + q.id;
          E.elements.push({ id: eid, kind: 'SW', a: node(c, q.a), b: node(c, q.b), ron, roff });
          if (c._gateSig) E.gates[eid] = c._gateSig[q.id === '_nc' ? 1 : 0];   // already inverted by the delay block
          else { E.gates[eid] = needSig(c, 'g'); if (q.inv) E.inverted.add(eid); }
        }
        break;
      }
      case 'opamp': {   // level 1: E (Aol 1e6) straight to the output; level 2: E -> R-C pole at GBW/Aol -> unit buffer -> Rout
        const o = node(c, 'o'), cp = node(c, 'p'), cn = node(c, 'n');
        if (c.params.level === 'ideal') { E.elements.push({ id, kind: 'E', a: o, b: '0', cp, cn, gain: 1e6 }); break; }
        const aol = num(c, 'gain'), gbw = num(c, 'gbw'), rout = num(c, 'rout');
        if (!(aol > 0 && gbw > 0 && rout >= 0)) throw new Error(`fastsim: ${id}: gain e gbw devem ser > 0 e rout ≥ 0`);
        E.elements.push({ id, kind: 'E', a: `${id}.m`, b: '0', cp, cn, gain: aol });
        E.elements.push({ id: `${id}_Rp`, kind: 'R', a: `${id}.m`, b: `${id}.q`, value: 1 });
        E.elements.push({ id: `${id}_Cp`, kind: 'C', a: `${id}.q`, b: '0', value: aol / (2 * Math.PI * gbw), v0: 0 });
        if (rout > 0) { E.elements.push({ id: `${id}_B`, kind: 'E', a: `${id}.b`, b: '0', cp: `${id}.q`, cn: '0', gain: 1 }); E.elements.push({ id: `${id}_Ro`, kind: 'R', a: `${id}.b`, b: o, value: rout }); }
        else E.elements.push({ id: `${id}_B`, kind: 'E', a: o, b: '0', cp: `${id}.q`, cn: '0', gain: 1 });
        break;
      }
      case 'diode': c = atLevel(c); E.elements.push({ id, kind: 'D', a: node(c, 'a'), b: node(c, 'k'), ron: num(c, 'Ron'), roff: num(c, 'Roff'), vf: num(c, 'Vf') }); break;
      case 'igbt': case 'mosfet': {
        c = atLevel(c);
        const mos = t === 'mosfet', pc = mos ? 'd' : 'c', pe = mos ? 's' : 'e';
        // dependência da temperatura de junção (opcional; coeficientes 0 = sem efeito; só com a porta j ligada): ver docs/FAST-SIM.md seção 8
        const opt = (k) => (c.params[k] === undefined ? 0 : num(c, k));
        const th = { alphaR: opt('alphaR'), kVce0: opt('kVce0'), kVf: opt('kVf'), alphaE: opt('alphaE'), Tref: c.params.Tref === undefined ? 25 : num(c, 'Tref') };
        // level 2: values at two temperatures (T1 = the plain parameters, T2 = `<name>_2`; T2 empty = no variation) -> linear coefficients about T1
        const t2txt = String(c.params.T2 ?? '').trim();
        if (t2txt !== '') {
          const T1 = c.params.T1 === undefined ? 25 : num(c, 'T1'), T2 = Number(t2txt);
          if (!Number.isFinite(T2) || T2 === T1) throw new Error(`fastsim: ${id}: T2 deve ser um número diferente de T1`);
          const d2 = (k) => (c.params[`${k}_2`] === undefined ? undefined : num(c, `${k}_2`)), slope = (k) => { const x2 = d2(k); return x2 === undefined ? 0 : (x2 - num(c, k)) / (T2 - T1); };
          const rel = (k) => { const x1 = num(c, k); return x1 > 0 ? slope(k) / x1 : 0; };
          th.Tref = T1; th.kVf += slope('Vf'); th.alphaRf = rel('rf');
          if (mos) th.alphaR += rel('Ron'); else { th.kVce0 += slope('Vce0'); th.alphaR += rel('rce'); }
          th.alphaEon = rel('Eon'); th.alphaEoff = rel('Eoff'); th.alphaErr = rel('Err');
        }
        const thActive = c.ports.j !== undefined && (th.alphaR !== 0 || th.kVce0 !== 0 || th.kVf !== 0 || th.alphaE !== 0 || !!th.alphaRf || !!th.alphaEon || !!th.alphaEoff || !!th.alphaErr);
        // IGBT without the antiparallel diode (`symbolStyle: no-diode`): a reverse-blocking diode (ideal: Vf 0, 1 µΩ) in series with the collector, so no current flows emitter -> collector
        let collector = node(c, pc);
        if (!mos && c.params.symbolStyle === 'no-diode') { E.elements.push({ id: `${id}_Dblk`, kind: 'D', a: collector, b: `${id}.cx`, ron: 1e-6, roff: num(c, 'Roff'), vf: 0 }); collector = `${id}.cx`; }
        E.elements.push({ id, kind: 'IGBTD', a: collector, b: node(c, pe), ron: num(c, 'Ron'), roff: num(c, 'Roff'), vf: num(c, 'Vf'), reverseBlock: !mos, tvar: thActive && (th.alphaR !== 0 || th.kVf !== 0) });
        E.gates = E.gates || {}; E.gates[id] = c._gate ?? needSig(c, 'g');
        // MOSFET: mesma rede (canal Ron nos dois sentidos + diodo do corpo Vf/Ron); perda de condução i²·Ron (Vce0 = 0, rce = Ron)
        const q = { id, c, p: { mos, Vce0: mos ? 0 : num(c, 'Vce0'), rce: mos ? num(c, 'Ron') : num(c, 'rce'), Vf: num(c, 'Vf'), rf: num(c, 'rf'), Eon: num(c, 'Eon'), Eoff: num(c, 'Eoff'), Err: num(c, 'Err'), Vref: num(c, 'Vref'), Iref: num(c, 'Iref'), bOn: opt1(c, 'bOn'), bOff: opt1(c, 'bOff'), bRr: opt1(c, 'bRr'), ...(mos ? { mos: true } : {}) } };
        if (thActive) q.th = th;
        q.plossSig = newSig(`${id}.Ploss`, 1); scalarSigs.push(q.plossSig);
        if (c.ports.j !== undefined && isOn(c.params.measureP)) record([`${id}.Ploss`], q.plossSig);   // stored only on request (option `measureP`, thermal model only)
        if (c.ports.j !== undefined) {
          const caseNode = node(c, 'j'), rjc = num(c, 'Rth_jc'), cj = c.params.Cth_j === undefined ? 0 : num(c, 'Cth_j');
          let tj = caseNode;
          if (rjc > 0) { tj = `${id}.Tj`; T.elements.push({ id: `${id}_Rjc`, kind: 'R', a: tj, b: caseNode, value: rjc }); }
          if (cj > 0) T.elements.push({ id: `${id}_Cj`, kind: 'C', a: tj, b: '0', value: cj, v0: c.params.Tj0 === undefined ? 0 : num(c, 'Tj0') });
          q.thermInput = addIn(T, { kind: 'ploss', q: igbtList.length });
          T.elements.push({ id: `${id}_P`, kind: 'I', a: '0', b: tj, input: q.thermInput });
          q.tjSig = newSig(`${id}.Tj`, 1); signals[q.tjSig].width = 1;
          if (isOn(c.params.measureTj)) record([`${id}.Tj`], q.tjSig);   // stored only on request (option `measureTj`)
          T.probes.push({ id: `${id}.Tj`, type: 'v', a: tj, b: '0' });
          T.sensors.push({ sig: q.tjSig, probe: `${id}.Tj` });
        }
        igbtList.push(q);
        break;
      }
      case 'thyristor':
        E.elements.push({ id, kind: 'THY', a: node(c, 'a'), b: node(c, 'k'), ron: num(c, 'Ron'), roff: num(c, 'Roff'), vf: num(c, 'Vf'), ih: num(c, 'Ih'), initialOn: c.params.initialState === 'on' });
        E.gates = E.gates || {}; E.gates[id] = needSig(c, 'g'); break;
      case 'vgnd': E.elements.push({ id, kind: 'V', a: node(c, 'p'), b: '0', input: addIn(E, { kind: 'dc', value: num(c, 'V') }) }); break;
      case 'voltage_regulator': {   // docs/SEP-VOLTAGE-REGULATOR.md: per phase, an ideal autotransformer between line and neutral (`_X`, ratio 1 + tap·step) and the series impedance on the output side
        let p; try { p = regulatorParams(c.params); } catch (e) { throw new Error(`fastsim: ${id}: ${e.message} (${e.diag?.value ?? ''})`); }
        const back = returnPin(c.params) ? node(c, 'n') : '0', phases = p.phases.map((k) => {
          const f = 'abc'[k], xf = `${id}_X${f}`, src = node(c, f), to = node(c, `${f}2`), tapSig = newSig(`${id}.tap${f.toUpperCase()}`, 1);
          let at = to;
          if (p.L > 0) { E.elements.push({ id: `${id}_L${f}`, kind: 'L', a: `${id}.l${f}`, b: at, value: p.L, i0: 0, rpar: 1e9 }); at = `${id}.l${f}`; }
          if (p.R > 0) { E.elements.push({ id: `${id}_R${f}`, kind: 'R', a: `${id}.r${f}`, b: at, value: p.R }); at = `${id}.r${f}`; }
          E.elements.push({ id: xf, kind: 'XF', a: at, b: back, sa: src, sb: back, ratio: p.ratio(p.taps[k]), tapped: p.auto });
          if (back !== '0') E.elements.push({ id: `${id}_G${f}`, kind: 'R', a: src, b: back, value: 1e9 });
          E.probes.push({ id: `${id}.v${f}`, type: 'v', a: to, b: back }, { id: `${id}.i${f}`, type: 'i', element: xf });
          scalarSigs.push(tapSig); record([`${id}.tap${f.toUpperCase()}`], tapSig);
          return { xf, tapSig, v: `${id}.v${f}`, i: `${id}.i${f}` };
        });
        E.regs.push({ id, p, phases }); break;
      }
      case 'phase_tap':   // an ideal connection per phase of the lateral: the zero-impedance line
        E.elements.push(...lineElements({ ...c, params: { phases: c.params.phases, lineModel: 'impedance' }, ports: Object.fromEntries(c.specs.map((q) => [q.id, node(c, q.id)])) }, { zero: () => zero(E, 'e0') })); break;
      case 'line': E.elements.push(...lineElements({ ...c, ports: Object.fromEntries(c.specs.map((q) => [q.id, node(c, q.id)])) }, { zero: () => zero(E, 'e0') })); break;
      case 'line_dc': E.elements.push(...dcLineElements({ ...c, ports: Object.fromEntries(c.specs.map((q) => [q.id, node(c, q.id)])) })); break;
      case 'coupled_series': E.elements.push(...coupledSeries(id, c.from.map((n) => node({ id, ports: { p: n } }, 'p')), c.to.map((n) => node({ id, ports: { p: n } }, 'p')), c.R, c.L, SERIES_TAU)); break;   // gridBank, Z0 < Z1
      case 'cinductor': {
        const l1 = num(c, 'L1'), l2 = num(c, 'L2'), kk = num(c, 'k');
        if (!(Math.abs(kk) < 1)) throw new Error(`fastsim: ${id}: |k| deve ser < 1`);
        const rp = passive(c, 'rpar') ? { rpar: passive(c, 'rpar') } : {};
        E.elements.push({ id: `${id}_L1`, kind: 'L', a: node(c, 'a1'), b: node(c, 'b1'), value: l1, i0: num(c, 'i1'), ...rp });
        E.elements.push({ id: `${id}_L2`, kind: 'L', a: node(c, 'a2'), b: node(c, 'b2'), value: l2, i0: num(c, 'i2'), ...rp });
        E.elements.push({ kind: 'M', l1: `${id}_L1`, l2: `${id}_L2`, value: kk * Math.sqrt(l1 * l2) });
        break;
      }
      case 'transformer': case 'transformer3': case 'transformer4': case 'transformer5': case 'transformer6': {
        const nw = t === 'transformer' ? 2 : Number(t.slice(11));
        const pn = (k) => (nw === 2 ? (k === 1 ? ['p1', 'p2'] : ['s1', 's2']) : [`w${k}a`, `w${k}b`]);
        if (c.params.ideal !== undefined && c.params.ideal !== 'auto') throw new Error(`fastsim: ${id}: ideal foi substituído por level=ideal/equivalent/coupled`);
        const level = c.params.level ?? 'equivalent';
        if (!['ideal', 'equivalent', ...(nw === 2 ? ['coupled'] : [])].includes(level)) throw new Error(`fastsim: ${id}: nível de transformador inválido`);
        let lm = level === 'ideal' || level === 'coupled' ? 0 : num(c, 'lm');   // level 3 sets lm from L1 below: the `lm` field of another level is not read
        // legs of a three-phase transformer on a shared core (transformerBank): magnetizing matrix with self `lmSelf` and mutual `lmMut` between the `_Lm` of the legs; alone: the plain lm
        const zs = level === 'equivalent' ? c.zs : undefined;
        if (zs && !(zs.lm0 > 0 && lm > 0)) throw new Error(`fastsim: ${zs.base}: lm0 deve ser > 0 (ou 0 para fases independentes) e exige lm > 0`);
        const prevLegs = zs ? Array.from({ length: zs.leg }, (_, j) => `${zs.base}_${'abc'[j]}`) : [];
        let rp = level === 'equivalent' ? num(c, 'rpar') : 0;
        if (!(Number.isFinite(rp) && rp >= 0)) throw new Error(`fastsim: ${id}.rpar deve ser finito e ≥ 0 (valor: ${rp})`);
        let turns = Array.from({length: nw}, (_, k) => num(c, `n${k + 1}`));
        let leak = Array.from({length: nw}, (_, k) => level === 'equivalent' ? num(c, `ll${k + 1}`) : 0);
        if (level === 'coupled') {
          const l1 = num(c, 'L1'), l2 = num(c, 'L2'), k = num(c, 'k');
          if (!(l1 > 0 && l2 > 0 && k >= 0 && k <= 1)) throw new Error(`fastsim: ${id}: L1, L2 > 0; 0 ≤ k ≤ 1`);
          if (k < 1) {
            for (let j = 1; j <= 2; j++) {
              const [a, b] = pn(j), r = num(c, `r${j}`);
              if (!(r >= 0)) throw new Error(`fastsim: ${id}: r${j} deve ser ≥ 0`);
              const na = r > 0 ? `${id}.r${j}` : node(c, a);
              if (r > 0) E.elements.push({id: `${id}_R${j}`, kind: 'R', a: node(c, a), b: na, value: r});
              E.elements.push({id: `${id}_L${j}`, kind: 'L', a: na, b: node(c, b), value: j === 1 ? l1 : l2, i0: 0});
            }
            E.elements.push({kind: 'M', l1: `${id}_L1`, l2: `${id}_L2`, value: k * Math.sqrt(l1 * l2)});
            break;
          }
          // Perfect coupling is represented exactly without a singular inductance matrix.
          lm = l1; turns = [1, Math.sqrt(l2 / l1)];
        }
        const lmSelf = zs ? (zs.lm0 + 2 * lm) / 3 : lm, lmMut = zs ? (zs.lm0 - lm) / 3 : 0;   // after the level parameters are resolved
        if (!(lm >= 0 && rp >= 0) || turns.some((n) => !(n > 0)) || leak.some((l) => !(l >= 0))) throw new Error(`fastsim: ${id}: espiras > 0; lm, rpar, dispersões ≥ 0`);
        if (rp > 0 && rp < 1e3) warnings.push(`${id}: rpar = ${rp} Ω em paralelo ao núcleo; valor baixo pode curto-circuitar o enrolamento. Use uma resistência elevada (ex.: 100 MΩ), ou 0 para desativar.`);
        const win = [];
        for (let j = 1; j <= nw; j++) {
          const [pa, pb] = pn(j), r = level === 'ideal' ? 0 : num(c, `r${j}`);
          if (!(r >= 0)) throw new Error(`fastsim: ${id}: r${j} deve ser ≥ 0`);
          let a = node(c, pa);
          if (r > 0) { const b = `${id}.r${j}`; E.elements.push({id: `${id}_R${j}`, kind: 'R', a, b, value: r}); a = b; }
          if (leak[j - 1] > 0) {
            const b = `${id}.ll${j}`;
            // Explicit 1 TΩ regularization of inductor cutsets; no artificial leakage inductance.
            E.elements.push({id: `${id}_Ll${j}`, kind: 'L', a, b, value: leak[j - 1], i0: 0, rpar: 1e9}); a = b;
          }
          win.push({a, b: node(c, pb)});
        }
        // two or more delta sides: the current circulating in the deltas is fixed only by a series impedance (r or leakage); with none it is indeterminate
        if (c.dd && Array.from({length: nw}, (_, k) => (level === 'ideal' ? 0 : num(c, `r${k + 1}`)) + leak[k]).every((x) => x === 0)) throw new Error(`fastsim: ${zs?.base ?? id.replace(/_[abc]$/, '')}: triângulo-triângulo sem impedância série (dois lados ou mais em triângulo): a corrente que circula nos triângulos fica indeterminada. Use o nível equivalente com r > 0 ou dispersão (ll > 0) em algum enrolamento`);
        if (lm > 0) E.elements.push({id: `${id}_Lm`, kind: 'L', ...win[0], value: lmSelf, i0: 0, rpar: rp});
        else if (rp > 0) E.elements.push({id: `${id}_Rc`, kind: 'R', ...win[0], value: rp});
        for (const pl of prevLegs) E.elements.push({kind: 'M', l1: `${pl}_Lm`, l2: `${id}_Lm`, value: lmMut});
        for (let j = 2; j <= nw; j++) E.elements.push({id: `${id}_X${j}`, kind: 'XF', ...win[0], sa: win[j - 1].a, sb: win[j - 1].b, ratio: turns[0] / turns[j - 1]});
        break;
      }
      case 'voltmeter': E.probes.push({ id: `${id}.v`, type: 'v', a: node(c, 'p'), b: meterGrounded(c.params) ? '0' : node(c, 'n') }); E.sensors.push({ sig: sensorSig.get(id), probe: `${id}.v` }); break;
      case 'ammeter':
        E.elements.push({ id, kind: 'V', a: node(c, 'p'), b: node(c, 'n'), gain: 0, input: zero(E, 'e0') });
        E.probes.push({ id: `${id}.i`, type: 'i', element: id }); E.sensors.push({ sig: sensorSig.get(id), probe: `${id}.i` }); break;
      case 'induction_motor': case 'dc_machine': case 'pmsm': case 'wfsm': {
        const base = E.inputs.length, shaft = node(c, 'shaft');
        let motor, nph, nodes;
        if (t === 'induction_motor') {
          const mp = {};
          for (const k of ['Rs', 'Rr', 'Ls', 'Lr', 'Lm', 'p']) mp[k] = num(c, k);
          mp.Rc = optNum(c, 'Rc');
          motor = createInductionMotor(mp); nph = 3;
        } else if (t === 'pmsm' || t === 'wfsm') {   // wfsm: campo externo (Rf, Lf, Maf), com ou sem ímã (lambda)
          const field = t === 'wfsm' ? { Rf: num(c, 'Rf'), Lf: num(c, 'Lf'), Maf: num(c, 'Maf') } : undefined;
          motor = createPmsm({ Rs: num(c, 'Rs'), Ls: optNum(c, 'Ls'), Ld: optNum(c, 'Ld'), Lq: optNum(c, 'Lq'), lambda: field ? (optNum(c, 'lambda') ?? 0) : num(c, 'lambda'), p: num(c, 'p'), theta0: num(c, 'theta0') * Math.PI / 180, Rc: optNum(c, 'Rc'), ...(field ? { field } : {}) }); nph = 3;
        } else { motor = createDcMachine({ Ra: num(c, 'Ra'), La: num(c, 'La'), k: num(c, 'k') }); nph = 1; }
        for (let k = 0; k < nph + (motor.hasField ? 1 : 0); k++) addIn(E, { kind: 'none' });   // fem de cada fase (+ a do campo)
        if (nph === 3) {
          nodes = { a: node(c, 'a'), b: node(c, 'b'), c: node(c, 'c'), ...(motor.hasField ? { f: node(c, 'f'), fn: node(c, 'fn') } : {}) };
          E.elements.push(...motor.electricalElements(id, nodes, base, { rpar: passive(c, 'rpar') || undefined }));
        } else E.elements.push(...motor.electricalElements(id, { a: node(c, 'a'), b: node(c, 'b') }, base));
        const phs = nph === 3 ? ['a', 'b', 'c', ...(motor.hasField ? ['f'] : [])] : ['a'];
        const cur = (k) => (motor.currentElements ? motor.currentElements(id)[k] : `${id}_L${phs[k]}`);   // corrente do ramo da máquina (fluxo e torque)
        const iNames = phs.map((ph) => `${id}.i${ph}`);   // sinais `<id>.ia…`: corrente do terminal (igual à do ramo, salvo com perdas no ferro)
        const term = motor.terminalElements ? motor.terminalElements(id) : null;
        iNames.forEach((n, k) => E.probes.push({ id: n, type: 'i', element: term ? term[k] : cur(k) }));
        const imNames = term ? phs.map((ph) => `${id}.im${ph}`) : iNames;
        if (term) imNames.forEach((n, k) => E.probes.push({ id: n, type: 'i', element: cur(k) }));
        const iron = motor.ironLoss ? { Rc: motor.ironLoss.Rc, vNames: motor.ironLoss.nodes(id).map((nd, k) => { const n = `${id}.vg${phs[k]}`; E.probes.push({ id: n, type: 'v', a: nd.a, b: nd.b }); return n; }) } : null;
        const m = { id, motor, base, iNames, imNames, flowPm: optNum(c, 'flowPm') ?? 0, flowB: optNum(c, 'B') ?? 0, ...(iron ? { iron, pfeSig: newSig(`${id}.Pfe`, 1) } : {}), wmSig: newSig(`${id}.w`, 1), teSig: newSig(`${id}.Te`, 1), ...(thetaSig.has(id) ? { thetaSig: thetaSig.get(id) } : {}) };
        scalarSigs.push(m.wmSig, m.teSig);
        if (iron) { scalarSigs.push(m.pfeSig); record([`${id}.Pfe`], m.pfeSig); }
        record([`${id}.w`], m.wmSig); record([`${id}.Te`], m.teSig);
        m.teInput = addIn(M, { kind: 'motorTe', m: motors.length });
        M.elements.push({ id: `${id}_T`, kind: 'I', a: '0', b: shaft, input: m.teInput });
        M.elements.push({ id: `${id}_J`, kind: 'C', a: shaft, b: '0', value: num(c, 'J'), v0: c.params.w0 === undefined ? 0 : num(c, 'w0') });
        if (num(c, 'B') > 0) M.elements.push({ id: `${id}_B`, kind: 'R', a: shaft, b: '0', value: 1 / num(c, 'B') });
        M.probes.push({ id: `${id}.w`, type: 'v', a: shaft, b: '0' });
        m.wProbe = `${id}.w`;
        motors.push(m);
        break;
      }
      case 'inertia':
        M.elements.push({ id, kind: 'C', a: node(c, 'p'), b: '0', value: num(c, 'J'), v0: num(c, 'w0') });
        // the shaft goes through the wheel: the far side is the same shaft (no speed drop)
        if (c.ports.p2 !== undefined && node(c, 'p2') !== node(c, 'p')) M.elements.push({ id: `${id}_shaft`, kind: 'V', a: node(c, 'p'), b: node(c, 'p2'), gain: 0, input: zero(M, 'm0') });
        break;
      case 'shaft_torque': {
        const side = c.ports.p === undefined ? 'p2' : 'p';
        if (side === 'p' && c.ports.p2 !== undefined && node(c, 'p2') !== node(c, 'p')) M.elements.push({ id: `${id}_shaft`, kind: 'V', a: node(c, 'p'), b: node(c, 'p2'), gain: 0, input: zero(M, 'm0') });
        M.elements.push({ id, kind: 'I', a: '0', b: node(c, side), gain: num(c, 'gain'), input: addIn(M, { kind: 'sig', sig: needSig(c, 'u') }) }); break;
      }
      case 'gearbox': {
        const positive = (name) => { const v = num(c, name); if (!(v > 0)) throw new Error(`fastsim: ${id}: a relação do gearbox deve ser > 0`); return v; };
        const sign = c.params.invert === 'yes' ? -1 : 1;
        if (c.params.angle === 'planetary') {   // p = sun, n = carrier, q = ring: (w_p - w_n) = -rho (w_q - w_n)
          M.elements.push({ id, kind: 'XF', a: node(c, 'p'), b: node(c, 'n'), sa: node(c, 'q'), sb: node(c, 'n'), ratio: -positive('rho') });
        } else {
          M.elements.push({ id, kind: 'XF', a: node(c, 'p'), b: '0', sa: node(c, 'n'), sb: '0', ratio: sign * positive('ratio') });
          if (c.params.angle === 'split') M.elements.push({ id: `${id}_q`, kind: 'XF', a: node(c, 'q'), b: '0', sa: node(c, 'p'), sb: '0', ratio: sign / positive('ratio2') });
        }
        const B = num(c, 'B');   // viscous friction of the gear set, referred to the input shaft `p`
        if (!(B >= 0)) throw new Error(`fastsim: ${id}: o atrito do gearbox deve ser >= 0`);
        if (B > 0) M.elements.push({ id: `${id}_B`, kind: 'R', a: node(c, 'p'), b: '0', value: 1 / B });
        break;
      }
      case 'friction': {   // B = 0: no friction (open between the shafts)
        const B = viscous(c);
        if (B > 0) M.elements.push({ id, kind: 'R', a: node(c, 'p'), b: c.ports.n === undefined ? '0' : node(c, 'n'), value: 1 / B });
        break;
      }
      case 'bearing': {   // the shaft goes through; the friction acts between it and the grounded casing (B = 0: a free shaft)
        const side = c.ports.p === undefined ? 'n' : 'p', B = viscous(c);
        if (side === 'p' && c.ports.n !== undefined && node(c, 'n') !== node(c, 'p')) M.elements.push({ id: `${id}_shaft`, kind: 'V', a: node(c, 'p'), b: node(c, 'n'), gain: 0, input: zero(M, 'm0') });
        if (B > 0) M.elements.push({ id, kind: 'R', a: node(c, side), b: '0', value: 1 / B });
        break;
      }
      case 'torque_source': M.elements.push({ id, kind: 'I', a: node(c, 'p'), b: c.ports.n === undefined ? '0' : node(c, 'n'), gain: num(c, 'gain'), input: addIn(M, { kind: 'sig', sig: needSig(c, 'u') }) }); break;
      case 'speed_meter':
        if (c.ports.p2 !== undefined && node(c, 'p2') !== node(c, 'p')) M.elements.push({ id: `${id}_shaft`, kind: 'V', a: node(c, 'p'), b: node(c, 'p2'), gain: 0, input: zero(M, 'm0') });
        M.probes.push({ id: `${id}.w`, type: 'v', a: node(c, 'p'), b: '0' }); M.sensors.push({ sig: sensorSig.get(id), probe: `${id}.w` }); break;
      case 'speed_sensor': M.probes.push({ id: `${id}.w`, type: 'v', a: node(c, 'p'), b: '0' }); M.sensors.push({ sig: sensorSig.get(id), probe: `${id}.w` }); break;
      case 'torque_sensor': case 'torque_meter':
        M.elements.push({ id, kind: 'V', a: node(c, 'p'), b: node(c, 'n'), gain: 0, input: zero(M, 'm0') });
        M.probes.push({ id: `${id}.T`, type: 'i', element: id }); M.sensors.push({ sig: sensorSig.get(id), probe: `${id}.T` }); break;
      case 'ambient': T.elements.push({ id, kind: 'V', a: node(c, 'p'), b: '0', input: addIn(T, { kind: 'dc', value: num(c, 'T') }) }); break;
      case 'thermal_resistor': T.elements.push({ id, kind: 'R', a: node(c, 'p'), b: node(c, 'n'), value: num(c, 'R') }); break;
      case 'thermal_capacitor': T.elements.push({ id, kind: 'C', a: node(c, 'p'), b: '0', value: num(c, 'C'), v0: num(c, 'T0') }); break;
      case 'heat_source': T.elements.push({ id, kind: 'I', a: node(c, 'n'), b: node(c, 'p'), gain: num(c, 'gain'), input: addIn(T, { kind: 'sig', sig: needSig(c, 'u') }) }); break;   // I de a→b injeta em b: P entra no nó p
      case 'heatsink':
        T.elements.push({ id: `${id}_R`, kind: 'R', a: node(c, 'p'), b: `${id}.amb`, value: num(c, 'Rth') });
        T.elements.push({ id: `${id}_T`, kind: 'V', a: `${id}.amb`, b: '0', input: addIn(T, { kind: 'dc', value: num(c, 'Tamb') }) });
        T.elements.push({ id: `${id}_C`, kind: 'C', a: node(c, 'p'), b: '0', value: num(c, 'Cth'), v0: num(c, 'Tamb') }); break;
      case 'heat_meter':
        T.elements.push({ id, kind: 'V', a: node(c, 'p'), b: node(c, 'n'), gain: 0, input: zero(T, 't0') });
        T.probes.push({ id: `${id}.q`, type: 'i', element: id }); T.sensors.push({ sig: sensorSig.get(id), probe: `${id}.q` }); break;
      case 'temp_sensor': T.probes.push({ id: `${id}.T`, type: 'v', a: node(c, 'p'), b: '0' }); T.sensors.push({ sig: sensorSig.get(id), probe: `${id}.T` }); break;
      default: break;
    }
  }

  const build = (dom, domain, label) => {
    if (!dom.elements.length) return null;
    if (domain === 'electrical') requireElectricalReferences(dom.elements);
    if (!dom.elements.some((e) => e.a === '0' || e.b === '0')) throw new Error(`fastsim: rede ${label} sem referência (use ${label === 'elétrica' ? 'ground' : label === 'mecânica' ? 'mech_ground' : 'thermal_ground/ambient'})`);
    let net;
    try { net = createNetwork({ domain, elements: dom.elements, probes: dom.probes }); } catch (e) { e.message = `${e.message} [rede ${label}]`; throw e; }
    return net;
  };
  stiffShafts(M.elements, sim.dt * (sim.mechDecimation ?? 1));
  const eNet = build(E, 'electrical', 'elétrica'), mNet = build(M, 'mechanical', 'mecânica'), tNet = build(T, 'thermal', 'térmica');
  const out = (net, probe) => net.outputIndex(probe);
  const plan = {
    name: flat.name, warnings, sim, signals, blocks: sorted, records,
    sigInfo: Object.fromEntries(signals.filter((s) => s.width !== undefined).map((s) => [s.name, { width: s.width, dtype: s.dtype ?? 'real' }])),   // por nome do sinal (`bloco.porta` do driver): o editor colore os fios
    elec: null, mech: null, therm: null,
    analyses,
    switchAnalysis: [...comps.values()].filter((c) => ['switch', 'switch_nc', 'switch_spdt', 'igbt', 'mosfet'].includes(c.type) && isOn(c.params.analysisSwitch)).map((c) => c.id),   // component ids whose command series is wanted
  };
  for (const a of analyses) {
    a.period = num(a.comp, 'analysisPeriod'); delete a.comp;
    if (!(Number.isFinite(a.period) && a.period > 0)) throw new Error(`fastsim: ${a.id}: o período de análise deve ser positivo e finito`);
  }
  if ((analyses.length || plan.switchAnalysis.length) && !sim.switchingEvents) throw new Error(`fastsim: a análise por período (${[...analyses.map((a) => a.id), ...plan.switchAnalysis].join(', ')}) exige eventos de fontes, PWM e relógios`);
  if (eNet) {
    const gates = E.gates ?? {};
    plan.elec = {
      net: eNet, elements: E.elements, inputs: E.inputs, swSig: eNet.switchIds.map((id) => gates[id]), swInv: eNet.switchIds.map((id) => !!E.inverted?.has(id)),
      sensors: E.sensors.map((s) => ({ sig: s.sig, out: out(eNet, s.probe) })),
      motors: motors.map((m) => ({ ...m, iOut: m.imNames.map((n) => out(eNet, n)), ...(m.iron ? { pfeOut: m.iron.vNames.map((n) => out(eNet, n)) } : {}) })),
      pvs: E.pvs,
      ctls: E.ctls,
      regs: E.regs.map((r) => ({ ...r, phases: r.phases.map((q) => ({ xf: q.xf, tapSig: q.tapSig, vOut: out(eNet, q.v), iOut: out(eNet, q.i) })) })),
      igbts: igbtList.map((q) => ({ ...q, c: undefined, iOut: out(eNet, `${q.id}.i`), vOut: out(eNet, `${q.id}.v`), gate: eNet.switchIds.indexOf(q.id) })),
    };
  } else if (igbtList.length || motors.length) throw new Error('fastsim: IGBT/motor sem rede elétrica');
  if (mNet) plan.mech = { net: mNet, inputs: M.inputs, sensors: M.sensors.map((s) => ({ sig: s.sig, out: out(mNet, s.probe) })), motors: motors.map((m) => ({ wOut: out(mNet, m.wProbe) })) };
  else if (motors.length) throw new Error('fastsim: motor sem rede mecânica');
  if (tNet) plan.therm = { net: tNet, inputs: T.inputs, sensors: T.sensors.map((s) => ({ sig: s.sig, out: out(tNet, s.probe) })) };
  for (const s of signals) { if (s.width === undefined) s.width = 1; if (s.dtype === undefined) s.dtype = 'real'; }
  for (const r of records) { r.width = signals[r.sig].width; r.dtype = signals[r.sig].dtype; r.rate = signals[r.sig].rate && signals[r.sig].rate !== 'const' ? signals[r.sig].rate : null; }
  for (const s of signals) { const rt = s.rate; if (rt && rt !== 'const' && plan.sigInfo[s.name]) Object.assign(plan.sigInfo[s.name], { Ts: rt.Ts, offset: rt.offset }); }
  const physIns = [];   // entradas físicas comandadas por sinais: {who: elemento, sig}
  for (const dom of [E, M, T]) for (const e of dom.elements) { const i = dom.inputs[e.input]; if (i?.kind === 'sig') physIns.push({ who: e.id, sig: i.sig }); }
  for (const [id, sg] of Object.entries(E.gates ?? {})) physIns.push({ who: id, sig: sg });
  for (const q of E.ctls) physIns.push({ who: q.id, sig: q.sig });   // value of R, L or C by external control
  implicitHoldWarnings(sorted, signals, physIns, warnings);
  // sinais complexos não podem comandar as redes físicas (fontes, chaves, torque, potência)
  const physIn = [...(plan.elec?.inputs ?? []), ...(plan.mech?.inputs ?? []), ...(plan.therm?.inputs ?? [])].filter((i) => i.kind === 'sig').map((i) => i.sig);
  for (const sg of [...physIn, ...(plan.elec?.swSig ?? [])]) {
    if (sg !== undefined && signals[sg].dtype === 'complex') throw new Error(`fastsim: o sinal complexo '${signals[sg].name}' não pode comandar uma fonte/chave/entrada física (use complex2real ou abs_angle)`);
  }
  for (const q of E.ctls) if (signals[q.sig].dtype === 'complex') throw new Error(`fastsim: ${q.id}.u: o sinal complexo '${signals[q.sig].name}' não pode ser o valor de R, L ou C (use complex2real ou abs_angle)`);   // int and bool are real values
  return plan;
}
/**
 * Taxa de cada sinal de bloco (docs/FAST-SIM.md, "Tempo discreto e múltiplas taxas"): `{Ts, offset}` se o sinal só muda nos instantes
 * t = offset + n·Ts, `'const'` se nunca muda, `null` se é de tempo contínuo (muda a cada dt). Regras:
 *  - bloco amostrado (Ts > 0: dtf, dss, delay, script) → a sua taxa; `zoh` é a exceção: a saída é o sinal contínuo em escada (D/A);
 *  - `constant` → 'const';
 *  - bloco `pure` com entradas (ganho, soma, comparação, mux…) herda a taxa comum das entradas não constantes; taxas diferentes ou uma
 *    entrada contínua → contínuo; só constantes → 'const';
 *  - demais blocos (fontes no tempo, tf, integrador, pwm, script com Ts = 0, sensores das redes) → contínuo.
 * Sem eventos, erro para bloco amostrado (zoh incluso) cujo Ts não é múltiplo inteiro ≥ 1 do Ts de uma entrada discreta (a taxa só pode ser dividida por um
 * inteiro; offsets e entradas contínuas ou constantes não entram na regra).
 * `sorted` está em ordem topológica: entradas de blocos `pure` (com feedthrough) já têm taxa quando o bloco é visitado.
 */
const sameRate = (a, b) => Math.abs(a.Ts - b.Ts) <= 1e-9 * Math.max(a.Ts, b.Ts) && Math.abs(a.offset - b.offset) <= 1e-9 * Math.max(a.Ts, b.Ts);
function assignRates(sorted, signals, independent) {
  const own = (b) => (b.type === 'zoh' || isTriggered(b) ? null : sampleRate(b.type, b.params));   // sampler: taxa própria (saída discreta); zoh: D/A (saída contínua); com o disparo como relógio (C8c) a saída muda nas bordas aceitas, não numa taxa periódica: sem taxa
  for (const b of sorted) {
    const r = own(b);
    // the gate pins of a Simulated DSP are driven by its timer, not by its interrupt: they change at any step (and, with events, at exact instants)
    const dacOuts = b.type === 'sim_dsp' ? Math.max(0, Number(b.params.nout ?? 1) - (Number(b.params.npwm ?? 0) || 0)) : Infinity;
    // a block with its own clock keeps it (the schedule reads sampleRate, not this mark), but with `outputs=reset` the gate can zero the output between its ticks: it is not a discrete signal
    if (r) b.outSig.forEach((sg, i) => { signals[sg].rate = i < dacOuts && !b.gate?.some((g) => g.outputs === 'reset') ? r : null; });
  }
  const driver = new Map();
  for (const b of sorted) for (const sg of b.outSig) driver.set(sg, b);
  const checkRatio = (b) => {   // bloco amostrado (zoh incluso) lendo um sinal discreto: Ts do bloco = N·Ts da entrada, N inteiro ≥ 1
    const rb = isTriggered(b) ? null : sampleRate(b.type, b.params);
    if (!rb) return;
    b.inSig.forEach((sg, k) => {
      const q = signals[sg].rate;
      if (!q || q === 'const') return;
      const ratio = rb.Ts / q.Ts, n = Math.round(ratio);
      if (n >= 1 && Math.abs(ratio - n) <= 1e-9 * Math.max(1, n)) return;
      const from = driver.get(sg);
      throw new Error(`fastsim: ${b.id}: Ts=${rb.Ts} não é múltiplo inteiro (≥ 1) do Ts=${q.Ts} do sinal discreto de entrada ${k + 1}${from ? ` (de ${from.id})` : ''}: razão ${Number(ratio.toPrecision(6))}; a frequência de amostragem do bloco deve ser a da entrada dividida por um inteiro ≥ 1`);
    });
  };
  for (const b of sorted) {
    if (own(b)) continue;
    const B = BLOCKS[b.type];
        let r = null;
    if (b.gate) r = null;   // a conditioned block (enable/trigger) changes at the moments the gate allows, not on the rate of its inputs: its output is not a discrete signal of that rate
    else if (b.type === 'constant') r = 'const';
    else if (carriesRate(b.type) && b.inSig.length) {
      r = 'const';
      for (const sg of b.inSig) {
        const q = signals[sg].rate ?? null;
        if (q === 'const') continue;
        if (q === null || (r !== 'const' && !sameRate(q, r))) { r = null; break; }
        r = q;
      }
    }
    for (const sg of b.outSig) signals[sg].rate = r;
  }
  if (!independent) for (const b of sorted) checkRatio(b);   // depois de todas as taxas: entradas vindas de laços (delay) também já têm taxa
}
/**
 * Registradores (Sample and Hold, flip-flops): uma entrada de dados que depende, por caminho de passagem direta, da saída de um registrador (realimentação, cadeia,
 * anel, troca mútua) lê o valor pré-borda (passo anterior) e sai da passagem direta: sem laço algébrico, sem corrida e sem depender da ordem de declaração.
 * Uma entrada que não depende de registradores (fonte externa, lógica combinacional) é lida no instante da borda. Grava `regIn` (um booleano por entrada de dados).
 */
const isRegisterBlock = (b) => !!BLOCKS[b.type]?.dataInputs?.(b.params);   // `dataInputs(p)`: número de entradas de dados do registrador (0 ou ausente: não é registrador)
function markRegisteredInputs(blocks) {
  const driver = new Map();
  for (const b of blocks) for (const sg of b.outSig) driver.set(sg, b);
  const dependsOnRegister = (sg, seen) => {
    const d = driver.get(sg);
    if (!d) return false;
    if (isRegisterBlock(d)) return true;
    if (seen.has(d)) return false;
    seen.add(d);
    const B = BLOCKS[d.type];
    if (!B.feedthrough(d.params)) return false;
    const only = B.feedIns?.(d.params);
    return (only ? only.map((k) => d.inSig[k]).filter((x) => x !== undefined) : d.inSig).some((x) => dependsOnRegister(x, seen));
  };
  for (const b of blocks) {
    if (!isRegisterBlock(b)) continue;
    const n = BLOCKS[b.type].dataInputs(b.params);
    b.params = { ...b.params, regIn: Array.from({ length: n }, (_, k) => b.inSig[k] !== undefined && dependsOnRegister(b.inSig[k], new Set())) };
  }
}
/**
 * Ts herdado (docs/FAST-SIM.md, "Ts herdado"): cada bloco com Ts = -1 (inheritsTs) recebe o {Ts, offset} do sinal que entra nele, pelas regras de
 * fastsim/inherit-ts.js (a menor taxa entre as entradas; blocos puros e outros que herdam passam a taxa adiante; entrada contínua, só constantes ou laço
 * sem Ts definido: erro). O amostrador não herda: Ts = -1 nele é erro. Sinais sem bloco produtor (sensores das redes físicas) são de tempo contínuo.
 */
function inheritSampleTimes(blocks, signals) {
  for (const b of blocks) {   // a block with the trigger as its clock (C8c): `Ts = -1` or `domain = auto` takes the period of the origin of the trigger, as a number
    if (!isTriggered(b) || !CLOCKED_TRIGGER_TYPES.has(b.type) || !(inheritsTs(b.type, b.params) || autoDomain(b.type, b.params))) continue;
    const Ts = triggerOrigin(b, blocks);
    if (Ts === null) throw new Error(`fastsim: ${b.id}: Ts herdado dentro de subsistema disparado pede uma origem com período conhecido (um bloco pulse por frequência); defina Ts numérico em ${b.id}`);
    b.params = { ...b.params, Ts, ...(Object.hasOwn(b.params, 'domain') ? { domain: 'discrete' } : {}) };
  }
  for (const b of blocks) {
    if (b.type === 'sampler' && isInheritTs(b.params?.Ts)) throw new Error(`fastsim: ${b.id}: o amostrador define o período de amostragem e não herda; defina o Ts dele`);
  }
  if (!blocks.some((b) => inheritsTs(b.type, b.params) || autoDomain(b.type, b.params))) return;
  // a block with its own clock (explicit, inherited or auto) inside `enable(outputs=reset)` keeps resolving that clock, but what its consumers see is a continuous signal (the gate can zero it between ticks)
  const resets = (b) => !!b.gate?.some((g) => g.outputs === 'reset') || isTriggered(b);   // or the trigger is its clock (C8c): the output changes at the accepted edges
  const driver = new Map(), observed = [];
  for (const b of blocks) for (const sg of b.outSig) driver.set(sg, resets(b) && (autoDomain(b.type, b.params) || inheritsTs(b.type, b.params) || sampleRate(b.type, b.params)) ? `${b.id}#out` : b.id);
  for (const b of blocks) if (resets(b) && (autoDomain(b.type, b.params) || inheritsTs(b.type, b.params) || sampleRate(b.type, b.params))) observed.push({ id: `${b.id}#out`, kind: 'continuous', ins: [] });
  const nodes = blocks.map((b) => {
    const ins = b.inSig.map((sg) => driver.get(sg) ?? signals[sg]?.name ?? `#${sg}`);
    if (autoDomain(b.type, b.params)) return { id: b.id, kind: 'auto', ins };
    if (inheritsTs(b.type, b.params)) return { id: b.id, kind: 'inherit', ins };
    if (b.type === 'constant') return { id: b.id, kind: b.gate ? 'continuous' : 'const', ins };
    const r = sampleRate(b.type, b.params);   // zoh incluso: a saída muda só nos seus instantes
    if (r) return { id: b.id, kind: 'sampled', rate: r, ins };
    return { id: b.id, kind: !b.gate && carriesRate(b.type) && b.inSig.length ? 'pure' : 'continuous', ins };   // a conditioned block carries no rate (enable/trigger)
  });
  nodes.push(...observed);
  const { rates, errors } = resolveInheritedTs(nodes);
  if (errors.length) throw new Error(`fastsim: ${inheritErrorText(errors[0])}`);
  for (const b of blocks) {
    const r = rates.get(b.id);
    if (autoDomain(b.type, b.params)) b.params = r ? { ...b.params, domain: 'discrete', Ts: r.Ts, offset: r.offset } : { ...b.params, domain: 'continuous' };   // the automatic domain is decided here, once
    else if (r) b.params = { ...b.params, Ts: r.Ts, offset: r.offset };
  }
}
/**
 * Avisos de D/A ausente (docs/FAST-SIM.md, "Tempo discreto e múltiplas taxas"): um sinal discreto que entra na parte contínua sem `zoh` é segurado
 * entre amostras (ZOH implícito), mas o diagrama deveria dizer como. Avisa quando um sinal discreto alimenta um bloco contínuo com estado
 * (tf, ss, integrator, script com Ts = 0…), um bloco puro que o mistura com um sinal contínuo, ou uma entrada física (fonte controlada, chave,
 * torque, calor). Não avisa no `pwm` (o periférico PWM é o D/A do controle digital), nos blocos amostrados (`zoh`, `sampler`, dtf…) nem no `probe`.
 */
function implicitHoldWarnings(sorted, signals, physIns, warnings) {
  const disc = (sg) => { const r = signals[sg]?.rate; return r && r !== 'const'; };
  const seen = new Set();
  const warn = (who, sg) => {
    const key = `${who}|${sg}`;
    if (seen.has(key)) return;
    seen.add(key);
    warnings.push(`${who}: recebe o sinal discreto '${signals[sg].name}' sem ZOH ou outro conversor D/A; o valor é segurado entre as amostras (ZOH implícito). Ponha um bloco zoh para deixar a conversão explícita`);
  };
  for (const b of sorted) {
    if (b.type === 'pwm' || b.type === 'probe' || b.type === 'to_file' || WIDGET_SINKS.has(b.type) || b.type === 'zoh' || sampleRate(b.type, b.params)) continue;
    const B = BLOCKS[b.type];
    if (carriesRate(b.type) && b.outSig.every((sg) => signals[sg].rate)) continue;   // puro que herdou a taxa (ou constante): continua discreto
    for (const sg of b.inSig) if (disc(sg)) warn(b.id, sg);
  }
  for (const { who, sig } of physIns) if (sig !== undefined && disc(sig)) warn(who, sig);
}
/** `args` of a script block keep their matrix shape (`number[][]` with more than one row or column reaches the function as a matrix); other values flatten as in toVecOrNum. */
function toArgValue(v) { return Array.isArray(v) && Array.isArray(v[0]) && (v.length > 1 || v[0].length > 1) ? v.map((r) => r.slice()) : toVecOrNum(v); }
function toVecOrNum(v) { if (typeof v === 'number') return v; const a = toVec(v); return a.length === 1 ? a[0] : a; }

