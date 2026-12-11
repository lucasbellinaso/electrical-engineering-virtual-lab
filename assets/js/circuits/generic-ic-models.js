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

const PI2 = 6.283185307179586;
/** E+R pair that drives the current `expr` from node `from` to node `to` (SPICE G convention). */
const isrc = (name, from, to, expr) => [`Ei${name} i${name}_t ${to} VALUE={v(${from},${to})-(${expr})}`, `Ri${name} ${from} i${name}_t 1`];

export const GENERIC_IC_DEFAULTS = Object.freeze({
  EEVL_OPAMP: Object.freeze({Aol: 1e5, GBW: 1e6, SR: 1e6, Vsat: 0.01, Rout: 1, Vos: 0}),
  EEVL_LDO: Object.freeze({Vout: 3.3, Vdo: 0.3}),
  EEVL_LDO_ADJ: Object.freeze({Vref: 1.22, Vdo: 0.3, Aol: 1e4, GBW: 1e5}),
  EEVL_BUCK: Object.freeze({Vref: 0.8, gm: 1e-4, Rea: 1e7, Gcs: 4, Voff: 0.7, Ilim: 3}),
  EEVL_BUCK_IC: Object.freeze({Vref: 0.8, gm: 1e-4, Rea: 1e7, Gcs: 4, Voff: 0.7, Ilim: 3, Rc: 50e3, Cc: 1e-9}),
});
export const GENERIC_IC_PORTS = Object.freeze({
  EEVL_OPAMP: ['inp', 'inn', 'vcc', 'vee', 'out'], EEVL_LDO: ['in', 'out', 'gnd'], EEVL_LDO_ADJ: ['in', 'out', 'adj', 'gnd'],
  EEVL_BUCK: ['vin', 'sw', 'fb', 'gnd', 'vc'], EEVL_BUCK_IC: ['vin', 'sw', 'fb', 'gnd'],
});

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

const BUILDERS = {EEVL_OPAMP: opamp, EEVL_LDO: ldo, EEVL_LDO_ADJ: ldoAdj, EEVL_BUCK: buck, EEVL_BUCK_IC: buckIc};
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
});

/** Pin-name aliases (upper case, spaces removed) of each model port. */
const PIN_ALIASES = Object.freeze({
  EEVL_OPAMP: {inp: ['IN+', '+IN', 'INP', '+', 'NONINV', 'NI'], inn: ['IN-', '-IN', 'INN', '-', 'INV'], vcc: ['V+', 'VCC', 'VDD', 'VS+', '+V', 'V+S'], vee: ['V-', 'VEE', 'VSS', 'VS-', '-V', 'V-S'], out: ['OUT', 'VOUT', 'OUTPUT']},
  EEVL_LDO: {in: ['IN', 'VIN'], out: ['OUT', 'VOUT'], gnd: ['GND', 'PGND', 'AGND', 'SGND']},
  EEVL_LDO_ADJ: {in: ['IN', 'VIN'], out: ['OUT', 'VOUT'], adj: ['ADJ', 'FB', 'SET'], gnd: ['GND', 'PGND', 'AGND', 'SGND']},
  EEVL_BUCK: {vin: ['VIN', 'PVIN', 'IN'], sw: ['SW', 'LX'], fb: ['FB', 'VFB'], gnd: ['GND', 'PGND', 'SGND', 'AGND'], vc: ['VC', 'ITH', 'COMP']},
  EEVL_BUCK_IC: {vin: ['VIN', 'PVIN', 'IN'], sw: ['SW', 'LX'], fb: ['FB', 'VFB'], gnd: ['GND', 'PGND', 'SGND', 'AGND']},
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
  const ports = GENERIC_IC_PORTS[model].map((p) => byPort.get(p) ?? null);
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
