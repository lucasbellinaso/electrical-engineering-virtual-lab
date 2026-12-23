// Netlist <-> graph synchronisation of the analog package (docs/VISUAL-EDITOR.md section 4). EXPERIMENTAL, no DOM,
// no eval/Function. Graph -> text: layoutLines/analysisLines (used by buildNetlist(doc,{layout:true})).
// Text -> graph: parseNetlistText (analogDomain.parse). Numbers and tokens come from the solver's tokenizer
// (tokenizeLine, endOfLineCommentStart, translateMicroSign, parseNumber via parseSpiceNumber); .tran is validated by
// linear-transient.js validateTran. NOTE: analog.js and this module import each other; nothing here may use analog.js
// values at module-evaluation time (only inside functions).
import {tokenizeLine} from '../../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {translateMicroSign} from '../../../vendor/spice-ts/solver/dist/parser/micro-sign.js';
import {validateTran} from '../../circuits/linear-transient.js';
import {dcSweepValues} from '../../circuits/dc-sweep.js';
import {LINEAR_NETLIST_LIMITS} from '../../circuits/linear-netlist.js';
import {DIODE_DEFAULTS} from '../../circuits/diode-model.js';
import {expandSubcircuits} from './analog-subckt.js?v=1.1.183';
import {extractDirectives, parseTsave} from '../../circuits/netlist-directives.js';
import {splitTokens} from '../../circuits/netlist-expand.js';
import {BJT_DEFAULTS, BJT_MODELS, hasGummelPoon} from '../../circuits/bjt-model.js';
import {ANALOG_DOMAIN_ID, FOLDER_MODEL, usesFolderModel, OPAMP_RAIL_LEVELS, IDEAL_DIODE_RON, opampCardName, METER_RESISTANCE, SPICE_FORMAT_RELTOL, VGND_STYLES, analogDomain, buildNetlist, PERIODIC_MODES, formatSpiceNumber, getDescriptor, isParameterActive, parseSpiceNumber, periodicFromPulse, stepsFromPoints, noiseToPoints, transformerNetwork, partnerNames, transformerWindings, TRANSFORMER_TYPES, validDesignator, validateParams, DEFAULT_TITLE, voltmeterSignalCard, ammeterSignalCard, defaultParams} from './analog.js?v=1.1.183';
import {CONTROLLED_SOURCE_TYPES, CONTROLLED_STYLES, controlledStyle, controlledSourceSymbol, isControlSignal, parseControlSignal} from '../controlled-source-symbols.js?v=1.1.183';
import {VOLTMETER_STYLES, SIGN_HEIGHT, SIGN_GAP, isSignalName, voltmeterTraits, voltmeterSymbol, AMMETER_STYLES, ammeterTraits, ammeterSymbol} from '../meter-symbols.js?v=1.1.183';
import {DISPLAY_TEXT_MAX, FORMAT_VERSION, WIRE_PREFIX, JUNCTION_PREFIX, EditorError, checkComponentId, computeNets, componentPorts, createRegistry, descriptorPorts, endpointPosition, nextId, portsOf, resolveParams, transformPoint, transformVector, localPortDir, validateState, TILTABLE} from '../document.js?v=1.1.183';
import {BEHAVIORAL_SOURCE_TYPE, BEHAVIORAL_CURRENT_TYPE, isGenericBehavioralType, behavioralSignature, blockLayoutLine, blockLocalBox, genericFromExpression, matchBehavioralCard, matchBehavioralCurrentCard, matchBlockExpression, matchLaplaceBlock, matchLaplaceBlockCard, inferLaplaceBlock, isDynamicBlockType, parseBlockLayout, blockExtraLines} from './analog-blocks.js?v=1.1.183';
import {parseLaplaceCard} from '../../circuits/laplace-source.js';
import {isSequentialType, sequentialLocalBox, matchSequentialInstance} from './analog-sequential.js?v=1.1.183';
import {isPowerControllerType, powerControllerLocalBox, matchPowerControllerInstance} from './analog-power-controller.js?v=1.1.183';
import {isSubcktBlockType, subcktBlockLocalBox, matchSubcktBlockInstance} from './analog-subckt-block.js?v=1.1.183';
import {parseBehavioralExpression} from '../../circuits/behavioral-expression.js';
import {followEnds, isOrthogonalPath, orthogonalizePath, samePoint, simplifyPath} from '../wire-geometry.js?v=1.1.183';
import {routeOrthogonal} from '../view/wire-route.js?v=1.1.183';
import {splitSharedRuns} from '../wire-junctions.js?v=1.1.183';
import {isDrawingType} from '../drawing.js?v=1.1.183';
import {clearPinsFromWires, reorientRepair} from '../wire-clearance.js?v=1.1.183';
import {segmentInRect, crossPoint, analyzeWires, wireQualityScore} from '../wire-quality.js?v=1.1.183';

/** Ports of one net closer than this (Manhattan, px) are joined by a new wire; farther clusters get net labels named after the node. */
export const WIRE_MAX_DISTANCE = 200;
/** Gap (px) kept free around automatically placed components. */
export const PLACE_MARGIN = 20;
/** Search radius (px) of the automatic placement around its target. */
export const PLACE_RADIUS = 300;
/** Placement cost of each bend the wire from a pin to the nearest pin of its node is estimated to need (pin leads and their directions counted). */
/** Distance (px) a wire keeps from the drawn body of a component, and the cost of a crossing of another wire in the route search (a bend costs 100). */
const TOUCH = 3, CROSS_COST = 130;

// coupled form of the transformer shows the mutual inductance of windings 1 and 2 (m = k sqrt(L1 L2)); it is not part of the netlist, so it is rebuilt from the cards
const mutual = (k, l1, l2) => Math.min(1e3, Math.max(1e-15, +(k * Math.sqrt(l1 * l2)).toPrecision(12)));
const KIND_TYPES = ['vgnd', 'voltmeter', 'ammeter', 'vcontrolled', 'icontrolled', 'cinductor', 'switch', 'opamp_no_power', 'igbt', 'n_channel_e_mosfet_transistor', 'p_channel_e_mosfet_transistor'];
/** Components written as ONE `X` instance of an EEVL subcircuit (`* @kind <id> <type>` tells them apart): subcircuit name (lower case) -> {type, params of the instance, modelLevel}. */
const SUBCKT_DEVICES = {
  eevl_igbt: {type: 'igbt', level: 'basic', keys: {vth: 'vth', kp: 'kp', bf: 'bf'}},
  eevl_igbt3: {type: 'igbt', level: 'detailed', keys: {vth: 'vth', kp: 'kp', bf: 'bf', cge: 'cge', cgc: 'cgc', cce: 'cce', tt: 'tt'}},
  eevl_nmos3: {type: 'n_channel_e_mosfet_transistor', level: 'mos-level3', keys: {w: 'w', l: 'l', vto: 'vto', kp: 'kp', lambda: 'lambda', cgs: 'cgs3', cgd: 'cgd3', cds: 'cds3', tt: 'tt'}},
  eevl_pmos3: {type: 'p_channel_e_mosfet_transistor', level: 'mos-level3', keys: {w: 'w', l: 'l', vto: 'vto', kp: 'kp', lambda: 'lambda', cgs: 'cgs3', cgd: 'cgd3', cds: 'cds3', tt: 'tt'}},
};
const SUBCKT_DEVICE_TYPES = ['igbt', 'n_channel_e_mosfet_transistor', 'p_channel_e_mosfet_transistor'];
const CARD_TYPES = {R: 'resistor', C: 'capacitor', L: 'inductor', V: 'vsource', I: 'isource', D: 'diode', E: 'opamp_no_power', G: 'icontrolled', F: 'icontrolled', H: 'vcontrolled', M: 'n_channel_e_mosfet_transistor', Q: 'npn_bipolar_transistor', K: 'transformer', S: 'switch'};
const MOS_TYPE = {NMOS: 'n_channel_e_mosfet_transistor', PMOS: 'p_channel_e_mosfet_transistor'};
const BJT_TYPE = {NPN: 'npn_bipolar_transistor', PNP: 'pnp_bipolar_transistor'};
const [EBERS_MOLL, GUMMEL_POON] = BJT_MODELS;
/** Nodes of a card in editor port order (E: out inp inn; M: d g s). */
const cardNodes = (t) => (t[0][0].toUpperCase() === 'S' ? t.slice(1, 5) : 'EG'.includes(t[0][0].toUpperCase()) && t.length === 6 && (t[0][0].toUpperCase() === 'G' || t[2] !== '0') ? t.slice(1, 5) : t[0][0].toUpperCase() === 'E' ? [t[1], t[3], t[4]] : 'MQ'.includes(t[0][0].toUpperCase()) ? t.slice(1, 4) : t.slice(1, 3));
const NODE_RE = /^[A-Za-z0-9_.$:-]{1,64}$/;
const INT_RE = /^-?\d+$/;
const ROT_RE = /^r(0|90|180|270)$/;
const PULSE_ARGS = ['v1', 'v2', 'td', 'tr', 'tf', 'pw', 'per'], SIN_ARGS = ['vo', 'va', 'freq', 'td', 'theta', 'phase'];
const lc = (s) => s.toLowerCase();
const nz = (n) => n + 0; // -0 -> 0
/** Note text <-> one whitespace-free token of a `* @note` line: percent-encoded, spaces written as `_` (a literal `_` is %5F). */
export const encodeNoteText = (t) => encodeURIComponent(String(t)).replace(/_/g, '%5F').replace(/%20/g, '_');
export const decodeNoteText = (tok) => { try { return decodeURIComponent(tok.replace(/_/g, '%20')); } catch { return null; } };
const close = (a, b) => a === b || Math.abs(a - b) <= SPICE_FORMAT_RELTOL * Math.abs(b);

/* ============================== graph -> text ============================== */

const NOISE_KEYS = ['vo', 'sigma', 'ts', 'dur', 'seed'];
const xfmrKeys = (N) => [...Array.from({length: N}, (_, j) => `r${j + 1}`), ...Array.from({length: N}, (_, j) => `ll${j + 1}`), 'lm', ...Array.from({length: N}, (_, j) => `n${j + 1}`)];
const fmtNum = (v) => { try { return formatSpiceNumber(v); } catch { return String(v); } };
const placeText = (c) => `${nz(c.position.x)} ${nz(c.position.y)} r${c.rotation}${c.mirror ? ' m' : ''}${c.tilt === true ? ' t' : ''}`;   // t: the 45° tilt of R, L, C
const endText = (e) => e.componentId !== undefined ? `${e.componentId}.${e.portId}` : e.junctionId !== undefined ? e.junctionId : '-';
const PULSE_KEYS = ['v1', 'v2', 'tr', 'tf', 'pw', 'per'];
/** `* @probe <id> v i p`: measure V (graph V(id)), measure I (graph I(id)), show the polarity dot. */
const PROBE_KEYS = [['v', 'measureV'], ['i', 'measureI'], ['p', 'showPolarity']];

/**
 * Options of a voltmeter in its `* @kind <id> voltmeter` line (what the R / E cards cannot say); defaults are omitted: ` style=<s>` (not circle),
 * ` output=1` (circle or differential circle with signal output), ` name=<signal>` (name / signs), ` sh=<h> sg=<g>` (signs layout,
 * when not the defaults).
 */
function voltmeterKindText(p) {
  const t = voltmeterTraits(p), parts = [];
  if (t.style !== 'circle') parts.push(`style=${t.style}`);
  if ((t.style === 'circle' || t.style === 'differential') && t.output) parts.push('output=1');
  if (t.named) parts.push(`name=${p.name}`);
  if (t.style === 'signs' && (p.signHeight !== SIGN_HEIGHT.default || p.signGap !== SIGN_GAP.default)) parts.push(`sh=${fmtNum(p.signHeight)}`, `sg=${fmtNum(p.signGap)}`);
  return parts.map((x) => ' ' + x).join('');
}
/**
 * Voltmeter options of a `* @kind` line ({style?, output?, name?, sh?, sg?} as text) -> parameters, or {error}. Unstated options take
 * the defaults (a circle referred to ground, without output).
 */
function voltmeterKindParams(kv) {
  const style = kv.style ?? 'circle';
  if (!VOLTMETER_STYLES.includes(style)) return {error: `style must be ${VOLTMETER_STYLES.join('|')}`};
  const flag = (k) => (kv[k] === undefined ? undefined : kv[k] === '1' ? true : kv[k] === '0' ? false : null);
  const output = flag('output');
  if (output === null) return {error: 'output must be 0 or 1'};
  const params = {symbolStyle: style};
  if (output !== undefined) params.output = output;
  if (style === 'name' || style === 'signs') {
    if (!isSignalName(kv.name)) return {error: 'name=<signal> (an identifier) is required for this style'};
    params.name = kv.name;
  }
  if (style === 'signs' && (kv.sh !== undefined || kv.sg !== undefined)) {
    const h = Number(kv.sh), g = Number(kv.sg);
    if (!(h >= SIGN_HEIGHT.min && h <= SIGN_HEIGHT.max) || !(g >= SIGN_GAP.min && g <= SIGN_GAP.max)) return {error: `sh in ${SIGN_HEIGHT.min}..${SIGN_HEIGHT.max} and sg in ${SIGN_GAP.min}..${SIGN_GAP.max}`};
    params.signHeight = h; params.signGap = g;
  }
  return {params};
}

/** Options of a controlled source in its `* @kind <id> vcontrolled|icontrolled` line: ` style=name signal=<s>` (the `pin` style writes nothing). */
function controlledKindText(p) {
  return controlledStyle(p) === 'name' ? ` style=name signal=${p.signal}` : '';
}
/** Switch with ONE control input (`* @kind <id> switch control=pin|name [signal=<s>]`: the card is `S n+ n- <control> 0 model`); two inputs write nothing. */
function switchKindText(p) {
  return p.control === 'pin' ? ' control=pin' : p.control === 'name' ? ` control=name signal=${p.signal}` : '';
}
function switchKindParams(kv) {
  if (kv.control === 'pin') return {params: {control: 'pin'}};
  if (kv.control === 'name' && isSignalName(kv.signal ?? '') && kv.signal) return {params: {control: 'name', signal: kv.signal}};
  return {error: 'control=pin or control=name signal=<name> is required'};
}
/** Op-amp of level 1 / 2 in its `* @kind <id> opamp_no_power level=ideal|basic supply=none|pins` line. */
function opampKindText(p) {
  return OPAMP_RAIL_LEVELS.includes(p.modelLevel) ? ` level=${p.modelLevel === 'ideal-opamp' ? 'ideal' : p.modelLevel === 'detailed-opamp' ? 'detailed' : 'basic'} supply=${p.supply === 'pins' ? 'pins' : 'none'}` : null;
}
function opampKindParams(kv) {
  if (!['ideal', 'basic', 'detailed'].includes(kv.level) || !['none', 'pins'].includes(kv.supply)) return {error: 'level=ideal|basic|detailed and supply=none|pins are required'};
  return {params: {modelLevel: kv.level + '-opamp', supply: kv.supply}};
}
/** Controlled-source options of a `* @kind` line ({style?, signal?}) -> parameters ({symbolStyle, signal?}), or {error}. */
function controlledKindParams(kv) {
  const style = kv.style ?? 'pin';
  if (!CONTROLLED_STYLES.includes(style)) return {error: `style must be ${CONTROLLED_STYLES.join('|')}`};
  if (style === 'pin') return {params: {symbolStyle: 'pin'}};
  if (!isControlSignal(kv.signal)) return {error: 'signal=<name>|I(<id>)|V(<id>) is required for style=name'};
  return {params: {symbolStyle: 'name', signal: kv.signal}};
}
/**
 * Options of an ammeter in its `* @kind <id> ammeter` line (what the V / H cards cannot say); defaults are omitted: ` style=<s>` (not circle),
 * ` output=1` (circle with signal output), ` name=<signal>` (arrow, named hall).
 */
function ammeterKindText(p) {
  const t = ammeterTraits(p), parts = [];
  if (t.style !== 'circle') parts.push(`style=${t.style}`);
  if (t.style === 'circle' && t.output) parts.push('output=1');
  if (t.named) parts.push(`name=${p.name}`);
  return parts.map((x) => ' ' + x).join('');
}
/** Ammeter options of a `* @kind` line ({style?, output?, name?} as text) -> parameters, or {error}. Unstated options take the defaults (a circle without output). */
function ammeterKindParams(kv) {
  const style = kv.style ?? 'circle';
  if (!AMMETER_STYLES.includes(style)) return {error: `style must be ${AMMETER_STYLES.join('|')}`};
  const output = kv.output === undefined ? undefined : kv.output === '1' ? true : kv.output === '0' ? false : null;
  if (output === null) return {error: 'output must be 0 or 1'};
  const params = {symbolStyle: style};
  if (style === 'circle' && output !== undefined) params.output = output;
  if (style !== 'circle' && kv.name !== undefined) {
    if (!isSignalName(kv.name)) return {error: 'name=<signal> must be an identifier'};
    params.name = kv.name;
  }
  if (style === 'arrow' && !params.name) return {error: 'name=<signal> (an identifier) is required for this style'};
  return {params};
}

/** `.op`, `.dc`, `.ac`, `.tran` lines of meta.analysis ({op?:true, dc?:{source,start,stop,step}, ac?:{sweep,points,fstart,fstop}, tran?:{tstep,tstop,tstart?,tmax?,uic?,tsave?}}). */
export function analysisLines(a) {
  if (!a || typeof a !== 'object') return [];
  const out = [];
  if (a.op) out.push('.op');
  if (a.dc) out.push(`.dc ${a.dc.source} ${fmtNum(a.dc.start)} ${fmtNum(a.dc.stop)} ${fmtNum(a.dc.step)}`);
  if (a.ac) out.push(`.ac ${a.ac.sweep} ${a.ac.points} ${fmtNum(a.ac.fstart)} ${fmtNum(a.ac.fstop)}`);
  if (a.tran) {
    const t = a.tran, parts = ['.tran', fmtNum(t.tstep), fmtNum(t.tstop)];
    if ((t.tstart ?? 0) !== 0 || (t.tmax ?? 0) !== 0) parts.push(fmtNum(t.tstart ?? 0));
    if ((t.tmax ?? 0) !== 0) parts.push(fmtNum(t.tmax));
    if (t.uic) parts.push('UIC');
    out.push(parts.join(' '));
    if (t.tsave > 0) out.push(`.options tsave=${fmtNum(t.tsave)}`);
  }
  if (Array.isArray(a.directives)) out.push(...a.directives);   // .step / .meas / .ic / .nodeset exactly as written
  return out;
}

/**
 * Structured layout comments of a document, canonical order: placements in component order
 * (`@pos`/`@label`/`@ground`/`@note`/`@drawing`),
 * `@display` (only components with hidden labels, keys as stored), `@params` (INACTIVE parameters that differ from the default,
 * e.g. `dc` of a PULSE source: they have no card syntax), `@junction`, `@wire <id> <from> <to> <x1> <y1> ... <xn> <yn>`
 * (from/to: `comp.port`, a junction id, or `-` for a free point; the points are the full polyline).
 */
export function layoutLines(doc) {
  const st = doc.state, out = [];
  for (const c of st.components) {
    const kind = getDescriptor(c.type)?.netlist?.kind;
    if (kind === 'ground') out.push(`* @ground ${c.id} ${placeText(c)}`);
    else if (kind === 'label') out.push(`* @label ${c.id} ${c.params.name} ${placeText(c)}`);
    else if (kind === 'note') out.push(`* @note ${c.id} ${nz(c.position.x)} ${nz(c.position.y)} r${c.rotation} ${c.params.size} ${encodeNoteText(c.params.text)}${c.params.width || c.params.fontFamily !== 'system-ui' || c.params.color !== 'currentColor' || c.params.bold || c.params.italic || c.params.underline || c.params.align !== 'left' || c.params.groupId || c.params.behind || (c.params.role && c.params.role !== 'none') || c.mirror ? ' ' + encodeURIComponent(JSON.stringify({width:c.params.width,fontFamily:c.params.fontFamily,color:c.params.color,bold:c.params.bold,italic:c.params.italic,underline:c.params.underline,align:c.params.align,groupId:c.params.groupId,behind:c.params.behind,...(c.params.role && c.params.role !== 'none' ? {role:c.params.role} : {}),mirror:c.mirror})) : ''}`);
    else if (kind === 'drawing') out.push(`* @drawing ${c.id} ${placeText(c)} ${encodeURIComponent(JSON.stringify(c.params))}`);
    else out.push(`* @pos ${c.id} ${placeText(c)}`);
  }
  for (const c of st.components) {
    const d = getDescriptor(c.type);
    if (c.type === 'opamp_no_power' && opampKindText(c.params)) out.push(`* @kind ${c.id} opamp_no_power${opampKindText(c.params)}`);
    if (c.type === 'igbt' || (SUBCKT_DEVICE_TYPES.includes(c.type) && c.params.modelLevel === 'mos-level3')) out.push(`* @kind ${c.id} ${c.type}`);
    if (c.type === 'switch' && (c.params.control === 'pin' || c.params.control === 'name')) out.push(`* @kind ${c.id} switch${switchKindText(c.params)}`);
    if (d?.netlist?.tag) out.push(`* @kind ${c.id} ${c.type}${c.type === 'vgnd' && c.params.style !== VGND_STYLES[0] ? ' style=' + c.params.style : ''}${c.type === 'voltmeter' ? voltmeterKindText(c.params) : ''}${c.type === 'ammeter' ? ammeterKindText(c.params) : ''}${d.netlist.controlled ? controlledKindText(c.params) : ''}`);
  }
  for (const c of st.components) {   // `* @block <id> <type> key=value ...`: which Math functions / Logic block an `E VALUE` card is (analog-blocks.js)
    const d = getDescriptor(c.type);
    if (d?.netlist?.block) out.push(blockLayoutLine(c, d.parameterSchema));
  }
  for (const c of st.components) {
    if (getDescriptor(c.type)?.netlist?.kind !== 'card') continue;
    if (c.params.mode === 'steps') out.push(`* @wave ${c.id} steps trans=${fmtNum(c.params.trans)}`);
    else if (c.params.mode === 'noise') out.push(`* @wave ${c.id} noise ${NOISE_KEYS.map((k) => `${k}=${fmtNum(c.params[k])}`).join(' ')}`);
    else if (PERIODIC_MODES.includes(c.params.mode)) out.push(`* @wave ${c.id} ${c.params.mode}${c.params.mode === 'square' ? ' duty=' + fmtNum(c.params.duty) : ''}`);
  }
  for (const c of st.components) {   // `* @xfmr <id> windings=N [mode=leakage r1=.. ll1=.. n1=.. .. lm=..] [invert=1]`: what the cards alone cannot say
    const N = transformerWindings(c.type);
    const dotsOff = c.params.showDots === false;
    const zCore = c.params.core === 'z';
    if (!N || (N === 2 && c.params.mode !== 'leakage' && c.params.invert !== true && !dotsOff && !zCore)) continue;
    const keys = c.params.mode === 'leakage' ? [...xfmrKeys(N)] : [];
    out.push(`* @xfmr ${c.id} windings=${N}${c.params.mode === 'leakage' ? ' mode=leakage' : ''}${c.params.invert === true ? ' invert=1' : ''}${dotsOff ? ' dots=0' : ''}${zCore ? ' core=z' : ''}${keys.map((k) => ` ${k}=${fmtNum(c.params[k])}`).join('')}`);
  }
  for (const c of st.components) {
    const flags = PROBE_KEYS.filter(([, k]) => c.params[k] === true).map(([f]) => f);
    if (flags.length) out.push(`* @probe ${c.id} ${flags.join(' ')}`);
  }
  for (const c of st.components) {
    if (!c.display) continue;
    const keys = ['name', 'value'].filter((k) => c.display[k] !== undefined), shown = Object.keys(c.display.params ?? {}).filter((k) => c.display.params[k]);
    out.push(`* @display ${c.id} ${[...keys.map((k) => `${k}=${c.display[k] ? 1 : 0}`), ...(shown.length ? [`show=${shown.join(',')}`] : []), ...(c.display.pos ? [`pos=${c.display.pos}`] : []), ...(c.display.text ? [`text=${encodeNoteText(c.display.text)}`] : [])].join(' ')}`.trimEnd());
  }
  for (const c of st.components) {
    const d = getDescriptor(c.type);
    if (d?.netlist?.kind !== 'card' || c.type === 'voltmeter' || c.type === 'ammeter' || d.netlist.controlled) continue;   // the meters' and controlled sources' options travel in their `* @kind` line
    const items = [];
    const folderModel = usesFolderModel(c.type, c.params) && c.type !== 'diode' ? FOLDER_MODEL[c.type] : null;   // BJT / MOSFET with a model of the folder: the values come from the file
    if (folderModel) items.push(`${folderModel.key}=${folderModel.level}`);
    for (const [k, spec] of Object.entries(d.parameterSchema)) {
      if (folderModel && !d.layoutParams?.includes(k)) continue;
      const localDiode = c.type === 'diode' && ['folder-diode','simple-diode','ideal-diode'].includes(c.params.modelLevel) && ['is','n','cjo','vj','m','tt','bv','ibv'].includes(k);
      if (k === 'mode' || (!localDiode && isParameterActive(spec, c.params) && !d.layoutParams?.includes(k)) || (k === 'points' && (c.params.mode === 'steps' || c.params.mode === 'noise')) || (PULSE_KEYS.includes(k) && PERIODIC_MODES.includes(c.params.mode))) continue;
      const v = c.params[k];
      if (spec.type === 'pairs') { if (typeof v === 'string' && /^[^\s,]+( [^\s,]+)*$/.test(v) && v !== defaultText(spec)) items.push(`${k}=${v.replace(/ /g, ',')}`); continue; }
      if (v !== undefined && (localDiode || v !== spec.default)) items.push(`${k}=${k === 'libraryFile' || k === 'exprs' ? encodeURIComponent(v) : typeof v === 'number' ? fmtNum(v) : v}`);
    }
    if (items.length) out.push(`* @params ${c.id} ${items.join(' ')}`);
  }
  for (const j of st.junctions) out.push(`* @junction ${j.id} ${nz(j.position.x)} ${nz(j.position.y)}`);
  for (const w of st.wires) {
    const pts = doc.wirePoints(w.id);
    out.push(`* @wire ${w.id} ${endText(w.from)} ${endText(w.to)} ${pts.map((p) => `${nz(p.x)} ${nz(p.y)}`).join(' ')}`);
  }
  return out;
}
const defaultText = (spec) => spec.default.flatMap((p) => p.map(fmtNum)).join(' ');

/* ============================== text -> graph ============================== */

let cachedRegistry = null;
const defaultRegistry = () => (cachedRegistry ??= createRegistry([analogDomain]));

/** Lexical pass: title, logical cards (continuations joined, comments stripped) and `* @name args` directives. */
function lex(text, D) {
  const lines = translateMicroSign(text.replace(/\r\n?/g, '\n'), true).split('\n');
  const cards = [], dirs = [];
  let ended = false, last = null;
  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i], t = raw.trim();
    if (!t) continue;
    if (t[0] === '*') {
      const off = /^\*\s*@off\s+(\S.*)$/i.exec(t);   // the card of a disabled component (analog.js): read as any other, and marked
      if (off) { cards.push({line: i + 1, column: raw.indexOf(off[1]) + 1, text: off[1], raw: off[1], off: true}); last = null; continue; }
      const m = /^\*\s*@([A-Za-z]+)(?:\s+(.*))?$/.exec(t);
      if (m) dirs.push({line: i + 1, name: m[1].toLowerCase(), args: (m[2] ?? '').split(/\s+/).filter(Boolean)});
      continue;
    }
    if (t[0] === ';') continue;
    const cut = endOfLineCommentStart(raw), body = raw.slice(0, cut).trim();
    if (!body) continue;
    const column = raw.indexOf(body[0]) + 1;
    if (body[0] === '+') {
      if (last) last.text += ' ' + body.slice(1).trim();
      else D(i + 1, 'error', 'orphan-continuation', 'Continuation line without a card.', column);
      continue;
    }
    if (ended) { D(i + 1, 'error', 'card-after-end', 'Cards after .end are not supported.', column); last = null; continue; }
    if (/^\.end$/i.test(body)) { ended = true; last = null; continue; }
    last = {line: i + 1, column, text: body, raw};
    cards.push(last);
  }
  return {title: lines[0].trim(), cards, dirs};
}

/** Parse a number token; returns undefined when it is not a SPICE number. */
const tryNum = (tok) => { try { return parseSpiceNumber(tok); } catch { return undefined; } };

/** V/I source card tail -> {params, defaulted:[names]} or throws {code,message,token}. */
function parseSource(t) {
  const bad = (code, message, token) => { throw {code, message, token}; };
  const num = (tok, what) => { const v = tok === undefined ? undefined : tryNum(tok); if (v === undefined) bad('invalid-number', `Invalid number for ${what}: ${tok ?? '(missing)'}`, tok); return v; };
  let dc, ac, wave, i = 0;
  while (i < t.length) {
    const key = t[i].toUpperCase();
    if (key === 'DC') { if (dc !== undefined) bad('duplicate-dc', 'Duplicate DC value.', t[i]); dc = num(t[i + 1], 'DC'); i += 2; }
    else if (key === 'AC') {
      if (ac) bad('duplicate-ac', 'Duplicate AC specification.', t[i]);
      const mag = num(t[i + 1], 'AC magnitude');
      i += 2;
      let phase = 0;
      if (i < t.length && tryNum(t[i]) !== undefined) { phase = tryNum(t[i]); i++; }
      ac = {mag, phase};
    } else if (key === 'PULSE' || key === 'SIN' || key === 'PWL') {
      if (wave) bad('unsupported-source', 'Only one PULSE/SIN/PWL per source.', t[i]);
      if (t[i + 1] !== '(') bad('syntax', `Expected ${key}( ... ).`, t[i]);
      const close = t.indexOf(')', i + 2);
      if (close < 0) bad('syntax', `Missing ")" after ${key}(.`, t[i]);
      wave = {kind: key, args: t.slice(i + 2, close).map((a) => num(a, `${key} argument`))};
      i = close + 1;
    } else if (i === 0 && tryNum(t[0]) !== undefined) { dc = tryNum(t[0]); i++; }
    else bad('unexpected-token', `Unexpected token on source card: ${t[i]}`, t[i]);
  }
  if (wave && ac) bad('unsupported-source', 'AC cannot be combined with PULSE/SIN/PWL in the editor.', 'AC');
  const params = {}, defaulted = [];
  if (dc !== undefined) params.dc = dc;
  if (wave) {
    const n = wave.args.length;
    if (wave.kind === 'PWL') {
      if (n < 2 || n % 2) bad('invalid-args', 'PWL needs an even number (>= 2) of arguments.', 'PWL');
      params.mode = 'pwl'; params.points = wave.args.map(fmtNum).join(' ');
    } else {
      const names = wave.kind === 'PULSE' ? PULSE_ARGS : SIN_ARGS;
      if (n < 2 || n > names.length) bad('invalid-args', `${wave.kind} needs 2 to ${names.length} arguments.`, wave.kind);
      params.mode = wave.kind.toLowerCase();
      names.forEach((k, j) => { if (j < n) params[k] = wave.args[j]; else defaulted.push(k); });
    }
  } else if (ac) { params.mode = 'ac'; params.acMag = ac.mag; params.acPhase = ac.phase; if (dc === undefined) params.dc = 0; }
  else { params.mode = 'dc'; if (dc === undefined) bad('missing-value', 'Source without a value.'); }
  return {params, defaulted};
}

function parseModel(tokens) {
  const t = tokens.filter((x) => x !== '(' && x !== ')');
  if (t.length < 3) throw {code: 'syntax', message: 'Expected .model <name> <D|NMOS|PMOS|NPN|PNP|SW>(PARAM=value ...).'};
  const kind = t[2].toUpperCase();
  if (!['D', 'NMOS', 'PMOS', 'NPN', 'PNP', 'SW'].includes(kind)) throw {code: 'unsupported-model', message: `Unsupported .model type "${t[2]}" (supported: D, NMOS, PMOS, NPN, PNP, SW).`, token: t[2]};
  const bjt = kind === 'NPN' || kind === 'PNP';
  const allowed = kind === 'SW' ? ['VT', 'VH', 'RON', 'ROFF'] : kind === 'D' ? ['EEVLSIMPLE', 'VF', 'RON', 'VZ', 'IS', 'N', 'CJO', 'VJ', 'M', 'TT', 'BV', 'IBV']
    : bjt ? ['LEVEL', 'EEVLLAB', ...Object.keys(getDescriptor(BJT_TYPE[kind]).parameterSchema).filter((k) => k !== 'bjtModel').map((k) => k.toUpperCase())]
    : ['EEVLLAB', 'LABVT', 'LABK', 'VTO', 'KP', 'LAMBDA', 'CGS', 'CGD'];
  const par = kind === 'SW' ? {vt: 0, vh: 0, ron: 1, roff: 1e6} : kind === 'D' ? {is: DIODE_DEFAULTS.Is, n: DIODE_DEFAULTS.n, cjo: 0, vj: 1, m: 0.5, tt: 0, bv: 0, ibv: 1e-3}
    : bjt ? {is: BJT_DEFAULTS.is, bf: BJT_DEFAULTS.bf, br: BJT_DEFAULTS.br}
    : {vto: 0, kp: 2e-5, lambda: 0, cgs: 0, cgd: 0}, seen = new Set(), ignored = []; // SPICE level 1 defaults (as mosfet-model.js MOSFET_DEFAULTS)
  let levelNote = '';
  for (const tok of t.slice(3)) {
    const m = /^([^=]+)=(.+)$/.exec(tok);
    if (!m) throw {code: 'syntax', message: `Expected PARAM=value in .model, received "${tok}".`, token: tok};
    const key = m[1].toUpperCase();
    if (!allowed.includes(key)) {   // manufacturer models carry many parameters the editor models do not have (RS, VAF, XTI...): they are ignored, and the card says so
      if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw {code: 'unsupported-model-param', message: `Unsupported ${kind} model parameter "${m[1]}" (supported: ${allowed.join(', ')}).`, token: tok};
      if (key === 'LEVEL' && tryNum(m[2]) !== 1) levelNote = `LEVEL=${m[2]} is approximated by the level-1 model`;
      else if (key !== 'LEVEL') ignored.push(key);
      continue;
    }
    if (seen.has(key)) throw {code: 'duplicate-model-param', message: `Duplicate ${kind} model parameter ${key}.`, token: tok};
    seen.add(key);
    const v = tryNum(m[2]);
    if (v === undefined) throw {code: 'invalid-number', message: `Invalid number for ${key}: ${m[2]}`, token: tok};
    if (key === 'LEVEL' && v !== 1) throw {code: 'unsupported-model-param', message: `Unsupported ${kind} model LEVEL=${m[2]} (supported: LEVEL=1).`, token: tok};
    par[key.toLowerCase()] = v;
  }
  if (kind === 'D' && par.eevlsimple !== undefined) {
    if (par.eevlsimple !== 1 || !Number.isFinite(par.vf) || par.vf < 0 || !(par.ron > 0) || seen.size !== (seen.has('VZ') ? 4 : 3) || (par.vz !== undefined && !(par.vz > 0))) throw {code:'unsupported-model-param',message:'EEVLSIMPLE=1 requires VF and RON (and optionally VZ > 0) only.'};
    for (const key of ['is','n','cjo','vj','m','tt','bv','ibv','eevlsimple']) delete par[key];
    if (par.vf === 0 && par.ron === IDEAL_DIODE_RON) { delete par.vf; delete par.ron; par.modelLevel = 'ideal-diode'; } else par.modelLevel = 'simple-diode';
  } else if (kind === 'D' && (seen.has('VF') || seen.has('RON') || seen.has('VZ'))) throw {code:'unsupported-model-param',message:'VF, RON and VZ require EEVLSIMPLE=1.'};
  if (bjt) {
    if(par.eevllab!==undefined && (par.eevllab!==1 || par.level!==undefined || hasGummelPoon(par))) throw {code:'unsupported-model-param',message:'EEVLLAB=1 cannot be combined with LEVEL or Gummel-Poon parameters.'};
    if(par.eevllab===undefined && ['labtemp','labva','labicbo'].some(k=>k in par)) throw {code:'unsupported-model-param',message:'Laboratory parameters require EEVLLAB=1.'};
    par.bjtModel = par.eevllab === 1 ? 'laboratory' : par.level === 1 || hasGummelPoon(par) ? GUMMEL_POON : EBERS_MOLL;
    delete par.level; delete par.eevllab;
  }
  if (kind === 'NMOS' || kind === 'PMOS') {
    if (par.eevllab !== undefined) {
      if (par.eevllab !== 1 || !Number.isFinite(par.labvt) || !(par.labk > 0) || ['VTO','KP','LAMBDA','CGS','CGD'].some(k => seen.has(k))) throw {code:'unsupported-model-param',message:'EEVLLAB=1 requires LABVT and LABK and cannot be combined with MOSFET model parameters.'};
      for (const k of ['vto','kp','lambda','cgs','cgd']) delete par[k];
      par.modelLevel = 'fet-laboratory';
    } else if (seen.has('LABVT') || seen.has('LABK')) throw {code:'unsupported-model-param',message:'Laboratory parameters require EEVLLAB=1.'};
    delete par.eevllab;
  }
  return {name: lc(t[1]), kind, params: par, ignored, levelNote};
}

function parseAnalysis(tokens) {
  const name = tokens[0].toLowerCase();
  const nums = (list) => list.map((s) => { const v = tryNum(s); if (v === undefined) throw {code: 'invalid-number', message: `Invalid number in ${name} card: ${s}`, token: s}; return v; });
  if (name === '.dc') {
    if (tokens.length !== 5 || !/^[VI][A-Za-z0-9_.$:-]*$/i.test(tokens[1])) throw {code: 'syntax', message: 'Expected .dc <V or I source name> <start> <stop> <step>.'};
    const [start, stop, step] = nums(tokens.slice(2));
    try { dcSweepValues({start, stop, step}); } catch (e) { throw {code: 'invalid-analysis', message: e.message}; }
    return {key: 'dc', value: {source: tokens[1], start, stop, step}};
  }
  if (name === '.ac') {
    if (tokens.length !== 5 || !['dec', 'oct', 'lin'].includes(tokens[1].toLowerCase())) throw {code: 'syntax', message: 'Expected .ac dec|oct|lin <points> <fstart> <fstop>.'};
    const [points, fstart, fstop] = nums(tokens.slice(2));
    if (!Number.isSafeInteger(points) || points < 1) throw {code: 'invalid-analysis', message: '.ac point count must be a positive integer.'};
    if (!(fstart > 0) || !(fstop >= fstart)) throw {code: 'invalid-analysis', message: '.ac requires 0 < fstart <= fstop (Hz).'};
    return {key: 'ac', value: {sweep: tokens[1].toLowerCase(), points, fstart, fstop}};
  }
  const tok = tokens.slice(1);
  let uic = false;
  if (tok.length && /^uic$/i.test(tok.at(-1))) { uic = true; tok.pop(); }
  if (tok.length < 2 || tok.length > 4) throw {code: 'syntax', message: 'Expected .tran <tstep> <tstop> [tstart [tmax]] [UIC].'};
  const v = {}, names = ['tstep', 'tstop', 'tstart', 'tmax'];
  nums(tok).forEach((x, i) => { v[names[i]] = x; });
  try { return {key: 'tran', value: validateTran({...v, uic})}; } catch (e) { throw {code: 'invalid-analysis', message: e.message}; }
}

/** Layout directive parsing: returns warnings through D and fills `L`. */
function parseDirectives(dirs, D, reg) {
  const L = {placements: new Map(), order: [], display: new Map(), xfmr: new Map(), params: new Map(), kinds: new Map(), blocks: new Map(), waves: new Map(), probes: new Map(), junctions: [], wires: [], notes: [], drawings: [], present: false};
  const place = (a, line, what) => {
    const [xs, ys, rs] = a, flags = a.slice(3), mirror = flags[0] === 'm', tilt = flags.at(-1) === 't';
    if (a.length < 3 || a.length > 5 || !INT_RE.test(xs) || !INT_RE.test(ys) || !ROT_RE.test(rs) || flags.length !== (mirror ? 1 : 0) + (tilt ? 1 : 0) || !Number.isSafeInteger(+xs) || !Number.isSafeInteger(+ys)) {
      D(line, 'warning', 'bad-layout', `${what}: expected <x> <y> r<0|90|180|270> [m] [t].`); return null;
    }
    return {x: nz(+xs), y: nz(+ys), rot: Number(rs.slice(1)), mirror, tilt};
  };
  const addPlacement = (kind, id, p, line, extra = {}) => {
    if (!p) return;
    const k = lc(id);
    if (L.placements.has(k)) { D(line, 'error', 'duplicate-id', `Duplicate layout line for "${id}".`); return; }
    L.placements.set(k, {kind, id, ...p, ...extra, line}); L.order.push(k);
  };
  for (const d of dirs) {
    const {line, args} = d;
    switch (d.name) {
      case 'pos': L.present = true; if (args.length < 4) D(line, 'warning', 'bad-layout', '@pos: expected <id> <x> <y> r<rot> [m].'); else addPlacement('pos', args[0], place(args.slice(1), line, '@pos'), line); break;
      case 'ground': L.present = true; if (args.length < 4) D(line, 'warning', 'bad-layout', '@ground: expected <id> <x> <y> r<rot> [m].'); else addPlacement('ground', args[0], place(args.slice(1), line, '@ground'), line); break;
      case 'label': L.present = true; if (args.length < 5) D(line, 'warning', 'bad-layout', '@label: expected <id> <name> <x> <y> r<rot> [m].'); else addPlacement('label', args[0], place(args.slice(2), line, '@label'), line, {name: args[1]}); break;
      case 'note': {
        L.present = true;
        const validLength = args.length === 6 || args.length === 7;
        const text = validLength ? decodeNoteText(args[5]) : null, size = Number(args[4]);
        const syntax = '@note: expected <id> <x> <y> r<rot> <size 8-96> <text> [encoded style].';
        const pl = validLength ? place(args.slice(1, 4), line, '@note') : null;
        if (!validLength || !text || !/^[A-Za-z][A-Za-z0-9_]*$/.test(args[0]) || !(size >= 8 && size <= 96)) {
          D(line, 'warning', 'bad-layout', syntax);
          break;
        }
        if (!pl) break;
        let style = {width: 0, fontFamily: 'system-ui', color: 'currentColor', bold: false, italic: false, underline: false, align: 'left', groupId: '', behind: false, mirror: false, role: 'none'};
        try {
          if (args.length === 7) {
            const extra = JSON.parse(decodeURIComponent(args[6]));
            if (!extra || typeof extra !== 'object' || Array.isArray(extra) || Object.keys(extra).some((k) => !['width', 'fontFamily', 'color', 'bold', 'italic', 'underline', 'align', 'groupId', 'behind', 'mirror', 'role'].includes(k)) || (extra.mirror !== undefined && typeof extra.mirror !== 'boolean')) throw Error('Invalid note style');
            style = {...style, ...extra};
          }
          resolveParams(reg.getType('note'), {text: text ?? '', size, width: style.width, fontFamily: style.fontFamily, color: style.color, bold:style.bold, italic:style.italic, underline:style.underline, align:style.align, groupId:style.groupId, behind:style.behind, role:style.role});
        } catch { D(line, 'error', 'bad-layout', syntax); break; }
        if (L.notes.some((n) => lc(n.id) === lc(args[0]))) D(line, 'error', 'duplicate-id', `Duplicate layout line for "${args[0]}".`);
        else if (style.role !== 'none' && L.notes.some((n) => n.role === style.role)) D(line, 'warning', 'duplicate-script', `Only one ${style.role === 'init' ? 'initial' : 'final'} script is allowed per circuit: the first one is kept and "${args[0]}" is ignored.`);
        else L.notes.push({id: args[0], x: pl.x, y: pl.y, rot: pl.rot, size, text, ...style, line});
        break;
      }
      case 'drawing': {
        L.present = true;
        const syntax = '@drawing: expected <id> <x> <y> r<rot> [m] <encoded drawing parameters>.';
        if (args.length < 5 || args.length > 6) { D(line, 'error', 'bad-layout', syntax); break; }
        const p = place(args.slice(1, -1), line, '@drawing');
        if (!p) { D(line, 'error', 'bad-layout', syntax); break; }
        const [id] = args;
        try {
          checkComponentId(id);
          const descriptor = reg.getType('drawing');
          const params = resolveParams(descriptor, JSON.parse(decodeURIComponent(args.at(-1))));
          const component = {id, type: 'drawing', domainId: descriptor.domainId,
            position: {x: p.x, y: p.y}, rotation: p.rot, mirror: p.mirror, ...(p.tilt ? {tilt: true} : {}), params};
          L.drawings.push({component, line});
        } catch {
          D(line, 'error', 'bad-layout', syntax);
        }
        break;
      }
      case 'kind': {   // `* @kind <id> <type> [style=circle]`: a V / R card that is really a grounded source or a meter
        L.present = true;
        const kv = Object.fromEntries(args.slice(2).map((a) => a.split('=')));
        const meter = args[1] === 'voltmeter', amm = args[1] === 'ammeter', ctl = CONTROLLED_SOURCE_TYPES.includes(args[1]), sw = args[1] === 'switch', op = args[1] === 'opamp_no_power', ig = SUBCKT_DEVICE_TYPES.includes(args[1]);
        const vm = meter ? voltmeterKindParams(kv) : amm ? ammeterKindParams(kv) : ctl ? controlledKindParams(kv) : sw ? switchKindParams(kv) : op ? opampKindParams(kv) : null;
        if (vm?.error) D(line, 'warning', 'bad-layout', `@kind ${args[0]} ${args[1]}: ${vm.error}.`);
        else if (args.length < 2 || !KIND_TYPES.includes(args[1]) || (!vm && kv.style !== undefined && !VGND_STYLES.includes(kv.style))) D(line, 'warning', 'bad-layout', `@kind: expected <id> ${KIND_TYPES.join('|')} [style=${VGND_STYLES.join('|')}].`);
        else L.kinds.set(lc(args[0]), meter ? {type: 'voltmeter', meter: vm.params, line} : amm ? {type: 'ammeter', amm: vm.params, line} : ctl ? {type: args[1], id: args[0], ctl: vm.params, line} : sw ? {type: 'switch', sw: vm.params, line} : op ? {type: 'opamp_no_power', id: args[0], op: vm.params, line} : ig ? {type: args[1], id: args[0], line} : {type: args[1], style: kv.style, line});
        break;
      }
      case 'block': {   // `* @block <id> <type> key=value ...`: the E VALUE card <id> is that Math functions / Logic block (checked against the card later)
        L.present = true;
        const b = parseBlockLayout(args, (type) => getDescriptor(type)?.parameterSchema);
        if (b.error) D(line, 'warning', 'bad-layout', b.error);
        else if (L.blocks.has(lc(b.id))) D(line, 'error', 'duplicate-id', `Duplicate @block line for "${b.id}".`);
        else L.blocks.set(lc(b.id), {type: b.type, params: b.params, line, used: false});
        break;
      }
      case 'xfmr': {   // `* @xfmr <id> windings=N [mode=leakage <numbers>] [invert=1]`: a transformer made with several windings, the leakage / magnetizing mode or inverted polarity
        L.present = true;
        const kv = Object.fromEntries(args.slice(1).map((a) => a.split('=')).filter((x) => x.length === 2));
        const N = Number(kv.windings), num = {};
        let ok = Number.isInteger(N) && N >= 2 && N <= 6 && (kv.mode === undefined || ['leakage', 'coupled'].includes(kv.mode)) && (kv.invert === undefined || (N === 2 && ['0', '1'].includes(kv.invert))) && (kv.dots === undefined || ['0', '1'].includes(kv.dots)) && (kv.core === undefined || (N === 2 && ['bars', 'z'].includes(kv.core)));
        if (ok && kv.mode === 'leakage') for (const k of xfmrKeys(N)) { num[k] = tryNum(kv[k]); if (num[k] === undefined) ok = false; }
        if (!ok) D(line, 'warning', 'bad-layout', '@xfmr: expected <id> windings=<2-6> [mode=leakage r1=.. ll1=.. n1=.. .. lm=..] [invert=1] [dots=0] [core=z].');
        else L.xfmr.set(lc(args[0]), {N, mode: kv.mode === 'leakage' ? 'leakage' : 'coupled', invert: kv.invert === '1', dots: kv.dots !== '0', core: kv.core === 'z' ? 'z' : 'bars', num, line});
        break;
      }
      case 'display': {
        L.present = true;
        const disp = {};
        let ok = args.length >= 2;
        for (const a of args.slice(1)) {
          const m = /^(name|value)=([01])$/.exec(a), ps = /^pos=(right|left|top|bottom)$/.exec(a), sh = /^show=([A-Za-z][A-Za-z0-9_]*(?:,[A-Za-z][A-Za-z0-9_]*)*)$/.exec(a), tx = /^text=(\S+)$/.exec(a);
          if (tx) { const v = decodeNoteText(tx[1]); if (v && v.length <= DISPLAY_TEXT_MAX) disp.text = v; else ok = false; } else if (m) disp[m[1]] = m[2] === '1'; else if (ps) disp.pos = ps[1]; else if (sh) disp.params = Object.fromEntries(sh[1].split(',').map((k) => [k, true])); else ok = false;
        }
        if (!ok) D(line, 'warning', 'bad-layout', '@display: expected <id> name=0|1 value=0|1 show=<param>,<param> pos=right|left|top|bottom text=<texto>.'); else L.display.set(lc(args[0]), disp);
        break;
      }
      case 'wave': {   // `* @wave <id> steps trans=<t>` (PWL card) or `<id> square|triangle|sawtooth [duty=<d>]` (PULSE card): the source was made in that mode
        L.present = true;
        const kind = (args[1] ?? '').toLowerCase();
        if (kind === 'noise') {   // `* @wave <id> noise vo=<v> sigma=<v> ts=<t> dur=<t> seed=<n>` (PWL card with the samples)
          const kvs = Object.fromEntries(args.slice(2).map((a) => a.match(/^(vo|sigma|ts|dur|seed)=(\S+)$/)).filter(Boolean).map((m) => [m[1], tryNum(m[2])]));
          if (args.length !== 2 + NOISE_KEYS.length || NOISE_KEYS.some((k) => !(k in kvs) || kvs[k] === undefined)) D(line, 'warning', 'bad-layout', '@wave: expected <id> noise vo=<v> sigma=<v> ts=<t> dur=<t> seed=<n>.');
          else L.waves.set(lc(args[0]), {kind, kv: kvs, line});
          break;
        }
        const kv = args[2]?.match(/^(trans|duty)=(\S+)$/), val = kv ? tryNum(kv[2]) : undefined;
        const ok = (kind === 'steps' && args.length === 3 && kv?.[1] === 'trans' && val > 0) || (kind === 'square' && args.length === 3 && kv?.[1] === 'duty' && val > 0 && val < 1) || (['triangle', 'sawtooth'].includes(kind) && args.length === 2);
        if (!ok) D(line, 'warning', 'bad-layout', '@wave: expected <id> steps trans=<time> | square duty=<d> | triangle | sawtooth | noise vo=.. sigma=.. ts=.. dur=.. seed=...'); else L.waves.set(lc(args[0]), {kind, value: val, line});
        break;
      }
      case 'probe': {   // `* @probe <id> v i p`: measurement flags of a component or net label (not a layout: it does not make the text authoritative)
        const flags = args.slice(1).map((a) => a.toLowerCase());
        if (args.length < 2 || flags.some((f) => !PROBE_KEYS.some(([k]) => k === f))) D(line, 'warning', 'bad-layout', '@probe: expected <id> v|i|p ...'); else L.probes.set(lc(args[0]), new Set(flags));
        break;
      }
      case 'params': {
        L.present = true;
        const kv = {};
        let ok = args.length >= 2;
        for (const a of args.slice(1)) { const m = /^([A-Za-z][A-Za-z0-9_]*)=(\S+)$/.exec(a); if (m) kv[m[1]] = m[2]; else ok = false; }
        if (!ok) D(line, 'warning', 'bad-layout', '@params: expected <id> name=value ...'); else L.params.set(lc(args[0]), {kv, line});
        break;
      }
      case 'junction':
        L.present = true;
        if (args.length !== 3 || !INT_RE.test(args[1]) || !INT_RE.test(args[2])) D(line, 'warning', 'bad-layout', '@junction: expected <id> <x> <y>.');
        else L.junctions.push({id: args[0], position: {x: nz(+args[1]), y: nz(+args[2])}, line});
        break;
      case 'wire': {
        L.present = true;
        const coords = args.slice(3);
        if (args.length < 7 || coords.length % 2 || !coords.every((c) => INT_RE.test(c))) { D(line, 'warning', 'bad-layout', '@wire: expected <id> <from> <to> <x1> <y1> ... <xn> <yn>.'); break; }
        const pts = []; for (let i = 0; i < coords.length; i += 2) pts.push({x: nz(+coords[i]), y: nz(+coords[i + 1])});
        L.wires.push({id: args[0], from: args[1], to: args[2], pts, line});
        break;
      }
      default: D(line, 'warning', 'unknown-layout', `Unknown layout comment @${d.name}.`);
    }
  }
  return L;
}

/* ---------------- Latch / Flip-flop instances ---------------- */

/**
 * Sequential blocks (analog-sequential.js) BEFORE the subcircuits are expanded: an `X` card described by `* @block <X> logic_latch|logic_flipflop`
 * whose subcircuit is, card by card, the one generated for those parameters becomes that block (taken out of the cards, so it is not
 * flattened); its `.subckt` definition stays in the cards, unused, and the block writes it again. Anything else stays an ordinary `X`
 * (expanded into its cards, simulated as written) with a `block-mismatch` warning. Returns {cards, recs, diagnostics:[args of D]}.
 */
function takeSequentialBlocks(cards, L) {
  const diagnostics = [], recs = [], defs = new Map(), keep = [];
  for (let i = 0; i < cards.length; i++) {   // top-level definitions: name -> card texts from .subckt to .ends (nested ones included)
    const w = splitTokens(cards[i].text);
    if (lc(w[0] ?? '') !== '.subckt' || !w[1]) continue;
    const body = [cards[i].text];
    for (let j = i + 1, depth = 1; j < cards.length && depth > 0; j++) {
      const h = lc(splitTokens(cards[j].text)[0] ?? '');
      if (h === '.subckt') depth++; else if (h === '.ends') depth--;
      body.push(cards[j].text);
    }
    if (!defs.has(lc(w[1]))) defs.set(lc(w[1]), body);
  }
  for (const card of cards) {
    const w = splitTokens(card.text), head = w[0] ?? '', meta = /^x/i.test(head) ? L.blocks.get(lc(head)) : null;
    if (!meta || !(isSequentialType(meta.type) || isPowerControllerType(meta.type) || isSubcktBlockType(meta.type))) { keep.push(card); continue; }
    meta.used = true;
    let reason = null, m = null;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(head) || head.includes('__')) reason = `invalid element name "${head}"`;
    else if (!isSubcktBlockType(meta.type) && w.slice(1).some((t) => t.includes('='))) reason = 'the instance passes parameters; the generated subcircuit has none';
    else if (!validateParams(meta.type, meta.params).ok) reason = 'the @block parameters are invalid';
    else if (!isSubcktBlockType(meta.type) && w.slice(1, -1).some((n) => !NODE_RE.test(n))) reason = 'invalid node name';
    else { const defOf = (name) => defs.get(lc(name)) ?? null; m = isSubcktBlockType(meta.type) ? matchSubcktBlockInstance(meta.params, w, defOf) : isPowerControllerType(meta.type) ? matchPowerControllerInstance(meta.params, w, defOf) : matchSequentialInstance(meta.type, meta.params, w, defOf); if (m.reason) reason = m.reason; else if (isSubcktBlockType(meta.type) && m.nodes.some((n) => !NODE_RE.test(n))) reason = 'invalid node name'; }
    if (reason) { diagnostics.push([meta.line, 'warning', 'block-mismatch', `${head}: the instance is not the ${meta.type} block described by @block (${reason}); it is expanded and imported as the cards of its subcircuit.`]); keep.push(card); continue; }
    if (m.q0Adopted) diagnostics.push([meta.line, 'warning', 'block-mismatch', `${head}: @block gives q0=${meta.params.q0 ?? 'low'} but the .nodeset of the subcircuit sets q0=${m.q0Adopted}; the text wins.`]);
    recs.push({id: head, type: meta.type, kind: 'card', line: card.line, params: m.params, nodes: m.nodes.map((n) => (n === '0' ? '0' : lc(n))), spelling: m.nodes});
  }
  return {cards: keep, recs, diagnostics};
}

/* ---------------- op-amp instances ---------------- */

/**
 * Op-amps of level 1 / 2 BEFORE the subcircuits are expanded: an `X<id> inp inn vcc vee out EEVL_OPAMP Aol= GBW= SR= Vsat= Rout=` card described by
 * `* @kind <id> opamp_no_power level= supply=` becomes that component (kept whole, not flattened). With `supply=none` the cards `V<id>_vp` / `V<id>_vn` on
 * its rail nodes are its V+ and V-. Anything else stays an ordinary instance. Returns {cards, recs}.
 */
function takeOpamps(cards, L) {
  const kinds = [...L.kinds.values()].filter((k) => k.type === 'opamp_no_power');
  if (!kinds.length) return {cards, recs: [], diagnostics: []};
  const recs = [], taken = new Set(), diagnostics = [];
  for (const card of cards) {
    const w = splitTokens(card.text), head = w[0] ?? '';
    if (!/^x/i.test(head) || !['eevl_opamp', 'eevl_opamp3'].includes(lc(w[6] ?? ''))) continue;
    const kd = kinds.find((k) => lc(opampCardName(k.id)) === lc(head));
    if (!kd || w.slice(1, 6).some((n) => !NODE_RE.test(n))) continue;
    const params = {...kd.op}, pv = Object.fromEntries(w.slice(7).map((t) => t.split('=')).map(([k, v]) => [lc(k), tryNum(v)]));
    if (pv.aol !== undefined) params.gain = pv.aol;
    if (pv.gbw !== undefined) params.gbw = pv.gbw;
    if (pv.rout !== undefined) params.rout = pv.rout;
    if (params.modelLevel === 'detailed-opamp') { for (const [k, key] of [['sr', 'sr'], ['vos', 'vos'], ['ib', 'ib'], ['rin', 'rin'], ['cmrr', 'cmrr']]) if (pv[k] !== undefined) params[key] = pv[k]; }
    let [inp, inn, vcc, vee, out] = w.slice(1, 6);
    if (params.supply === 'none') {   // the rails are driven by V<id>_vp / V<id>_vn: absorbed as vplus / vminus
      const find = (suffix, node) => cards.find((c) => { const t = splitTokens(c.text); return lc(t[0] ?? '') === lc(`V${kd.id}_${suffix}`) && t[1] === node && t[2] === '0' && lc(t[3] ?? '') === 'dc' && tryNum(t[4]) !== undefined; });
      const vp = find('vp', vcc), vn = find('vn', vee);
      if (!vp || !vn) { diagnostics.push([kd.line, 'warning', 'bad-layout', `@kind ${kd.id}: supply=none needs the cards V${kd.id}_vp and V${kd.id}_vn on the rail nodes; the op-amp is imported with the supply pins.`]); params.supply = 'pins'; }
      else { params.vplus = tryNum(splitTokens(vp.text)[4]); params.vminus = tryNum(splitTokens(vn.text)[4]); taken.add(vp); taken.add(vn); }
    }
    taken.add(card);
    const nodes = params.supply === 'pins' ? [out, inp, inn, vcc, vee] : [out, inp, inn];
    recs.push({id: kd.id, type: 'opamp_no_power', kind: 'card', line: card.line, params, nodes: nodes.map((n) => (n === '0' ? '0' : lc(n))), spelling: nodes});
  }
  return {cards: cards.filter((c) => !taken.has(c)), recs, diagnostics};
}

/**
 * IGBTs and detailed MOSFETs BEFORE the subcircuits are expanded: an `X<id> n1 n2 n3 EEVL_IGBT[3] | EEVL_NMOS3 | EEVL_PMOS3 key=value ...` card described by
 * `* @kind <id> <type>` becomes that component (kept whole, not flattened). Anything else stays an ordinary instance. Returns {cards, recs}.
 */
function takeIgbts(cards, L) {
  const kinds = [...L.kinds.values()].filter((k) => SUBCKT_DEVICE_TYPES.includes(k.type));
  if (!kinds.length) return {cards, recs: []};
  const recs = [], taken = new Set();
  for (const card of cards) {
    const w = splitTokens(card.text), head = w[0] ?? '', dev = SUBCKT_DEVICES[lc(w[4] ?? '')];
    if (!/^x/i.test(head) || !dev) continue;
    const kd = kinds.find((k) => lc(opampCardName(k.id)) === lc(head) && k.type === dev.type);
    if (!kd || w.slice(1, 4).some((n) => !NODE_RE.test(n))) continue;
    const pv = Object.fromEntries(w.slice(5).map((t) => t.split('=')).map(([k, v]) => [lc(k), tryNum(v)])), params = {};
    for (const [from, to] of Object.entries(dev.keys)) if (pv[from] !== undefined) params[to] = pv[from];
    if (dev.level !== 'basic' || dev.type === 'igbt') params.modelLevel = dev.level;
    const nodes = w.slice(1, 4);
    taken.add(card);
    recs.push({id: kd.id, type: dev.type, kind: 'card', line: card.line, params, nodes: nodes.map((n) => (n === '0' ? '0' : lc(n))), spelling: nodes});
  }
  return {cards: cards.filter((c) => !taken.has(c)), recs};
}

/* ---------------- geometry helpers ---------------- */

const rectOverlap = (a, b, m) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
/** Local symbol box of an analog type (origin = position). */
function localBox(reg, type, params) {
  const d = getDescriptor(type);
  if (d?.netlist?.kind === 'label') return {x: 0, y: -10, w: 60, h: 20};
  if (isSubcktBlockType(type)) return subcktBlockLocalBox(params ?? {});   // black box: grows with its pins
  if (isPowerControllerType(type)) return powerControllerLocalBox(params ?? {});   // controller: grows with its pins
  if (isSequentialType(type)) return sequentialLocalBox(type, params ?? {});   // Latch / Flip-flop: grows with the rows and PRE / CLR
  if (d?.netlist?.block) return blockLocalBox(type, params ?? {});
  // the shared drawings' boxes (meter-symbols.js, controlled-source-symbols.js) hold upright texts and are rounded to 0.1 px; the layout routes wires
  // along the boxes, so they are widened to whole pixels (a fractional box gave wire vertices off the grid: a named voltmeter with a card on its node)
  const whole = (b) => { const x = Math.floor(b.x), y = Math.floor(b.y); return {x, y, w: Math.ceil(b.x + b.w) - x, h: Math.ceil(b.y + b.h) - y}; };
  if (d?.symbol?.renderer === 'ammeter') return whole(ammeterSymbol({...defaultParams(type), ...(params ?? {})}).bbox);
  if (d?.symbol?.renderer === 'voltmeter') return whole(voltmeterSymbol({...defaultParams(type), ...(params ?? {})}).bbox);
  if (d?.symbol?.renderer === 'controlled') return whole(controlledSourceSymbol(type, {...defaultParams(type), ...(params ?? {})}).bbox);   // the shared drawing's box, with the gain as drawn
  if (d?.symbol?.width) return {x: 0, y: 0, w: d.symbol.width, h: d.symbol.height};
  if (d?.symbol?.bbox) return {...d.symbol.bbox};
  const xs = reg.getType(type).ports.map((p) => p.offset.x), ys = reg.getType(type).ports.map((p) => p.offset.y);
  return {x: Math.min(...xs) - 10, y: Math.min(...ys) - 10, w: Math.max(...xs) - Math.min(...xs) + 20, h: Math.max(...ys) - Math.min(...ys) + 20};
}
/** Box and ports of a type under (rotation, mirror), relative to the position. */
function shapeOf(reg, type, rotation, mirror, params) {
  const b = localBox(reg, type, params), O = {x: 0, y: 0};
  const cs = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => transformPoint({x, y}, rotation, mirror, O));
  const x0 = Math.min(...cs.map((p) => p.x)), y0 = Math.min(...cs.map((p) => p.y));
  return {box: {x: x0, y: y0, w: Math.max(...cs.map((p) => p.x)) - x0, h: Math.max(...cs.map((p) => p.y)) - y0},
    ports: descriptorPorts(reg.getType(type), params).map((p) => ({id: p.id, off: transformPoint(p.offset, rotation, mirror, O), dir: transformVector(localPortDir(reg.getType(type), p), rotation, mirror)})),
    body: bodyRect(reg, type, rotation, mirror, params)};
}
/** Box of what is drawn of a type (its symbol body, else the whole box) under (rotation, mirror), relative to the position. */
function bodyRect(reg, type, rotation, mirror, params) {
  const d = getDescriptor(type), b = d?.symbol?.body;
  if (!b || d.netlist?.kind === 'label') return null;
  const cs = [[b.x1, b.y1], [b.x2, b.y1], [b.x1, b.y2], [b.x2, b.y2]].map(([x, y]) => transformPoint({x, y}, rotation, mirror, {x: 0, y: 0}));
  const x0 = Math.min(...cs.map((q) => q.x)), y0 = Math.min(...cs.map((q) => q.y));
  void params; void reg;
  return {x: x0, y: y0, w: Math.max(...cs.map((q) => q.x)) - x0, h: Math.max(...cs.map((q) => q.y)) - y0};
}
const boxOf = (reg, c) => { const s = shapeOf(reg, c.type, c.rotation, c.mirror, c.params).box; return {x: s.x + c.position.x, y: s.y + c.position.y, w: s.w, h: s.h}; };
/** Absolute box of what is DRAWN of a component (the symbol's body when its descriptor has one, else its whole box): wires keep clear of it. */
export function symbolBodyBox(reg, c) {
  const r = bodyRect(reg, c.type, c.rotation ?? 0, !!c.mirror, c.params);
  return r ? {x: r.x + c.position.x, y: r.y + c.position.y, w: r.w, h: r.h} : boxOf(reg, c);
}
const schematicComponents = (W) => W.comps.filter((c) => !isDrawingType(c.type));
const inset = (b) => ({x: b.x + 2, y: b.y + 2, width: Math.max(b.w - 4, 1), height: Math.max(b.h - 4, 1)});
const sgn = Math.sign;
const onSegment = (p, a, b) => (a.x === b.x ? p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y) : a.y === b.y && p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x));
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const snap10 = (v) => Math.floor(v / 10 + 0.5) * 10;

/* ---------------- working document ---------------- */

const stateOf = (W) => ({version: FORMAT_VERSION, domain: ANALOG_DOMAIN_ID, components: W.comps, junctions: W.junctions, wires: W.wires, meta: W.meta, counters: W.counters});
const wirePts = (W, w) => [endpointPosition(stateOf(W), W.reg, w.from), ...w.vertices, endpointPosition(stateOf(W), W.reg, w.to)];
const nodeEnd = (e) => e.componentId !== undefined ? `${e.componentId}.${e.portId}` : e.junctionId;
function newId(W, kind, prefix) {
  const st = stateOf(W);
  let r = nextId(st, kind, prefix);
  const taken = (id) => kind === 'component' && W.comps.some((c) => lc(c.id) === lc(id));
  while (taken(r.id)) { st.counters = {...st.counters, component: {...st.counters.component, [prefix]: r.n}}; r = nextId(st, kind, prefix); }
  if (kind === 'component') W.counters = {...W.counters, component: {...W.counters.component, [prefix]: r.n}};
  else W.counters = {...W.counters, [kind]: r.n};
  return r.id;
}
function addComponent(W, type, position, rotation, params = {}) {
  const d = W.reg.getType(type);
  const id = newId(W, 'component', d.prefix);
  const c = {id, type, domainId: d.domainId, position: {x: position.x, y: position.y}, rotation, mirror: false, params: resolveParams(d, params)};
  W.comps.push(c); W.rec.set(id, {id, kind: getDescriptor(type).netlist.kind, auto: true});
  return c;
}
/** The route addWire would draw between two points (lead directions = pin axes, null for a pin that is already a node); extra: more obstacles. */
function planRoute(W, a, b, startDir, endDir, extra = []) {
  // drawn bodies, grown by TOUCH px: a wire along the edge of a capacitor reads as attached to its plates (the inset boxes below let it by);
  // the lead segment of the component the wire starts / ends at is exempt
  const bodies = schematicComponents(W).map((c) => {
    const bx = symbolBodyBox(W.reg, c), ps = portsOf(W.reg, c).map((q) => q.position);
    return {r: {x0: bx.x - TOUCH, y0: bx.y - TOUCH, x1: bx.x + bx.w + TOUCH, y1: bx.y + bx.h + TOUCH}, skipFirst: ps.some((q) => samePoint(q, a)), skipLast: ps.some((q) => samePoint(q, b))};
  });
  return routeOrthogonal(a, b, {obstacles: [...schematicComponents(W).map((c) => inset(boxOf(W.reg, c))), ...extra], existingWires: W.wires.map((w) => wirePts(W, w)), startDir, endDir, leadSlack: 2,
    bodies, crossCost: CROSS_COST,
    avoidPoints: W.comps.flatMap((c) => portsOf(W.reg, c).map((q) => q.position)).filter((q) => !samePoint(q, a) && !samePoint(q, b))});
}
/** True when `pt` lies on a wire (ends included): a new pin there would read as joined to it, and coincident wire ends join nets. */
const onAnyWire = (W, pt) => W.wires.some((w) => { const p = wirePts(W, w); return p.some((q, i) => i > 0 && (p[i - 1].x === q.x ? pt.x === q.x && pt.y >= Math.min(p[i - 1].y, q.y) && pt.y <= Math.max(p[i - 1].y, q.y) : pt.y === q.y && pt.x >= Math.min(p[i - 1].x, q.x) && pt.x <= Math.max(p[i - 1].x, q.x))); });
/** True when a wire already drawn runs through (or along, within TOUCH px of) the box of a symbol about to be placed; wires of `pin` itself are not counted. */
function bodyOnWire(W, box, pin) {
  const r = {x0: box.x - TOUCH, y0: box.y - TOUCH, x1: box.x + box.w + TOUCH, y1: box.y + box.h + TOUCH};
  return W.wires.some((w) => {
    if ([w.from, w.to].some((e) => pin && e.componentId === pin.c.id && e.portId === pin.portId)) return false;
    const p = wirePts(W, w);
    return p.some((q, i) => i > 0 && segmentInRect(p[i - 1], q, r));
  });
}
const bendsOf = (pts) => Math.max(0, pts.length - 2);
/** Cost of a planned wire: bends, length, crossings of existing wires, foreign pins and body edges it runs over. */
function routeCost(W, pts, ctx = null) {
  const wires = ctx?.wires ?? W.wires.map((w) => wirePts(W, w)), pins = ctx?.pins ?? W.comps.flatMap((c) => portsOf(W.reg, c).map((q) => q.position));
  const bodies = ctx?.bodies ?? [];
  let cost = bendsOf(pts) * 100;
  for (let i = 1; i < pts.length; i++) {
    cost += dist(pts[i], pts[i - 1]);
    for (const b of bodies) if (!((i === 1 && b.ports.some((q) => samePoint(q, pts[0]))) || (i === pts.length - 1 && b.ports.some((q) => samePoint(q, pts.at(-1))))) && segmentInRect(pts[i - 1], pts[i], b.r)) cost += 1000;
    for (const wp of wires) for (let j = 1; j < wp.length; j++) if (crossPoint(pts[i - 1], pts[i], wp[j - 1], wp[j])) cost += 70;
    for (const q of pins) if (!samePoint(q, pts[0]) && !samePoint(q, pts.at(-1)) && onSegment(q, pts[i - 1], pts[i])) cost += 700;
  }
  return cost;
}
function addWire(W, from, to) {
  const a = endpointPosition(stateOf(W), W.reg, from), b = endpointPosition(stateOf(W), W.reg, to);
  const pa = from.componentId ? portsOf(W.reg, W.comps.find((c) => c.id === from.componentId)).find((p) => p.id === from.portId) : null;
  const pb = to.componentId ? portsOf(W.reg, W.comps.find((c) => c.id === to.componentId)).find((p) => p.id === to.portId) : null;
  // A pin that already carries a wire is a node: the new branch may leave it along any axis. Forcing the pin axis made the branch
  // run along the first wire and step sideways, so the junction dot sat off the visible corner (Zener example: R1.b -> R2.a).
  const used = (e) => e.componentId !== undefined && W.wires.some((w) => [w.from, w.to].some((x) => x.componentId === e.componentId && x.portId === e.portId));
  const {points} = planRoute(W, a, b, used(from) ? null : pa?.dir, used(to) ? null : pb?.dir);
  const id = newId(W, 'wire', WIRE_PREFIX);
  (W.autoWires ??= new Set()).add(id);
  W.wires.push({id, from, to, vertices: points.slice(1, -1).map((p) => ({x: p.x, y: p.y}))});
  return id;
}

/** Group key of a port (node name, '0' ground) or null when neutral. Labels only count when their name is a node used by a card (or "0"). */
function groupOf(W, c, portId) {
  const r = W.rec.get(c.id);
  if (r.kind === 'ground') return '0';
  if (r.kind === 'label') { const k = lc(c.params.name); return k === '0' || W.nodeNames.has(k) ? k : null; }
  if (r.kind === 'card') return r.nodes[componentPorts(W.reg, c).findIndex((p) => p.id === portId)];
  return null;
}
/** Port clusters: union over wires/junctions/coincidence (computeNets) and same-named labels. */
function clusters(W) {
  const parent = new Map();
  const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(k) !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const ports = [];
  for (const c of W.comps) for (const p of componentPorts(W.reg, c)) { const k = `${c.id}.${p.id}`; parent.set(k, k); ports.push({key: k, c, portId: p.id}); }
  for (const n of computeNets(stateOf(W), W.reg)) for (let i = 1; i < n.ports.length; i++) union(`${n.ports[0].componentId}.${n.ports[0].portId}`, `${n.ports[i].componentId}.${n.ports[i].portId}`);
  const byName = new Map();
  for (const c of W.comps) if (W.rec.get(c.id).kind === 'label') { const k = lc(c.params.name), key = `${c.id}.p`; if (byName.has(k)) union(byName.get(k), key); else byName.set(k, key); }
  return {find, ports};
}

/** Remove dead ends and merge degree-2 junctions among `queue` (junction ids touched by a removal). */
function tidy(W, queue) {
  const q = [...queue];
  while (q.length) {
    const jid = q.shift(), j = W.junctions.find((x) => x.id === jid);
    if (!j) continue;
    const inc = W.wires.filter((w) => w.from.junctionId === jid || w.to.junctionId === jid);
    const deg = inc.reduce((n, w) => n + (w.from.junctionId === jid) + (w.to.junctionId === jid), 0);
    if (deg === 0) { W.junctions = W.junctions.filter((x) => x !== j); continue; }
    if (deg === 1) {
      const w = inc[0], other = w.from.junctionId === jid ? w.to : w.from;
      W.wires = W.wires.filter((x) => x !== w); W.junctions = W.junctions.filter((x) => x !== j);
      if (other.junctionId !== undefined) q.push(other.junctionId);
      continue;
    }
    if (deg === 2 && inc.length === 2) {
      const [w1, w2] = inc, p1 = wirePts(W, w1), p2 = wirePts(W, w2);
      const in1 = w1.to.junctionId === jid, in2 = w2.from.junctionId === jid;
      const a = in1 ? w1.from : w1.to, b = in2 ? w2.to : w2.from;
      const ka = nodeEnd(a), kb = nodeEnd(b);
      if (ka === kb && ka !== undefined) continue;
      const left = in1 ? p1.slice(0, -1) : p1.slice(1).reverse(), right = in2 ? p2.slice(1) : p2.slice(0, -1).reverse();
      const pts = simplifyPath([...left, {...j.position}, ...right]);
      W.junctions = W.junctions.filter((x) => x !== j);
      W.wires = W.wires.filter((w) => w !== w2).map((w) => w === w1 ? {id: w1.id, from: a, to: b, vertices: pts.slice(1, -1)} : w);
    }
  }
}

/** Free-space search: best (lowest cost) non-overlapping placement of `type` around `center`. Returns {position,rotation} or null. */
function searchSpot(W, type, {center, cost, rotations = [0, 90, 180, 270], exclude = null, margin = PLACE_MARGIN, radius = PLACE_RADIUS, params = null}) {
  const others = schematicComponents(W).filter((c) => c.id !== exclude).map((c) => boxOf(W.reg, c));
  let best = null, bestCost = Infinity;
  for (const rot of rotations) {
    const sh = shapeOf(W.reg, type, rot, false, params);
    for (let dy = -radius; dy <= radius; dy += 10) for (let dx = -radius; dx <= radius; dx += 10) {
      const pos = {x: center.x + dx, y: center.y + dy};
      const b = {x: sh.box.x + pos.x, y: sh.box.y + pos.y, w: sh.box.w, h: sh.box.h};
      if (others.some((o) => rectOverlap(b, o, margin))) continue;
      const c = cost(pos, sh);
      if (c < bestCost) { bestCost = c; best = {position: pos, rotation: rot}; }
    }
  }
  return best;
}
/** Where a new unanchored component goes: right of everything, top aligned (or (100,100) on an empty sheet). */
function freeTarget(W) {
  const boxes = schematicComponents(W).map((c) => boxOf(W.reg, c));
  if (!boxes.length) return {x: 100, y: 100};
  return {x: Math.ceil((Math.max(...boxes.map((b) => b.x + b.w)) + 60) / 10) * 10, y: snap10(Math.min(...boxes.map((b) => b.y)))};
}

/* ---------------- value comparison (keep previous values within the formatter tolerance) ---------------- */

function sameValue(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return close(a, b);
  if (typeof a === 'string' && typeof b === 'string') {
    const x = a.split(/\s+/).filter(Boolean), y = b.split(/\s+/).filter(Boolean);
    if (x.length === y.length && x.length && x.every((t, i) => { const p = tryNum(t), q = tryNum(y[i]); return p !== undefined && q !== undefined && close(p, q); })) return true;
  }
  return false;
}
const jsonSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------------- user node names (keepNodeNames) ---------------- */

/** Why a V / R card cannot become the `@kind` type (null when it can). */
function kindConflict(rec, kd, letter, to, head) {
  if (letter !== to.netlist.letter) return `the card letter is ${letter}, not ${to.netlist.letter}`;
  if (!validDesignator(kd.type, head)) return `the name must start with ${to.netlist.prefix}`;
  const single = kd.meter ? voltmeterTraits(kd.meter).grounded : to.ports.length === 1;
  if (single && (rec.nodes[1] !== '0' || rec.nodes[0] === '0')) return 'the second node must be 0 (ground) and the first one must not be';
  if (to.netlist.meter === 'amp' && !(rec.params.mode === 'dc' && rec.params.dc === 0)) return 'an ammeter is a 0 V DC source';
  if (to.netlist.meter === 'volt' && !(Math.abs((rec.params.value ?? 0) - METER_RESISTANCE) <= 1e-9 * METER_RESISTANCE)) return `a voltmeter is a ${formatSpiceNumber(METER_RESISTANCE)} ohm resistor`;
  return null;
}
/** True for node names the user chose: not ground (`0`) and not the automatic pattern N<digits>. */
export const isUserNodeName = (name) => name !== '0' && !/^n\d+$/i.test(name);
const isUserNode = isUserNodeName;

/** Ports of a node ordered to carry its label: card ports with no wire attached first (their lead is free). The first clean spot wins. */
function keepLabel(ports, labelAt) {
  const cards = ports.filter((p) => p.kind === 'card');
  const pool = (cards.length ? cards : ports).slice().sort((a, b) => Number(a.wired) - Number(b.wired));
  try {
    // the port whose label gives the best wire (a straight one from a free lead); ties keep the order above
    let best = null, bestScore = Infinity;
    for (const p of pool) { const sc = labelAt(p, true, true); if (sc < bestScore) { bestScore = sc; best = p; } }
    if (best && labelAt(best, true)) return;
    if (pool.length) labelAt(pool[0], false);
  } catch (e) { if (!(e instanceof EditorError)) throw e; /* name not accepted as a label: the node keeps its automatic name */ }
}

/** Net labels wired into a net whose cards agree on one user node name `g` take that name (spelling of the text). */
function renameStaleLabels(W, live) {
  const cl = clusters(W), groupsByRoot = new Map(), labelsByRoot = new Map();
  for (const p of cl.ports) {
    const r = W.rec.get(p.c.id), root = cl.find(p.key);
    if (r.kind === 'card') { const g = groupOf(W, p.c, p.portId); if (g) { if (!groupsByRoot.has(root)) groupsByRoot.set(root, new Set()); groupsByRoot.get(root).add(g); } }
    else if (r.kind === 'label' && groupOf(W, p.c, p.portId) === null) { if (!labelsByRoot.has(root)) labelsByRoot.set(root, []); labelsByRoot.get(root).push(p.c.id); }
  }
  const spell = new Map();
  for (const r of live) r.nodes.forEach((n, i) => { if (!spell.has(n)) spell.set(n, r.spelling[i]); });
  const rename = new Map();
  for (const [root, ids] of labelsByRoot) {
    const gs = groupsByRoot.get(root);
    if (gs?.size !== 1) continue;
    const [g] = gs;
    if (isUserNodeName(g)) for (const id of ids) rename.set(id, spell.get(g) ?? g);
  }
  if (!rename.size) return;
  W.comps = W.comps.map((c) => rename.has(c.id) ? {...c, params: {...c.params, name: rename.get(c.id)}} : c);
  for (const n of rename.values()) W.nodeNames.add(n.toLowerCase());
}

/* ---------------- main entry ---------------- */

/**
 * parseNetlistText(text, {previousDoc?, registry?}) -> {ok, state, diagnostics, summary}.
 *  - ok is false when any diagnostic has severity 'error'; `state` is still returned (valid cards kept, offending cards ignored)
 *    but must not be applied: applyNetlistText refuses it (invalid text never destroys the diagram).
 *  - state: document state (version 4, domain 'analog'); `fromJSON({format:FORMAT, ...state}, registry)` accepts it.
 *  - diagnostics: [{line, column?, severity:'error'|'warning', code, message}] (line is 1-based; 0 = no line).
 *  - files (default none): {name: text} library files for `.include` / `.lib` (looked up by base name; see netlist-expand.js).
 *  - keepNodeNames (default false): node names chosen by the user (anything but `0` and the automatic pattern N<digits>) are kept in the
 *    drawing as net labels with that name (one per node, attached at one port of the node, placed by the same lead rules as the
 *    labels of far clusters); a label already wired into the node's net is renamed to the node name when the text renamed the node.
 *  - summary (with previousDoc): {added, removed, changed, renamed:[[old,new]], rebuilt:{wiresDropped,wiresAdded,labelsAdded,groundsAdded}}.
 * Full contract and policies: docs/API.md and docs/VISUAL-EDITOR.md section 4.
 */
export function parseNetlistText(text, opts = {}) {
  const base = parseNetlistTextOnce(text, {...opts, placement: opts.placement ?? PLACEMENTS[0]});
  if (opts.placement && opts.clearPins && base.state) return clearPins(opts.registry ?? opts.previousDoc?.registry ?? defaultRegistry(), base, text, opts.clearPins === 'reorient');
  if (opts.placement || !base.state) return base;
  const reg = opts.registry ?? opts.previousDoc?.registry ?? defaultRegistry();
  const report = (r) => analyzeWires(r.state, reg, {bodyOf: (c) => symbolBodyBox(reg, c)});
  const quality = (r) => wireQualityScore(report(r));
  const n = AUTO_PLACED.get(base) ?? 0;
  let pick = base;
  if (n >= 3 && n <= 24) {   // incremental edits and big diagrams keep the first layout (each variant is a full layout)
    const tries = [{r: base, score: quality(base)}];
    for (const v of PLACEMENTS.slice(1)) {
      if (Math.min(...tries.map((t) => t.score)) === 0) break;
      const r = parseNetlistTextOnce(text, {...opts, placement: v});
      if (r.state && r.ok === base.ok) tries.push({r, score: quality(r)});
    }
    // the best score wins; near ties (a bend or two) go to the first variant
    const best = Math.min(...tries.map((t) => t.score));
    pick = tries.find((t) => t.score <= best + PLACEMENT_TOLERANCE).r;
  }
  if (opts.previousDoc) return pick;
  // The criteria are requirements, not penalties: when the layout still breaks one, the components are spaced further apart (the gap between
  // bodies grows, which opens channels for the wires) and the diagram is laid out again, until none is broken or MARGIN_LADDER runs out; the
  // best candidates then get the repair that turns components (wire-clearance.js `reorientRepair`).
  const adaptive = n >= 3 && n <= MAX_ADAPTIVE && !/^\s*\*\s*@wire\b/m.test(text);
  const t0 = Date.now(), cands = [];
  const consider = (r) => {
    let out = clearPins(reg, r, text, false), key = hardKey(report(out));
    if (key[0] > 0 && key[0] <= 3 && adaptive) { const fixed = clearPins(reg, r, text, true), k2 = hardKey(report(fixed)); if (k2[0] < key[0] || (k2[0] === key[0] && k2[1] < key[1])) { out = fixed; key = k2; } }
    cands.push({out, key});
  };
  consider(pick);
  if (adaptive) {
    search: for (const margin of MARGIN_LADDER) for (const variant of [PLACEMENTS[0], PLACEMENTS[2]]) {
      if (Math.min(...cands.map((c) => c.key[0])) === 0 || Date.now() - t0 > ADAPTIVE_BUDGET_MS) break search;
      const r = parseNetlistTextOnce(text, {...opts, placement: {...variant, margin}});
      if (r.state && r.ok === base.ok) consider(r);
    }
  }
  cands.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
  return cands[0].out;
}
/** Wire criteria that must hold in a finished automatic layout: [number of violations, quality score as the tie-break]. */
const hardKey = (a) => [a.throughBody.length + a.pinsOnWire.length + a.overlaps.length + a.bodyOverlaps.length + a.crossingsNearPin.length, wireQualityScore(a)];
/** Gaps (px) between bodies tried in turn when the layout at the default gap breaks a criterion, and the largest diagram (components placed) that gets it. */
const MARGIN_LADDER = [60, 90, 130, 170];
/** Time (ms) after which the adaptive search stops growing the gap and keeps the best layout found. */
const ADAPTIVE_BUDGET_MS = 25000;
const MAX_ADAPTIVE = 60;
/** A wire keeps a grid step away from the pins it does not end at: the routes that pass over one are redone (wire-clearance.js). */
function clearPins(reg, r, text, reorient = false) {
  if (!r.state || /^\s*\*\s*@wire\b/m.test(text)) return r;   // wires stored in the text are the user's drawing: left as they are
  const bodyOf = (c) => symbolBodyBox(reg, c), cleared = clearPinsFromWires(r.state, reg, {bodyOf, extended: true}).state;
  const out = {...r, state: reorient ? reorientRepair(cleared, reg, {bodyOf}).state : cleared};
  AUTO_PLACED.set(out, AUTO_PLACED.get(r) ?? 0);
  return out;
}
const PLACEMENT_TOLERANCE = 60;
/** Placement variants tried in turn by `parseNetlistText` (see `wireQualityScore`), most natural first: pin alignment and ground-under-pin costs,
 *  then a lower bend cost, then the plain distance cost, then growing the layout along the connections. */
const PLACEMENTS = [{bend: 30, block: 100, ground: true, order: false}, {bend: 15, block: 100, ground: true, order: false}, {bend: 0, block: 0, ground: false, order: false}, {bend: 30, block: 100, ground: true, order: true}];
export const PLACEMENT_VARIANTS = PLACEMENTS;
const AUTO_PLACED = new WeakMap();
function parseNetlistTextOnce(text, {previousDoc = null, registry = null, keepNodeNames = false, files = null, placement = PLACEMENTS[0]} = {}) {
  const PL = placement;
  const diagnostics = [];
  let autoCount = 0;   // components placed automatically (set once they are known)
  const D = (line, severity, code, message, column) => diagnostics.push({line, ...(column ? {column} : {}), severity, code, message});
  const finish = (state, summary) => { const r = {ok: !diagnostics.some((d) => d.severity === 'error'), ...(state ? {state} : {}), diagnostics, ...(summary ? {summary} : {})}; AUTO_PLACED.set(r, autoCount); return r; };
  if (typeof text !== 'string') { D(0, 'error', 'invalid-input', 'Netlist text must be a string.'); return finish(); }
  const lim = LINEAR_NETLIST_LIMITS;
  if (text.length > lim.maxCharacters || text.split('\n').length > lim.maxLines) { D(0, 'error', 'netlist-limit', 'Netlist exceeds the size limits.'); return finish(); }
  if (!text.trim()) { D(1, 'error', 'empty-netlist', 'Empty netlist: the first line is the title.'); return finish(); }
  const reg = registry ?? previousDoc?.registry ?? defaultRegistry();
  const prev = previousDoc ? previousDoc.state : null;
  // the directives are read first (into a buffer, reported in their usual place) because a `* @block` line decides whether an X card is a
  // Latch / Flip-flop block (kept whole) or an ordinary instance (flattened by the expansion)
  const lexed = lex(text, D), {title, dirs} = lexed, dirDiagnostics = [], offLines = new Set(lexed.cards.filter((c) => c.off).map((c) => c.line));
  const L = parseDirectives(dirs, (...a) => dirDiagnostics.push(a), reg), seq = takeSequentialBlocks(lexed.cards, L);
  const ops = takeOpamps(seq.cards, L);
  const igs = takeIgbts(ops.cards, L); ops.cards = igs.cards; ops.recs = [...ops.recs, ...igs.recs];
  seq.cards = ops.cards; seq.recs = [...seq.recs, ...ops.recs].sort((a, b) => a.line - b.line); seq.diagnostics = [...seq.diagnostics, ...ops.diagnostics];
  const cards = expandSubcircuits(seq.cards, D, {files});
  const inputIncludes = new Set(lexed.cards.map((card) => splitTokens(card.text)).filter((tokens) => ['.include','.inc'].includes((tokens[0] ?? '').toLowerCase()) && tokens[1]).map((tokens) => lc(tokens[1].replace(/^["']|["']$/g, '').split(/[\\/]/).pop())));
  if (/^[RCLVIDEMQ]\w*\s+\S+\s+\S+/i.test(title) || title.startsWith('.')) D(1, 'warning', 'title-looks-like-card', 'The first line is the title (not a card); it looks like a card.');
  for (const a of [...dirDiagnostics, ...seq.diagnostics]) D(...a);

  /* ---- cards ---- */
  const recs = [], byId = new Map(), models = new Map(), analysis = {};
  let tsaveCard = null;
  const claim = (id, line) => { if (byId.has(lc(id))) { D(line, 'error', 'duplicate-id', `Duplicate component id "${id}".`); return false; } return true; };
  const pendingSeq = [...seq.recs];   // Latch / Flip-flop blocks, in their place in the card order
  const addSeq = (rec) => { if (claim(rec.id, rec.line)) { byId.set(lc(rec.id), rec); recs.push(rec); } };
  for (const card of cards) {
    while (pendingSeq.length && pendingSeq[0].line < card.line) addSeq(pendingSeq.shift());
    const tokens = tokenizeLine(card.text), head = tokens[0];
    const err = (code, message, token) => D(card.line, 'error', code, message, token ? (card.raw.indexOf(token) + 1 || card.column) : card.column);
    if (head[0] === '.') {
      const name = head.toLowerCase();
      try {
        if (name === '.model') {
          const m = parseModel(tokens);
          if (models.has(m.name)) err('duplicate-model', `Duplicate .model "${m.name}".`);
          else {
            models.set(m.name, {...m, line: card.line, used: false});
            if (m.ignored.length) D(card.line, 'warning', 'ignored-model-param', `.model ${m.name}: the editor's ${m.kind} model has no ${[...new Set(m.ignored)].join(', ')}; ${m.ignored.length > 1 ? 'they are' : 'it is'} ignored and will not be written back.`);
            if (m.levelNote) D(card.line, 'warning', 'model-level-approximated', `.model ${m.name}: ${m.levelNote}.`);
          }
        }
        else if (name === '.op') { if (tokens.length !== 1) err('syntax', '.op takes no arguments.'); else analysis.op = true; }
        else if ((name === '.options' || name === '.option') && /^\S+\s+tsave\s*=\s*\S+$/i.test(card.text.trim())) {
          if (tsaveCard) err('duplicate-tsave', 'Only one .options tsave is supported.');
          else tsaveCard = {line: card.line, value: parseTsave(card.text.trim())};
        }
        else if (name === '.ac' || name === '.tran' || name === '.dc') {
          const {key, value} = parseAnalysis(tokens);
          if (analysis[key]) err('duplicate-analysis', `Duplicate ${name} card.`); else analysis[key] = value;
        } else if (name === '.step' || name === '.meas' || name === '.measure' || name === '.ic' || name === '.nodeset') {
          // run directives (netlist-directives.js): kept as written in meta.analysis.directives, executed by runCircuitAnalysis
          const r = extractDirectives('t\n' + card.text), d = r.diagnostics.find((x) => x.code !== 'duplicate-step' && x.code !== 'duplicate-meas');
          const list = analysis.directives ?? (analysis.directives = []);
          if (d) err(d.code, d.message);
          else if (name === '.step' && list.some((x) => /^\.step\b/i.test(x))) err('duplicate-step', 'Only one .step card is supported.');
          else if (r.measures[0] && list.some((x) => /^\.meas(ure)?\b/i.test(x) && x.split(/\s+/)[2]?.toLowerCase() === r.measures[0].name.toLowerCase())) err('duplicate-meas', `Duplicate measure name "${r.measures[0].name}".`);
          else list.push(card.text.replace(/\s+/g, ' ').trim());
        } else err('unsupported-directive', `Unsupported directive ${head} (supported: .model D/NMOS/PMOS/NPN/PNP/SW, .subckt/.ends, .param, .include/.lib, .op, .dc, .ac, .tran, .step, .meas, .ic, .nodeset, .end).`);
      } catch (e) { if (e.code) err(e.code, e.message, e.token); else throw e; }
      continue;
    }
    const letter = head[0].toUpperCase(), type = CARD_TYPES[letter];
    if (!type) { err('unsupported-card', `Unsupported card "${head}" (supported: R C L K V I D E G F H M Q S X).`); continue; }
    const rec = {id: head, type, kind: 'card', line: card.line, nodes: [], params: {}};
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(head) || head.includes('__') || !validDesignator(type, head)) { err('invalid-name', `Invalid element name "${head}" (letters, digits and _; no "__").`); continue; }
    const lap = letter === 'E' && /\slaplace\b/i.test(card.text) ? matchLaplaceBlockCard(card.text) : null;
    if (letter === 'E' && /\slaplace\b/i.test(card.text)) {
      // dynamic source `E<name> n+ n- LAPLACE {V(a)} = {H(s)}` (laplace-source.js): the Integrator / Derivative / Transfer Function block
      // described by `* @block` when it matches exactly; otherwise the block inferred from the card itself (inferLaplaceBlock: exact
      // 1/s or derivative text, else Transfer Function with the polynomials of H(s)); when no block can represent it, a diagnostic
      try { parseLaplaceCard(card.text); } catch (e) { err(e.subcode ?? 'laplace-syntax', e.message); continue; }
      const bad = [lap.plus, lap.minus].find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
      const meta = L.blocks.get(lc(head));
      let found = null, reason = null;
      if (lap.minus !== '0') reason = 'the output of a block is referred to ground (second node 0)';
      else if (meta) {
        meta.used = true;
        let why = null;
        if (!isDynamicBlockType(meta.type)) why = `@block names ${meta.type}, which is not an Integrator, Derivative, Transfer Function or Delay block`;
        else if (!validateParams(meta.type, meta.params).ok) why = 'the @block parameters are invalid';
        else { const m = matchLaplaceBlock(meta.type, meta.params, card.text); if (m.reason) why = m.reason; else found = {type: meta.type, params: meta.params, inputs: m.inputs, spelling: m.spelling}; }
        if (why) D(meta.line, 'warning', 'block-mismatch', `${head}: the card is not the ${meta.type} block described by @block (${why}); it is imported from its H(s) as written when a block can represent it.`);
      }
      if (meta && reason) meta.used = true;
      if (!found && !reason) {
        const g = inferLaplaceBlock(card.text);
        if (g.reason) reason = g.reason;
        else if (!validateParams(g.type, g.params).ok) reason = 'the parameters inferred from H(s) are invalid';
        else found = g;
      }
      if (!found) { err('unsupported-laplace', `${head}: this LAPLACE source cannot be drawn as an Integrator, Derivative or Transfer Function block (${reason}); the card is simulated from text but cannot be drawn in the diagram yet.`); continue; }
      rec.type = found.type; rec.params = found.params; rec.sig = behavioralSignature(card.text);
      rec.nodes = [lap.plus, ...found.inputs].map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = [lap.plus, ...found.spelling];
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    const beh = letter === 'E' ? matchBehavioralCard(card.text) : letter === 'G' ? matchBehavioralCurrentCard(card.text) : null;
    if (beh || ((letter === 'E' || letter === 'G') && /\svalue\s*=/i.test(card.text))) {
      // Behavioral E/G source: only E can become a Math / Logic voltage block; G remains a current source.
      // A nonmatching or absent @block keeps the expression as a generic source (never dropped, never guessed).
      if (!beh) { err('syntax', `Expected ${letter}name n+ n- VALUE={expression}.`); continue; }
      const bad = [beh.plus, beh.minus].find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
      try { parseBehavioralExpression(beh.expression); } catch (e) { err('behavioral-expression', `Invalid behavioral expression: ${e.message}`); continue; }
      const meta = L.blocks.get(lc(head));
      let found = null;
      if (meta) {
        meta.used = true;
        let reason = null;
        if (letter === 'G' && meta.type !== BEHAVIORAL_CURRENT_TYPE) reason = 'a current source cannot be a voltage block';
        else if (letter === 'E' && meta.type === BEHAVIORAL_CURRENT_TYPE) reason = 'a voltage source cannot be a current block';
        else if (!isGenericBehavioralType(meta.type) && beh.minus !== '0') reason = 'the output of a block is referred to ground (second node 0)';
        else if (!validateParams(meta.type, meta.params).ok) reason = 'the @block parameters are invalid';
        else { const m = matchBlockExpression(meta.type, meta.params, beh.expression); if (m.reason) reason = m.reason; else found = {type: meta.type, params: meta.params, inputs: m.inputs, spelling: m.spelling}; }
        if (reason) D(meta.line, 'warning', 'block-mismatch', `${head}: the card is not the ${meta.type} block described by @block (${reason}); it is imported as a behavioral source with the expression as written.`);
      }
      if (!found) {
        try { const g = genericFromExpression(beh.expression); found = {type: letter === 'G' ? BEHAVIORAL_CURRENT_TYPE : BEHAVIORAL_SOURCE_TYPE, params: g.params, inputs: g.inputs, spelling: g.spelling}; }
        catch (e) { err('behavioral-unsupported', `${head}: ${e.message}`); continue; }
      }
      const outs = isGenericBehavioralType(found.type) ? [beh.plus, beh.minus] : [beh.plus];
      rec.type = found.type; rec.params = found.params; rec.sig = behavioralSignature(card.text);
      rec.nodes = [...outs, ...found.inputs].map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = [...outs, ...found.spelling];
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (letter === 'Q') {
      // BJT: Q c b e model (no substrate node, no area); polarity and IS/BF/BR come from the .model
      if (tokens.length !== 5) { err('syntax', 'Expected Qname collector base emitter modelName (no substrate node, no area).'); continue; }
      const bad = tokens.slice(1, 4).find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
      rec.model = lc(tokens[4]); rec.params = {};
      rec.nodes = tokens.slice(1, 4).map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = tokens.slice(1, 4);
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (letter === 'F' || letter === 'H') {
      // sources controlled by a current: `F p n Vname gain` / `H p n Vname gain`. The controlled source of the editor (icontrolled / vcontrolled) is
      // controlled by a signal; the controlling 0 V source must be an ammeter with a signal or the series source VIP_<X> of a measured current
      // (resolved once all cards are read, see below); the card keeps the control name until then.
      if (tokens.length !== 5) { err('syntax', `Expected ${letter}name p n Vname <gain>.`); continue; }
      const bad = tokens.slice(1, 3).find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
      if (!/^[Vv]\w*$/.test(tokens[3])) { err('invalid-control', `The controlling source "${tokens[3]}" must be a V source name.`, tokens[3]); continue; }
      const g = tryNum(tokens[4]); if (g === undefined) { err('invalid-number', `Invalid number: ${tokens[4]}`, tokens[4]); continue; }
      rec.params = {gain: g}; rec.ctlLetter = letter;
      rec.control = tokens[3];
      rec.nodes = tokens.slice(1, 3).map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = tokens.slice(1, 3);
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (letter === 'K') {
      // coupling `K name L1 L2 k`: the two inductors are absorbed into the transformer symbol once all cards are read (see below)
      if (tokens.length !== 4) { err('syntax', 'Expected Kname L1 L2 k.'); continue; }
      const k = tryNum(tokens[3]); if (k === undefined) { err('invalid-number', `Invalid number: ${tokens[3]}`, tokens[3]); continue; }
      rec.params = {k}; rec.coupling = [tokens[1], tokens[2]];
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (letter === 'S') {
      // voltage-controlled switch: S n+ n- c+ c- model; VT/VH/RON/ROFF come from the .model
      if (tokens.length !== 6) { err('syntax', 'Expected Sname n+ n- c+ c- modelName.'); continue; }
      const bad = tokens.slice(1, 5).find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
      rec.model = lc(tokens[5]); rec.params = {};
      rec.nodes = tokens.slice(1, 5).map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = tokens.slice(1, 5);
      const swKind = L.kinds.get(lc(head));
      if (swKind?.type === 'switch') {   // one control input: `S n+ n- <control> 0 model`; the control is the pin or the written signal
        if (rec.nodes[3] !== '0' || rec.nodes[2] === '0') D(swKind.line, 'warning', 'bad-layout', `@kind ${head}: a switch with one control input needs c- = 0 and c+ not 0; it stays with two inputs.`);
        else if (swKind.sw.control === 'name' && lc(swKind.sw.signal) !== rec.nodes[2]) D(swKind.line, 'warning', 'bad-layout', `@kind ${head}: the written signal must be the node c+ (${tokens[3]}); it stays with two inputs.`);
        else rec.swControl = swKind.sw;
      }
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (letter === 'G' || (letter === 'E' && (tokens[2] !== '0' || L.kinds.get(lc(head))?.type === 'vcontrolled'))) {
      // sources controlled by a voltage: `E p n c+ c- gain` (vcontrolled) and `G p n c+ c- gain` (icontrolled); the control nodes are resolved
      // into the signal pin u or the written signal once all cards are read (see below). `E out 0 inp inn` without `* @kind` stays an op-amp.
      const isE = letter === 'E', synt = isE ? 'Ename p n c+ c- <gain>' : 'Gname p n c+ c- <gain>';
      if (tokens.length !== 6) { err('syntax', `Expected ${synt}.`); continue; }
      const bad = tokens.slice(1, 5).find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
      const g = tryNum(tokens[5]); if (g === undefined) { err('invalid-number', `Invalid number: ${tokens[5]}`, tokens[5]); continue; }
      rec.type = isE ? 'vcontrolled' : 'icontrolled'; rec.params = {gain: g}; rec.ctlLetter = letter;
      rec.nodes = tokens.slice(1, 3).map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = tokens.slice(1, 3);
      rec.ctlNodes = tokens.slice(3, 5).map((n) => (n === '0' ? '0' : lc(n))); rec.ctlSpelling = tokens.slice(3, 5);
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (letter === 'E' || letter === 'M') {
      // op-amp (E out 0 inp inn gain) and MOSFET (M d g s b model [W= L=]); everything else is rejected, never guessed
      if (tokens.length < 6 || (letter === 'E' && tokens.length !== 6 && !(tokens.length === 7 && /^GBW=/i.test(tokens[6])))) { err('syntax', letter === 'E' ? 'Expected Ename out 0 inp inn <gain> [GBW=frequency].' : 'Expected Mname d g s b modelName [W=.. L=..].'); continue; }
      const nn = letter === 'E' ? [tokens[1], tokens[3], tokens[4]] : tokens.slice(1, 4);
      const bad = [...nn, tokens[2], tokens[4]].find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
            if (letter === 'M' && lc(tokens[4]) !== lc(tokens[3])) { err('unsupported-mosfet-bulk', 'The editor MOSFET has 3 terminals: the bulk must equal the source node.', tokens[4]); continue; }
      if (letter === 'E') {
        const g = tryNum(tokens[5]); if (g === undefined) { err('invalid-number', `Invalid number: ${tokens[5]}`, tokens[5]); continue; }
        rec.params = {gain: g, modelLevel:'gain-opamp'};
        if (tokens.length === 7) {
          const gbw = tryNum(tokens[6].slice(4));
          if (gbw === undefined || gbw <= 0 || g < 1) { err('invalid-number', 'GBW requires gain >= 1 and positive frequency.', tokens[6]); continue; }
          rec.params.modelLevel = 'gbw-opamp'; rec.params.gbw = gbw;
        }
      } else {
        rec.model = lc(tokens[5]); rec.params = {};
        let bad2 = false;
        for (const tok of tokens.slice(6)) {
          const m = /^(W|L)=(.+)$/i.exec(tok), v = m ? tryNum(m[2]) : undefined;
          if (!m || v === undefined) { err(m ? 'invalid-number' : 'unsupported-mosfet-param', m ? `Invalid number: ${tok}` : `Unsupported MOSFET instance parameter "${tok}" (supported: W, L).`, tok); bad2 = true; break; }
          rec.params[m[1].toLowerCase()] = v;
        }
        if (bad2) continue;
      }
      rec.nodes = nn.map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = nn;
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (tokens.length < 4) { err('syntax', 'Expected <name> <node> <node> <value>.'); continue; }
    const nodes = tokens.slice(1, 3);
    const badNode = nodes.find((n) => !NODE_RE.test(n));
    if (badNode) { err('invalid-node', `Invalid node name "${badNode}".`, badNode); continue; }
    const tail = tokens.slice(3);
    let params, problems = [];
    try {
      if (letter === 'R') { if (tail.length !== 1) throw {code: 'syntax', message: 'Expected <name> n1 n2 <value>.'}; const v = tryNum(tail[0]); if (v === undefined) throw {code: 'invalid-number', message: `Invalid number: ${tail[0]}`, token: tail[0]}; params = {value: v}; }
      else if (letter === 'C' || letter === 'L') {
        const v = tryNum(tail[0]); if (v === undefined) throw {code: 'invalid-number', message: `Invalid number: ${tail[0]}`, token: tail[0]};
        params = {value: v};
        if (tail.length > 2 || (tail.length === 2 && !/^ic=/i.test(tail[1]))) throw {code: 'syntax', message: 'Expected <name> n1 n2 <value> [IC=<value>].'};
        if (tail.length === 2) { const ic = tryNum(tail[1].slice(3)); if (ic === undefined) throw {code: 'invalid-number', message: `Invalid number: ${tail[1]}`, token: tail[1]}; params.ic = formatSpiceNumber(ic); }
      } else if (letter === 'D') {
        if (tail.length !== 1) throw {code: 'syntax', message: 'Expected Dname anode cathode modelName.'};
        rec.model = lc(tail[0]); params = {};
      } else { const r = parseSource(tail); params = r.params; if (r.defaulted.length) D(card.line, 'warning', 'defaulted-args', `Missing waveform arguments use the editor defaults: ${r.defaulted.join(', ')}.`, card.column); }
    } catch (e) { if (!e.code) throw e; err(e.code, e.message, e.token); continue; }
    rec.params = params; rec.nodes = nodes.map((n) => (n === '0' ? '0' : lc(n)));
    rec.spelling = nodes;
    const kd = L.kinds.get(lc(head));
    if (kd) {
      const to = getDescriptor(kd.type), why = kindConflict(rec, kd, letter, to, head);
      if (why) D(kd.line, 'warning', 'bad-layout', `@kind ${head}: ${why}; the card stays a plain ${rec.type}.`);
      else {
        rec.type = kd.type;
        if (kd.type === 'vgnd') rec.params = {...rec.params, style: kd.style ?? VGND_STYLES[0]}; else rec.params = kd.type === 'cinductor' ? {value: rec.params.value} : kd.meter ? {...kd.meter} : kd.amm ? {...kd.amm} : {};
        if (kd.meter ? voltmeterTraits(kd.meter).grounded : to.ports.length === 1) { rec.nodes = [rec.nodes[0]]; rec.spelling = [rec.spelling[0]]; }
        if (kd.meter || kd.amm) rec.kindLine = kd.line;
      }
    }
    if (!claim(head, card.line)) continue;
    byId.set(lc(head), rec); recs.push(rec);
  }
  while (pendingSeq.length) addSeq(pendingSeq.shift());
  for (const [k, b] of L.blocks) if (!b.used) D(b.line, 'warning', 'orphan-layout', `@block refers to "${k}", which has no E ... VALUE={...} or E ... LAPLACE card.`);
  // Integrator y0 (blockExtraLines): the `.ic V(__eevl_lap_<name>_x1)=…` line it writes goes back into the block only when `* @block`
  // declares that same y0; without that line the text simulates with no initial state, so the block takes y0 = 0 (warning) and any
  // other `.ic` stays a run directive as written
  for (const rec of recs) {
    if (rec.type !== 'math_integrator') continue;
    // a non-zero `.ic V(__eevl_lap_<name>_x1)=v` line (written by the block, or by hand) IS the block's y0 (for 1/s the state is the output):
    // the entry leaves the run directives and the block regenerates it; the text wins over a different y0 in `* @block`. y0 = 0 is not
    // adopted: the block writes no .ic then, and a hand-written `.ic ...=0` also holds the t = 0 operating point of an open-loop integrator.
    let adopted = false;
    {
      const re = new RegExp(`^v\\(__eevl_lap_${String(rec.id).toLowerCase().replace(/[^a-z0-9_]/g, '\\$&')}_x1\\)=(.+)$`, 'i');
      const list = analysis.directives ?? [];
      for (let i = 0; i < list.length; i++) {
        const m = /^\.ic\s+(.*)$/i.exec(list[i].replace(/\s*=\s*/g, '=').trim());
        if (!m) continue;
        const entries = m[1].split(/\s+/).filter(Boolean), at = entries.findIndex((e) => { const q = re.exec(e); return q && tryNum(q[1]) !== undefined && tryNum(q[1]) !== 0; });
        if (at < 0) continue;
        const v = tryNum(re.exec(entries[at])[1]), declared = rec.params?.y0 === undefined ? undefined : tryNum(String(rec.params.y0));
        if (declared !== undefined && declared !== v) D(rec.line, 'warning', 'block-mismatch', `${rec.id}: @block gives y0=${rec.params.y0} but the netlist initial state is ${v} V; the text wins.`);
        rec.params = {...rec.params, y0: v}; adopted = true;
        entries.splice(at, 1);
        if (entries.length) list[i] = '.ic ' + entries.join(' '); else list.splice(i, 1);
        if (!list.length) delete analysis.directives;
        break;
      }
    }
    if (adopted || rec.params?.y0 === undefined) continue;
    let want = [];
    try { want = blockExtraLines(rec.type, rec.id, rec.params); } catch { /* invalid y0: reported by the validation */ }
    if (!want.length) continue;
    const key = (x) => x.replace(/\s+/g, ' ').trim().toLowerCase(), list = analysis.directives ?? [], at = list.findIndex((x) => key(x) === key(want[0]));
    if (at >= 0) { list.splice(at, 1); if (!list.length) delete analysis.directives; continue; }
    D(rec.line, 'warning', 'block-mismatch', `${rec.id}: @block gives the Integrator y0=${rec.params.y0} but the netlist has no "${want[0]}" line; the block is imported with y0 = 0, as the text simulates.`);
    rec.params = {...rec.params}; delete rec.params.y0;
  }
  // Voltmeter signal (`* @kind <id> voltmeter output=1 | style=amplifier | style=name | style=signs`): the card `E<id>_o <signal> 0 <p> <n|0> 1`
  // (read as an op-amp card: its 2nd node is 0) is part of the meter. Its output node becomes the meter's `out` port, or must be the signal
  // name (name / signs). Any other shape: warning, the card stays a separate component and the meter keeps no signal.
  for (const rec of recs.filter((r) => r.type === 'voltmeter' && !r.dead)) {
    const t = voltmeterTraits(rec.params);
    if (!t.output && !t.named) continue;
    const e = byId.get(lc(voltmeterSignalCard(rec.id))), minus = t.grounded ? '0' : rec.nodes[1];
    const ok = e && !e.dead && e.type === 'opamp_no_power' && e.params?.gain === 1 && e.params?.modelLevel === 'gain-opamp' && e.nodes[1] === rec.nodes[0] && e.nodes[2] === minus
      && (!t.named || lc(e.nodes[0]) === lc(rec.params.name));
    if (!ok) {
      D(rec.kindLine ?? rec.line, 'warning', 'bad-layout', `@kind ${rec.id}: the meter's signal needs the card "${voltmeterSignalCard(rec.id)} ${t.named ? rec.params.name : '<out>'} 0 ${rec.nodes[0]} ${minus} 1"; the meter is imported without its signal.`);
      rec.params = {...rec.params, symbolStyle: t.grounded ? 'circle' : 'differential', output: false};   // same pins (p, and n when differential)
      continue;
    }
    if (t.output) { rec.nodes = [...rec.nodes, e.nodes[0]]; rec.spelling = [...rec.spelling, (e.spelling ?? e.nodes)[0]]; }
    byId.delete(lc(e.id)); e.dead = true;
  }
  // Ammeter signal (`* @kind <id> ammeter output=1 | style=arrow name=<s> | style=hall [name=<s>]`): the card `H<id>_o <signal> 0 <id> 1` (1 V per A)
  // is part of the meter, so it is taken here, BEFORE the F/H loop below would treat the meter's 0 V source as a sensing branch. Its output node
  // becomes the meter's `out` port (circle + output, hall) and must be the signal name when the meter is named (arrow, named hall). Any other
  // shape: warning, the card stays a separate component and the meter becomes a plain circle (same pins p, n).
  for (const rec of recs.filter((r) => r.type === 'ammeter' && !r.dead)) {
    const t = ammeterTraits(rec.params);
    if (!t.output && !t.named) continue;
    const h = byId.get(lc(ammeterSignalCard(rec.id)));
    const ok = h && !h.dead && h.type === 'vcontrolled' && h.ctlLetter === 'H' && h.params?.gain === 1 && h.nodes[1] === '0' && h.nodes[0] !== '0' && lc(h.control) === lc(rec.id)
      && (!t.named || lc(h.nodes[0]) === lc(rec.params.name));
    if (!ok) {
      D(rec.kindLine ?? rec.line, 'warning', 'bad-layout', `@kind ${rec.id}: the meter's signal needs the card "${ammeterSignalCard(rec.id)} ${t.named ? rec.params.name : '<out>'} 0 ${rec.id} 1"; the meter is imported without its signal.`);
      rec.params = {symbolStyle: 'circle', output: false};   // same pins p, n
      continue;
    }
    if (t.output) { rec.nodes = [...rec.nodes, h.nodes[0]]; rec.spelling = [...rec.spelling, (h.spelling ?? h.nodes)[0]]; }
    rec.signalNode = h.nodes[0]; rec.signalSpelling = (h.spelling ?? h.nodes)[0];   // the node that carries the current at 1 V per A (controlled sources below)
    byId.delete(lc(h.id)); h.dead = true;
  }
  // Measured currents (`measureI` of a two-terminal component X): the series source `VIP_<X> a ip_<X> DC 0` and the first node ip_<X> of X are the
  // measurement, not a component: X takes back its node a and the source leaves the diagram (the `* @probe X i` line restores the flag).
  // A controlled constant-DDT realization uses a zero-volt sensor before
  // its auxiliary capacitor. Fold that sensor into the existing capacitor
  // current measurement so the F source can be drawn and round-tripped.
  for(const v of recs.filter(r=>r.type==='vsource'&&!r.dead&&/^v_eevl_ddt_\d+(?:_[a-z0-9_]+)?$/i.test(r.id))){
    const suffix=v.id.slice('V_eevl_ddt_'.length),x=byId.get(lc(`C_eevl_ddt_${suffix}`)),f=byId.get(lc(`F_eevl_ddt_${suffix}`)),e=byId.get(lc(`E_eevl_ddt_${suffix}`));
    const mid=v.nodes?.[1],zero=v.params?.mode==='dc'&&v.params?.dc===0&&v.nodes?.length===2;
    if(!zero||!x||x.dead||x.type!=='capacitor'||x.nodes?.length!==2||x.nodes[0]!==mid||x.nodes[1]!=='0'||
       !f||f.dead||f.ctlLetter!=='F'||lc(f.control??'')!==lc(v.id)||f.params?.gain!==1||
       !e||e.dead||e.nodes?.[0]!==v.nodes[0]||
       recs.some(r=>r!==x&&r!==v&&!r.dead&&(r.nodes?.includes(mid)||r.ctlNodes?.includes(mid)))||
       (analysis.directives??[]).some(line=>line.toLowerCase().includes(mid)))continue;
    const reservedCard=lc(`VIP_${x.id}`),reservedNode=lc(`ip_${x.id}`.replace(/[^A-Za-z0-9_.$:-]/g,'_'));
    if(byId.has(reservedCard)||recs.some(r=>!r.dead&&(r.nodes?.includes(reservedNode)||r.ctlNodes?.includes(reservedNode)))||
       (analysis.directives??[]).some(line=>line.toLowerCase().includes(reservedNode))){
      D(v.line,'error','ddt-probe-collision',`The current measurement for ${x.id} would reuse an existing card or node.`,v.column);continue;
    }
    x.nodes=[v.nodes[0],x.nodes[1]];x.spelling=[(v.spelling??v.nodes)[0],(x.spelling??x.nodes)[1]];x.measuredBy=v.id;
    byId.delete(lc(v.id));v.dead=true;
  }
  // The I(R) expander inserts a zero-volt probe before R. Fold that probe into
  // the existing resistor current measurement, retaining the H dependency as
  // I(R), so removing/renaming R cannot leave a plausible but stale result.
  for (const v of recs.filter((r) => r.type === 'vsource' && !r.dead && /^v_eevl_rprobe_\d+$/i.test(r.id))) {
    const serial=/^v_eevl_rprobe_(\d+)$/i.exec(v.id)[1], mid=lc(`__eevl_rnode_${serial}`), h=byId.get(lc(`H_eevl_bprobe_${serial}`));
    if (!h || h.dead || h.ctlLetter !== 'H' || lc(h.control ?? '') !== lc(v.id)) continue;
    const candidates=recs.filter((r) => !r.dead && r.type === 'resistor' && r.nodes?.length === 2 && r.nodes[0] === mid);
    const x=candidates[0], zero=v.params?.mode === 'dc' && v.params?.dc === 0 && v.nodes?.length === 2 && v.nodes[1] === mid;
    if (!zero || candidates.length !== 1 || recs.some((r) => r !== x && r !== v && !r.dead && (r.nodes?.includes(mid) || r.ctlNodes?.includes(mid))) || (analysis.directives ?? []).some((line) => line.toLowerCase().includes(mid))) {
      D(v.line, 'error', 'resistor-probe-invalid', `The internal current probe ${v.id} must be in series with exactly one resistor.`, v.column); continue;
    }
    const reservedCard=lc(`VIP_${x.id}`), reservedNode=lc(`ip_${x.id}`.replace(/[^A-Za-z0-9_.$:-]/g, '_'));
    if (byId.has(reservedCard) || recs.some((r) => !r.dead && (r.nodes?.includes(reservedNode) || r.ctlNodes?.includes(reservedNode))) || (analysis.directives ?? []).some((line) => line.toLowerCase().includes(reservedNode))) {
      D(v.line, 'error', 'resistor-probe-collision', `The current measurement for ${x.id} would reuse an existing card or node; rename the conflicting item.`, v.column); continue;
    }
    x.nodes=[v.nodes[0],x.nodes[1]];x.spelling=[(v.spelling ?? v.nodes)[0],(x.spelling ?? x.nodes)[1]];x.measuredBy=v.id;
    byId.delete(lc(v.id));v.dead=true;
  }
  for (const v of recs.filter((r) => r.type === 'vsource' && !r.dead && /^vip_/i.test(r.id))) {
    const x = byId.get(lc(v.id.slice(4))), mid = lc(`ip_${v.id.slice(4)}`.replace(/[^A-Za-z0-9_.$:-]/g, '_'));
    const zero = v.params?.mode === 'dc' && v.params?.dc === 0 && v.nodes.length === 2 && v.nodes[1] === mid;
    if (!x || x.dead || !zero || x.nodes?.length !== 2 || x.nodes[0] !== mid || recs.some((r) => r !== x && r !== v && !r.dead && r.nodes?.includes(mid))) continue;
    x.nodes = [v.nodes[0], x.nodes[1]]; x.spelling = [(v.spelling ?? v.nodes)[0], (x.spelling ?? x.nodes)[1]]; x.measuredBy = v.id;
    byId.delete(lc(v.id)); v.dead = true;
  }
  // Controlled sources (docs/METERS-CONTROLLED-SOURCES-HANDOFF.md, decisions 4 to 6): the card's control becomes the signal of the editor symbol.
  //  - `* @kind <id> vcontrolled|icontrolled style=name signal=<s>`: the signal written inside; the card must be the one that signal gives (a node
  //    referred to ground, the ammeter whose output is that node, VIP_<X> for I(X), the nodes of X for V(X)); otherwise warning and the pin style.
  //  - pin style (no `* @kind` style): E / G controlled by a node referred to ground -> the pin u on that node; F / H controlled by an ammeter with a
  //    signal -> u on the ammeter's signal node. Anything else (a differential control, a plain 0 V source) cannot be drawn: error, never guessed.
  const ammeterOf = (name) => { const a = byId.get(lc(name)); return a && !a.dead && a.type === 'ammeter' && a.signalNode ? a : null; };
  for (const rec of recs.filter((r) => (r.type === 'vcontrolled' || r.type === 'icontrolled') && r.ctlLetter && !r.dead)) {
    const head = rec.id, kd = L.kinds.get(lc(head))?.type === rec.type ? L.kinds.get(lc(head)) : (L.kinds.get(lc(head.slice(1)))?.type === rec.type ? L.kinds.get(lc(head.slice(1))) : null);
    const drop = (code, msg) => { D(rec.line, 'error', code, `${head}: ${msg}`); byId.delete(lc(head)); rec.dead = true; };
    if (kd && lc(kd.id) !== lc(head)) {   // H<id> / F<id>: the card of source <id> written with the other letter
      if (byId.has(lc(kd.id))) { drop('duplicate-id', `the card is the controlled source ${kd.id}, but "${kd.id}" is also another card.`); continue; }
      byId.delete(lc(head)); rec.id = kd.id; byId.set(lc(rec.id), rec);
    }
    const measuredX = rec.control ? recs.find((r) => !r.dead && r.measuredBy && lc(r.measuredBy) === lc(rec.control)) ?? null : null;
    const amm = rec.control ? ammeterOf(rec.control) : null;
    if (rec.control && !measuredX && !(byId.get(lc(rec.control)) && !byId.get(lc(rec.control)).dead && /^v/i.test(rec.control))) { drop('unknown-control', `the controlling source "${rec.control}" is not a V source of this netlist.`); continue; }
    // A B current probe expands to a 1-ohm H source. Keep it as a real
    // named-control component in the graph, using the existing current
    // measurement of its independent voltage source. This preserves the
    // H output net and recreates its sensing branch on serialization.
    const probe=/^h_eevl_bprobe_(\d+)$/i.exec(rec.id);
    const target=rec.control && byId.get(lc(rec.control));
    if(probe && rec.ctlLetter==='H' && rec.params?.gain===1 && rec.nodes[1]==='0'
      && rec.nodes[0]===`__eevl_bprobe_${probe[1]}` && target && !target.dead && target.type==='vsource'){
      rec.params={...rec.params,symbolStyle:'name',signal:`I(${target.id})`};
      (L.probes.get(lc(target.id)) ?? L.probes.set(lc(target.id),new Set()).get(lc(target.id))).add('i');
      continue;
    }
    let params = null;
    if (kd?.ctl?.symbolStyle === 'name') {
      const s = parseControlSignal(kd.ctl.signal), x = s.component ? byId.get(lc(s.component)) : null;
      const ok = offLines.has(rec.line) ? true : s.kind === 'signal' ? (rec.ctlNodes ? rec.ctlNodes[0] === lc(s.name) && rec.ctlNodes[1] === '0' : amm && lc(amm.signalNode) === lc(s.name))
        : s.kind === 'current' ? Boolean(x && !x.dead && measuredX === x)
        : Boolean(rec.ctlNodes && x && !x.dead && x.nodes?.length === 2 && rec.ctlNodes[0] === x.nodes[0] && rec.ctlNodes[1] === x.nodes[1]);
      if (ok) {
        params = {symbolStyle: 'name', signal: kd.ctl.signal};
        if (s.kind === 'voltage' && !L.probes.get(lc(x.id))?.has('v')) (L.probes.get(lc(x.id)) ?? L.probes.set(lc(x.id), new Set()).get(lc(x.id))).add('v');
        if (s.kind === 'current' && !L.probes.get(lc(x.id))?.has('i')) (L.probes.get(lc(x.id)) ?? L.probes.set(lc(x.id), new Set()).get(lc(x.id))).add('i');
      } else D(kd.line, 'warning', 'bad-layout', `@kind ${rec.id}: the card is not controlled by the signal ${kd.ctl.signal}; the source is read with its control pin.`);
    }
    if (params) { rec.params = {...rec.params, ...params}; continue; }
    if (measuredX) {   // F / H on VIP_<X> without the layout line: the written signal I(X)
      rec.params = {...rec.params, symbolStyle: 'name', signal: `I(${measuredX.id})`};
      (L.probes.get(lc(measuredX.id)) ?? L.probes.set(lc(measuredX.id), new Set()).get(lc(measuredX.id))).add('i');
      continue;
    }
    // a signal node that only a named meter publishes (no pin carries it): the source is drawn with that signal written inside
    const node = rec.ctlNodes ? (rec.ctlNodes[1] === '0' ? rec.ctlNodes[0] : null) : amm?.signalNode ?? null;
    const named = !kd && node && recs.find((r) => !r.dead && ((r.type === 'voltmeter' && voltmeterTraits(r.params).named && !voltmeterTraits(r.params).output) || (r.type === 'ammeter' && r.params.symbolStyle === 'arrow')) && lc(r.params.name ?? '') === node);
    if (named) { rec.params = {...rec.params, symbolStyle: 'name', signal: named.params.name}; continue; }
    if (rec.ctlNodes) {
      if (rec.ctlNodes[1] !== '0') { drop('unsupported-control', `the control of the editor's controlled source is a node voltage referred to ground; ${rec.ctlSpelling.join(', ')} is a differential voltage (measure it with a voltmeter and use its signal).`); continue; }
      rec.nodes = [...rec.nodes, rec.ctlNodes[0]]; rec.spelling = [...rec.spelling, rec.ctlSpelling[0]];
    } else if (amm) {
      rec.nodes = [...rec.nodes, amm.signalNode]; rec.spelling = [...rec.spelling, amm.signalSpelling];
    } else { drop('unsupported-control', `the editor's controlled source is controlled by a signal; "${rec.control}" must be an ammeter with a signal output (or the current measurement of a component).`); continue; }
    rec.params = {...rec.params, symbolStyle: 'pin'};
  }
  // K: the inductors (L cards with no initial current) used only by couplings become the windings of the transformer symbol. Several windings, the
  // leakage / magnetizing mode and inverted polarity are written by the editor in a `@xfmr` line; they are read back only while the cards still have
  // exactly the shape written for them (series R<j>_<id> resistors, L<j>_<id> windings, one K card per pair).
  const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-30);
  const handled = new Set();
  const group = (base, h) => {   // -> {ok, msg?}: absorbs the whole group into `base` when it matches the hint
    const N = h.N, id = base.id, why = (msg) => ({ok: false, msg});
    const ind = Array.from({length: N}, (_, t) => byId.get(lc(`L${t + 1}_${id}`)));
    if (ind.some((l) => !l || l.type !== 'inductor' || l.dead || (l.params.ic !== undefined && l.params.ic !== ''))) return why(`the windings must be the L cards L1_${id} .. L${N}_${id} (no IC=).`);
    const pairs = [];
    for (let i = 1; i <= N; i++) for (let j = i + 1; j <= N; j++) pairs.push([i, j, byId.get(lc(i === 1 && j === 2 ? id : `${id}_${i}${j}`))]);
    if (pairs.some(([i, j, k]) => !k || k.type !== 'transformer' || k.dead || !k.coupling || lc(k.coupling[0]) !== lc(`L${i}_${id}`) || lc(k.coupling[1]) !== lc(`L${j}_${id}`))) return why(`it needs one K card per pair of windings (${id}${N > 2 ? `, ${id}_13 ...` : ''}).`);
    let params, resistors = [];
    const used = (node) => recs.filter((r) => !r.dead && r !== base && r.nodes?.includes(node)).length;
    if (h.mode === 'leakage') {
      const v = {mode: 'leakage', ...h.num}, net = transformerNetwork(v, N);
      for (let t = 0; t < N; t++) {
        const l = ind[t], want = net.coils[t];
        if (!near(want.l, l.params.value)) return why('the winding inductances no longer match the leakage / magnetizing values.');
        if (want.r > 0) {
          const rr = byId.get(lc(`R${t + 1}_${id}`));
          if (!rr || rr.dead || rr.type !== 'resistor' || rr.nodes[1] !== l.nodes[0] || !near(rr.params.value, want.r) || used(l.nodes[0]) !== 2) return why(`the series resistor R${t + 1}_${id} no longer matches.`);
          resistors.push(rr);
        } else resistors.push(null);
      }
      if (pairs.some(([i, j, k]) => Math.abs(net.k(i, j) - k.params.k) > 1e-9)) return why('the coupling coefficients no longer match the leakage / magnetizing values.');
      params = {mode: 'leakage', ...h.num};
    } else {
      const k0 = pairs[0][2].params.k;
      if (pairs.some(([, , k]) => Math.abs(k.params.k - k0) > 1e-9)) return why('the editor transformer has one coupling coefficient k for all pairs of windings; this netlist has different values.');
      params = {k: k0}; ind.forEach((l, t) => { params['l' + (t + 1)] = l.params.value; });
      params.mut = mutual(k0, params.l1, params.l2);
      resistors = ind.map(() => null);
    }
    const nodes = [], spelling = [];
    ind.forEach((l, t) => {
      const rr = resistors[t];
      nodes.push(rr ? rr.nodes[0] : l.nodes[0], l.nodes[1]);
      spelling.push(rr ? (rr.spelling ?? rr.nodes)[0] : (l.spelling ?? l.nodes)[0], (l.spelling ?? l.nodes)[1]);
    });
    if (!h.dots) params.showDots = false;
    if (h.core === 'z') params.core = 'z';
    if (h.invert) { [nodes[2], nodes[3]] = [nodes[3], nodes[2]]; [spelling[2], spelling[3]] = [spelling[3], spelling[2]]; params.invert = true; }
    base.type = TRANSFORMER_TYPES[N]; base.nodes = nodes; base.spelling = spelling; base.params = params; base.coupling = undefined;
    for (const r of [...ind, ...resistors.filter(Boolean), ...pairs.map((q) => q[2]).filter((k) => k !== base)]) { byId.delete(lc(r.id)); r.dead = true; }
    return {ok: true};
  };
  for (const [hid, h] of L.xfmr) {
    const base = byId.get(hid);
    if (!base || base.type !== 'transformer' || base.dead || !base.coupling) { D(h.line, 'warning', 'orphan-layout', `@xfmr refers to "${hid}", which has no K card.`); continue; }
    const r = group(base, h);
    if (r.ok) { handled.add(base); continue; }
    if (h.N > 2) {   // the editor symbol cannot be drawn from the edited cards: refuse, never guess
      D(base.line, 'error', 'unsupported-coupling', `${base.id}: ${r.msg}`);
      for (let i = 1; i <= h.N; i++) for (let j = i + 1; j <= h.N; j++) { const k = byId.get(lc(i === 1 && j === 2 ? base.id : `${base.id}_${i}${j}`)); if (k && k.type === 'transformer') { byId.delete(lc(k.id)); k.dead = true; } }
      continue;
    }
    D(h.line, 'warning', 'bad-layout', `@xfmr ${base.id}: ${r.msg} The transformer is read in coupled-inductor mode.`);
    base.xfmrInvert = h.invert; base.xfmrDots = h.dots; base.xfmrCore = h.core;
  }
  for (const rec of recs.filter((r) => r.type === 'transformer' && !handled.has(r) && !r.dead)) {
    const ls = rec.coupling.map((n) => byId.get(lc(n))), uses = (n) => recs.filter((r) => r.coupling?.some((x) => lc(x) === lc(n))).length;
    const drop = (msg) => { D(rec.line, 'error', 'unsupported-coupling', `${rec.id}: ${msg}`); byId.delete(lc(rec.id)); rec.dead = true; };
    if (ls.every((l) => l && l.type === 'cinductor' && !l.dead) && lc(rec.coupling[0]) !== lc(rec.coupling[1])) {   // two separate coupled inductors (`@kind .. cinductor`): the K card is the link between them
      const [holder, other] = ls;   // the link is stored on the first inductor of the K card; its k is shared by all its partners
      if (holder.params.partner && Math.abs(holder.params.k - rec.params.k) > 1e-12) { drop(`${holder.id} is coupled to several inductors with different coefficients; a coupled inductor has one k for its partners.`); continue; }
      holder.params = {...holder.params, partner: [...partnerNames(holder.params.partner), other.id].join(' '), k: rec.params.k};
      byId.delete(lc(rec.id)); rec.dead = true;
      continue;
    }
    if (ls.some((l) => !l || l.type !== 'inductor' || l.dead)) { drop(`"${rec.coupling.join('" and "')}" must be two L cards of this netlist.`); continue; }
    if (lc(rec.coupling[0]) === lc(rec.coupling[1])) { drop('the coupling needs two different inductors.'); continue; }
    if (rec.coupling.some((n) => uses(n) !== 1)) { drop('an inductor shared by several K cards cannot be drawn with the two-winding transformer symbol.'); continue; }
    if (ls.some((l) => l.params.ic !== undefined && l.params.ic !== '')) { drop('inductors with IC= cannot be absorbed into the transformer symbol.'); continue; }
    rec.nodes = [...ls[0].nodes, ...ls[1].nodes]; rec.spelling = [...(ls[0].spelling ?? ls[0].nodes), ...(ls[1].spelling ?? ls[1].nodes)];
    rec.params = {l1: ls[0].params.value, l2: ls[1].params.value, k: rec.params.k, mut: mutual(rec.params.k, ls[0].params.value, ls[1].params.value)};
    if (rec.xfmrDots === false) rec.params.showDots = false;
    if (rec.xfmrCore === 'z') rec.params.core = 'z';
    if (rec.xfmrInvert) { [rec.nodes[2], rec.nodes[3]] = [rec.nodes[3], rec.nodes[2]]; [rec.spelling[2], rec.spelling[3]] = [rec.spelling[3], rec.spelling[2]]; rec.params.invert = true; }
    for (const l of ls) { byId.delete(lc(l.id)); l.dead = true; }
  }
  // diodes: parameters come from the .model
  for (const rec of recs.filter((r) => r.type === 'diode')) {
    const m = models.get(rec.model);
    if (!m || m.kind !== 'D') { D(rec.line, 'error', m ? 'wrong-model-kind' : 'unknown-model', m ? `Model "${rec.model}" is not a diode model.` : `Unknown diode model "${rec.model}".`); byId.delete(lc(rec.id)); rec.dead = true; continue; }
    m.used = true; rec.params = m.params;
  }
  // switches: VT/VH/RON/ROFF come from the .model
  for (const rec of recs.filter((r) => r.model && r.id[0].toUpperCase() === 'S')) {
    const m = models.get(rec.model);
    if (!m || m.kind !== 'SW') { D(rec.line, 'error', m ? 'wrong-model-kind' : 'unknown-model', m ? `Model "${rec.model}" is not a switch (SW) model.` : `Unknown switch model "${rec.model}".`); byId.delete(lc(rec.id)); rec.dead = true; continue; }
    m.used = true; rec.params = {...m.params};
    if (rec.swControl) {   // one control input: the node c+ is the pin `cp` or the signal written beside the symbol (no pin); c- (0) is dropped
      rec.params.control = rec.swControl.control; if (rec.swControl.signal) rec.params.signal = rec.swControl.signal;
      const keep = rec.swControl.control === 'pin' ? 3 : 2;
      rec.nodes = rec.nodes.slice(0, keep); rec.spelling = rec.spelling.slice(0, keep);
    }
  }
  // BJTs: polarity, model selection and parameters come from the .model
  for (const rec of recs.filter((r) => r.model && r.id[0].toUpperCase() === 'Q')) {
    const m = models.get(rec.model);
    if (!m || !BJT_TYPE[m.kind]) { D(rec.line, 'error', m ? 'wrong-model-kind' : 'unknown-model', m ? `Model "${rec.model}" is not an NPN/PNP model.` : `Unknown BJT model "${rec.model}".`); byId.delete(lc(rec.id)); rec.dead = true; continue; }
    m.used = true; rec.type = BJT_TYPE[m.kind]; rec.params = m.params;
  }
  // MOSFETs: polarity and VTO/KP/LAMBDA come from the .model; W/L from the card (descriptor defaults when absent)
  for (const rec of recs.filter((r) => r.model && r.id[0].toUpperCase() === 'M')) {
    const m = models.get(rec.model);
    if (!m || !MOS_TYPE[m.kind]) { D(rec.line, 'error', m ? 'wrong-model-kind' : 'unknown-model', m ? `Model "${rec.model}" is not an NMOS/PMOS model.` : `Unknown MOSFET model "${rec.model}".`); byId.delete(lc(rec.id)); rec.dead = true; continue; }
    m.used = true; rec.type = MOS_TYPE[m.kind];
    rec.params = {...m.params, ...rec.params};
  }
  for (const m of models.values()) if (!m.used) D(m.line, 'warning', 'unused-model', `Model "${m.name}" is not used by any component.`);
  // validate parameters with the analog schema; invalid cards are ignored
  for (const rec of recs.filter((r) => !r.dead)) {
    const v = validateParams(rec.type, rec.params);
    if (!v.ok) {
      for (const e of v.errors) D(rec.line, 'error', 'param-' + e.code, `${rec.id}: parameter "${e.param}" ${e.code === 'range' ? 'is out of range' : e.code === 'unknown-param' ? 'is unknown' : 'is invalid'}.`);
      byId.delete(lc(rec.id)); rec.dead = true;
    }
  }
  const live = recs.filter((r) => !r.dead);
  if (analysis.tran && analysis.ac === undefined) { /* nothing */ }

  /* ---- symbols from the layout comments (grounds, labels) and orphan checks ---- */
  const symbols = [];
  for (const k of L.order) {
    const pl = L.placements.get(k), r = byId.get(k);
    if (pl.kind === 'pos') {
      if (!r) { D(pl.line, 'warning', 'orphan-layout', `@pos refers to "${pl.id}", which has no card.`); }
      continue;
    }
    if (r) { D(pl.line, 'error', 'duplicate-id', `Duplicate component id "${pl.id}".`); continue; }
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(pl.id) || pl.id.includes('__')) { D(pl.line, 'error', 'invalid-name', `Invalid component id "${pl.id}".`); continue; }
    if (pl.kind === 'label' && !NODE_RE.test(pl.name)) { D(pl.line, 'warning', 'bad-layout', `@label ${pl.id}: invalid label name "${pl.name}".`); continue; }
    const rec = {id: pl.id, type: pl.kind === 'ground' ? 'ground' : 'netlabel', kind: pl.kind, line: pl.line, nodes: [], params: pl.kind === 'label' ? {name: pl.name} : {}};
    byId.set(k, rec); symbols.push(rec);
  }
  if (diagnostics.some((d) => d.code === 'duplicate-id' && d.severity === 'error')) { /* keep going: state is still built */ }

  /* ---- match with the previous document ---- */
  const prevComps = prev ? prev.components : [];
  const prevById = new Map(prevComps.map((c) => [lc(c.id), c]));
  const renames = new Map(); // old id -> new id
  const matchOf = new Map(); // rec -> prev comp
  for (const r of [...live, ...symbols]) { const p = prevById.get(lc(r.id)); if (p && p.type === r.type) matchOf.set(r, p); }
  if (prev) {
    // rename policy: an unmatched card pairs with an unmatched previous card of the same type and the same nodes (lower-cased)
    const sig = prevNodeSignatures(previousDoc);
    const usedPrev = new Set([...matchOf.values()].map((p) => p.id));
    for (const r of live) {
      if (matchOf.has(r)) continue;
      const cand = prevComps.find((p) => !usedPrev.has(p.id) && p.type === r.type && sig.get(p.id) === `${r.id[0].toUpperCase()}|${r.sig ?? r.nodes.join(' ')}`
        && !live.some((o) => o !== r && lc(o.id) === lc(p.id)));
      if (cand) { matchOf.set(r, cand); usedPrev.add(cand.id); renames.set(cand.id, r.id); }
    }
  }
  const matchedPrevIds = new Set([...matchOf.values()].map((p) => p.id));

  /* ---- working document ---- */
  const nodeNames = new Set(live.flatMap((r) => r.nodes));
  const meta = prev ? JSON.parse(JSON.stringify(prev.meta)) : {};
  if (title && title !== DEFAULT_TITLE) meta.title = title; else delete meta.title;
  if (tsaveCard) {   // the order of `.tran` and `.options tsave` is free
    if (!analysis.tran) D(tsaveCard.line, 'warning', 'tsave-without-tran', '.options tsave only applies to a .tran analysis; it is ignored and will not be written back.');
    else if (tsaveCard.value > 0) analysis.tran = {...analysis.tran, tsave: tsaveCard.value};
  }
  if (Object.keys(analysis).length) meta.analysis = analysis; else if (L.present || !prev) delete meta.analysis;
  const W = {reg, comps: [], junctions: [], wires: [], meta, counters: prev ? JSON.parse(JSON.stringify(prev.counters)) : {component: {}, wire: 0, junction: 0}, rec: new Map(), nodeNames};
  const order = [];
  if (prev) {
    const bySlot = new Map([...matchOf].map(([r, p]) => [p.id, r]));
    for (const p of prevComps) { const r = bySlot.get(p.id); if (r) order.push(r); }
    // previous grounds/labels not described by the text carry over when the text has no layout; visual-only types always do
    for (const r of live) if (!matchOf.has(r)) order.push(r);
    for (const r of symbols) if (!matchOf.has(r)) order.push(r);
  } else {
    for (const k of L.order) { const r = byId.get(k); if (r && !r.dead && !order.includes(r)) order.push(r); }
    for (const r of live) if (!order.includes(r)) order.push(r);
  }
  const carried = [];
  if (prev) for (const p of prevComps) {
    if (matchedPrevIds.has(p.id)) continue;
    const kind = getDescriptor(p.type)?.netlist?.kind, visual = !getDescriptor(p.type)?.simulatable;
    if (kind === 'note' || kind === 'drawing') continue;   // rebuilt from layout or carried from the previous document below
    if (visual || (!L.present && (kind === 'ground' || kind === 'label'))) carried.push(p);
  }
  const pending = [];                              // new components to place automatically
  const comps = [];
  for (const r of order) {
    const d = reg.getType(r.type), p = matchOf.get(r);
    const base = Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]));
    const params = {...base, ...r.params};
    for (const [f, k] of PROBE_KEYS) if (L.probes.get(lc(r.id))?.has(f) && k in base) params[k] = true;   // measurement flags (`* @probe`)
    // Inactive parameters stored by @params
    const extra = L.params.get(lc(r.id));
    if (extra && r.kind === 'card') {
      for (const [k, raw] of Object.entries(extra.kv)) {
        const spec = d.params[k];
        if (k === 'modelLevel' && raw === r.params[k]) continue;
        const fm = FOLDER_MODEL[r.type], savedFolder = !!fm && r.type !== 'diode' && k === fm.key && raw === fm.level && extra.kv[fm.key] === fm.level;   // the level that selects a model of the folder replaces the one read from the file
        const savedLocalDiode = r.type === 'diode' && ['folder-diode','simple-diode','ideal-diode'].includes(extra.kv.modelLevel) && ['is','n','cjo','vj','m','tt','bv','ibv'].includes(k);
        if (!spec || (k in r.params && !savedLocalDiode && !savedFolder)) { D(extra.line, 'warning', 'bad-layout', `@params ${r.id}: "${k}" ignored.`); continue; }
        let val;
        try { val = k === 'libraryFile' || k === 'exprs' ? decodeURIComponent(raw) : spec.type === 'number' ? tryNum(raw) : spec.type === 'boolean' ? (raw === 'true' ? true : raw === 'false' ? false : undefined) : raw.replace(/,/g, ' '); }
        catch { D(extra.line, 'warning', 'bad-layout', `@params ${r.id}: invalid encoding for "${k}".`); continue; }
        try { if (val === undefined) throw 0; resolveParams({...d, params: {[k]: spec}}, {[k]: val}); params[k] = val; } catch { D(extra.line, 'warning', 'bad-layout', `@params ${r.id}: invalid value for "${k}".`); }
      }
      // a symbol style that the block's other parameters do not allow (circular Sum with 4+ inputs): drawn with the default symbol
      const bad = 'symbolStyle' in extra.kv && typeof d.check === 'function' ? d.check(params) : null;
      if (bad?.param === 'symbolStyle') { D(extra.line, 'warning', 'bad-layout', `@params ${r.id}: ${bad.message} Drawn with the default symbol.`); params.symbolStyle = d.params.symbolStyle.default; }
    }
    // A text edit may replace the diode's model while leaving an old layout comment.
    // Never let stale metadata silently override the card the user just edited.
    if (r.type === 'diode' && params.modelLevel === 'folder-diode' &&
        (!params.libraryFile || !params.libraryModel || lc(params.libraryModel) !== lc(r.model ?? '') || !inputIncludes.has(lc(params.libraryFile)))) {
      params.libraryFile = ''; params.libraryModel = ''; params.modelLevel = 'spice-diode';
      for (const key of ['is','n','cjo','vj','m','tt','bv','ibv']) if (key in r.params) params[key] = r.params[key];
      D(extra?.line ?? r.line, 'warning', 'stale-library-reference', `${r.id}: library layout reference does not match the diode card and was cleared.`);
    }
    if (r.type !== 'diode' && usesFolderModel(r.type, params) &&   // BJT / MOSFET: the same check as the diode's
        (!params.libraryFile || !params.libraryModel || lc(params.libraryModel) !== lc(r.model ?? '') || !inputIncludes.has(lc(params.libraryFile)))) {
      const fm = FOLDER_MODEL[r.type];
      params.libraryFile = ''; params.libraryModel = ''; params[fm.key] = r.params[fm.key] ?? d.params[fm.key].default;
      D(extra?.line ?? r.line, 'warning', 'stale-library-reference', `${r.id}: library layout reference does not match the card and was cleared.`);
    }
    const wave = L.waves.get(lc(r.id));
    if (wave && r.kind === 'card') {   // only when the card still has exactly the shape of that mode (hand edits fall back to the plain PWL / PULSE)
      if (wave.kind === 'steps' && params.mode === 'pwl') {
        const t = String(params.points).split(' ').map(parseSpiceNumber), pts = Array.from({length: t.length / 2}, (_, i) => [t[2 * i], t[2 * i + 1]]);
        const st = stepsFromPoints(pts, wave.value);
        if (st) { params.mode = 'steps'; params.v0 = st.v0; params.steps = st.steps.flat().map(fmtNum).join(' '); params.trans = wave.value; params.points = base.points; }
      } else if (wave.kind === 'noise' && params.mode === 'pwl') {
        const t = String(params.points).split(' ').map(parseSpiceNumber), pts = Array.from({length: t.length / 2}, (_, i) => [t[2 * i], t[2 * i + 1]]);
        let back = null;
        try { back = noiseToPoints(wave.kv); } catch { /* invalid values: stays a plain PWL */ }
        const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-30);
        if (back && back.length === pts.length && back.every((q, i) => near(q[0], pts[i][0]) && near(q[1], pts[i][1]))) { params.mode = 'noise'; Object.assign(params, wave.kv); params.points = base.points; }
      } else if (wave.kind !== 'steps' && wave.kind !== 'noise' && params.mode === 'pulse') {
        const q = periodicFromPulse(wave.kind, params);
        if (q && (wave.kind !== 'square' || Math.abs(q.duty - wave.value) < 1e-6)) {
          params.mode = wave.kind; Object.assign(params, q);
          for (const k of PULSE_KEYS) params[k] = base[k];
        }
      }
    }
    for (const [k, v] of Object.entries(params)) if (typeof v === 'number' && close(base[k], v)) params[k] = base[k]; // schema defaults are exact
    if (p) for (const [k, v] of Object.entries(params)) if (k in p.params && sameValue(p.params[k], v)) params[k] = p.params[k];
    try { resolveParams(d, params); } catch (e) { D(r.line ?? 0, 'error', 'param-invalid', `${r.id}: ${e.message}`); continue; }
    const pl = L.placements.get(lc(r.id));
    const comp = {id: r.id, type: r.type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, ...(r.kind === 'card' && offLines.has(r.line) ? {disabled: true} : {}), params};
    let placed = false;
    if (pl) { comp.position = {x: pl.x, y: pl.y}; comp.rotation = pl.rot; comp.mirror = pl.mirror; if (pl.tilt && TILTABLE.has(comp.type)) comp.tilt = true; placed = true; const disp = L.display.get(lc(r.id)); if (disp) comp.display = disp; else if (p?.display && !pl) comp.display = p.display; }
    else if (p) { comp.position = {...p.position}; comp.rotation = p.rotation; comp.mirror = p.mirror; if (p.display) comp.display = {...p.display}; placed = true; }
    if (p && !pl && L.display.has(lc(r.id))) comp.display = L.display.get(lc(r.id));
    if (!placed) pending.push(comp);
    comps.push(comp); W.rec.set(r.id, r);
  }
  {
    const taken = new Set(comps.map((c) => lc(c.id)));
    for (const p of carried) taken.add(lc(p.id));
    const notes = L.present ? L.notes : prevComps.filter((c) => getDescriptor(c.type)?.netlist?.kind === 'note').map((c) => ({id: c.id, x: c.position.x, y: c.position.y, rot: c.rotation, ...c.params, mirror: c.mirror, line: 0}));
    const nd = reg.getType('note');
    for (const n of notes) {
      if (taken.has(lc(n.id))) { D(n.line, 'error', 'duplicate-id', `Duplicate component id "${n.id}".`); continue; }
      taken.add(lc(n.id));
      comps.push({id: n.id, type: 'note', domainId: nd.domainId, position: {x: n.x, y: n.y}, rotation: n.rot, mirror: n.mirror ?? false, params: resolveParams(nd, {text: n.text, size: n.size, width: n.width ?? 0, fontFamily: n.fontFamily ?? 'system-ui', color: n.color ?? 'currentColor', bold:n.bold ?? false, italic:n.italic ?? false, underline:n.underline ?? false, align:n.align ?? 'left', groupId:n.groupId ?? '', behind:n.behind ?? false, role:n.role ?? 'none'})});
      W.rec.set(n.id, {id: n.id, kind: 'note'});
    }
    const drawings = L.present ? L.drawings : prevComps.filter((c) => c.type === 'drawing').map((component) => ({component, line: 0}));
    for (const {component, line} of drawings) {
      const {id} = component;
      if (taken.has(lc(id))) { D(line, 'error', 'duplicate-id', `Duplicate component id "${id}".`); continue; }
      taken.add(lc(id));
      comps.push(component);
      W.rec.set(id, {id, kind: 'drawing'});
    }
  }
  for (const p of carried) { comps.push(JSON.parse(JSON.stringify(p))); W.rec.set(p.id, {id: p.id, kind: getDescriptor(p.type)?.netlist?.kind ?? 'visual'}); }
  // reuse previous objects when nothing changed (structural sharing, cheap equality in the command)
  W.comps = comps.map((c) => { const p = prevById.get(lc(c.id)); return p && p.id === c.id && jsonSame(p, c) ? p : c; });
  W.comps.forEach((c) => W.rec.set(c.id, W.rec.get(c.id)));
  const compById = () => new Map(W.comps.map((c) => [c.id, c]));

  // automatic placement of components without layout
  autoCount = pending.length;
  const pendingIds = new Set(pending.map((c) => c.id));
  const placedIds = new Set(W.comps.filter((c) => !pendingIds.has(c.id)).map((c) => c.id));
  const stateBefore = W.comps;
  const posOf = (c, portId) => portsOf(reg, c).find((q) => q.id === portId).position;
  const nodeOf = (c, i) => { const r = W.rec.get(c.id); return r.kind === 'card' ? r.nodes[i] : r.kind === 'label' ? lc(c.params.name) : null; };
  const unit = (v) => (v && (v.x || v.y) ? v : null);
  // Estimated bends of the wire between two pins that leave along their lead directions (da, db: unit vectors or null).
  const bendEstimate = (pa, da, pb, db) => {
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    if (dx === 0 && dy === 0) return 0;
    const ok = (d, vx, vy) => !d || (d.x * vx + d.y * vy > 0);
    if (dx === 0 || dy === 0) { const ux = sgn(dx), uy = sgn(dy); if (ok(da, ux, uy) && ok(db, -ux, -uy)) return 0; }
    else for (const first of [{x: sgn(dx), y: 0}, {x: 0, y: sgn(dy)}]) {
      const second = first.x ? {x: 0, y: sgn(dy)} : {x: sgn(dx), y: 0};
      if (ok(da, first.x, first.y) && ok(db, -second.x, -second.y)) return 1;
    }
    const ta = da ? da.x * dx + da.y * dy : 1, tb = db ? -(db.x * dx + db.y * dy) : 1;
    return ta >= 0 && tb >= 0 ? 2 : 3;
  };
  // Likely wires between the placed pins of every node (minimum spanning tree by distance): routes the next component must not block or sit on.
  const likelyEdges = () => {
    const byNode = new Map();
    for (const o of W.comps) if (placedIds.has(o.id)) portsOf(reg, o).forEach((q, j) => { const g = nodeOf(o, j); if (g && g !== '0') { if (!byNode.has(g)) byNode.set(g, []); byNode.get(g).push(q.position); } });
    const edges = [];
    for (const [g, ps] of byNode) {
      const inTree = [ps[0]], rest = ps.slice(1);
      while (rest.length) {
        let best = null;
        for (const t of inTree) for (let i = 0; i < rest.length; i++) { const d = dist(t, rest[i]); if (!best || d < best.d) best = {d, a: t, b: rest[i], i}; }
        rest.splice(best.i, 1); inTree.push(best.b);
        const {a, b} = best;
        edges.push({g, routes: a.x === b.x || a.y === b.y ? [[a, b]] : [[a, {x: b.x, y: a.y}, b], [a, {x: a.x, y: b.y}, b]]});
      }
    }
    return edges;
  };
  const BLOCK_COST = PL.block;
  const remaining = [...pending];
  while (remaining.length) {
    // next: the component with most pins on nodes that already have a placed pin (the layout grows along the connections); ties keep the card order
    const score = (pc) => { const c = W.comps.find((x) => x.id === pc.id); return componentPorts(reg, c).reduce((n, _, i) => { const g = nodeOf(c, i); return n + (g && g !== '0' && W.comps.some((o) => placedIds.has(o.id) && portsOf(reg, o).some((q, j) => nodeOf(o, j) === g)) ? 1 : 0); }, 0); };
    let pick = 0, pickScore = -1;
    if (PL.order) remaining.forEach((pc, k) => { const sc = score(pc); if (sc > pickScore) { pickScore = sc; pick = k; } });
    const pc = remaining.splice(pick, 1)[0];
    const c = W.comps.find((x) => x.id === pc.id);
    const gOf = (i) => nodeOf(c, i);
    const anchors = componentPorts(reg, c).map((port, i) => {
      const g = gOf(i);
      if (!g || g === '0') return [];
      return W.comps.filter((o) => placedIds.has(o.id) && o.id !== c.id).flatMap((o) => portsOf(reg, o).filter((q, j) => nodeOf(o, j) === g).map((q) => ({pos: q.position, dir: unit(q.dir)})));
    });
    const flat = anchors.flat().map((a) => a.pos);
    const target = flat.length ? {x: snap10(flat.reduce((s, a) => s + a.x, 0) / flat.length), y: snap10(flat.reduce((s, a) => s + a.y, 0) / flat.length)} : freeTarget(W);
    const gs = componentPorts(reg, c).map((_, i) => gOf(i));
    const edges = (PL.block ? likelyEdges() : []).map((e) => { const xs = e.routes.flat().map((q) => q.x), ys = e.routes.flat().map((q) => q.y); return {...e, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys)}; });
    const cost = (pos, sh) => {
      let s = flat.length ? 0.001 * dist(pos, target) : dist(pos, target);
      sh.ports.forEach((sp, i) => {
        const q = {x: pos.x + sp.off.x, y: pos.y + sp.off.y}, dq = unit(sp.dir);
        if (anchors[i].length) s += Math.min(...anchors[i].map((a) => dist(q, a.pos) + PL.bend * bendEstimate(q, dq, a.pos, a.dir)));
        else if (PL.ground && gs[i] === '0') s += PL.bend * (dq && dq.y > 0 ? 0 : dq && dq.x === 0 ? 2 : 1);   // a ground goes straight under the pin
      });
      // the body may not sit on the line of a likely wire of another pair of pins, nor a pin on the line of another node's wire
      const body = sh.body ? {x0: pos.x + sh.body.x - TOUCH, y0: pos.y + sh.body.y - TOUCH, x1: pos.x + sh.body.x + sh.body.w + TOUCH, y1: pos.y + sh.body.y + sh.body.h + TOUCH} : null;
      for (const e of edges) {
        const hitsBody = body && body.x0 < e.x1 && body.x1 > e.x0 && body.y0 < e.y1 && body.y1 > e.y0;
        if (hitsBody && e.routes.every((r) => r.some((pt, k) => k && segmentInRect(r[k - 1], pt, body)))) s += BLOCK_COST;
        sh.ports.forEach((sp, i) => {
          if (gs[i] === e.g) return;
          const q = {x: pos.x + sp.off.x, y: pos.y + sp.off.y};
          if (q.x < e.x0 || q.x > e.x1 || q.y < e.y0 || q.y > e.y1) return;
          if (e.routes.every((r) => r.some((pt, k) => k && onSegment(q, r[k - 1], pt)))) s += BLOCK_COST;
        });
      }
      return s;
    };
    const spot = searchSpot(W, c.type, {center: target, cost, exclude: c.id, params: c.params, margin: PL.margin ?? PLACE_MARGIN, radius: PLACE_RADIUS + 3 * ((PL.margin ?? PLACE_MARGIN) - PLACE_MARGIN)}) ?? {position: freeTarget(W), rotation: 0};
    const idx = W.comps.indexOf(c);
    W.comps[idx] = {...c, position: spot.position, rotation: spot.rotation};
    placedIds.add(c.id);
  }
  void stateBefore; void compById;

  /* ---- candidate geometry: text (when the text has layout) or the previous document ---- */
  const idMap = (id) => renames.get(id) ?? id;
  const canon = new Map(W.comps.map((c) => [lc(c.id), c.id]));
  const portExists = (id, pid) => { const c = W.comps.find((x) => x.id === id); return c && componentPorts(reg, c).some((q) => q.id === pid); };
  const useText = L.present;
  const srcJ = useText ? L.junctions.map((j) => ({id: j.id, position: j.position, line: j.line})) : (prev?.junctions ?? []).map((j) => ({id: j.id, position: {...j.position}}));
  const seenJ = new Set();
  for (const j of srcJ) {
    if (seenJ.has(j.id) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(j.id) || j.id.includes('__')) { D(j.line ?? 0, 'warning', 'bad-layout', `Junction "${j.id}" ignored.`); continue; }
    seenJ.add(j.id); W.junctions.push({id: j.id, position: j.position});
  }
  const ends = (s) => {
    if (s === '-') return {point: true};
    const m = /^(.+)\.([A-Za-z][A-Za-z0-9_]*)$/.exec(s);
    if (m) { const id = canon.get(lc(m[1])); return id && portExists(id, m[2]) ? {componentId: id, portId: m[2]} : null; }
    return W.junctions.some((j) => j.id === s) ? {junctionId: s} : null;
  };
  const srcW = useText ? L.wires.map((w) => ({id: w.id, from: ends(w.from), to: ends(w.to), pts: w.pts, line: w.line, stale: false}))
    : (prev?.wires ?? []).map((w) => {
      const f = (e) => e.componentId !== undefined ? (canon.has(lc(idMap(e.componentId))) && portExists(canon.get(lc(idMap(e.componentId))), e.portId) ? {componentId: canon.get(lc(idMap(e.componentId))), portId: e.portId} : null) : e;
      const pts = [...[w.from, w.to].map(() => null)];
      void pts;
      return {id: w.id, from: f(w.from), to: f(w.to), vertices: w.vertices, free: [w.from.point, w.to.point], line: 0};
    });
  const seenW = new Set(), pairKey = new Set();
  for (const w of srcW) {
    const bad = (why) => D(w.line ?? 0, 'warning', 'stale-wire', `Wire "${w.id}" dropped: ${why}.`);
    if (seenW.has(w.id) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(w.id) || w.id.includes('__')) { bad('invalid or duplicate id'); continue; }
    if (!w.from || !w.to) { bad('unknown endpoint'); continue; }
    let from = w.from, to = w.to, pts;
    if (useText) {
      from = w.from.point ? {point: {...w.pts[0]}} : w.from; to = w.to.point ? {point: {...w.pts.at(-1)}} : w.to;
      pts = w.pts;
    } else {
      from = w.from.point !== undefined ? {point: {...w.from.point}} : w.from; to = w.to.point !== undefined ? {point: {...w.to.point}} : w.to;
      pts = [null, ...w.vertices, null];
    }
    const st = stateOf(W), a = endpointPosition(st, reg, from), b = endpointPosition(st, reg, to);
    if (!a || !b) { bad('unresolved endpoint'); continue; }
    let path = useText ? pts : [a, ...w.vertices.map((v) => ({...v})), b];
    if (!samePoint(path[0], a) || !samePoint(path.at(-1), b)) { path = orthogonalizePath(followEnds(path, a, b)); if (useText) D(w.line, 'warning', 'stale-wire-geometry', `Wire "${w.id}" geometry did not match its endpoints and was adjusted.`); }
    if (!isOrthogonalPath(path)) path = orthogonalizePath(path);
    const ka = nodeEnd(from), kb = nodeEnd(to);
    if (ka !== undefined && ka === kb) { bad('identical endpoints'); continue; }
    const pk = ka !== undefined && kb !== undefined ? [ka, kb].sort().join('|') : null;
    if (pk && pairKey.has(pk)) { bad('duplicate wire'); continue; }
    if (pk) pairKey.add(pk);
    seenW.add(w.id); W.wires.push({id: w.id, from, to, vertices: path.slice(1, -1).map((p) => ({x: p.x, y: p.y}))});
  }
  const bumpCounters = () => {
    for (const c of W.comps) { const d = reg.getType(c.type), m = new RegExp(`^${d.prefix}(\\d+)$`).exec(c.id); if (m) W.counters.component[d.prefix] = Math.max(W.counters.component[d.prefix] ?? 0, +m[1]); }
    for (const w of W.wires) { const m = /^W(\d+)$/.exec(w.id); if (m) W.counters.wire = Math.max(W.counters.wire, +m[1]); }
    for (const j of W.junctions) { const m = /^J(\d+)$/.exec(j.id); if (m) W.counters.junction = Math.max(W.counters.junction, +m[1]); }
  };
  bumpCounters();
  const rebuilt = {wiresDropped: 0, wiresAdded: 0, labelsAdded: 0, groundsAdded: 0};
  const wires0 = W.wires.length;

  /* ---- keep the geometry that agrees with the node connectivity; drop what does not ---- */
  let relocated = new Set();
  for (let iter = 0; iter < 200; iter++) {
    const cl = clusters(W), byRoot = new Map();
    for (const p of cl.ports) { const g = groupOf(W, p.c, p.portId); if (g === null || g === undefined) continue; const r = cl.find(p.key); if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push({...p, g}); }
    let bad = null;
    for (const list of byRoot.values()) if (new Set(list.map((x) => x.g)).size > 1) { bad = list; break; }
    if (!bad) break;
    const count = new Map(); for (const x of bad) count.set(x.g, (count.get(x.g) ?? 0) + 1);
    let top = null; for (const x of bad) if (top === null || count.get(x.g) > count.get(top)) top = x.g;
    const minority = bad.filter((x) => x.g !== top);
    const touched = new Set(); let removed = false;
    for (const m of minority) {
      for (const w of [...W.wires]) if ((w.from.componentId === m.c.id && w.from.portId === m.portId) || (w.to.componentId === m.c.id && w.to.portId === m.portId)) {
        W.wires = W.wires.filter((x) => x !== w); removed = true;
        for (const e of [w.from, w.to]) if (e.junctionId !== undefined) touched.add(e.junctionId);
      }
    }
    if (removed) { tidy(W, touched); continue; }
    // no wire to drop: ports of different nodes coincide; move one component to free space
    const mv = minority.map((m) => m.c).find((c) => !relocated.has(c.id) && W.rec.get(c.id).kind !== 'visual');
    if (!mv) { D(0, 'error', 'geometry-conflict', 'Ports of different nodes coincide and cannot be separated.'); break; }
    relocated.add(mv.id);
    const spot = searchSpot(W, mv.type, {center: {...mv.position}, cost: (pos) => dist(pos, mv.position), exclude: mv.id});
    if (!spot) { D(0, 'error', 'geometry-conflict', `No free space to separate ${mv.id}.`); break; }
    W.comps = W.comps.map((c) => c.id === mv.id ? {...c, position: spot.position, rotation: spot.rotation} : c);
    D(0, 'warning', 'moved-overlap', `${mv.id} was moved: its ports coincided with ports of another node.`);
  }
  rebuilt.wiresDropped = Math.max(0, wires0 - W.wires.length);
  // drop junctions left without wires
  tidy(W, W.junctions.map((j) => j.id));
  void bumpCounters;

  /* ---- keepNodeNames: a label wired into the net of a renamed node follows the new name ---- */
  if (keepNodeNames) renameStaleLabels(W, live);

  /* ---- connect what the text connects but the geometry does not ---- */
  const cl = clusters(W), groups = new Map();
  const wiredKeys = new Set(W.wires.flatMap((w) => [w.from, w.to]).filter((e) => e.componentId !== undefined).map((e) => `${e.componentId}.${e.portId}`));
  for (const p of cl.ports) {
    const g = groupOf(W, p.c, p.portId);
    if (g === null || g === undefined) continue;
    if (!groups.has(g)) groups.set(g, []);
    const port = portsOf(reg, W.comps.find((c) => c.id === p.c.id)).find((q) => q.id === p.portId);
    groups.get(g).push({key: p.key, wired: wiredKeys.has(p.key), root: cl.find(p.key), c: p.c, portId: p.portId, pos: port.position, dir: port.dir, kind: W.rec.get(p.c.id).kind});
  }
  const spelling = new Map();
  for (const r of live) r.nodes.forEach((n, i) => { if (!spelling.has(n)) spelling.set(n, r.spelling[i]); });
  // named meters (voltmeter name / signs, ammeter arrow / named hall): lower-case signal -> the meter's spelling; ids of those meters
  const namedSignal = new Map(), namedMeterIds = new Set();
  for (const r of live) if (typeof r.params?.name === 'string' && r.params.name && ((r.type === 'voltmeter' && voltmeterTraits(r.params).named) || (r.type === 'ammeter' && ammeterTraits(r.params).named))) { namedSignal.set(lc(r.params.name), r.params.name); namedMeterIds.add(r.id); }
  for (const [g, ports] of [...groups].sort((a, b) => (a[0] === '0' ? -1 : b[0] === '0' ? 1 : 0))) {
    const byRoot = new Map();
    for (const p of ports) { if (!byRoot.has(p.root)) byRoot.set(p.root, []); byRoot.get(p.root).push(p); }
    if (g === '0') {
      for (const list of byRoot.values()) {
        if (list.some((p) => p.kind === 'ground' || (p.kind === 'label'))) continue;
        const pin = [...list].sort((a, b) => b.pos.y - a.pos.y || a.pos.x - b.pos.x)[0];
        const gd = reg.getType('ground');
        let spot = null;
        const nearOffsets = [[0, 30], [0, 40], [0, 50], [20, 30], [-20, 30], [40, 30], [-40, 30], [20, 40], [-20, 40], [0, 60], [60, 30], [-60, 30]];
        // crowded pins: widen the search to a ring of free spots (below, beside and above), nearest first, instead of falling back onto a neighbour
        const wide = [];
        for (let dx = -120; dx <= 120; dx += 10) for (let dy = -90; dy <= 120; dy += 10) if (!nearOffsets.some((o) => o[0] === dx && o[1] === dy) && Math.hypot(dx, dy) >= 20) wide.push([dx, dy]);
        wide.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
        // the spot is chosen by the wire it gives (bends first, then length), not by the first free one: a ground off the pin's column, or
        // under a pin that leaves sideways, made the U / Z steps of the first versions; ties go to the nearest offset (list order)
        const lead = pin.dir.x || pin.dir.y ? pin.dir : null;
        const sideways = lead ? [[lead.x * 20, 30], [lead.x * 30, 30], [lead.x * 20, 40], [lead.x * 40, 30]].filter((o) => o[0] !== 0) : [];
        let bestScore = Infinity, tried = 0;
        for (const off of [...nearOffsets, ...sideways, ...wide]) {
          if (spot && ++tried > 40) break;
          const c0 = {type: 'ground', rotation: 0, mirror: false, position: {x: pin.pos.x + off[0] - 10, y: pin.pos.y + off[1]}};
          const b = boxOf(reg, c0);
          if (schematicComponents(W).some((o) => rectOverlap(b, boxOf(reg, o), 4))) continue;
          // the ground's pin may not coincide with another port (coincident ports join nets: a short circuit)
          const gps = portsOf(reg, {...c0, id: '_'}), gp = gps.map((q) => q.position);
          if (W.comps.some((o) => portsOf(reg, o).some((q) => gp.some((r) => samePoint(q.position, r)))) || gp.some((r) => onAnyWire(W, r)) || bodyOnWire(W, symbolBodyBox(reg, c0), pin)) continue;
          const used = W.wires.some((w) => [w.from, w.to].some((x) => x.componentId === pin.c.id && x.portId === pin.portId));
          const {points} = planRoute(W, pin.pos, gps[0].position, used ? null : pin.dir, gps[0].dir, [inset(b)]);
          const sc = bendsOf(points) * 100 + points.slice(1).reduce((n, q, i) => n + dist(q, points[i]), 0);
          if (sc < bestScore) { bestScore = sc; spot = c0.position; }
          if (bendsOf(points) === 0 && !tried) break;
        }
        spot ??= {x: pin.pos.x - 10, y: pin.pos.y + 30};
        const gc = addComponent(W, 'ground', spot, 0);
        rebuilt.groundsAdded++;
        addWire(W, {componentId: pin.c.id, portId: pin.portId}, {componentId: gc.id, portId: gd.ports[0].id}); rebuilt.wiresAdded++;
      }
      continue;
    }
    const cls = [...byRoot.values()];
    const meterName = namedSignal.get(lc(g));   // the node of a named meter: an automatic net label of the meter's name
    const labelName = meterName ?? spelling.get(g) ?? g;
    let addedLabel = false;
    // the label's pin may not coincide with another port (coincident ports join nets); strict (keepNodeNames): the other leads are
    // also tried when the pin's own lead is crowded, and without a clean spot nothing is added and false is returned
    // Spots for the label of `pin` (every direction in strict mode, else the pin's own lead), each scored by the wire it gives: bends first, then
    // length, with crossings and pins on the route counted: the label goes where the wire is straight, not at the first free spot.
    const labelSpots = (pin, strict) => {
      const d0 = pin.dir.x || pin.dir.y ? pin.dir : {x: 1, y: 0};
      const dirs = strict ? [d0, {x: d0.y, y: d0.x}, {x: -d0.y, y: -d0.x}, {x: -d0.x, y: -d0.y}] : [d0];
      const used = W.wires.some((w) => [w.from, w.to].some((x) => x.componentId === pin.c.id && x.portId === pin.portId));
      const spots = [], ctx = {wires: W.wires.map((w) => wirePts(W, w)), pins: W.comps.flatMap((c) => portsOf(reg, c).map((q) => q.position)),
        bodies: schematicComponents(W).map((c) => { const bx = symbolBodyBox(reg, c); return {r: {x0: bx.x - TOUCH, y0: bx.y - TOUCH, x1: bx.x + bx.w + TOUCH, y1: bx.y + bx.h + TOUCH}, ports: portsOf(reg, c).map((q) => q.position)}; })};
      for (let k = 2; k <= 8 && spots.length < 16; k++) for (const dir of dirs) {
        const rot = dir.x > 0 ? 0 : dir.y > 0 ? 90 : dir.x < 0 ? 180 : 270;
        {
          const c0 = {type: 'netlabel', rotation: rot, mirror: false, position: {x: pin.pos.x + dir.x * k * 10, y: pin.pos.y + dir.y * k * 10}};
          if (schematicComponents(W).some((o) => rectOverlap(boxOf(reg, c0), boxOf(reg, o), 0))) continue;
          // the label's pin may never land on another port: coincident ports join nets (it would short the node to that port's net)
          const lp = portsOf(reg, {...c0, id: '_', params: {name: labelName}}), pp = lp.map((q) => q.position);
          if (W.comps.some((o) => portsOf(reg, o).some((q) => pp.some((r) => samePoint(q.position, r)))) || pp.some((r) => onAnyWire(W, r))) continue;
          if (bodyOnWire(W, symbolBodyBox(reg, c0), pin)) continue;   // a wire already runs through the label's text
          const {points} = planRoute(W, pin.pos, pp[0], used ? null : pin.dir, lp[0].dir, [inset(boxOf(reg, c0))]);
          spots.push({c0, score: routeCost(W, points, ctx) + k});
        }
      }
      return spots.sort((x, y) => x.score - y.score);
    };
    const labelAt = (pin, strict = false, probe = false) => {
      const d0 = pin.dir.x || pin.dir.y ? pin.dir : {x: 1, y: 0};
      let spots = labelSpots(pin, strict);
      if (!strict && (!spots.length || spots[0].score >= 1000)) { const more = labelSpots(pin, true); if (more.length && (!spots.length || more[0].score < spots[0].score)) spots = more; }   // the lead is blocked: other sides
      const found = spots[0]?.c0 ?? null;
      if (probe) return found ? spots[0].score : Infinity;
      if (strict && !found) return false;
      addedLabel = true;
      const rot0 = d0.x > 0 ? 0 : d0.y > 0 ? 90 : d0.x < 0 ? 180 : 270;
      const c0 = found ?? {position: {x: pin.pos.x + d0.x * 20, y: pin.pos.y + d0.y * 20}, rotation: rot0};
      const lc0 = addComponent(W, 'netlabel', c0.position, c0.rotation, {name: labelName});
      rebuilt.labelsAdded++;
      addWire(W, {componentId: pin.c.id, portId: pin.portId}, {componentId: lc0.id, portId: 'p'}); rebuilt.wiresAdded++;
      return true;
    };
    if (meterName) {
      // the named meter is itself the label of its node (a named voltmeter / the arrow has no pin there; a named Hall's pin may stand alone):
      // each cluster of consumers that has neither a label nor the meter's pin reaches it through a label with the meter's name
      const isMeter = (p) => p.kind === 'card' && namedMeterIds.has(p.c.id);
      for (const list of cls) if (!list.some((p) => p.kind === 'label' || isMeter(p))) { const pin = [...list].sort((x, y) => Number(x.wired) - Number(y.wired))[0]; if (!labelAt(pin, true)) labelAt(pin); }
      continue;
    }
    const root = cls.reduce((a, b) => (b.length > a.length ? b : a), cls[0]);
    const tree = [root], rest = cls.filter((x) => x !== root);
    let treeLabelled = root.some((p) => p.kind === 'label');
    while (rest.length) {
      let best = null;
      for (const t of tree.flat()) for (let i = 0; i < rest.length; i++) for (const b of rest[i]) {
        const dd = dist(t.pos, b.pos);
        if (!best || dd < best.d) best = {d: dd, a: t, b, i};
      }
      const [cluster] = rest.splice(best.i, 1);
      if (best.d <= WIRE_MAX_DISTANCE) { addWire(W, {componentId: best.a.c.id, portId: best.a.portId}, {componentId: best.b.c.id, portId: best.b.portId}); rebuilt.wiresAdded++; }
      else {
        if (!treeLabelled && !cluster.some((p) => p.kind === 'label')) { labelAt(best.a); treeLabelled = true; }
        if (!cluster.some((p) => p.kind === 'label')) labelAt(best.b);
        else if (!treeLabelled) { labelAt(best.a); treeLabelled = true; }
      }
      tree.push(cluster);
    }
    if (keepNodeNames && isUserNode(g) && !addedLabel && !ports.some((p) => p.kind === 'label')) keepLabel(ports, labelAt);
  }

  /* ---- finish ---- */
  bumpCounters();
  const out = {version: FORMAT_VERSION, domain: ANALOG_DOMAIN_ID, components: W.comps, junctions: W.junctions, wires: W.wires, meta: W.meta, counters: W.counters};
  // reuse previous wire/junction objects
  if (prev) {
    out.wires = out.wires.map((w) => { const p = prev.wires.find((x) => x.id === w.id); return p && jsonSame(p, w) ? p : w; });
    out.junctions = out.junctions.map((j) => { const p = prev.junctions.find((x) => x.id === j.id); return p && jsonSame(p, j) ? p : j; });
  }
  const autoWires = W.autoWires ?? new Set();
  // wires that leave one pin together and part later: the branch point gets a junction (dot) where they part, not on the pin
  const plain = splitSharedRuns(JSON.parse(JSON.stringify(out)), reg, {only: autoWires}).state;
  try { validateState(plain, reg); }
  catch (e) { if (!(e instanceof EditorError)) throw e; D(0, 'error', 'invalid-document', e.message); return finish(null); }
  if (!prev) return finish(plain);
  const summary = {added: [], removed: [], changed: [], renamed: [...renames], rebuilt};
  const newIds = new Set(plain.components.map((c) => c.id));
  for (const c of plain.components) { const p = prevById.get(lc(c.id)); if (!p || p.id !== c.id) { if (![...renames.values()].includes(c.id)) summary.added.push(c.id); } else if (!jsonSame(p, c)) summary.changed.push(c.id); }
  for (const p of prevComps) if (!newIds.has(p.id) && !renames.has(p.id)) summary.removed.push(p.id);
  return finish(plain, summary);
}

/** Node signature `type|n1 n2 ...` of every card of the previous document (from its own netlist); empty when it cannot be built. */
function prevNodeSignatures(previousDoc) {
  const sig = new Map();
  let text;
  try { text = buildNetlist(previousDoc, {layout: true}).text.replace(/^\* @off /gm, ''); } catch { return sig; }
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l || l[0] === '.' || l[0] === '*') continue;
    const t = tokenizeLine(l), type = CARD_TYPES[t[0][0].toUpperCase()], bs = behavioralSignature(l);
    if (bs !== null) { sig.set(t[0], `E|${bs}`); continue; }
    if (type) sig.set(t[0], `${t[0][0].toUpperCase()}|${cardNodes(t).map((n) => (n === '0' ? '0' : lc(n))).join(' ')}`);
  }
  return sig;
}

/**
 * Domain-agnostic diff-apply: parse `text` with the document's domain package (previousDoc = the current document) and, when
 * there are no errors, replace the state in ONE undoable history entry (stack.applyState). With errors the document is NOT
 * changed. Returns {ok, changed, diagnostics, summary}.
 */
export function applyNetlistText(stack, text, {label = 'aplicar netlist', keepNodeNames = false, files = null} = {}) {
  const doc = stack.doc, pkg = doc.registry.getPackage(doc.domain);
  if (typeof pkg.parse !== 'function') throw new EditorError('no-parser', `O domínio "${doc.domain}" não implementa parse.`);
  const r = pkg.parse(text, {previousDoc: doc, registry: doc.registry, keepNodeNames, files});
  if (!r.ok || !r.state) return {ok: false, changed: false, diagnostics: r.diagnostics};
  const changed = stack.applyState(r.state, label);
  return {ok: true, changed, diagnostics: r.diagnostics, summary: r.summary};
}
