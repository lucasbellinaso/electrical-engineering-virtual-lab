const PREFIXES = {T:1e12, t:1e12, G:1e9, g:1e9, k:1e3, M:1e6, meg:1e6, m:1e-3, u:1e-6, 'μ':1e-6, 'µ':1e-6, n:1e-9, p:1e-12, f:1e-15};

/** Parse a scalar with an optional SI prefix and the expected optional unit. */
export function parseEngineeringQuantity(value, unit = '') {
  const raw = String(value ?? '').trim().replace(',', '.');
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/.exec(raw);
  if (!m) throw new RangeError('Invalid quantity');
  let suffix = m[2].trim();
  const units = unit === 'ohm' || unit === 'Ω' ? [unit, unit === 'ohm' ? 'Ω' : 'ohm'] : [unit];
  const found = units.find(candidate => candidate && suffix.endsWith(candidate));
  if (found) suffix = suffix.slice(0, -found.length).trim();
  if (suffix && !Object.hasOwn(PREFIXES, suffix)) throw new RangeError('Invalid unit or prefix');
  const result = Number(m[1]) * (suffix ? PREFIXES[suffix] : 1);
  if (!Number.isFinite(result)) throw new RangeError('Nonfinite quantity');
  return result;
}

/** Present an engineering suffix with its unit, without parsing or altering the number. */
export function formatEngineeringQuantity(value, unit) {
  const raw=String(value ?? '').trim() || '—';
  if(raw==='—' || !unit)return raw;
  const suffix = raw.endsWith(unit) ? raw.slice(0, -unit.length).trim() : raw;
  const m=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(meg|[tgkMmunpfμµ])?$/i.exec(suffix);
  if(!m)return `${raw} ${unit}`;
  const rawPrefix=m[2] ?? '';
  const prefix=rawPrefix.toLowerCase()==='meg'?'M':({u:'μ',μ:'μ',µ:'μ',g:'G',t:'T'})[rawPrefix] ?? rawPrefix;
  return `${m[1]} ${prefix}${unit}`;
}

/**
 * Default display of a number in value and time fields: short scientific notation ("1e-5", "4.7e-6", "2.2e7") for tiny
 * or huge magnitudes, plain digits in between (0.001 ... 999999). Shortest text that reads back as exactly `v`.
 * Text the user typed (with n, u, m, k, M, G suffixes) is not passed through here: it is kept as written.
 */
export function formatScientificNumber(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError('Finite number required');
  if (v === 0) return '0';
  v = Number(v.toPrecision(15));   // drops float noise such as 9.999999999999999e-6 (10u parsed as 10 * 1e-6)
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e6) return String(v);
  return v.toExponential().replace('e+', 'e');
}
