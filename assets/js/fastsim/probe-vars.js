// Variables a Fast Sim probe records at a component pin, by port domain (docs/FAST-SIM.md section 13).
// A probe entry is {net, name, vars?}: without `vars` it records the potential of the net under `name` (the first form of the probe);
// with `vars` (optional, so old files stay valid) it records each listed variable of the pin `net = Componente.porta` under `<name>_<var>`.
//   e  (elétrica)  v  tensão do pino em relação à rede 0 [V]        i      corrente que entra no componente pelo pino [A]
//   m  (mecânica)  w  velocidade [rad/s]  T torque que entra pelo pino [N·m]  theta posição relativa (integral de w desde 0) [rad]
//   th (térmica)   T  temperatura [°C]                              q      fluxo de calor que entra no componente pelo pino [W]
export const PROBE_VARS = Object.freeze({ e: ['v', 'i'], m: ['w', 'T', 'theta'], th: ['T', 'q'] });
/** Variables that need a series sensor at the pin (they exist only for a `Componente.porta` reference). */
export const PROBE_FLOW_VARS = Object.freeze({ e: ['i'], m: ['T'], th: ['q'] });
/** Signal names a probe records: `[name]` for the plain probe, `[name_v, name_i, ...]` when `vars` is set. */
export const probeSignalNames = (p) => (Array.isArray(p?.vars) && p.vars.length ? p.vars.map((v) => `${p.name}_${v}`) : [p?.name]);
/** Domain key ('e' | 'm' | 'th') of a registry port definition, or null for signal ports. */
export const probeDomainOfPort = (port) => (port?.domain === 'electrical' ? 'e' : port?.domain === 'mechanical' ? 'm' : port?.domain === 'thermal' ? 'th' : null);
