// Selection of the recorded points of a time simulation, shared by the EEVL Spice transient and the FastSim.

/** Number of native intervals between recorded samples, allowing for rounding at exact multiples. */
export function recordingStride(interval, period) {
  const ratio = interval / period;
  const nearest = Math.round(ratio);
  if (Number.isFinite(ratio) && Math.abs(ratio - nearest) <= 4 * Number.EPSILON * ratio) return Math.max(1, nearest);
  return Math.max(1, Math.ceil(ratio));
}
