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
//   EEVL_BUCK   vin sw fb gnd vc      synchronous current-mode buck, cycle-averaged in continuous conduction: the SW pin
//                                     sources the inductor current Gcs·(v(vc) - Voff), limited to ±Ilim, and the input draws
//                                     the same power (lossless switches); a transconductance error amplifier gm·(Vref - fb)
//                                     drives the vc pin. EEVL_BUCK_IC is the same with the compensation (Rc, Cc) inside.
// Not modeled: switching ripple, discontinuous conduction, slope compensation and subharmonic instability, soft start,
// enable/UVLO, quiescent and gate-drive currents, thermal limits.
//
//   EEVL_PFC_CRM  en vsense vref ovp vc fb dcm vin intvcc gate sense gnd | lin sw out
//                 boost PFC controller in critical (boundary) conduction, averaged over the switching cycle. The pins
//                 before the bar are the IC's; lin, sw and out are the boost stage the IC drives (the inductor's input
//                 node, the switch node and the output), which the LTspice importer finds from the MOSFET on GATE.
//                 In critical conduction each cycle starts at zero inductor current and ends at the peak Ipk, so the
//                 average input current is Ipk/2. Ipk = Vcs/Rs, where the current-sense threshold Vcs is the multiplier
//                 Kmul·u(vc)·Ivs/Ivmax (Ivs, the VIN_SENSE current, follows the rectified line, which makes the input
//                 current proportional to the line voltage) limited to Vlim. The stage is lossless: the output receives
//                 the input power. GATE is held low, so the external MOSFET stays off and only carries its leakage; the
//                 switch node follows the inductor input (the inductor has zero average voltage), so the averaged
//                 inductor itself carries no current: the line current is drawn at lin.
//                 Not modeled: the switching ripple and frequency, the DCM pin and the 400 kHz clamp (light-load DCM),
//                 EN/UVLO hysteresis, the VIN supply current and bootstrap, soft start.

const PI2 = 6.283185307179586;
/** E+R pair that drives the current `expr` from node `from` to node `to` (SPICE G convention). */
const isrc = (name, from, to, expr) => [`Ei${name} i${name}_t ${to} VALUE={v(${from},${to})-(${expr})}`, `Ri${name} ${from} i${name}_t 1`];

export const GENERIC_IC_DEFAULTS = Object.freeze({
  EEVL_OPAMP: Object.freeze({Aol: 1e5, GBW: 1e6, SR: 1e6, Vsat: 0.01, Rout: 1, Vos: 0}),
  EEVL_LDO: Object.freeze({Vout: 3.3, Vdo: 0.3}),
  EEVL_LDO_ADJ: Object.freeze({Vref: 1.22, Vdo: 0.3, Aol: 1e4, GBW: 1e5}),
  EEVL_BUCK: Object.freeze({Vref: 0.8, gm: 1e-4, Rea: 1e7, Gcs: 4, Voff: 0.7, Ilim: 3}),
  EEVL_BUCK_IC: Object.freeze({Vref: 0.8, gm: 1e-4, Rea: 1e7, Gcs: 4, Voff: 0.7, Ilim: 3, Rc: 50e3, Cc: 1e-9}),
  EEVL_PFC_CRM: Object.freeze({Vfb: 1.25, gm: 170e-6, Rea: 1.06e6, Vrefo: 2, Vcc: 10, Ven: 1.25, Vlim: 0.102, Ivmax: 360e-6,
    Kmul: 0.3, Vc0: 0.5, Vcspan: 2, Vcmax: 3, Rs: 0.05, Vshunt: 42}),
});
export const GENERIC_IC_PORTS = Object.freeze({
  EEVL_OPAMP: ['inp', 'inn', 'vcc', 'vee', 'out'], EEVL_LDO: ['in', 'out', 'gnd'], EEVL_LDO_ADJ: ['in', 'out', 'adj', 'gnd'],
  EEVL_BUCK: ['vin', 'sw', 'fb', 'gnd', 'vc'], EEVL_BUCK_IC: ['vin', 'sw', 'fb', 'gnd'],
  EEVL_PFC_CRM: ['en', 'vsense', 'vref', 'ovp', 'vc', 'fb', 'dcm', 'vin', 'intvcc', 'gate', 'sense', 'gnd', 'lin', 'sw', 'out'],
});
/** Ports that are not IC pins but nodes of the power stage the IC drives (always the last ports of the model). */
export const GENERIC_IC_STAGE_PORTS = Object.freeze({EEVL_PFC_CRM: Object.freeze(['lin', 'sw', 'out'])});

const params = (name) => Object.entries(GENERIC_IC_DEFAULTS[name]).map(([k, v]) => `${k}=${v}`).join(' ');
const head = (name) => `.subckt ${name} ${GENERIC_IC_PORTS[name].join(' ')} params: ${params(name)}`;

function opamp() {
  // Integrator node x: a current gm·vd (gm = 2π·GBW·Cx) charges Cx = 1 nF in parallel with Rx = Aol/gm, so the DC gain
  // is Aol and the pole GBW/Aol. That current is limited to ±SR·Cx, so |dv(x)/dt| <= SR. Beyond the rails minus Vsat a
  // 1 S conductance pulls x back (no wind-up), and the output follows x through Rout.
  const gm = `(${PI2}*GBW*1e-9)`, hi = 'v(vcc)-max(Vsat,1e-3)', lo = 'v(vee)+max(Vsat,1e-3)';
  return [head('EEVL_OPAMP'),
    ...isrc('gm', '0', 'x', `limit(${gm}*(v(inp,inn)+Vos),-SR*1e-9,SR*1e-9)`),
    `Rx x 0 {Aol/${gm}}`, 'Cx x 0 1n',
    ...isrc('aw', 'x', '0', `max(v(x)-(${hi}),0)+min(v(x)-(${lo}),0)`),
    'Eo o 0 VALUE={v(x)}', 'Ro o out {Rout}',
    // Smooth split of the output current between the rails (|i| ~ sqrt(i^2 + 1 nA^2), differentiable for the AC analysis).
    ...isrc('pos', 'vcc', '0', '0.5*(v(o,out)/Rout+sqrt((v(o,out)/Rout)^2+1e-18))'), ...isrc('neg', '0', 'vee', '0.5*(sqrt((v(o,out)/Rout)^2+1e-18)-v(o,out)/Rout)'),
    '.ends'];
}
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
/** Power stage shared by EEVL_BUCK and EEVL_BUCK_IC (vc is the control node). */
const buckStage = () => [
  // Inductor current command from the control voltage, then the averaged switch node: SW sources it from gnd...
  ...isrc('sw', 'gnd', 'sw', 'limit(Gcs*(v(vc,gnd)-Voff),-Ilim,Ilim)'),
  // ...clamped between gnd and vin (duty 0 and 1) by a 100 S conductance outside that range...
  ...isrc('clamp', 'sw', 'gnd', '100*(max(v(sw,gnd)-v(vin,gnd),0)+min(v(sw,gnd),0))'),
  // ...and the input supplies the same power: i(vin) = i(sw)·d with d = v(sw)/v(vin).
  ...isrc('in', 'vin', 'gnd', 'limit(Gcs*(v(vc,gnd)-Voff),-Ilim,Ilim)*limit(v(sw,gnd)/max(v(vin,gnd),1e-3),0,1)'),
  // Transconductance error amplifier into vc, with output resistance Rea.
  ...isrc('ea', 'gnd', 'vc', 'gm*(Vref-v(fb,gnd))'), 'Rea vc gnd {Rea}'];
const buck = () => [head('EEVL_BUCK'), ...buckStage(), '.ends'];
const buckIc = () => [head('EEVL_BUCK_IC'), ...buckStage(), 'Rc vc cz {Rc}', 'Cc cz gnd {Cc}', '.ends'];

/** Smooth max(x, 0) with corner width sqrt(e): differentiable everywhere, so Newton does not stall on a kink. */
const softPos = (x, e) => `0.5*((${x})+sqrt((${x})^2+${e}))`;
function pfcCrm() {
  const x = '(v(vc,gnd)-Vc0)/Vcspan', u = `(${softPos(x, '1e-4')}-${softPos(`${x}-1`, '1e-4')})`;
  const ivs = softPos('v(vsense,vs0)/1000/Ivmax', '1e-6'), mult = `Kmul*${u}*${ivs}`;
  const vcs = `(Vlim-${softPos(`Vlim-${mult}`, '1e-8')})`; // smooth min(Vlim, multiplier)
  return [head('EEVL_PFC_CRM'),
    // Enable (EN/UVLO above Ven) and overvoltage stop (FB above OVP) as smooth 0..1 gates.
    'Een es 0 VALUE={0.5*(1+tanh((v(en,gnd)-Ven)/0.02))}', 'Eov os 0 VALUE={0.5*(1-tanh((v(fb,gnd)-v(ovp,gnd))/0.03))}',
    // VIN_SENSE sinks the line-sense current into a 0 V node; 1 kΩ measures it.
    'Rvs vsense vs0 1k', 'Vvs vs0 gnd 0',
    // Peak inductor current (A) from the sense threshold and the sense resistor Rs.
    `Eipk ipk 0 VALUE={v(es)*v(os)*${vcs}/Rs}`,
    // Averaged stage: lin supplies Ipk/2, out receives the same power; sw follows lin through 0.1 Ω and whatever the switch
    // node draws (the boost diode at start-up, the MOSFET leakage) is also taken from lin.
    'Evt vt gnd VALUE={v(lin,gnd)}', 'Rcs sw vt 0.1',
    ...isrc('buf', 'lin', 'gnd', 'v(vt,sw)/0.1'), ...isrc('in', 'lin', 'gnd', '0.5*v(ipk)'),
    ...isrc('out', 'gnd', 'out', `0.5*v(ipk)*${softPos('v(lin,gnd)', '1e-4')}/max(v(out,gnd),1)`),
    // Transconductance error amplifier into VC (output resistance Rea), VC discharged while disabled, clamped to 0..Vcmax.
    ...isrc('ea', 'gnd', 'vc', 'v(es)*gm*(Vfb-v(fb,gnd))'), 'Rea vc gnd {Rea}',
    ...isrc('dis', 'vc', 'gnd', '(1-v(es))*1e-3*v(vc,gnd)'),
    ...isrc('cl', 'vc', 'gnd', 'max(v(vc,gnd)-Vcmax,0)+min(v(vc,gnd),0)'),
    // INTVCC regulator from VIN, VIN shunt clamp, VREF output, GATE held low; DCM and SENSE only load their nets.
    'Eint intvcc vin VALUE={max(min(Vcc-v(vin,gnd),-0.3),-v(vin,gnd))}',
    ...isrc('sh', 'vin', 'gnd', softPos('v(vin,gnd)-Vshunt', '1e-2')),
    'Erf vrt gnd VALUE={Vrefo}', 'Rrf vrt vref 10', 'Rg gate gnd 10', 'Rdcm dcm gnd 1Meg', 'Rsn sense gnd 1Meg',
    '.ends'];
}

const BUILDERS = {EEVL_OPAMP: opamp, EEVL_LDO: ldo, EEVL_LDO_ADJ: ldoAdj, EEVL_BUCK: buck, EEVL_BUCK_IC: buckIc, EEVL_PFC_CRM: pfcCrm};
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
 * The compensation of EEVL_BUCK_IC (gm, Rea, Gcs, Voff, Rc, Cc) is EEVL's, chosen for a stable loop, not the IC's.
 */
export const IC_PARTS = Object.freeze({
  LT1001: {model: 'EEVL_OPAMP', params: {Aol: 8e5, GBW: 8e5, SR: 2.5e5, Vsat: 1, Vos: 0},
    ref: 'LT1001 datasheet: AVOL 800 V/mV, GBW 0.8 MHz, SR 0.25 V/µs, swing ±14 V at ±15 V'},
  LT1763: {model: 'EEVL_LDO_ADJ', params: {Vref: 1.22, Vdo: 0.35},
    ref: 'LT1763 datasheet: ADJ 1.220 V, dropout 0.35 V at 500 mA'},
  LT8610: {model: 'EEVL_BUCK_IC', params: {Vref: 0.97, Ilim: 4.8},
    ref: 'LT8610 datasheet: FB 0.970 V, internal compensation, synchronous, top-switch limit 4.8 A'},
  LT8312: {model: 'EEVL_PFC_CRM', params: {Vfb: 1.25, gm: 170e-6, Rea: 1.06e6, Vrefo: 2, Vcc: 10, Ven: 1.25, Vlim: 0.102, Ivmax: 360e-6, Vshunt: 42},
    ref: 'LT8312 datasheet: FB 1.25 V, error amplifier 170 µmho and 180 V/V, VREF 2 V, INTVCC 10 V, EN/UVLO 1.25 V, SENSE limit 102 mV, VIN_SENSE 360 µA at VMAX, VIN shunt 42 V; critical conduction mode'},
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
});

/** Pin-name aliases (upper case, spaces removed) of each model port. */
const PIN_ALIASES = Object.freeze({
  EEVL_OPAMP: {inp: ['IN+', '+IN', 'INP', '+', 'NONINV', 'NI'], inn: ['IN-', '-IN', 'INN', '-', 'INV'], vcc: ['V+', 'VCC', 'VDD', 'VS+', '+V', 'V+S'], vee: ['V-', 'VEE', 'VSS', 'VS-', '-V', 'V-S'], out: ['OUT', 'VOUT', 'OUTPUT']},
  EEVL_LDO: {in: ['IN', 'VIN'], out: ['OUT', 'VOUT'], gnd: ['GND', 'PGND', 'AGND', 'SGND']},
  EEVL_LDO_ADJ: {in: ['IN', 'VIN'], out: ['OUT', 'VOUT'], adj: ['ADJ', 'FB', 'SET'], gnd: ['GND', 'PGND', 'AGND', 'SGND']},
  EEVL_BUCK: {vin: ['VIN', 'PVIN', 'IN'], sw: ['SW', 'LX'], fb: ['FB', 'VFB'], gnd: ['GND', 'PGND', 'SGND', 'AGND'], vc: ['VC', 'ITH', 'COMP']},
  EEVL_BUCK_IC: {vin: ['VIN', 'PVIN', 'IN'], sw: ['SW', 'LX'], fb: ['FB', 'VFB'], gnd: ['GND', 'PGND', 'SGND', 'AGND']},
  EEVL_PFC_CRM: {en: ['EN/UVLO', 'EN', 'UVLO', 'EN_UVLO'], vsense: ['VIN_SENSE', 'VINSENSE', 'VSENSE'], vref: ['VREF'], ovp: ['OVP'],
    vc: ['VC', 'COMP'], fb: ['FB'], dcm: ['DCM', 'ZCD'], vin: ['VIN', 'VCC'], intvcc: ['INTVCC'], gate: ['GATE', 'GD', 'DRV'],
    sense: ['SENSE', 'CS', 'ISENSE'], gnd: ['GND', 'PGND', 'SGND', 'AGND']},
});
const pinKey = (name) => String(name).toUpperCase().replace(/\s+/g, '');

/**
 * Assign the pins of an IC symbol to the ports of a generic model. `pinNames` in symbol order.
 * Returns {ports: [pin index per model port], extra: [indices of pins the model does not use]} or null when a port
 * has no pin or two pins of different nets would be needed (several aliases of one port, such as GND and PGND, all map
 * to it: the caller ties them together).
 */
export function mapIcPins(model, pinNames) {
  const aliases = PIN_ALIASES[model];
  if (!aliases) return null;
  const keys = pinNames.map(pinKey), byPort = new Map();
  keys.forEach((k, i) => { for (const [port, list] of Object.entries(aliases)) if (list.includes(k)) { if (!byPort.has(port)) byPort.set(port, []); byPort.get(port).push(i); } });
  const stage = GENERIC_IC_STAGE_PORTS[model] ?? [];
  const ports = GENERIC_IC_PORTS[model].filter((p) => !stage.includes(p)).map((p) => byPort.get(p) ?? null);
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
