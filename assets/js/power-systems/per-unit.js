/** Positive-sequence three-phase bases: total VA, line-line RMS V. */
function positive(x, name) {
  if (!Number.isFinite(x) || x <= 0) throw new RangeError(name + ' must be finite and positive');
  return x;
}
export function threePhaseBase(S, V) {
  positive(S, 'S'); positive(V, 'V');
  const Z = positive(V * (V / S), 'Zbase');
  const I = positive((S / V) / Math.sqrt(3), 'Ibase');
  const Y = positive(1 / Z, 'Ybase');
  return { S, V, I, Z, Y, Vphase: positive(V / Math.sqrt(3), 'Vphase') };
}

/** Multiplier for an impedance in pu on the old equipment base to a new base,
 * on the same physical side of the transformer. */
export function impedanceBaseFactor(oldBase, newBase) {
  const oldZ = threePhaseBase(oldBase.S, oldBase.V).Z;
  const newZ = threePhaseBase(newBase.S, newBase.V).Z;
  return positive(oldZ / newZ, 'impedance base factor');
}

/** Nominal voltage-base propagation through explicit zones and nominal ratios.
 * Each link means V[to] = ratio * V[from]. Links refer to nominal topology,
 * not switching state. All components need an anchor; conflicting paths fail.
 * Independent deliberate off-ratio bases are not supported by this helper.
 */
export function voltageBases(zones, links, anchors, { tolerance = 1e-9 } = {}) {
  if (!Array.isArray(zones) || !zones.length || new Set(zones).size !== zones.length ||
      zones.some(z => typeof z !== 'string' || !z.length)) throw new TypeError('Invalid zones');
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance >= 1) throw new RangeError('Invalid tolerance');
  const adj = new Map(zones.map(z => [z, []]));
  const result = new Map();
  const queue = [];
  const ensure = z => { if (!adj.has(z)) throw new RangeError('Unknown zone: ' + z); };
  const set = (z, value) => {
    ensure(z); positive(value, 'Voltage base ' + z);
    if (result.has(z)) {
      const prev = result.get(z);
      if (Math.abs(prev - value) > tolerance * Math.max(prev, value)) {
        throw new RangeError('Conflicting voltage bases at ' + z + ': ' + prev + ' vs ' + value);
      }
    } else { result.set(z, value); queue.push(z); }
  };
  for (const { from, to, ratio } of links) {
    ensure(from); ensure(to); positive(ratio, 'Nominal ratio');
    adj.get(from).push([to, ratio]);
    adj.get(to).push([from, positive(1 / ratio, 'Inverse ratio')]);
  }
  for (const { zone, V } of anchors) set(zone, V);
  for (let i = 0; i < queue.length; i++) {
    const z = queue[i];
    for (const [to, ratio] of adj.get(z)) set(to, result.get(z) * ratio);
  }
  const missing = zones.filter(z => !result.has(z));
  if (missing.length) throw new RangeError('Missing voltage base: ' + missing.join(', '));
  return result;
}
