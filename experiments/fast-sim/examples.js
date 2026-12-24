// Example models of FastSim: JSON files in the eevl-fastsim-model format (docs/FAST-SIM.md section 3), loaded on demand.
// Add an entry here and the matching `example.name.<id>` key in locales.json.
export const EXAMPLES = Object.freeze([
  {id: 'inverter-motor', path: 'examples/inverter-motor.json'},
  {id: 'dab-battery', path: 'examples/dab-battery.json'},
  {id: 'buck-submodel', path: 'examples/buck-submodel.json'},
  {id: 'rectifier-12-pulse', path: 'examples/rectifier-12-pulse.json'},   // three-winding three-phase transformer (delta / Y / delta) and two series bridges
  {id: 'rectifier-12-pulse-scr', path: 'examples/rectifier-12-pulse-scr.json'},
  {id: 'pendulum-observer', path: 'examples/pendulum-observer.evlm', format: 'text'},   // nonlinear continuous plant script + discrete controller/observer script
  {id: 'anti-windup', path: 'examples/anti-windup.evlm', format: 'text'},   // integrator pause input: conditional integration
  {id: 'nlss-pendulum', path: 'examples/nlss-pendulum.evlm', format: 'text'},   // Non-linear state space block (S-Function style): f(x,u,t), g(x,u,t) in the functions script
  {id: 'nlss-van-der-pol', path: 'examples/nlss-van-der-pol.evlm', format: 'text'},
  {id: 'nlss-dc-motor-coulomb', path: 'examples/nlss-dc-motor-coulomb.evlm', format: 'text'},
  {id: 'rl-pi', path: 'examples/rl-pi.evlm', format: 'text'},   // .evlm model (docs/FAST-SIM-TEXT.md), read client-side
  {id: 'pv-generator', path: 'examples/pv-generator.evlm', format: 'text'},   // photovoltaic generator with irradiance and temperature inputs (De Soto model of the photovoltaic app) under a step in irradiance
  {id: 'pv-boost-mrac', path: 'examples/pv-boost-mrac.evlm', format: 'text'},   // companion of a published paper: PV boost with adaptive (MRAC) and PI voltage control, controller in C, citation on the canvas
  {id: 'synchronous-generators', path: 'examples/synchronous-generators.evlm', format: 'text'},   // three wound-field synchronous machines in parallel: torque sources as prime movers, governor, AVR, AGC and central voltage control; unbalanced load and induction motor
  {id: 'distribution-feeder', path: 'examples/distribution-feeder.evlm', format: 'text'},   // SEP region: power flow per phase of a feeder with a phase-A lateral (pole-mounted transformer) and a two-phase lateral; the same drawing runs in time (docs/SEP-LATERALS.md)
  {id: 'inverter-pll-pq', path: 'examples/inverter-pll-pq.evlm', format: 'text'},   // SEP region in RMS dynamics: controlled shunt current source, PLL and P/Q control made of blocks outside the region, through a three-phase fault (docs/SEP-RMS-INVERTER.md)
  {id: 'maquina-rede-falta-emt', path: 'examples/maquina-rede-falta-emt.evlm', format: 'text'},   // SEP region, three-phase EMT: machine, strong grid, fault and line opening; sibling of the RMS example (docs/SEP-EMT-VS-RMS.md)
  {id: 'maquina-rede-falta-rms', path: 'examples/maquina-rede-falta-rms.evlm', format: 'text'},   // the same circuit in the RMS phasor mode
  {id: 'ieee30-gd-faltas', path: 'examples/ieee30-gd-faltas.evlm', format: 'text'},   // SEP region: IEEE 30-bus system (power flow, distributed generation, three-phase faults), adapted from an open access paper (docs/SEP-IEEE30.md)
  {id: 'swer-line', path: 'examples/swer-line.evlm', format: 'text'},   // SEP region: single-wire earth return line (isolating transformer, line from conductor and soil data, grounding resistances): neutral voltages and grounding losses (docs/SEP-MRT.md)
  {id: 'voltage-regulator', path: 'examples/voltage-regulator.evlm', format: 'text'},   // SEP region: unbalanced feeder with a step voltage regulator (one relay per phase, line drop compensation): taps of the power flow and the same relays in time (docs/SEP-VOLTAGE-REGULATOR.md)
]);
export const EXAMPLE_MAX_BYTES = 4 * 1024 * 1024;
/** Fetches one example: the parsed JSON model, or the source text for `format: 'text'`; rejects with an Error (message already readable) when it is missing or invalid JSON. */
export async function fetchExample(ex, fetchImpl = fetch) {
  const res = await fetchImpl(new URL(ex.path, import.meta.url), {cache: 'no-cache'});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  return ex.format === 'text' ? text : JSON.parse(text);
}
