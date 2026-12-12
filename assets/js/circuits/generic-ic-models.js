// EEVL's own simplified behavioral models of common IC families, written as SPICE `.subckt` text that the EEVL Spice
// netlist (and the LTspice .asc importer) can instantiate. They are written from first principles, not derived from any
// vendor model, and they reproduce only the large-signal behavior named in each comment.
//
// Every controlled current is built from an E source and a 1-ohm resistor (`isrc` below) because the editor cannot draw
// behavioral G sources yet: E{n} t to VALUE={v(from,to) - I} with R{n} from t 1 drives exactly I from `from` to `to`.
//
//   EEVL_OPAMP  inp inn vcc vee out   one-pole op amp (Aol, GBW), slew-rate limit SR, output limited to the rails minus
//                                     Vsat, output resistance Rout; the output current is drawn from vcc or vee.
//   EEVL_LDO    in out gnd            fixed linear regulator: out = min(Vout, in - Vdo), never below gnd; series element,
//                                     so the input current equals the output current (no ground current).
//   EEVL_LDO_ADJ in out adj gnd       adjustable regulator: an internal error amplifier (Aol, GBW) holds adj at Vref.
// Switching-converter controllers are not here: the importer maps them onto EEVL's generic power converter controller
// (power-controller-model.js; CONTROLLER_PIN_ALIASES and mapControllerPins below).

const PI2 = 6.283185307179586;
/** E+R pair that drives the current `expr` from node `from` to node `to` (SPICE G convention). */
const isrc = (name, from, to, expr) => [`Ei${name} i${name}_t ${to} VALUE={v(${from},${to})-(${expr})}`, `Ri${name} ${from} i${name}_t 1`];

export const GENERIC_IC_DEFAULTS = Object.freeze({
  EEVL_OPAMP: Object.freeze({Aol: 1e5, GBW: 1e6, SR: 1e6, Vsat: 0.01, Rout: 1, Vos: 0}),
  EEVL_OPAMP3: Object.freeze({Aol: 1e5, GBW: 1e6, SR: 1e6, Vsat: 0.01, Rout: 1, Vos: 0, Ib: 0, Rin: 1e12, CMRR: 100}),
  EEVL_LDO: Object.freeze({Vout: 3.3, Vdo: 0.3}),
  EEVL_IGBT: Object.freeze({Vth: 5, Kp: 1, Bf: 20}),
  // detailed (level 3): gate-emitter / gate-collector / collector-emitter capacitances and the body diode's transit time Tt (its reverse recovery)
  EEVL_IGBT3: Object.freeze({Vth: 5, Kp: 1, Bf: 20, Cge: 1e-9, Cgc: 1e-10, Cce: 1e-10, Tt: 1e-7}),
  // detailed MOSFET (level 3): the level 1 transistor plus Cgs / Cgd / Cds and a body diode with transit time Tt
  EEVL_NMOS3: Object.freeze({W: 20e-6, L: 2e-6, Vto: 1, Kp: 100e-6, Lambda: 0, Cgs: 1e-10, Cgd: 1e-11, Cds: 1e-11, Tt: 1e-8}),
  EEVL_PMOS3: Object.freeze({W: 20e-6, L: 2e-6, Vto: -1, Kp: 50e-6, Lambda: 0, Cgs: 1e-10, Cgd: 1e-11, Cds: 1e-11, Tt: 1e-8}),
  EEVL_LDO_ADJ: Object.freeze({Vref: 1.22, Vdo: 0.3, Aol: 1e4, GBW: 1e5}),
});
export const GENERIC_IC_PORTS = Object.freeze({
  EEVL_OPAMP: ['inp', 'inn', 'vcc', 'vee', 'out'], EEVL_OPAMP3: ['inp', 'inn', 'vcc', 'vee', 'out'], EEVL_LDO: ['in', 'out', 'gnd'], EEVL_IGBT: ['c', 'g', 'e'], EEVL_IGBT3: ['c', 'g', 'e'], EEVL_NMOS3: ['d', 'g', 's'], EEVL_PMOS3: ['d', 'g', 's'], EEVL_LDO_ADJ: ['in', 'out', 'adj', 'gnd'],
});

const params = (name) => Object.entries(GENERIC_IC_DEFAULTS[name]).map(([k, v]) => `${k}=${v}`).join(' ');
const head = (name) => `.subckt ${name} ${GENERIC_IC_PORTS[name].join(' ')} params: ${params(name)}`;

function opamp(detailed = false) {
  // Integrator node x: a current gm·vd (gm = 2π·GBW·Cx) charges Cx = 1 nF in parallel with Rx = Aol/gm, so the DC gain
  // is Aol and the pole GBW/Aol. That current is limited to ±SR·Cx, so |dv(x)/dt| <= SR. Beyond the rails minus Vsat a
  // 1 S conductance pulls x back (no wind-up), and the output follows x through Rout.
  const gm = `(${PI2}*GBW*1e-9)`, hi = 'v(vcc)-max(Vsat,1e-3)', lo = 'v(vee)+max(Vsat,1e-3)';
  // detailed (level 3): input resistance Rin between the inputs, bias current Ib drawn by each input, finite common-mode rejection CMRR (dB)
  const vd = detailed ? 'v(inp,inn)+Vos+(v(inp)+v(inn))/(2*10^(CMRR/20))' : 'v(inp,inn)+Vos';
  return [head(detailed ? 'EEVL_OPAMP3' : 'EEVL_OPAMP'),
    ...(detailed ? ['Rid inp inn {Rin}', 'Rgb gb 0 1u', 'Ibp inp gb DC {Ib}', 'Ibn inn gb DC {Ib}'] : []),
    ...isrc('gm', '0', 'x', `limit(${gm}*(${vd}),-SR*1e-9,SR*1e-9)`),
    `Rx x 0 {Aol/${gm}}`, 'Cx x 0 1n',
    ...isrc('aw', 'x', '0', `max(v(x)-(${hi}),0)+min(v(x)-(${lo}),0)`),
    'Eo o 0 VALUE={v(x)}', 'Ro o out {Rout}',
    // Smooth split of the output current between the rails (|i| ~ sqrt(i^2 + 1 nA^2), differentiable for the AC analysis).
    ...isrc('pos', 'vcc', '0', '0.5*(v(o,out)/Rout+sqrt((v(o,out)/Rout)^2+1e-18))'), ...isrc('neg', '0', 'vee', '0.5*(sqrt((v(o,out)/Rout)^2+1e-18)-v(o,out)/Rout)'),
    '.ends'];
}
// IGBT (Hu model): an NMOS pulls the base of a PNP (emitter = collector c, collector = emitter e) towards e, so above Vth the pair conducts
// with a knee of about one junction drop; Rb keeps it off below Vth and Dd is the body diode.
const igbt = () => [head('EEVL_IGBT'),
  'M1 n1 g e e EEVL_IGBT_N W=1 L=1', 'Q1 e n1 c EEVL_IGBT_P', 'Rb c n1 1Meg', 'Dd e c EEVL_IGBT_D',
  '.model EEVL_IGBT_N NMOS(VTO={Vth} KP={Kp})', '.model EEVL_IGBT_P PNP(IS=1e-14 BF={Bf})', '.model EEVL_IGBT_D D(IS=1e-12)',
  '.ends'];
const igbt3 = () => [head('EEVL_IGBT3'),
  'M1 n1 g e e EEVL_IGBT_N W=1 L=1', 'Q1 e n1 c EEVL_IGBT_P', 'Rb c n1 1Meg', 'Dd e c EEVL_IGBT_D',
  'Cge g e {Cge}', 'Cgc g c {Cgc}', 'Cce c e {Cce}',
  '.model EEVL_IGBT_N NMOS(VTO={Vth} KP={Kp})', '.model EEVL_IGBT_P PNP(IS=1e-14 BF={Bf})', '.model EEVL_IGBT_D D(IS=1e-12 TT={Tt})',
  '.ends'];
// MOSFET with the parasitic elements of a datasheet: the transistor (W, L, Vto, Kp, Lambda), Cgs, Cgd, Cds and the body diode (source to drain for the N channel,
// drain to source for the P channel) whose transit time Tt gives its reverse recovery charge (about Tt x the forward current just before it turns off)
const mos3 = (name, type, anode, cathode) => [head(name),
  `M1 d g s s EEVL_MOS_${type} W={W} L={L}`, 'Cgs g s {Cgs}', 'Cgd g d {Cgd}', 'Cds d s {Cds}', `Dd ${anode} ${cathode} EEVL_MOS_D`,
  `.model EEVL_MOS_${type} ${type === 'N' ? 'NMOS' : 'PMOS'}(VTO={Vto} KP={Kp} LAMBDA={Lambda})`, '.model EEVL_MOS_D D(IS=1e-12 TT={Tt})',
  '.ends'];
const ldo = () => [head('EEVL_LDO'),
  'Ep out in VALUE={max(min(Vout-v(in,gnd),-Vdo),-v(in,gnd))}',
  '.ends'];
function ldoAdj() {
  return [head('EEVL_LDO_ADJ'),
    `Ex xt 0 VALUE={limit(Aol*(Vref-v(adj,gnd)),0,max(v(in,gnd)-Vdo,0))}`,
    `Rx xt x {Aol/(${PI2}*GBW*1e-9)}`, 'Cx x 0 1n',
    'Ep out in VALUE={v(x)+v(gnd)-v(in)}',
    '.ends'];
}
const BUILDERS = {EEVL_OPAMP: opamp, EEVL_OPAMP3: () => opamp(true), EEVL_IGBT: igbt, EEVL_IGBT3: igbt3, EEVL_NMOS3: () => mos3('EEVL_NMOS3', 'N', 's', 'd'), EEVL_PMOS3: () => mos3('EEVL_PMOS3', 'P', 'd', 's'), EEVL_LDO: ldo, EEVL_LDO_ADJ: ldoAdj};
export const GENERIC_IC_MODELS = Object.freeze(Object.keys(BUILDERS));

/** `.subckt` text of one model (with its default parameters). */
export function genericIcSubckt(name) {
  const build = BUILDERS[name];
  if (!build) throw new RangeError(`Unknown EEVL IC model "${name}".`);
  return build().join('\n');
}

/* ------------------------------------------------------------------ parts of the LTspice demo circuits */

/**
 * Datasheet values used to set the generic models for a few parts (typical values; source in `ref`). A part that is not
 * listed can still use EEVL_OPAMP with its default parameters when its symbol has exactly the five op amp pins.
 * A `controller` entry maps the part onto EEVL's generic power converter controller with that configuration ({kind, comp, aux});
 * `params` are that block's parameters. Its compensation and current-loop gains (gm, Rea, Gcs, Voff, Rc, Cc) are EEVL's,
 * chosen for a stable loop, unless the entry gives them.
 */
export const IC_PARTS = Object.freeze({
  LT1001: {model: 'EEVL_OPAMP', params: {Aol: 8e5, GBW: 8e5, SR: 2.5e5, Vsat: 1, Vos: 0},
    ref: 'LT1001 datasheet: AVOL 800 V/mV, GBW 0.8 MHz, SR 0.25 V/µs, swing ±14 V at ±15 V'},
  LT1763: {model: 'EEVL_LDO_ADJ', params: {Vref: 1.22, Vdo: 0.35},
    ref: 'LT1763 datasheet: ADJ 1.220 V, dropout 0.35 V at 500 mA'},
  LT8610: {controller: {kind: 'buck'}, params: {Vref: 0.97, Ilim: 4.8},
    ref: 'LT8610 datasheet: FB 0.970 V, internal compensation, synchronous, top-switch limit 4.8 A'},
  LT8312: {controller: {kind: 'pfc_boost', comp: 'external', aux: 'ic'},
    params: {Vref: 1.25, gm: 170e-6, Rea: 1.06e6, Vrefo: 2, Vvreg: 10, Ven: 1.25, Vlim: 0.102, Ivmax: 360e-6, Vshunt: 42},
    ref: 'LT8312 datasheet: FB 1.25 V, error amplifier 170 µmho and 180 V/V, VREF 2 V, INTVCC 10 V, EN/UVLO 1.25 V, SENSE limit 102 mV, VIN_SENSE 360 µA at VMAX, VIN shunt 42 V; critical conduction mode'},
  LT3798: {controller: {kind: 'pfc_flyback', comp: 'external', aux: 'ic'},
    params: {Vref: 1.25, Vrefo: 2, Vvreg: 10, Ven: 1.25, Vlim: 0.102, Ivmax: 360e-6, Vshunt: 42},
    ref: 'LT3798 datasheet: FB 1.25 V sampled from the third winding, VREF 2 V, INTVCC 10 V, EN/UVLO 1.25 V, SENSE limit 102 mV, VIN_SENSE 360 µA at VMAX, VIN shunt 42 V; critical conduction mode; output current control (CTRL1-3) not modeled'},
});

/**
 * Discrete parts whose models LTspice takes from its bundled libraries (standard.dio, standard.mos), which EEVL does not
 * ship. These are EEVL's own approximations from the datasheet values in `ref`, not LTspice's library models.
 */
export const DEVICE_PARTS = Object.freeze({
  '1N4148': {type: 'D', params: 'IS=4n N=1.9 RS=0.6 CJO=4p TT=6n BV=100 IBV=5u',
    ref: '1N4148 datasheet: VF about 0.72 V at 10 mA (1 V max), trr 4 ns, VRRM 100 V, CT 4 pF'},
  '1N914': {type: 'D', params: 'IS=4n N=1.9 RS=0.6 CJO=4p TT=6n BV=100 IBV=5u',
    ref: '1N914 datasheet: VF 1 V max at 10 mA, trr 4 ns, VRRM 100 V, CT 4 pF'},
  'IPB65R420CFD': {type: 'NMOS', params: 'VTO=4 KP=0.4',
    ref: 'IPB65R420CFD datasheet: 650 V, RDS(on) 0.42 Ω max at VGS 10 V, VGS(th) 3.5 to 4.5 V'},
  'BSC42DN25NS3': {type: 'NMOS', params: 'VTO=3 KP=0.36',
    ref: 'BSZ42DN25NS3 G datasheet (single-switch part of the same 250 V OptiMOS 3 family; the BSC42DN25NS3 sheet was not read): 250 V, RDS(on) 425 mΩ max at VGS 10 V, VGS(th) 2 to 4 V'},
  'GSD2004W-V': {type: 'D', params: 'IS=1n N=1.8 RS=1 CJO=2p TT=50n BV=300 IBV=100u',
    ref: 'GSD2004W datasheet: VF 0.87 V max at 20 mA and 1 V max at 100 mA, V(BR) 300 V min at 100 µA, trr 50 ns, CD 2 pF'},
  DFLZ33: {type: 'D', params: 'IS=1n N=1.5 RS=0.5 BV=33 IBV=1m',
    ref: 'DFLZ33 datasheet: 33 V ±6 % zener, 1 W, ZZT 15 Ω max, VF 1.2 V max at 200 mA'},
  MBRS1100: {type: 'D', params: 'IS=1u N=1.3 RS=0.25 BV=100 IBV=500u',
    ref: 'MBRS1100 data: 100 V, 1 A Schottky, VF 0.75 V max at 1 A, IR 500 µA max at 100 V'},
});

/** Pin-name aliases (upper case, spaces removed) of each model port. */
const PIN_ALIASES = Object.freeze({
  EEVL_OPAMP: {inp: ['IN+', '+IN', 'INP', '+', 'NONINV', 'NI'], inn: ['IN-', '-IN', 'INN', '-', 'INV'], vcc: ['V+', 'VCC', 'VDD', 'VS+', '+V', 'V+S'], vee: ['V-', 'VEE', 'VSS', 'VS-', '-V', 'V-S'], out: ['OUT', 'VOUT', 'OUTPUT']},
  EEVL_OPAMP3: {inp: ['IN+', '+IN', 'INP', '+', 'NONINV', 'NI'], inn: ['IN-', '-IN', 'INN', '-', 'INV'], vcc: ['V+', 'VCC', 'VDD', 'VS+', '+V', 'V+S'], vee: ['V-', 'VEE', 'VSS', 'VS-', '-V', 'V-S'], out: ['OUT', 'VOUT', 'OUTPUT']},
  EEVL_IGBT: {c: ['C', 'COLLECTOR'], g: ['G', 'GATE'], e: ['E', 'EMITTER']},
  EEVL_LDO: {in: ['IN', 'VIN'], out: ['OUT', 'VOUT'], gnd: ['GND', 'PGND', 'AGND', 'SGND']},
  EEVL_LDO_ADJ: {in: ['IN', 'VIN'], out: ['OUT', 'VOUT'], adj: ['ADJ', 'FB', 'SET'], gnd: ['GND', 'PGND', 'AGND', 'SGND']},
});
/** Pin-name aliases of the generic power converter controller's ports (power-controller-model.js), for the importer. */
export const CONTROLLER_PIN_ALIASES = Object.freeze({
  vin: ['VIN', 'PVIN', 'IN'], in: ['VIN', 'IN'], sw: ['SW', 'LX'], fb: ['FB', 'VFB'], vsense: ['VIN_SENSE', 'VINSENSE', 'VSENSE'],
  gnd: ['GND', 'PGND', 'SGND', 'AGND'], comp: ['VC', 'ITH', 'COMP'], en: ['EN/UVLO', 'EN', 'UVLO', 'EN_UVLO', 'EN/UV', 'RUN'], ovp: ['OVP'],
  vref: ['VREF'], vcc: ['VIN', 'VCC'], vreg: ['INTVCC', 'VREG'], gate: ['GATE', 'GD', 'DRV'], cs: ['SENSE', 'CS', 'ISENSE'], zcd: ['DCM', 'ZCD'],
});
const pinKey = (name) => String(name).toUpperCase().replace(/\s+/g, '');

/**
 * Assign the pins of an IC symbol to the ports of a generic model. `pinNames` in symbol order.
 * Returns {ports: [pin index per model port], extra: [indices of pins the model does not use]} or null when a port
 * has no pin or two pins of different nets would be needed (several aliases of one port, such as GND and PGND, all map
 * to it: the caller ties them together).
 */
export function mapIcPins(model, pinNames) {
  return PIN_ALIASES[model] ? mapPins(PIN_ALIASES[model], GENERIC_IC_PORTS[model], pinNames) : null;
}
/** The same for the controller ports that are IC pins (`ports`: the block's ports without the power-stage nodes). */
export const mapControllerPins = (ports, pinNames) => mapPins(CONTROLLER_PIN_ALIASES, ports, pinNames);
function mapPins(aliases, portList, pinNames) {
  const keys = pinNames.map(pinKey), byPort = new Map();
  keys.forEach((k, i) => { for (const port of portList) if (aliases[port]?.includes(k)) { if (!byPort.has(port)) byPort.set(port, []); byPort.get(port).push(i); } });
  const ports = portList.map((p) => byPort.get(p) ?? null);
  if (ports.some((x) => !x)) return null;
  const used = new Set(ports.flat());
  return {ports, extra: keys.map((_, i) => i).filter((i) => !used.has(i))};
}

/** Model for a part: the table entry, or EEVL_OPAMP when the symbol has exactly the five op amp pins. */
export function icModelFor(part, pinNames) {
  const entry = IC_PARTS[String(part).toUpperCase()];
  if (entry) return {...entry, part: String(part).toUpperCase(), fromTable: true};
  const map = mapIcPins('EEVL_OPAMP', pinNames);
  if (map && pinNames.length === 5 && !map.extra.length) return {model: 'EEVL_OPAMP', params: {}, part: String(part), fromTable: false};
  return null;
}
