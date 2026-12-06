// Node names of the operating-point table: the solver lowercases node names (n001) while the netlist shown to the user
// uses the generated names (N001). Pure helper, no DOM.
/** Map lowercase node token -> spelling used in the netlist text ("0" stays "0"). */
export function netlistNodeNames(netlistText) {
  const map = new Map([['0', '0']]);
  for (const line of String(netlistText).split('\n')) {
    if (!line.trim() || /^[*.]/.test(line)) continue;
    for (const tok of line.trim().split(/\s+/).slice(1)) if (/^[A-Za-z_]\w*$/.test(tok) && !map.has(tok.toLowerCase())) map.set(tok.toLowerCase(), tok);
  }
  return map;
}
/** Display name of a solver node, using the netlist spelling when known. */
export const displayNodeName = (names, node) => names.get(String(node).toLowerCase()) ?? node;
