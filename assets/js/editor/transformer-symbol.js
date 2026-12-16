// Shared SPICE / FastSim winding geometry; terminals are supplied by each descriptor.
export function transformerWindingPath(a, b, width = 60) {
  const left = a.x === 0, x = left ? 20 : width - 20;
  const lead = (b.y - a.y) * 0.15, r = (b.y - a.y - 2 * lead) / 8;
  return `M${a.x} ${a.y}H${x}V${a.y + lead}` + `a${r} ${r} 0 0 ${left ? 1 : 0} 0 ${2 * r}`.repeat(4) + `V${b.y}H${b.x}`;
}
