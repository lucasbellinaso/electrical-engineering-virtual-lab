/**
 * Independent textbook references for the contributed FET amplifier (fet-amp).
 * Written from Boylestad & Nashelsky (11th ed., chapters 7 and 8) without using
 * the app's code, so tests can compare the app's engine against them.
 * Units: V, A, Ω, S. `p` uses the same field names as the app (topo, dev, VDD, VGG,
 * RG, R1, R2, RD, RS, CS, load, RO, IDSS, VP, k, VT, rdMode, rd, yos, lam), always
 * in the n-channel convention (VP and VT as magnitudes, VGS = −VGG in fixed bias).
 */
const parallel = (...rs) => 1 / rs.reduce((sum, r) => sum + (Number.isFinite(r) ? 1 / r : 0), 0);

/** Saturation-region drain current: Shockley (JFET, depletion MOSFET) or k(VGS − VT)² (enhancement MOSFET). */
export function referenceDrainCurrent(p, VGS) {
  if (p.dev === 'emos') return VGS > p.VT ? p.k * (VGS - p.VT) ** 2 : 0;
  return VGS > -p.VP ? p.IDSS * (1 - VGS / -p.VP) ** 2 : 0;
}

/** DC bias in saturation: gate voltage from the bias network, then the input loop VGS = VG − ID·RS solved with the device law. */
export function referenceBias(p) {
  const VG = p.topo === 'fixed' ? -p.VGG : p.topo === 'self' ? 0 : p.VDD * p.R2 / (p.R1 + p.R2);
  const RS = p.topo === 'fixed' ? 0 : p.RS;
  let ID;
  if (RS === 0) ID = referenceDrainCurrent(p, VG);
  else {
    // Bisection on f(ID) = ID − I_device(VG − ID·RS); the physical root is the one in [0, ID with VGS at the device threshold].
    const threshold = p.dev === 'emos' ? p.VT : -p.VP;
    let lo = 0, hi = Math.max(0, (VG - threshold) / RS);
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      if (mid - referenceDrainCurrent(p, VG - mid * RS) > 0) hi = mid; else lo = mid;
    }
    ID = (lo + hi) / 2;
  }
  const VGS = VG - ID * RS, VS = ID * RS, VD = p.VDD - ID * p.RD;
  return {VG, ID, VGS, VS, VD, VDS: VD - VS};
}

/** Transconductance: gm = gm0(1 − VGS/VP) with gm0 = 2IDSS/|VP|, or gm = 2k(VGS − VT) for the enhancement MOSFET. */
export function referenceGm(p, VGS) {
  if (p.dev === 'emos') return 2 * p.k * (VGS - p.VT);
  const gm0 = 2 * p.IDSS / p.VP;
  return gm0 * (1 - VGS / -p.VP);
}

/** Output resistance rd = 1/yos, 1/(λ ID), a fixed value or infinite. */
export function referenceRd(p, ID) {
  if (p.rdMode === 'yos') return 1 / p.yos;
  if (p.rdMode === 'lam') return 1 / (p.lam * ID);
  if (p.rdMode === 'val') return p.rd;
  return Infinity;
}

/** Midband common-source results (Boylestad, chapter 8), with RS bypassed or not. */
export function referenceSmallSignal(p, bias) {
  const gm = referenceGm(p, bias.VGS), rd = referenceRd(p, bias.ID);
  const Zi = p.topo === 'divider' ? parallel(p.R1, p.R2) : p.RG;
  const RL = p.load ? parallel(p.RD, p.RO) : p.RD;
  const RS = p.topo !== 'fixed' && !p.CS ? p.RS : 0;
  let Av, Zo;
  if (RS === 0) {
    Av = -gm * parallel(rd, RL);
    Zo = parallel(p.RD, rd);
  } else if (!Number.isFinite(rd)) {
    Av = -gm * RL / (1 + gm * RS);
    Zo = p.RD;
  } else {
    Av = -gm * RL / (1 + gm * RS + (RL + RS) / rd);
    Zo = parallel(p.RD, rd + RS + gm * rd * RS);
  }
  return {gm, rd, Zi, Zo, Av};
}
