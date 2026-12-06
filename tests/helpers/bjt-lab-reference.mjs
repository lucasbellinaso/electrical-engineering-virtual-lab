/**
 * Independent textbook reference for the contributed BJT device laboratory (bjt-lab).
 * Ebers-Moll transport model (Sedra & Smith, Razavi) written without the app's code:
 *   I_C = I_S (e^{V_BE/V_T} − e^{V_BC/V_T})(1 − V_BC/V_A) − (I_S/β_R)(e^{V_BC/V_T} − 1)
 *   I_B = (I_S/β_F)(e^{V_BE/V_T} − 1) + (I_S/β_R)(e^{V_BC/V_T} − 1)
 * with V_T = kT/q and the published parameters (I_S = 5 fA at 25 °C, β_R = 1, V_A = 80 V).
 * The leakage term I_CBO of the app is not part of this reference: tests compare it
 * separately and use operating points where it is negligible.
 * Units: V, A, °C.
 */
export const K_OVER_Q = 8.617333e-5; // V/K
export const thermalVoltage = celsius => K_OVER_Q * (celsius + 273.15);

export function transportModel(vbe, vbc, {IS = 5e-15, betaF = 100, betaR = 1, VA = 80, celsius = 25} = {}) {
  const VT = thermalVoltage(celsius);
  const forward = Math.exp(vbe / VT), reverse = Math.exp(vbc / VT);
  const ic = IS * (forward - reverse) * (1 - vbc / VA) - IS / betaR * (reverse - 1);
  const ib = IS / betaF * (forward - 1) + IS / betaR * (reverse - 1);
  return {ic, ib, ie: ic + ib, VT};
}

/** Leakage current that doubles every 10 °C from 5 nA at 25 °C. */
export const referenceIcbo = celsius => 5e-9 * 2 ** ((celsius - 25) / 10);
