// Nodes of a netlist without a DC path to ground (node 0). Pure text scan: no solver, no document.
// A node is "reached" when a chain of elements that conduct at DC joins it to node 0: resistors, inductors, voltage sources (V, E, H,
// B with V=), switches, diodes, transistors and subcircuit instances (all their pins, conservatively). Capacitors, current sources (I, G,
// F, B with I=), the control pins of E / G and coupling cards do not conduct at DC. SPICE (ngspice) reports such a node as having
// "no DC path to ground": its voltage is fixed only by GMIN (1e-12 S), so results there are arbitrary (e.g. 1 mA into it reads ~1e9 V).
// `ignore` (names of cards, any case) leaves out elements that must not count as a path, such as the 1 TOhm reading resistor of a voltmeter:
// a meter must not make a broken circuit look connected.

const lc = (s) => String(s).toLowerCase();
/** Cards of the top level (after the title line, outside .subckt ... .ends), with `+` continuations joined and comments removed. */
function topLevelCards(text) {
  const out = [];
  let depth = 0;
  for (const raw of String(text).split(/\r?\n/).slice(1)) {   // the first line is the title (SPICE)
    const line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    if (line.startsWith('+')) { if (out.length && depth === 0) out[out.length - 1] += ' ' + line.slice(1); continue; }
    if (/^\.subckt\b/i.test(line)) { depth++; continue; }
    if (/^\.ends\b/i.test(line)) { depth = Math.max(0, depth - 1); continue; }
    if (depth > 0 || line.startsWith('*') || line.startsWith('.')) continue;
    out.push(line);
  }
  return out;
}
/** {conduct: [[a, b], ...] pairs joined at DC, nodes: [all node names of the card]} of one card (tokens already split). */
function cardNodes(t) {
  const letter = lc(t[0][0]), n = (k) => t.slice(1, 1 + k).filter((x) => x !== undefined && !x.includes('=') && !x.includes('('));
  const chain = (ns) => ns.slice(1).map((x) => [ns[0], x]);
  switch (letter) {
    case 'r': case 'l': case 'v': case 'd': return {conduct: chain(n(2)), nodes: n(2)};
    case 'c': case 'i': return {conduct: [], nodes: n(2)};
    case 'e': { const ns = n(4); return {conduct: chain(ns.slice(0, 2)), nodes: /\b(value|table|laplace|poly)\b/i.test(t.join(' ')) ? ns.slice(0, 2) : ns}; }
    case 'g': { const ns = n(4); return {conduct: [], nodes: /\b(value|table|laplace|poly)\b/i.test(t.join(' ')) ? ns.slice(0, 2) : ns}; }
    case 'h': return {conduct: chain(n(2)), nodes: n(2)};
    case 'f': return {conduct: [], nodes: n(2)};
    case 'b': { const ns = n(2); return {conduct: /\bv\s*=/i.test(t.join(' ')) ? chain(ns) : [], nodes: ns}; }
    case 's': { const ns = n(4); return {conduct: chain(ns.slice(0, 2)), nodes: ns}; }
    case 'w': return {conduct: chain(n(2)), nodes: n(2)};
    case 'q': case 'j': return {conduct: chain(n(3)), nodes: n(3)};
    case 'm': return {conduct: chain(n(4)), nodes: n(4)};
    case 't': { const ns = n(4); return {conduct: [[ns[0], ns[2]], [ns[1], ns[3]]].filter((p) => p[0] && p[1]), nodes: ns}; }
    case 'x': {
      // X<name> <nodes...> <subckt> [params]: every token before the subcircuit name is a node
      const rest = t.slice(1).filter((x) => !x.includes('='));
      const ns = rest.slice(0, -1).filter((x) => lc(x) !== 'params:');
      return {conduct: chain(ns), nodes: ns};
    }
    default: return {conduct: [], nodes: []};   // K (coupling) and unknown cards carry no node of their own
  }
}
/**
 * Nodes (as written in the netlist, first spelling) that have no DC path to node 0, in order of appearance. `ignore`: iterable of card
 * names to leave out (case-insensitive). Ground aliases: `0` only (the editor writes ground as 0).
 */
export function nodesWithoutDcPath(netlistText, {ignore = []} = {}) {
  const skip = new Set([...ignore].map(lc)), cards = topLevelCards(netlistText);
  const parent = new Map(), spelled = new Map();
  const add = (x) => { const k = lc(x); if (!parent.has(k)) { parent.set(k, k); spelled.set(k, x); } return k; };
  const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  add('0');
  for (const line of cards) {
    const t = line.split(/\s+/);
    const {conduct, nodes} = cardNodes(t);
    for (const x of nodes) add(x);
    if (skip.has(lc(t[0]))) continue;
    for (const [a, b] of conduct) { const ra = find(add(a)), rb = find(add(b)); if (ra !== rb) parent.set(ra, rb); }
  }
  const g = find('0');
  return [...parent.keys()].filter((k) => k !== '0' && find(k) !== g).map((k) => spelled.get(k));
}
