// Validation control: 'extrapolate' executes the merged engine verbatim.
// 'held' changes only the speed supplied to the motor, leaving the rest intact.
export function makeEngineVariant(source, mode) {
  if (mode === 'extrapolate') return source;
  if (mode !== 'held') throw Error('invalid mode');
  const before = 'predictive && advance ? motors[k].speed.at(c.t + c.dt / 2) : ym[M.motors[k].wOut]';
  const after = 'ym[M.motors[k].wOut]';
  if (!source.includes(before)) throw Error('motor-speed anchor changed');
  return source.replace(before, after);
}
