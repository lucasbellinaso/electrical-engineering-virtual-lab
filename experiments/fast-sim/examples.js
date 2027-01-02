// Example models of FastSim: JSON files in the eevl-fastsim-model format (docs/FAST-SIM.md section 3), loaded on demand.
// Add an entry here (with its `category`) and the matching `example.name.<id>` key in locales.json.
/** Categories of the Examples menu, in menu order; the label is the locale key `example.cat.<id>`. Each example names one in `category`. */
export const EXAMPLE_CATEGORIES = Object.freeze(['power-electronics', 'power-systems', 'control', 'models', 'live', 'papers']);
/** How an example with commands runs, in its own tab: `run` = {continuous, realtime, live, window (s) of the figure}. The canvas opens in Interact mode, so ▶ is enough. */
const liveRun = (window) => Object.freeze({live: true, continuous: true, realtime: true, window});
export const EXAMPLES = Object.freeze([
  {id: 'inverter-motor', category: 'power-electronics', path: 'examples/inverter-motor.json'},
  {id: 'dab-battery', category: 'power-electronics', path: 'examples/dab-battery.json'},
  {id: 'buck-submodel', category: 'power-electronics', path: 'examples/buck-submodel.json'},
  {id: 'rectifier-12-pulse', category: 'power-electronics', path: 'examples/rectifier-12-pulse.json'},   // three-winding three-phase transformer (delta / Y / delta) and two series bridges
  {id: 'rectifier-12-pulse-scr', category: 'power-electronics', path: 'examples/rectifier-12-pulse-scr.json'},
  {id: 'pendulum-observer', category: 'control', path: 'examples/pendulum-observer.evlm', format: 'text'},   // nonlinear continuous plant script + discrete controller/observer script
  {id: 'anti-windup', category: 'control', path: 'examples/anti-windup.evlm', format: 'text'},   // integrator pause input: conditional integration
  {id: 'buck-pi-sync', category: 'power-electronics', path: 'examples/buck-pi-sync.evlm', format: 'text'},   // PWM carrier sync pin triggering the ADC + discrete PI subsystem
  {id: 'contador-cruzamentos', category: 'control', path: 'examples/contador-cruzamentos.evlm', format: 'text'},   // edge/zero-crossing detector feeding the event counter
  {id: 'sequenciador-reconexao', category: 'control', path: 'examples/sequenciador-reconexao.evlm', format: 'text'},   // sequencer (FSM): pre-charge, energization, operation, fault and reconnection
  {id: 'filtros-medicao', category: 'control', path: 'examples/filtros-medicao.evlm', format: 'text'},   // Filtros block: 60 Hz notch, 2nd-order low-pass and the low-pass pause input
  {id: 'nlss-pendulum', category: 'models', path: 'examples/nlss-pendulum.evlm', format: 'text'},   // Non-linear state space block (S-Function style): f(x,u,t), g(x,u,t) in the functions script
  {id: 'nlss-van-der-pol', category: 'models', path: 'examples/nlss-van-der-pol.evlm', format: 'text'},
  {id: 'nlss-dc-motor-coulomb', category: 'models', path: 'examples/nlss-dc-motor-coulomb.evlm', format: 'text'},
  {id: 'buck-live', category: 'live', path: 'examples/buck-live.evlm', format: 'text', run: liveRun(1)},   // buck converter: duty-cycle knob, extra-load switch, displays, gauge and scopes
  {id: 'inverter-motor-live', category: 'live', path: 'examples/inverter-motor-live.json', run: liveRun(5)},   // the FOC inverter + induction motor with an XY control: speed reference (x) and load torque (y)
  {id: 'pv-generator-live', category: 'live', path: 'examples/pv-generator-live.evlm', format: 'text', run: liveRun(5)},   // photovoltaic array with sliders of irradiance and cell temperature
  {id: 'widgets-xy', category: 'live', path: 'examples/widgets-xy.evlm', format: 'text', run: liveRun(0.1)},   // three-phase voltages in alpha-beta on the XY scope
  {id: 'rl-pi', category: 'control', path: 'examples/rl-pi.evlm', format: 'text'},   // .evlm model (docs/FAST-SIM-TEXT.md), read client-side
  {id: 'pv-generator', category: 'models', path: 'examples/pv-generator.evlm', format: 'text'},   // photovoltaic generator with irradiance and temperature inputs (De Soto model of the photovoltaic app) under a step in irradiance
  {id: 'pv-boost-mrac', category: 'papers', path: 'examples/pv-boost-mrac.evlm', format: 'text'},   // companion of a published paper: PV boost with adaptive (MRAC) and PI voltage control, controller in C, citation on the canvas
  {id: 'synchronous-generators', category: 'power-systems', path: 'examples/synchronous-generators.evlm', format: 'text'},   // three wound-field synchronous machines in parallel: torque sources as prime movers, governor, AVR, AGC and central voltage control; unbalanced load and induction motor
  {id: 'distribution-feeder', category: 'power-systems', path: 'examples/distribution-feeder.evlm', format: 'text'},   // SEP region: power flow per phase of a feeder with a phase-A lateral (pole-mounted transformer) and a two-phase lateral; the same drawing runs in time (docs/SEP-LATERALS.md)
  {id: 'inverter-pll-pq', category: 'power-systems', path: 'examples/inverter-pll-pq.evlm', format: 'text'},   // SEP region in RMS dynamics: controlled shunt current source, PLL and P/Q control made of blocks outside the region, through a three-phase fault (docs/SEP-RMS-INVERTER.md)
  {id: 'maquina-rede-falta-emt', category: 'power-systems', path: 'examples/maquina-rede-falta-emt.evlm', format: 'text'},   // SEP region, three-phase EMT: machine, strong grid, fault and line opening; sibling of the RMS example (docs/SEP-EMT-VS-RMS.md)
  {id: 'maquina-rede-falta-rms', category: 'power-systems', path: 'examples/maquina-rede-falta-rms.evlm', format: 'text'},   // the same circuit in the RMS phasor mode
  {id: 'motor-afundamento-emt', category: 'power-systems', path: 'examples/motor-afundamento-emt.evlm', format: 'text'},   // induction motor voltage sag in three-phase EMT; sibling of the RMS example (docs/SEP-VALIDACAO-RMS-EMT.md)
  {id: 'motor-afundamento-rms', category: 'power-systems', path: 'examples/motor-afundamento-rms.evlm', format: 'text'},   // the same circuit in the RMS phasor mode
  {id: 'ieee30-gd-faltas', category: 'power-systems', path: 'examples/ieee30-gd-faltas.evlm', format: 'text'},   // SEP region: IEEE 30-bus system (power flow, distributed generation, three-phase faults), adapted from an open access paper (docs/SEP-IEEE30.md)
  {id: 'ieee33-contingencias', category: 'power-systems', path: 'examples/ieee33-contingencias.evlm', format: 'text', reference: 'flow'},   // radial feeder, base and 32 independent line outages (docs/SEP-IEEE33.md)
  {id: 'swer-line', category: 'power-systems', path: 'examples/swer-line.evlm', format: 'text'},   // SEP region: single-wire earth return line (isolating transformer, line from conductor and soil data, grounding resistances): neutral voltages and grounding losses (docs/SEP-MRT.md)
  {id: 'voltage-regulator', category: 'power-systems', path: 'examples/voltage-regulator.evlm', format: 'text'},   // SEP region: unbalanced feeder with a step voltage regulator (one relay per phase, line drop compensation): taps of the power flow and the same relays in time (docs/SEP-VOLTAGE-REGULATOR.md)
  {id: 'hvdc-elo-emt', category: 'power-systems', path: 'examples/hvdc-elo-emt.evlm', format: 'text'},   // SEP region in EMT: point-to-point HVDC link (two VSC stations of the eevl.hvdc library and a DC line); sibling of the power flow example (docs/SEP-HVDC-ELO.md)
  {id: 'hvdc-elo-fluxo', category: 'power-systems', path: 'examples/hvdc-elo-fluxo.evlm', format: 'text'},   // the same link in the AC/DC power flow of the SEP region
]);
export const EXAMPLE_MAX_BYTES = 4 * 1024 * 1024;
/** Fetches one example: the parsed JSON model, or the source text for `format: 'text'`; rejects with an Error (message already readable) when it is missing or invalid JSON. */
export async function fetchExample(ex, fetchImpl = fetch) {
  const res = await fetchImpl(new URL(ex.path, import.meta.url), {cache: 'no-cache'});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  return ex.format === 'text' ? text : JSON.parse(text);
}
