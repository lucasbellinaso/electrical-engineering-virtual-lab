/**
 * One figure for each `match` of the checks of a run: the recorded signal and, as points, the reference it was compared with (docs/evlm/README.md, `checks`).
 * Pure. They come after the figures of the scripts, named R1, R2..., and never take the place of one of them.
 * @module fastsim/reference-figures
 */
import { tranWaveformSpec } from '../circuits/analysis-figures.js';

export const REFERENCE_FIG = 2 ** 51;
/** `run`: {t, signals, times, checks, figures}. -> the figures of the run with the ones of its comparisons. */
export function withReferenceFigures({ t, signals = {}, times = {}, checks = [], figures = [] }) {
  const ops = checks.filter((c) => c.curve).map((c, k) => {
    const id = REFERENCE_FIG + k + 1, y = signals[c.signal], own = y && !Array.isArray(y) ? { y, t: times[c.signal] } : { y: c.curve.measured, t: c.curve.t };   // a net without a probe is not among the signals
    const ref = c.reference === c.signal ? `${c.reference} (ref)` : c.reference;
    const { spec } = tranWaveformSpec({ nodes: [c.signal, ref], signals: null, time: t, nodeVoltages: { [c.signal]: own.y, [ref]: c.curve.reference }, nodeTimes: { ...(own.t ? { [c.signal]: own.t } : {}), [ref]: c.curve.t } },
      { id, labels: { time: 't (s)', volt: c.signal, title: c.label ?? c.name } });
    Object.assign(spec.axes[0].traces.at(-1), { kind: 'line', lineStyle: 'none', marker: 'o' });   // points, also when they are few (samples of a signal are stems then)
    return { op: 'set', id, spec: { ...spec, id, tab: `R${k + 1}` } };
  });
  return ops.length ? [...figures, { type: 'fig', ops, current: figures.at(-1)?.current || ops.at(-1).id }] : figures;
}
