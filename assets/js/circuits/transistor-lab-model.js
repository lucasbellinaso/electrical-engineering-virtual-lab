/** Equations used by the EEVL transistor laboratories. Voltages in V, currents in A, temperature in °C. */
export function bjtLabEval(vbe, vbc, {type = 'npn', beta = 100, temperature = 25, is0 = 5e-15, br = 1, va = 80, icbo0 = 5e-9} = {}) {
  if (!['npn', 'pnp'].includes(type) || ![vbe, vbc, beta, temperature, is0, br, va, icbo0].every(Number.isFinite) || beta <= 0 || br <= 0 || va <= 0 || is0 <= 0 || icbo0 < 0 || temperature <= -273.15) throw new RangeError('Invalid BJT laboratory parameters');
  const sign = type === 'pnp' ? -1 : 1, ve = sign * vbe, vc = sign * vbc, tk = temperature + 273.15, vt = 8.617e-5 * tk;
  const is = is0 * (tk / 298.15) ** 3 * Math.exp(1.12 / 8.617e-5 * (1 / 298.15 - 1 / tk));
  const icbo = icbo0 * 2 ** ((temperature - 25) / 10);
  const junction = v => { const x = v / vt, e = Math.exp(Math.min(x, 40)); return {i: is * (e - 1), g: x < 40 ? is * e / vt : 0, e, de: x < 40 ? e / vt : 0}; };
  const f = junction(ve), r = junction(vc), rawEarly = 1 - vc / va, early = Math.max(0.2, rawEarly), de = rawEarly > 0.2 ? -1 / va : 0;
  const rawLeak = 1 - r.e, leak = Math.min(1, Math.max(0, rawLeak)), dl = rawLeak > 0 && rawLeak < 1 ? -r.de : 0;
  const transport = f.i - r.i, ic = transport * early - r.i / br + icbo * leak, ib = f.i / beta + r.i / br - icbo * leak;
  return {ic: sign * ic, ib: sign * ib, ie: -sign * (ic + ib), IF: f.i, IR: r.i, dIcDvbe: f.g * early, dIcDvbc: -r.g * early + transport * de - r.g / br + icbo * dl, dIbDvbe: f.g / beta, dIbDvbc: r.g / br - icbo * dl};
}

/** Laboratory square law: vds in the forward direction; reverse drain voltage gives zero current. k is A/V². */
export function fetLabEval(vgs, vds, {type = 'n', threshold = 2, k = 10 / 36 / 1000} = {}) {
  if (!['n', 'p'].includes(type) || ![vgs, vds, threshold, k].every(Number.isFinite) || k <= 0) throw new RangeError('Invalid FET laboratory parameters');
  const sign = type === 'p' ? -1 : 1, vg = sign * vgs, vd = sign * vds, over = vg - threshold;
  if (over <= 0 || vd <= 0) return {id: 0, gm: 0, gds: 0, region: 'off'};
  if (vd < over) return {id: sign * k * (2 * over * vd - vd * vd), gm: 2 * k * vd, gds: 2 * k * (over - vd), region: 'ohm'};
  return {id: sign * k * over * over, gm: 2 * k * over, gds: 0, region: 'sat'};
}
