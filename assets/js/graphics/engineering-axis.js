/** Prefixo de engenharia para um eixo explicitamente identificado em unidades SI. */
export function engineeringAxis(unit, range, logarithmic = false) {
  if (!['s', 'Hz'].includes(unit) || !range?.every(Number.isFinite)) return null;
  let [lo, hi] = range;
  if (logarithmic) { lo = 10 ** lo; hi = 10 ** hi; }
  if (!(hi > lo) || !Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  const magnitude = Math.max(Math.abs(lo), Math.abs(hi));
  const exp = Math.max(-12, Math.min(12, magnitude ? 3 * Math.floor(Math.log10(magnitude) / 3) : 0));
  const prefixes = {'-12':'p','-9':'n','-6':'µ','-3':'m','0':'','3':'k','6':'M','9':'G','12':'T'};
  const factor = 10 ** exp, label = prefixes[exp] + unit;
  const values = [];
  if (logarithmic) {
    const start = Math.log10(Math.max(lo, Number.MIN_VALUE)), end = Math.log10(hi);
    const raw = (end - start) / 6, power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].find(n => n * power >= raw) * power;
    for (let i = Math.ceil(start / step - 1e-10); i * step <= end + step * 1e-10 && values.length < 100; i++) values.push(10 ** (i * step));
  } else {
    const raw = (hi - lo) / 6, power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].find(n => n * power >= raw) * power;
    for (let i = Math.ceil(lo / step - 1e-10); i * step <= hi + step * 1e-10 && values.length < 100; i++) values.push(i * step);
  }
  const spacing = values.length > 1 ? Math.abs(values[1] - values[0]) : hi - lo;
  const digits = Math.min(17, Math.max(6, Math.ceil(Math.log10(magnitude / spacing)) + 2));
  const format = v => String(Number((v / factor).toPrecision(digits)));
  return {factor, label, values, text: values.map(format), format};
}
