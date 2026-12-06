/**
 * Independent textbook references for the contributed BJT amplifier (bjt-amp).
 * Written from Boylestad & Nashelsky (11th ed., chapters 4 and 5) without using
 * the app's code, so tests can compare the app's engine against them.
 * Units: V, A, Ω. `p` uses the same field names as the app (VCC, RB, R1, R2, RF,
 * RC, RE, RO, load, CE, beta, VBE, VT, topo).
 */
const parallel = (...rs) => 1 / rs.reduce((sum, r) => sum + (Number.isFinite(r) ? 1 / r : 0), 0);

/** DC bias, exact form ((β + 1) multiplies RE; collector feedback carries IE through RC and RE). */
export function referenceBias(p) {
  const b = p.beta, RE = p.topo === 'fixed' ? 0 : p.RE;
  let IB, VCE, ETh, RTh;
  if (p.topo === 'fixed' || p.topo === 'emitter') IB = (p.VCC - p.VBE) / (p.RB + (b + 1) * RE);
  else if (p.topo === 'divider') {
    RTh = parallel(p.R1, p.R2);
    ETh = p.VCC * p.R2 / (p.R1 + p.R2);
    IB = (ETh - p.VBE) / (RTh + (b + 1) * RE);
  } else IB = (p.VCC - p.VBE) / (p.RF + (b + 1) * (p.RC + RE));
  const IC = b * IB, IE = (b + 1) * IB;
  if (p.topo === 'feedback') VCE = p.VCC - IE * (p.RC + RE);
  else VCE = p.VCC - IC * p.RC - IE * RE;
  return {IB, IC, IE, VCE, ETh, RTh};
}

/** re = nkT/(q IE) with VT = nkT/q already folded into p.VT. */
export const referenceRe = (p, IE) => p.VT / IE;

/**
 * Midband small-signal results with ro → ∞ (r_e model with (β + 1)r_e between base and emitter).
 * Zo follows the app's stated convention: vi = 0 ⇒ ib = 0 ⇒ the βib source is open.
 */
export function referenceSmallSignal(p, IE) {
  const b = p.beta, re = referenceRe(p, IE), rpi = (b + 1) * re;
  const RO = p.load ? p.RO : Infinity, RL = parallel(p.RC, RO);
  const REac = p.topo === 'fixed' || p.CE ? 0 : p.RE;
  if (p.topo === 'feedback') {
    // Nodal equations at B and C with 1 A injected into B (emitter at AC ground).
    const Av = (1 / p.RF - b / rpi) / (1 / RL + 1 / p.RF);
    const Zi = 1 / (1 / rpi + (1 - Av) / p.RF);
    return {re, Zi, Zo: parallel(p.RC, p.RF), Av};
  }
  const Rbias = p.topo === 'divider' ? parallel(p.R1, p.R2) : p.RB;
  const Zb = rpi + (b + 1) * REac;
  return {re, Zi: parallel(Rbias, Zb), Zo: p.RC, Av: -b * RL / Zb};
}
