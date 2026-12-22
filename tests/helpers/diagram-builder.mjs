// Constrói um documento do editor FastSim a partir de componentes com ligações por nome de rede (rede '0' = terra). Usado pelos testes de equivalência.
import {componentPorts} from '../../assets/js/editor/document.js';

export function diagramOf(reg, parts) {
  const nets = new Map(), all = [...parts];
  for (const c of all) for (const [pin, net] of Object.entries(c.ports)) { if (!nets.has(net)) nets.set(net, []); nets.get(net).push([c.id, pin]); }
  if (nets.has('0')) { all.push({id: 'G0', type: 'ground', params: {}, ports: {p: '0'}}); nets.get('0').push(['G0', 'p']); }
  const cs = all.map((p, i) => { const d = reg.getType(p.type); return {id: p.id, type: p.type, domainId: d.domainId, position: {x: 300 * (i % 9) + 7 * (i % 5), y: 260 * Math.floor(i / 9) + 11 * (i % 7)}, rotation: 0, mirror: false,
    params: {...Object.fromEntries(Object.entries(d.params).map(([k, sp]) => [k, sp.default])), ...p.params}}; });
  const pos = (id, pin) => { const cc = cs.find((q) => q.id === id), pp = componentPorts(reg, cc).find((q) => q.id === pin); if (!pp) throw new Error(`${id}.${pin}`); return {x: cc.position.x + pp.offset.x, y: cc.position.y + pp.offset.y}; };
  const wires = []; let w = 0;
  for (const refs of nets.values()) for (let k = 1; k < refs.length; k++) {
    const [ci, pi] = refs[0], [cj, pj] = refs[k], A = pos(ci, pi), B = pos(cj, pj);
    wires.push({id: `W${++w}`, from: {componentId: ci, portId: pi}, to: {componentId: cj, portId: pj}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]});
  }
  return {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: cs, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}};
}
