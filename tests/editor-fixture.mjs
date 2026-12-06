// Test-only fake domains for the editor core (no analog specifics).
import {createRegistry} from '../assets/js/editor/document.js';
const e = (id, x, y, domain = 'fake') => ({id, kind: 'electrical', domain, offset: {x, y}});
export const fakePackage = {
  id: 'fake',
  types: {
    res: {prefix: 'R', label: 'Resistor', ports: [e('a', -2, 0), e('b', 2, 0)],
      params: {r: {type: 'number', unit: 'ohm', default: 1000, min: 0}, tol: {type: 'enum', options: ['1%', '5%'], default: '5%'}, n: {type: 'integer', default: 1, min: 1, max: 9}, tag: {type: 'string', default: ''}, on: {type: 'boolean', default: true}}},
    node: {prefix: 'G', ports: [e('p', 0, 0)]},
    src: {prefix: 'S', ports: [{id: 'out', kind: 'signal-out', domain: 'fake', offset: {x: 2, y: 0}}]},
    gain: {prefix: 'K', ports: [{id: 'in', kind: 'signal-in', domain: 'fake', offset: {x: -2, y: 0}}, {id: 'out', kind: 'signal-out', domain: 'fake', offset: {x: 2, y: 0}}],
      params: {k: {type: 'number', default: 1, min: -10, max: 10}}},
    probe: {prefix: 'P', interface: true, ports: [e('p', 0, 0), {id: 'sig', kind: 'signal-out', domain: 'fake', offset: {x: 0, y: 2}}]}
  }
};
export const otherPackage = {id: 'other', types: {ores: {prefix: 'Z', ports: [e('a', -2, 0, 'other'), e('b', 2, 0, 'other')]}}};
export const makeRegistry = () => createRegistry([fakePackage, otherPackage]);
