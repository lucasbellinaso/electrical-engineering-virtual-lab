// Reference check on the expanded electrical network, after geometric contacts,
// labels and submodels have been resolved. Magnetic/control coupling never
// establishes a galvanic reference. Voltage probes do not ground a node.
export function unreferencedRegions(elements) {
  const parent = new Map(), ground = (n) => ['0', 'gnd', 'GND', 0].includes(n) ? '0' : String(n);
  const root = (n) => { n = ground(n); if (!parent.has(n)) parent.set(n, n); let p = n; while (parent.get(p) !== p) p = parent.get(p); while (parent.get(n) !== n) { const q = parent.get(n); parent.set(n, p); n = q; } return p; };
  const join = (a, b) => parent.set(root(a), root(b));
  const pairs = (e) => [...(e.a !== undefined && e.b !== undefined ? [[e.a, e.b]] : []), ...(e.kind === 'XF' ? [[e.sa, e.sb]] : []), ...(e.cp !== undefined && e.cn !== undefined ? [[e.cp, e.cn]] : [])];
  root('0');
  for (const e of elements) for (const [a, b] of pairs(e)) {
    root(a); root(b);
    // Ideal current sources do not constrain a potential difference.
    if (!['I', 'G', 'F'].includes(e.kind)) join(a, b);
  }
  const groups = new Map(), ref = root('0');
  for (const n of parent.keys()) { const r = root(n); if (r !== ref) { if (!groups.has(r)) groups.set(r, {nodes: [], elements: []}); groups.get(r).nodes.push(n); } }
  for (const e of elements) for (const [a, b] of pairs(e)) for (const n of [a, b]) { const g = groups.get(root(n)); if (g && e.id && !g.elements.includes(e.id)) g.elements.push(e.id); }
  return [...groups.values()];
}

export function requireElectricalReferences(elements) {
  const regions = unreferencedRegions(elements);
  if (!regions.length) return;
  const error = new Error('fastsim: circuito sem referência de potencial: ' + regions.map((r) => r.elements.join(', ') || r.nodes.join(', ')).join('; '));
  error.code = 'FASTSIM_MISSING_REFERENCE';
  error.regions = regions;
  throw error;
}
