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
