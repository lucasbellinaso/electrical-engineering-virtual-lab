// Origin of a Fast Sim Workspace row (menu "Show origin"): the meter, probe or block that recorded a signal, or the place where a variable is defined.
// Pure: reads the model of the diagram level on screen ({components, probes, constants, parameters, scripts}). Names follow assets/js/fastsim/model.js:
//   a meter / sensor is recorded under its `name` (named meters) or its id; a `probe` block under `name` or its id; a wire probe `{net, name, vars?}` under `name` or `name_var`;
//   the `measure` option of a component records V_<id>, I_<id>, W_<id>, T_<id> (id with [^A-Za-z0-9_] -> _); `<id>.Ploss | Tj | w | Te | theta | Pfe` are the options / models of that component.
import {scriptOrigin} from '../ui/workspace-origin.js?v=1.1.183';

const safe = (id) => String(id).replace(/[^A-Za-z0-9_]/g, '_');
const AUTO = /^(.+)\.(Ploss|Tj|w|Te|theta|Pfe)$/;

/**
 * @param {string} name row name; @param {{components?:object[], probes?:object[], constants?:object, parameters?:object, scripts?:object}} model
 * @param {{group?:string, kind?:string}} row  `group`: 'constant' | 'parameter' | 'init' | 'final' | 'measure' | 'auto'
 * @returns {{kind:'component', id:string}|{kind:'wire-probe', net:string, name:string}|{kind:'script', role:string, from:number, to:number}|{kind:'model', section:string, name:string}|null}
 */
export function fastSimOrigin(name, model = {}, row = {}) {
  const comps = model.components ?? [];
  if (row.kind !== 'signal') {
    if (row.group === 'constant' && model.constants && name in model.constants) return {kind: 'model', section: 'constants', name};
    if (row.group === 'parameter' && model.parameters && name in model.parameters) return {kind: 'model', section: 'parameters', name};
    const role = row.group === 'final' ? 'post' : 'init';
    return scriptOrigin(role, model.scripts?.[role], name) ?? (name in (model.constants ?? {}) ? {kind: 'model', section: 'constants', name} : name in (model.parameters ?? {}) ? {kind: 'model', section: 'parameters', name} : null);
  }
  const byName = comps.find((c) => typeof c.params?.name === 'string' && c.params.name === name && c.type !== 'port');
  if (byName) return {kind: 'component', id: byName.id};
  for (const p of model.probes ?? []) {
    const names = Array.isArray(p.vars) && p.vars.length ? p.vars.map((v) => `${p.name}_${v}`) : [p.name];
    if (names.includes(name)) return {kind: 'wire-probe', net: p.net, name: p.name};
  }
  const byId = comps.find((c) => c.id === name || (c.type === 'to_file' && String(c.params?.file ?? '').replace(/\.csv$/i, '') === name));
  if (byId) return {kind: 'component', id: byId.id};
  const a = AUTO.exec(name);
  if (a) { const c = comps.find((x) => x.id === a[1]); if (c) return {kind: 'component', id: c.id}; }
  const m = /^([VIWT])_(.+)$/.exec(name);
  if (m) { const c = comps.find((x) => safe(x.id) === m[2] && typeof x.params?.measure === 'string' && x.params.measure.toLowerCase().includes(m[1].toLowerCase())); if (c) return {kind: 'component', id: c.id}; }
  return null;
}
