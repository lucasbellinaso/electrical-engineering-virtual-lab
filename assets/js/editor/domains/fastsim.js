// Domain package "fastsim" of the generic visual editor: components of the fast switched-systems simulator (docs/FAST-SIM.md, section 4).
// Pure data, no DOM. Numeric parameters are TEXT (type 'string'): the editor's 'number' type rejects strings, and FAST-SIM.md allows every
// parameter to be a number or an expression of the Script Studio language evaluated after `init` ('Vdc/2', '[1 2; 3 4]', '1e-3').
// Port kinds: electrical/mechanical/thermal ports are kind 'electrical' with domain 'electrical'|'mechanical'|'thermal' (so the editor only
// joins ports of the same physical domain); signals are 'signal-in'/'signal-out' with domain 'signal'.
//
// Variable port counts (sum, mux, demux, script, port) are NOT supported by the descriptor contract (no dynamic ports), so each count is a
// separate editor type (sum, sum3, sum4, mux, mux3, ...). FASTSIM_ALIASES maps them to the base type of FAST-SIM.md section 4 and
// normalizeDiagram() rewrites an editor document into that canonical form (base type + n / nin / nout / portKind params) before simulation.
export const FASTSIM_DOMAIN_ID = 'fastsim';
export const SIGNAL_DOMAIN = 'signal';
export const DOMAINS = Object.freeze({e: 'electrical', m: 'mechanical', th: 'thermal', in: SIGNAL_DOMAIN, out: SIGNAL_DOMAIN});

const KIND = {e: 'electrical', m: 'electrical', th: 'electrical', in: 'signal-in', out: 'signal-out'};
const port = (k, id, x, y, label, relay) => ({id, kind: KIND[k], domain: DOMAINS[k], offset: {x, y}, ...(label ? {label} : {}), ...(relay ? {relay: true} : {})});
/** Port list helper for signal blocks: inputs on the left (x=0), outputs on the right (x=W); centred when there is one on that side of a taller block. */
function blockPorts(ins, outs, W, centre) {
  const H = Math.max(40, 20 * Math.max(ins.length, outs.length) + 20);
  const y = (i, n) => (centre && n === 1 && H > 40 ? H / 2 : 20 + 20 * i);
  return {W, H, ports: [...ins.map((id, i) => port('in', id, 0, y(i, ins.length))), ...outs.map((id, i) => port('out', id, W, y(i, outs.length)))]};
}
const num = (def, unit) => ({type: 'string', default: def, ...(unit ? {unit} : {})});
const txt = (def) => ({type: 'string', default: def});
const OPS = ['>', '<', '>=', '<='];

/** SPECS[type] = {prefix, cat, sym, W, H, ports, params, val:[param, unit]} (W,H = body box of the symbol, used by fastsim-view.js). */
const SPECS = {};
function def(type, o) {
  const box = o.W ? {W: o.W, H: o.H} : {W: 60, H: 40};
  SPECS[type] = {sym: type, params: {}, ...box, ...o};
}
const E2 = (n1 = 'p', n2 = 'n', k = 'e') => [port(k, n1, 0, 20), port(k, n2, 60, 20)];

// ---- net labels (same name = same net, no wire needed; editor netLabel contract, names are case-sensitive) ----
// Electrical labels join electrical pins; signal labels are goto/from: `goto` takes a signal from a driver, `from` gives it to any number of inputs.
// Their ports are `relay` (not counted as drivers), and the labels are dropped from the simulation netlist (model.js). Keep electrical and signal
// label names distinct (all labels share one name space). The label is drawn as a flag whose pin side is the wire side.
const LABEL = {pattern: '^[A-Za-z_][A-Za-z0-9_]{0,23}$'};
export const LABEL_TYPES = Object.freeze(['net_label', 'netlabel', 'th_label', 'goto', 'from']);
def('net_label', {prefix: 'NL', cat: 'routing', W: 70, H: 20, ports: [port('e', 'p', 0, 10)], params: {name: txt('Vbus')}, netLabel: {param: 'name', caseSensitive: true, ...LABEL}});
def('netlabel', {prefix: 'NL', cat: 'routing', W: 70, H: 20, ports: [port('e', 'p', 0, 10)], params: {name: txt('Vbus')}, netLabel: {param: 'name', caseSensitive: true, ...LABEL}});   // same as net_label (name of the SPICE editor's netlabel)
def('th_label', {prefix: 'TL', cat: 'routing', W: 70, H: 20, ports: [port('th', 'p', 0, 10)], params: {name: txt('Tcase')}, netLabel: {param: 'name', caseSensitive: true, ...LABEL}});
def('goto', {prefix: 'GT', cat: 'routing', W: 70, H: 20, ports: [port('in', 'u', 0, 10, undefined, true)], params: {name: txt('sig1')}, netLabel: {param: 'name', caseSensitive: true, ...LABEL}});
def('from', {prefix: 'FRM', cat: 'routing', W: 70, H: 20, ports: [port('out', 'y', 70, 10, undefined, true)], params: {name: txt('sig1')}, netLabel: {param: 'name', caseSensitive: true, ...LABEL}});
// ---- electrical ----
def('ground', {prefix: 'GND', cat: 'electrical', W: 40, H: 30, ports: [port('e', 'p', 20, 0)]});
def('resistor', {prefix: 'R', cat: 'electrical', ports: E2(), params: {R: num('1', 'Ω')}, val: ['R', 'Ω']});
def('inductor', {prefix: 'L', cat: 'electrical', ports: E2(), params: {L: num('1e-3', 'H'), i0: num('0', 'A'), rpar: num('0', 'Ω')}, val: ['L', 'H']});
def('capacitor', {prefix: 'C', cat: 'electrical', ports: E2(), params: {C: num('1e-6', 'F'), v0: num('0', 'V')}, val: ['C', 'F']});
def('vcontrolled', {prefix: 'VC', cat: 'electrical', ports: [...E2(), port('in', 'u', 30, 0)], params: {gain: num('1', 'V/V')}, val: ['gain', '']});
def('icontrolled', {prefix: 'IC', cat: 'electrical', ports: [...E2(), port('in', 'u', 30, 0)], params: {gain: num('1', 'A/V')}, val: ['gain', '']});
// ---- nonlinear elements by piecewise-linear table (FAST-SIM.md section 8): `mode` = table | fn (sampled function of scripts.functions) | simple ----
const MODE = (options, d) => ({type: 'enum', options, default: d});
def('nl_resistor', {prefix: 'RN', cat: 'nonlinear', ports: E2(), params: {mode: MODE(['table', 'fn'], 'table'), v: num('[-1 0 1]', 'V'), i: num('[-1 0 2]', 'A'), fn: txt('iv'), range: txt('[-1 1]'), n: txt('32'), gmin: num('0', 'S')}, val: ['mode', '']});
def('diode_curve', {prefix: 'DN', cat: 'nonlinear', ports: E2('a', 'k'), params: {Is: num('1e-12', 'A'), n: txt('1'), Vt: num('25.85e-3', 'V'), range: txt('[-1 0.9]'), segments: txt('64'), gmin: num('1e-12', 'S')}, val: ['Is', 'A']});
def('sat_inductor', {prefix: 'LS', cat: 'nonlinear', ports: E2(), params: {mode: MODE(['simple', 'table', 'fn'], 'simple'), Lunsat: num('10e-3', 'H'), Lsat: num('1e-3', 'H'), Isat: num('5', 'A'),
  i: num('[-10 -5 5 10]', 'A'), lambda: num('[-0.055 -0.05 0.05 0.055]', 'Wb'), fn: txt('lambda_i'), range: txt('[-10 10]'), n: txt('32'), i0: num('0', 'A'), rpar: num('0', 'Ω')}, val: ['Lunsat', 'H']});
def('nl_capacitor', {prefix: 'CN', cat: 'nonlinear', ports: E2(), params: {mode: MODE(['table', 'fn'], 'table'), v: num('[-10 -5 5 10]', 'V'), q: num('[-7.5e-6 -5e-6 5e-6 7.5e-6]', 'C'), fn: txt('q_v'), range: txt('[-10 10]'), n: txt('32'), v0: num('0', 'V'), rser: num('0', 'Ω')}, val: ['mode', '']});
def('voltmeter', {prefix: 'VM', cat: 'electrical', ports: [...E2(), port('out', 'v', 30, 40)]});
def('ammeter', {prefix: 'AM', cat: 'electrical', ports: [...E2(), port('out', 'i', 30, 40)]});
// ---- same names and port ids as the SPICE editor (analog.js): controlled sources, coupled inductor / transformers, probes (simplified models, FAST-SIM.md section 4) ----
const dep = (prefix, k, unit) => ({prefix, cat: 'electrical', W: 60, H: 60, ports: [port('e', 'op', 30, 0), port('e', 'on', 30, 60), port('e', 'cp', 0, 10), port('e', 'cn', 0, 50)], params: {[k]: num('1', unit)}, val: [k, unit]});
def('vcvs', dep('E', 'gain', 'V/V'));
def('vccs', dep('G', 'gm', 'S'));
def('cccs', dep('F', 'gain', 'A/A'));
def('ccvs', dep('H', 'r', 'Ω'));
def('vprobe', {prefix: 'VP', cat: 'electrical', ports: [port('e', 'p', 0, 20), port('out', 'v', 60, 20)]});
def('cinductor', {prefix: 'LK', cat: 'electrical', W: 60, H: 60, ports: [port('e', 'a1', 0, 10), port('e', 'b1', 60, 10), port('e', 'a2', 0, 50), port('e', 'b2', 60, 50)],
  params: {L1: num('1e-3', 'H'), L2: num('1e-3', 'H'), k: num('0.9'), i1: num('0', 'A'), i2: num('0', 'A'), rpar: num('0', 'Ω')}});
/** N-winding transformer: winding k = pins (a, b); odd windings on the left, even on the right. Params: n_k (turns), r_k (Ω), ll_k (leakage, H), lm (magnetizing, referred to winding 1), rpar. */
function transformer(type, nw) {
  const left = Math.ceil(nw / 2), ports = [];
  for (let k = 1; k <= nw; k++) {
    const j = (k - 1) >> 1, x = k % 2 ? 0 : 60, y = 10 + 40 * j;
    const [a, b] = nw === 2 ? (k === 1 ? ['p1', 'p2'] : ['s1', 's2']) : [`w${k}a`, `w${k}b`];
    ports.push(port('e', a, x, y), port('e', b, x, y + 20));
  }
  const params = {lm: num('0.1', 'H'), rpar: num('0', 'Ω')};
  for (let k = 1; k <= nw; k++) Object.assign(params, {['n' + k]: num('1'), ['r' + k]: num('0', 'Ω'), ['ll' + k]: num('0', 'H')});
  def(type, {prefix: 'TR', cat: 'electrical', sym: 'transformer', W: 60, H: Math.max(60, 40 * left), ports, params});
}
transformer('transformer', 2);
for (const n of [3, 4, 5, 6]) transformer('transformer' + n, n);
// ---- electrical sources ----
def('vdc', {prefix: 'V', cat: 'sources', ports: E2(), params: {V: num('12', 'V')}, val: ['V', 'V']});
def('vgnd', {prefix: 'VG', cat: 'sources', W: 40, H: 50, ports: [port('e', 'p', 20, 0)], params: {V: num('12', 'V')}, val: ['V', 'V']});   // source between the pin and ground
def('vsine', {prefix: 'VS', cat: 'sources', ports: E2(), params: {Vpk: num('311', 'V'), f: num('60', 'Hz'), phase: num('0', '°'), offset: num('0', 'V')}, val: ['Vpk', 'V']});
def('vsine3', {prefix: 'VT', cat: 'sources', W: 60, H: 60, ports: [port('e', 'a', 0, 10), port('e', 'b', 0, 30), port('e', 'c', 0, 50), port('e', 'n', 60, 30)],
  params: {Vll: num('380', 'V'), f: num('60', 'Hz'), phase: num('0', '°')}, val: ['Vll', 'V']});
def('idc', {prefix: 'IS', cat: 'sources', ports: E2(), params: {I: num('1', 'A')}, val: ['I', 'A']});
// ---- power semiconductors ----
def('switch', {prefix: 'SW', cat: 'power', ports: [...E2(), port('in', 'g', 30, 0)], params: {Ron: num('1e-3', 'Ω'), Roff: num('1e7', 'Ω')}});
def('diode', {prefix: 'D', cat: 'power', ports: E2('a', 'k'), params: {Ron: num('10e-3', 'Ω'), Roff: num('1e7', 'Ω'), Vf: num('0.7', 'V')}});
def('igbt', {prefix: 'Q', cat: 'power', W: 60, H: 60, ports: [port('e', 'c', 30, 0), port('e', 'e', 30, 60), port('in', 'g', 0, 30), port('th', 'j', 60, 30)],
  params: {Ron: num('1e-3', 'Ω'), Roff: num('1e7', 'Ω'), Vce0: num('1', 'V'), rce: num('8e-3', 'Ω'), Vf: num('1', 'V'), rf: num('5e-3', 'Ω'),
    Eon: num('2.5e-3', 'J'), Eoff: num('1.5e-3', 'J'), Err: num('1e-3', 'J'), Vref: num('600', 'V'), Iref: num('50', 'A'), Rth_jc: num('0.3', 'K/W'),
    Cth_j: num('0', 'J/K'), Tj0: num('25', '°C')}});
def('mosfet', {prefix: 'MQ', cat: 'power', W: 60, H: 60, ports: [port('e', 'd', 30, 0), port('e', 's', 30, 60), port('in', 'g', 0, 30), port('th', 'j', 60, 30)],
  params: {Ron: num('10e-3', 'Ω'), Roff: num('1e7', 'Ω'), Vf: num('0.8', 'V'), rf: num('5e-3', 'Ω'),
    Eon: num('100e-6', 'J'), Eoff: num('60e-6', 'J'), Err: num('20e-6', 'J'), Vref: num('400', 'V'), Iref: num('20', 'A'), Rth_jc: num('0.5', 'K/W'),
    Cth_j: num('0', 'J/K'), Tj0: num('25', '°C')}});
def('thyristor', {prefix: 'TH', cat: 'power', ports: [...E2('a', 'k'), port('in', 'g', 48, 40)], params: {Ron: num('1e-3', 'Ω'), Roff: num('1e7', 'Ω'), Vf: num('1', 'V'), Ih: num('0.01', 'A')}});
// ---- machines ----
def('induction_motor', {prefix: 'M', cat: 'machines', W: 60, H: 60, ports: [port('e', 'a', 0, 10), port('e', 'b', 0, 30), port('e', 'c', 0, 50), port('m', 'shaft', 60, 30)],
  params: {Rs: num('0.5', 'Ω'), Rr: num('0.4', 'Ω'), Ls: num('2e-3', 'H'), Lr: num('2e-3', 'H'), Lm: num('60e-3', 'H'), p: num('2'), J: num('0.05', 'kg·m²'), B: num('0.005', 'N·m·s/rad')}});
def('dc_machine', {prefix: 'MD', cat: 'machines', W: 60, H: 60, ports: [port('e', 'a', 0, 10), port('e', 'b', 0, 50), port('m', 'shaft', 60, 30)],
  params: {Ra: num('0.5', 'Ω'), La: num('5e-3', 'H'), k: num('0.5', 'V·s/rad'), J: num('0.01', 'kg·m²'), B: num('1e-3', 'N·m·s/rad'), w0: num('0', 'rad/s')}});
def('pmsm', {prefix: 'MP', cat: 'machines', W: 60, H: 60, ports: [port('e', 'a', 0, 10), port('e', 'b', 0, 30), port('e', 'c', 0, 50), port('m', 'shaft', 60, 30), port('out', 'theta', 30, 60)],
  params: {Rs: num('0.5', 'Ω'), Ls: num('5e-3', 'H'), lambda: num('0.1', 'Wb'), p: num('4'), theta0: num('0', '°'), J: num('0.01', 'kg·m²'), B: num('1e-3', 'N·m·s/rad'), w0: num('0', 'rad/s')}});
// ---- mechanical (rotational) ----
def('mech_ground', {prefix: 'MG', cat: 'mechanical', W: 40, H: 30, ports: [port('m', 'p', 20, 0)]});
def('inertia', {prefix: 'JM', cat: 'mechanical', W: 60, H: 40, ports: [port('m', 'p', 0, 20)], params: {J: num('0.01', 'kg·m²'), w0: num('0', 'rad/s')}, val: ['J', 'kg·m²']});
def('friction', {prefix: 'FR', cat: 'mechanical', ports: E2('p', 'n', 'm'), params: {B: num('1e-3', 'N·m·s/rad')}, val: ['B', '']});
def('torque_source', {prefix: 'TQS', cat: 'mechanical', ports: [...E2('p', 'n', 'm'), port('in', 'u', 30, 0)], params: {gain: num('1', 'N·m')}, val: ['gain', '']});
def('speed_sensor', {prefix: 'SPS', cat: 'mechanical', ports: [port('m', 'p', 0, 20), port('out', 'w', 60, 20)]});
def('torque_sensor', {prefix: 'TQM', cat: 'mechanical', ports: [...E2('p', 'n', 'm'), port('out', 'T', 30, 40)]});
// ---- thermal ----
def('thermal_ground', {prefix: 'TG', cat: 'thermal', W: 40, H: 30, ports: [port('th', 'p', 20, 0)]});
def('ambient', {prefix: 'AMB', cat: 'thermal', W: 40, H: 40, ports: [port('th', 'p', 20, 0)], params: {T: num('25', '°C')}, val: ['T', '°C']});
def('thermal_resistor', {prefix: 'RT', cat: 'thermal', ports: E2('p', 'n', 'th'), params: {R: num('1', 'K/W')}, val: ['R', 'K/W']});
def('thermal_capacitor', {prefix: 'CT', cat: 'thermal', W: 40, H: 40, ports: [port('th', 'p', 20, 0)], params: {C: num('10', 'J/K'), T0: num('25', '°C')}, val: ['C', 'J/K']});
def('heatsink', {prefix: 'HS', cat: 'thermal', W: 60, H: 50, ports: [port('th', 'p', 30, 0)], params: {Rth: num('0.1', 'K/W'), Cth: num('500', 'J/K'), Tamb: num('40', '°C')}, val: ['Rth', 'K/W']});
def('temp_sensor', {prefix: 'TSN', cat: 'thermal', ports: [port('th', 'p', 0, 20), port('out', 'T', 60, 20)]});
// ---- signal blocks ----
const block = (type, ins, outs, o = {}) => { const b = blockPorts(ins, outs, o.W ?? 80, o.centre); def(type, {...o, W: b.W, H: b.H, ports: b.ports}); };
block('constant', [], ['y'], {prefix: 'K', cat: 'sources', params: {value: txt('1')}, val: ['value', '']});
block('step', [], ['y'], {prefix: 'ST', cat: 'sources', params: {t0: num('0', 's'), before: txt('0'), after: txt('1')}});
block('sine', [], ['y'], {prefix: 'SIN', cat: 'sources', params: {amp: txt('1'), f: num('50', 'Hz'), phase: num('0', '°'), offset: txt('0')}});
block('ramp', [], ['y'], {prefix: 'RMP', cat: 'sources', params: {slope: txt('1'), t0: num('0', 's')}});
block('carrier', [], ['y'], {prefix: 'CAR', cat: 'sources', params: {f: num('10e3', 'Hz'), min: txt('-1'), max: txt('1'), phase: num('0', '°')}, val: ['f', 'Hz']});
block('gain', ['u'], ['y'], {prefix: 'G', cat: 'math', params: {K: txt('1')}, val: ['K', '']});
const signs = (n) => ({signs: txt(n === 2 ? '+-' : '+'.repeat(n))});
for (const n of [2, 3, 4]) block(n === 2 ? 'sum' : 'sum' + n, Array.from({length: n}, (_, i) => 'u' + (i + 1)), ['y'], {prefix: n === 2 ? 'SUM' : 'SUM' + n + 'X', cat: 'math', centre: true, params: signs(n), val: ['signs', '']});
block('product', ['u1', 'u2'], ['y'], {prefix: 'PR', cat: 'math', centre: true});
block('saturation', ['u'], ['y'], {prefix: 'SAT', cat: 'math', params: {lower: txt('-1'), upper: txt('1')}});
block('dynamic_saturation', ['u', 'up', 'lo'], ['y'], {prefix: 'DSAT', cat: 'math'});
block('rate_limiter', ['u'], ['y'], {prefix: 'RL', cat: 'math', params: {rising: txt('1e3'), falling: txt('-1e3'), y0: txt('0')}});
block('deadzone', ['u'], ['y'], {prefix: 'DZ', cat: 'math', params: {start: txt('-0.5'), end: txt('0.5')}});
block('relay', ['u'], ['y'], {prefix: 'RLY', cat: 'math', params: {on: txt('0.5'), off: txt('-0.5'), yon: txt('1'), yoff: txt('0'), y0: txt('0')}});
block('backlash', ['u'], ['y'], {prefix: 'BKL', cat: 'math', params: {width: txt('0.2'), y0: txt('0')}});
block('abc2dq', ['abc', 'theta'], ['dq'], {prefix: 'PK', cat: 'math'});
block('dq2abc', ['dq', 'theta'], ['abc'], {prefix: 'IPK', cat: 'math'});
block('tf', ['u'], ['y'], {prefix: 'TF', cat: 'continuous', params: {num: txt('[1]'), den: txt('[1e-3 1]')}});
block('integrator', ['u'], ['y'], {prefix: 'INT', cat: 'continuous', params: {x0: txt('0'), lower: txt('-inf'), upper: txt('inf')}});
block('dtf', ['u'], ['y'], {prefix: 'DTF', cat: 'discrete', params: {num: txt('[1]'), den: txt('[1 -0.5]'), Ts: num('1e-4', 's')}});
block('zoh', ['u'], ['y'], {prefix: 'ZOH', cat: 'discrete', params: {Ts: num('1e-4', 's')}, val: ['Ts', 's']});
block('delay', ['u'], ['y'], {prefix: 'DLY', cat: 'discrete', params: {Ts: num('1e-4', 's'), x0: txt('0')}, val: ['Ts', 's']});
block('quantizer', ['u'], ['y'], {prefix: 'QZ', cat: 'discrete', params: {q: txt('0.1')}, val: ['q', '']});
block('compare', ['a', 'b'], ['y'], {prefix: 'CMP', cat: 'logic', params: {op: {type: 'enum', options: OPS, default: '>'}}});
block('not', ['u'], ['y'], {prefix: 'NOT', cat: 'logic'});
block('pwm', ['m', 'c'], ['g', 'gn'], {prefix: 'PWM', cat: 'logic', params: {deadTime: num('0', 's')}});
for (const n of [2, 3, 4, 6]) block(n === 2 ? 'mux' : 'mux' + n, Array.from({length: n}, (_, i) => 'u' + (i + 1)), ['y'], {prefix: n === 2 ? 'MUX' : 'MUX' + n + 'X', cat: 'routing', centre: true, W: 60});
for (const n of [2, 3, 4, 6]) block(n === 2 ? 'demux' : 'demux' + n, ['u'], Array.from({length: n}, (_, i) => 'y' + (i + 1)), {prefix: n === 2 ? 'DMX' : 'DMX' + n + 'X', cat: 'routing', centre: true, W: 60});
// submodel external ports: one editor type per port kind (base type 'port' with portKind, see FASTSIM_ALIASES)
const portName = {name: txt('p1')};
def('port_e', {prefix: 'PE', cat: 'routing', W: 60, H: 40, sym: 'port', ports: [port('e', 'p', 0, 20)], params: portName, val: ['name', '']});
def('port_m', {prefix: 'PM', cat: 'routing', W: 60, H: 40, sym: 'port', ports: [port('m', 'p', 0, 20)], params: portName, val: ['name', '']});
def('port_th', {prefix: 'PH', cat: 'routing', W: 60, H: 40, sym: 'port', ports: [port('th', 'p', 0, 20)], params: portName, val: ['name', '']});
def('port_in', {prefix: 'PI', cat: 'routing', W: 60, H: 40, sym: 'port', ports: [port('out', 'y', 60, 20)], params: portName, val: ['name', '']});   // external input: drives the inside
def('port_out', {prefix: 'PO', cat: 'routing', W: 60, H: 40, sym: 'port', ports: [port('in', 'u', 0, 20)], params: portName, val: ['name', '']});
// scripts: fn(u1..un, t, S) -> [y1..ym, S]
for (const [t, n] of [['script1', 1], ['script', 2], ['script3', 3], ['script4', 4], ['script6', 6]]) {
  block(t, Array.from({length: n}, (_, i) => 'u' + (i + 1)), Array.from({length: n}, (_, i) => 'y' + (i + 1)),
    {prefix: n === 2 ? 'SCR' : 'SCR' + n + 'X', cat: 'scripts', sym: 'script', W: 100, params: {fn: txt('myfn'), Ts: num('0', 's'), state: txt('')}, val: ['fn', '']});
}
block('probe', ['u'], [], {prefix: 'PRB', cat: 'sinks', W: 60, params: {name: txt('sig1')}, val: ['name', '']});
// ---- data types (appended): complex <-> real, magnitude/angle, explicit conversion to bool/int/real/complex ----
block('real2complex', ['re', 'im'], ['z'], {prefix: 'R2C', cat: 'math', W: 90});
block('complex2real', ['z'], ['re', 'im'], {prefix: 'C2R', cat: 'math', W: 90});
block('abs_angle', ['z'], ['abs', 'ang'], {prefix: 'ABA', cat: 'math', W: 90});
block('datatype', ['u'], ['y'], {prefix: 'DT', cat: 'math', params: {to: {type: 'enum', options: ['bool', 'int', 'real', 'complex'], default: 'real'}}, val: ['to', '']});

/** Editor type -> canonical FAST-SIM type and the params to add (counts come from the descriptor's ports). */
export const FASTSIM_ALIASES = Object.freeze({
  sum3: {type: 'sum'}, sum4: {type: 'sum'}, mux3: {type: 'mux'}, mux4: {type: 'mux'}, mux6: {type: 'mux'}, demux3: {type: 'demux'}, demux4: {type: 'demux'}, demux6: {type: 'demux'},
  script1: {type: 'script'}, script3: {type: 'script'}, script4: {type: 'script'}, script6: {type: 'script'},
  port_e: {type: 'port', params: {portKind: 'e'}}, port_m: {type: 'port', params: {portKind: 'm'}}, port_th: {type: 'port', params: {portKind: 'th'}},
  port_in: {type: 'port', params: {portKind: 'in'}}, port_out: {type: 'port', params: {portKind: 'out'}},
});
const COUNTED = new Set(['mux', 'demux', 'script', 'sum']);
const portsOf = (type, kind) => SPECS[type].ports.filter((p) => p.kind === kind).length;

/**
 * Canonical (FAST-SIM.md section 4) form of one editor component: base type, plus `n` (mux/demux), `nin`/`nout` (script) and `portKind` (port).
 * Port ids are unchanged (u1..un / y1..yn), so wires need no rewrite. Returns a new object.
 */
export function normalizeComponent(c) {
  const spec = SPECS[c.type];
  if (!spec) return {...c};
  const alias = FASTSIM_ALIASES[c.type], type = alias?.type ?? c.type, params = {...c.params, ...(alias?.params ?? {})};
  if (type === 'mux') params.n = portsOf(c.type, 'signal-in');
  else if (type === 'demux') params.n = portsOf(c.type, 'signal-out');
  else if (type === 'script') { params.nin = portsOf(c.type, 'signal-in'); params.nout = portsOf(c.type, 'signal-out'); }
  return {...c, type, params};
}
/** Editor document -> same document with every component in canonical form (used for the simulation payload; the saved file keeps editor types). */
export function normalizeDiagram(diagram) {
  return diagram && Array.isArray(diagram.components) ? {...diagram, components: diagram.components.map(normalizeComponent)} : diagram;
}

export const FASTSIM_CATEGORIES = Object.freeze([
  'electrical', 'nonlinear', 'power', 'machines', 'mechanical', 'thermal', 'sources', 'math', 'continuous', 'discrete', 'logic', 'routing', 'scripts', 'sinks',
].map((id) => Object.freeze({id, types: Object.freeze(Object.entries(SPECS).filter(([, s]) => s.cat === id).map(([t]) => t))})));

/** Specification (symbol size, ports, params, category) of an editor type, for the symbol renderer. */
export const getSpec = (type) => SPECS[type];

// A sum's `signs` must have one + or - per input.
const SUM_TYPES = {sum: 2, sum3: 3, sum4: 4};
const derive = (type) => SUM_TYPES[type] ? (params) => (/^[+-]+$/.test(params.signs) && params.signs.length === SUM_TYPES[type] ? {} : {error: `signs: ${SUM_TYPES[type]} × + / −`}) : undefined;

function descriptor(type, s) {
  return {prefix: s.prefix, label: type, ports: s.ports, params: s.params, ...(s.netLabel ? {netLabel: s.netLabel} : {}), ...(derive(type) ? {derive: derive(type)} : {})};
}
export const fastsimDomain = Object.freeze({
  id: FASTSIM_DOMAIN_ID,
  types: Object.freeze(Object.fromEntries(Object.entries(SPECS).map(([t, s]) => [t, descriptor(t, s)]))),
});
