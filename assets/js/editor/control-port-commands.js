// Commands of the Canvas for the control port of a submodel (C8; docs/FAST-SIM.md, "Pinos de controle no Canvas (Enable e Trigger)").
// The control pin of an instance is the `port` (portKind = in) of the submodel with `control` = enable | trigger; these commands create it, change its
// kind and remove it from the context menu of the open submodel. The pin keeps its name and identity when the kind changes, so the wires of the
// other pins stay; the instances are reconciled with the new interface when the submodel is closed (reconcileModel: a moved pin is rewired in L, a
// removed one loses its wires). Every command is one entry of the undo history.
const KINDS = ['enable', 'trigger'];
const BASE_NAME = {enable: 'en', trigger: 'trig'};
const GRID = 10;

/** The connection ports of entry (portKind in) of the open submodel, with the control each one has ('' = data). */
export function inputPorts(state) {
  return (state?.components ?? []).filter((c) => c.type === 'port' && (c.params?.portKind ?? 'e') === 'in').map((c) => ({id: c.id, name: String(c.params?.name ?? ''), control: c.params?.control ?? ''}));
}
/** The id of the port with this control, or null (a submodel has at most one of each). */
export const controlPortOf = (state, control) => inputPorts(state).find((p) => p.control === control)?.id ?? null;
/** A name for a new port: `en`, `trig`, or the same with a number, not used by any port of the submodel. */
export function freshPortName(state, control) {
  const used = new Set((state?.components ?? []).filter((c) => c.type === 'port').map((c) => String(c.params?.name ?? '')));
  const base = BASE_NAME[control] ?? 'u';
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}${n}`)) return `${base}${n}`;
}
const snap = (v) => Math.round(v / GRID) * GRID;

/** Creates the control port at `world` (one undo entry); refuses when the submodel already has one of that control. Returns its id. */
export function addControlPort(stack, doc, control, world = {x: 0, y: 0}) {
  if (!KINDS.includes(control)) throw new Error(`controle desconhecido: ${control}`);
  if (controlPortOf(doc.state, control)) throw new Error(`o submodelo já tem uma porta ${control}`);
  return stack.addComponent({type: 'port', position: {x: snap(world.x), y: snap(world.y)}, params: {portKind: 'in', name: freshPortName(doc.state, control), control}});
}
/** Sets the kind of an entry port: '' (data), enable or trigger. Refuses a second port with the same control. */
export function setPortControl(stack, doc, id, control) {
  const c = doc.getComponent(id);
  if (c?.type !== 'port' || (c.params?.portKind ?? 'e') !== 'in') throw new Error('só uma porta de entrada pode ser de controle');
  if (control !== '' && !KINDS.includes(control)) throw new Error(`controle desconhecido: ${control}`);
  const other = control === '' ? null : controlPortOf(doc.state, control);
  if (other && other !== id) throw new Error(`o submodelo já tem uma porta ${control}`);
  stack.setParam(id, 'control', control);
}
/** Removes the port (the component and its wires, as the Delete key does). */
export const removePort = (stack, id) => stack.removeComponent([id]);

/**
 * The items the context menu of the open submodel offers: nothing selected -> add an Enable / Trigger port (off when it exists);
 * one entry port selected -> its kind (data / Enable / Trigger, checkable) and removal of a control port.
 * `run` reports its refusal through `say`.
 */
export function controlPortItems({stack, doc, selection, world, tr, say = () => {}}) {
  const guard = (fn) => () => { try { fn(); } catch (e) { say(e.message); } };
  const comps = selection.filter((k) => k.startsWith('c:')), one = comps.length === 1 && selection.length === 1 ? doc.getComponent(comps[0].slice(2)) : null;
  if (!selection.length) {
    return KINDS.map((k, i) => ({id: `cport-add-${k}`, label: tr(`cport.add.${k}`), enabled: !controlPortOf(doc.state, k), separatorBefore: i === 0,
      run: guard(() => addControlPort(stack, doc, k, world))}));
  }
  if (one?.type !== 'port' || (one.params?.portKind ?? 'e') !== 'in') return [];
  const now = one.params?.control ?? '';
  const items = [['', 'data'], ['enable', 'enable'], ['trigger', 'trigger']].map(([k, name], i) => {
    const other = k === '' ? null : controlPortOf(doc.state, k);
    return {id: `cport-kind-${name}`, label: tr(`cport.kind.${name}`), checked: now === k, enabled: !other || other === one.id, separatorBefore: i === 0,
      run: guard(() => { if (now !== k) setPortControl(stack, doc, one.id, k); })};
  });
  if (now) items.push({id: 'cport-remove', label: tr('cport.remove'), enabled: true, run: guard(() => removePort(stack, one.id))});
  return items;
}
