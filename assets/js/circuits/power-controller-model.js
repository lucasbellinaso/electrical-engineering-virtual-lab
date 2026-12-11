// EEVL's generic power-converter controller, averaged over the switching cycle, written as SPICE `.subckt` text (no DOM, no
// eval). One generator serves the EEVL Spice "power converter controller" block (editor/domains/analog-power-controller.js) and
// the LTspice importer, which maps the pins of a controller IC onto it. Written from first principles (averaged current-mode
// control), not derived from any vendor model.
//
// Kinds (the power stage the controller and its switches form with the external inductor and capacitors):
//   buck       ports vin sw fb gnd      synchronous current-mode buck in continuous conduction. SW sources the inductor current
//                                       command Gcs·(v(comp) − Voff), limited to ±Ilim, clamped between gnd and vin (duty 0..1);
//                                       the input draws the same power (d = v(sw)/v(vin)). External: inductor SW→output, capacitor.
//   boost      ports in sw out fb gnd   current-mode boost in continuous conduction. The inductor goes from IN to SW; the
//                                       controller holds SW at the averaged switch-node voltage that makes the inductor current
//                                       follow the command Gcs·(v(comp) − Voff) (0..Ilim) and delivers the same power at OUT.
//   pfc_boost  ports lin sw out fb vsense gnd
//                                       boost PFC in critical (boundary) conduction: every cycle starts at zero inductor current
//                                       and ends at the peak Ipk, so the average inductor current is Ipk/2. Ipk = Vcs/Rs with the
//                                       sense threshold Vcs = min(Vlim, Kmul·u·Ivs/Ivmax): u = (v(comp) − Vc0)/Vcspan in 0..1 and
//                                       Ivs the current into VSENSE (a resistor from the rectified line gives a current
//                                       proportional to the line voltage, hence a line current in phase with it).
//   flyback    ports in sw out ret aux fb gnd
//                                       isolated current-mode flyback: the magnetizing (primary) inductance goes from IN to SW
//                                       and carries i (command as the boost); SW = vr·(1 − d), vr = v(in) + Nps·(v(out,ret)
//                                       + Vfo) the drain voltage while the switch is off; the input supplies i only while the
//                                       switch is on (i·(1 − d) returns to IN) and Nps·i·(1 − d) reaches OUT from RET. AUX is
//                                       the auxiliary winding's flyback plateau Naux·(v(out,ret) + Vfo) through 1 Ω, for
//                                       primary-side regulation (FB divider) and a bias supply.
//   pfc_flyback ports lin sw out ret aux fb vsense gnd
//                                       the flyback in critical conduction with the pfc_boost multiplier.
//   then [comp] when the compensation is external (otherwise Rc + Cc inside), then, with the IC pin set (aux = 'ic'):
//   en ovp vref vcc vreg gate cs zcd. EN enables above Ven (smooth gate); switching stops while FB > OVP; VREF is a Vrefo source
//   through 10 Ω; VREG = min(Vvreg, VCC − 0.3 V), and VCC is clamped at Vshunt; GATE is held low (the averaged model has no
//   switching edges, so a drawn MOSFET stays off); CS and ZCD only load their nets (1 MΩ).
//
// Averaged switch cell (boost, pfc_boost): SW is an E source v(vt) = v(out)·(1 − d) in series with 0.1 Ω (which measures the
//   inductor current i). The duty d = 1 − [v(in) − Rv·(i_cmd − i) − 0.1·i]/v(out), limited to 0..1, is the one that makes the
//   inductor current follow i_cmd with the time constant L/Rv (Rv = 50 Ω: 9 µs for 450 µH). OUT receives i·(1 − d) plus the
//   0.1·i² dissipated in the measuring resistor, so the switches are lossless (i·v(sw) = v(out)·i_out); with d = 0 the inductor
//   feeds OUT directly, as through the diode. (The 1 V floor of v(out) in d and i_out only acts while OUT is below 1 V.)
// Error amplifier: transconductance gm·(Vref − v(fb)) into COMP with output resistance Rea (pfc_boost: COMP limited to 0..Vcmax,
//   discharged while disabled). Corners of min/max are smoothed (sqrt) where Newton would otherwise stall.
// Not modeled: switching ripple and frequency, discontinuous conduction (critical conduction for pfc_boost), slope
// compensation and subharmonic instability, soft start, quiescent and gate-drive currents, thermal limits.

export const POWER_CONTROLLER_KINDS = Object.freeze(['buck', 'boost', 'pfc_boost', 'flyback', 'pfc_flyback']);
export const POWER_STAGE_PORTS = Object.freeze({buck: ['vin', 'sw'], boost: ['in', 'sw', 'out'], pfc_boost: ['lin', 'sw', 'out'],
  flyback: ['in', 'sw', 'out', 'ret', 'aux'], pfc_flyback: ['lin', 'sw', 'out', 'ret', 'aux']});
const SENSE_PORTS = Object.freeze({buck: ['fb'], boost: ['fb'], pfc_boost: ['fb', 'vsense'], flyback: ['fb'], pfc_flyback: ['fb', 'vsense']});
export const POWER_AUX_PORTS = Object.freeze(['en', 'ovp', 'vref', 'vcc', 'vreg', 'gate', 'cs', 'zcd']);

/** Default parameters (all kinds; each kind reads the ones it uses). */
export const POWER_CONTROLLER_DEFAULTS = Object.freeze({
  Vref: 1.25, gm: 1e-4, Rea: 1e7, Rc: 50e3, Cc: 1e-9,
  Gcs: 4, Voff: 0.7, Ilim: 3,
  Rs: 0.05, Vlim: 0.102, Ivmax: 360e-6, Kmul: 0.3, Vc0: 0.5, Vcspan: 2, Vcmax: 3,
  Ven: 1.25, Vrefo: 2, Vvreg: 10, Vshunt: 42,
  Nps: 4, Naux: 1, Vfo: 0.5,
});
/** Parameters each kind uses (aux parameters only with aux = 'ic'; Rc, Cc only with internal compensation). */
export const POWER_CONTROLLER_PARAMS = Object.freeze({
  common: ['Vref', 'gm', 'Rea'], comp: ['Rc', 'Cc'],
  buck: ['Gcs', 'Voff', 'Ilim'], boost: ['Gcs', 'Voff', 'Ilim'], pfc_boost: ['Rs', 'Vlim', 'Ivmax', 'Kmul', 'Vc0', 'Vcspan', 'Vcmax'],
  flyback: ['Gcs', 'Voff', 'Ilim', 'Nps', 'Naux', 'Vfo'], pfc_flyback: ['Rs', 'Vlim', 'Ivmax', 'Kmul', 'Vc0', 'Vcspan', 'Vcmax', 'Nps', 'Naux', 'Vfo'],
  aux: ['Ven', 'Vrefo', 'Vvreg', 'Vshunt'],
});

/** Port names in order for a configuration {kind, comp: 'internal'|'external', aux: 'none'|'ic'}. */
export function powerControllerPorts({kind, comp = 'internal', aux = 'none'}) {
  if (!POWER_CONTROLLER_KINDS.includes(kind)) throw new RangeError(`Unknown power controller kind "${kind}".`);
  return [...POWER_STAGE_PORTS[kind], ...SENSE_PORTS[kind], 'gnd', ...(comp === 'external' ? ['comp'] : []), ...(aux === 'ic' ? POWER_AUX_PORTS : [])];
}

const num = (x) => String(+Number(x).toPrecision(12));
/** E+R pair that drives the current `expr` from node `from` to node `to` (internal node eevl_i<name>). */
const isrc = (name, from, to, expr) => [`Ei${name} eevl_i${name} ${to} VALUE={v(${from},${to})-(${expr})}`, `Ri${name} ${from} eevl_i${name} 1`];
/** Smooth max(x, 0) with corner width sqrt(e). */
const softPos = (x, e) => `0.5*((${x})+sqrt((${x})^2+${e}))`;

/**
 * Lines of the `.subckt <name> <ports>` for a configuration and its parameters (numbers; missing ones take the defaults).
 * The parameters are written as numbers into the cards (no `params:`), so the text alone says what simulates.
 */
export function powerControllerSubcktLines(name, config, params = {}) {
  const {kind, comp = 'internal', aux = 'none'} = config;
  const ports = powerControllerPorts({kind, comp, aux});
  const p = {...POWER_CONTROLLER_DEFAULTS, ...params};
  for (const [k, v] of Object.entries(p)) if (!Number.isFinite(Number(v))) throw new RangeError(`Power controller parameter ${k} must be a number.`);
  const P = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, num(v)]));
  const vc = comp === 'external' ? 'comp' : 'eevl_vc', ic = aux === 'ic';
  const L = [`.subckt ${name} ${ports.join(' ')}`,
    `* EEVL power converter controller (${kind}), averaged over the switching cycle; generated: edit the block, not this text.`];
  // enable (EN above Ven) and overvoltage stop (FB above OVP) as smooth 0..1 gates; constant 1 without the IC pins
  if (ic) L.push(`Een eevl_es 0 VALUE={0.5*(1+tanh((v(en,gnd)-${P.Ven})/0.02))}`, 'Eov eevl_os 0 VALUE={0.5*(1-tanh((v(fb,gnd)-v(ovp,gnd))/0.03))}');
  const gate = ic ? 'v(eevl_es)*v(eevl_os)*' : '', es = ic ? 'v(eevl_es)*' : '';
  // error amplifier into the compensation node
  L.push(...isrc('ea', 'gnd', vc, `${es}${P.gm}*(${P.Vref}-v(fb,gnd))`), `Rea ${vc} gnd ${P.Rea}`);
  if (comp !== 'external') L.push(`Rc ${vc} eevl_cz ${P.Rc}`, `Cc eevl_cz gnd ${P.Cc}`);
  if (ic) L.push(...isrc('dis', vc, 'gnd', `(1-v(eevl_es))*1e-3*v(${vc},gnd)`));
  let cmd;
  if (kind === 'buck') {
    cmd = `${gate}limit(${P.Gcs}*(v(${vc},gnd)-${P.Voff}),-${P.Ilim},${P.Ilim})`;
    L.push(...isrc('sw', 'gnd', 'sw', cmd),
      ...isrc('cl', 'sw', 'gnd', '100*(max(v(sw,gnd)-v(vin,gnd),0)+min(v(sw,gnd),0))'),
      ...isrc('in', 'vin', 'gnd', `${cmd}*limit(v(sw,gnd)/max(v(vin,gnd),1e-3),0,1)`));
  } else {
    const inn = POWER_STAGE_PORTS[kind][0], fly = kind === 'flyback' || kind === 'pfc_flyback';
    if (kind === 'boost' || kind === 'flyback') { const g = `${P.Gcs}*(v(${vc},gnd)-${P.Voff})`; cmd = `${gate}(${softPos(g, '1e-4')}-${softPos(`${g}-${P.Ilim}`, '1e-4')})`; }
    else {
      const x = `(v(${vc},gnd)-${P.Vc0})/${P.Vcspan}`, u = `(${softPos(x, '1e-4')}-${softPos(`${x}-1`, '1e-4')})`;
      const ivs = softPos(`v(vsense,eevl_vs0)/1000/${P.Ivmax}`, '1e-6'), mult = `${P.Kmul}*${u}*${ivs}`;
      L.push('Rvs vsense eevl_vs0 1k', 'Vvs eevl_vs0 gnd 0',
        `Eipk eevl_ipk 0 VALUE={${gate}(${P.Vlim}-${softPos(`${P.Vlim}-${mult}`, '1e-8')})/${P.Rs}}`,
        ...isrc('cl', vc, 'gnd', `max(v(${vc},gnd)-${P.Vcmax},0)+min(v(${vc},gnd),0)`));
      cmd = '0.5*v(eevl_ipk)';
    }
    // Voltage at the switch node while the switch is off: v(out) for the boost; for the flyback, the input plus the output
    // reflected through the turns ratio Nps (with the output diode drop Vfo). Averaged switch node: (1 - d)·vr.
    const vo = fly ? softPos('v(out,ret)', '1e-4') : 'max(v(out,gnd),0)';
    // The diode drop Vfo fades in over the first few hundred mV of output (no drop without conduction): with a constant
    // drop, AUX stayed at Naux·Vfo with the converter off and the operating point of a bias supply on AUX did not converge.
    const vf = `${P.Vfo}*tanh(${vo}/0.3)`;
    const vr = fly ? `(v(${inn},gnd)+${P.Nps}*(${vo}+${vf}))` : vo, vrMin = fly ? `max(${vr},1)` : 'max(v(out,gnd),1)';
    // duty d from the switch-node voltage the current loop asks for; at d = 0 (switch off) all the inductor current reaches OUT
    L.push('Rcs sw eevl_vt 0.1',
      `Ed eevl_dr 0 VALUE={1-(v(${inn},gnd)-50*((${cmd})-v(sw,eevl_vt)/0.1)-v(sw,eevl_vt))/${vrMin}}`,
      `Ed2 eevl_d 0 VALUE={${softPos('v(eevl_dr)', '1e-6')}-${softPos('v(eevl_dr)-1', '1e-6')}}`,
      `Evt eevl_vt gnd VALUE={${vr}*(1-v(eevl_d))}`);
    if (!fly) L.push(...isrc('out', 'gnd', 'out', 'v(sw,eevl_vt)/0.1*(1-v(eevl_d))+v(sw,eevl_vt)^2/0.1/max(v(out,gnd),1)'));
    else {
      // Flyback: the magnetizing current i flows from the input only while the switch is on (the input gets i·(1 - d)
      // back), and Nps·i·(1 - d) reaches the isolated output (OUT from RET) while it is off. AUX is the auxiliary winding's
      // flyback plateau Naux·(v(out, ret) + Vfo) through 1 Ω: the voltage a primary-side-regulation divider samples and a
      // bias supply rectifies.
      L.push(...isrc('rin', 'gnd', inn, 'v(sw,eevl_vt)/0.1*(1-v(eevl_d))'),
        ...isrc('out', 'ret', 'out', `${P.Nps}*v(sw,eevl_vt)/0.1*(1-v(eevl_d))+v(sw,eevl_vt)^2/0.1/max(v(out,ret),1)`),
        `Eax eevl_ax gnd VALUE={${P.Naux}*(${vo}+${vf})}`, 'Rax eevl_ax aux 1');
    }
  }
  if (ic) L.push('Eint vreg vcc VALUE={max(min(' + P.Vvreg + '-v(vcc,gnd),-0.3),-v(vcc,gnd))}',
    ...isrc('sh', 'vcc', 'gnd', softPos(`v(vcc,gnd)-${P.Vshunt}`, '1e-2')),
    `Erf eevl_rf gnd VALUE={${P.Vrefo}}`, 'Rrf eevl_rf vref 10', 'Rg gate gnd 10', 'Rcsn cs gnd 1Meg', 'Rzcd zcd gnd 1Meg');
  L.push(`.ends ${name}`);
  return L;
}

const fnv1a = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).toUpperCase().padStart(8, '0'); };
/** Name of the subcircuit generated for a configuration and parameters: EEVL_PWRCTRL_<KIND>_<8 hex>. */
export function powerControllerSubcktName(config, params = {}) {
  const lines = powerControllerSubcktLines('X', config, params).slice(1, -1).join('\n');
  return `EEVL_PWRCTRL_${config.kind.toUpperCase()}_${fnv1a(lines)}`;
}
