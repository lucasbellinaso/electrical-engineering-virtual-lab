// Logical connections are separate from drawing coordinates.
export function indexNets(components) {
  if (!Array.isArray(components)) throw new TypeError('Components must be an array');
  const ids = new Set(), nets = new Map();
  for (const component of components) {
    if (typeof component.id !== 'string' || !component.id || ids.has(component.id) ||
        !Array.isArray(component.ports)) throw new TypeError('Unique component id and ports required');
    ids.add(component.id);
    const portIds = new Set();
    for (const port of component.ports) {
      if (typeof port.id !== 'string' || !port.id || portIds.has(port.id) ||
          typeof port.net !== 'string' || !port.net) throw new TypeError('Unique port id and net required');
      portIds.add(port.id);
      if (!nets.has(port.net)) nets.set(port.net, []);
      nets.get(port.net).push({ componentId: component.id, portId: port.id });
    }
  }
  return nets;
}
