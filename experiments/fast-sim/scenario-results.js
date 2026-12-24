// The result of each scenario of the open project, in memory (docs/FAST-SIM.md, "Cenários"): what the page shows again when the scenario is opened, and the
// files it saves. No DOM and no texts, but for the folder the person chose, which comes as a handle of the File System Access API.
import {estimateBytes} from '../../assets/js/ui/state-size.js?v=1.1.183';
import {valueText} from '../../assets/js/fastsim/scenarios.js';

/** Bytes of results kept for one project: less where the browser says there is little memory. */
export const resultsBudget = ({deviceMemory = 8} = {}) => (deviceMemory <= 2 ? 80 : deviceMemory <= 4 ? 200 : 500) * 1024 * 1024;

/**
 * set(name, {msg, sign}) or set(name, {failed: true, sign}) -> {out: names that left for lack of room (the oldest first), kept: whether this one is kept}.
 * The limit holds for one result too: a result that alone is larger is not kept, and the others stay.
 * `sign` says of which model and values the result is: another one now means the result is outdated.
 */
export function createScenarioResults({budget = resultsBudget()} = {}) {
  let runs = new Map();
  const total = () => [...runs.values()].reduce((s, r) => s + r.bytes, 0);
  return {
    set(name, run) {
      runs.delete(name);
      const bytes = run.msg ? estimateBytes(run.msg) : 0, out = []; if (bytes > budget) return {out, kept: false};
      runs.set(name, {...run, bytes});
      for (const [k, r] of [...runs]) { if (total() <= budget) break; if (k !== name && r.bytes) { runs.delete(k); out.push(k); } }
      return {out, kept: true};
    },
    get: (name) => runs.get(name) ?? null,
    /** 'done', 'old' (the model or the values changed since), 'failed' or '' (not simulated). */
    kind(name, sign) { const r = runs.get(name); return !r ? '' : r.sign !== sign ? (r.failed ? '' : 'old') : r.failed ? 'failed' : 'done'; },
    remove: (name) => runs.delete(name), clear: () => runs.clear(), get size() { return runs.size; },
    exportState: () => (runs.size ? {runs: [...runs]} : null), importState(s) { runs = new Map(s?.runs ?? []); },
  };
}

const plain = (v) => { const t = valueText(v).trim(); return t !== '' && Number.isFinite(Number(t)) ? String(Number(t)) : t; };
/** The values as one text: the order, `1e-3` for `0.001` and a component that is in the simulation (the usual) do not count. */
export const valuesSign = (values) => JSON.stringify(Object.entries(values).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => [k, v === true ? '1' : plain(v)]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
/** The circuit of a drawing without where things are, their group, and what is out of the simulation (that is a value of the scenarios). */
export const circuitSign = (state) => JSON.stringify([(state?.components ?? []).map(({id, type, params}) => [id, type, params]), (state?.wires ?? []).map(({from, to}) => [from, to])]);

/** A name for a file or a folder in any system, from what a person typed. The names Windows keeps for devices (CON, NUL, COM1..., also with an extension) get a `_`. */
export const fileName = (text, fallback = 'cenario') => String(text).normalize('NFC').replace(/[^\p{L}\p{N} .,_()-]+/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '').replace(/^\.+/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\s*(\.|$))/i, '$1_') || fallback;
/** The names, each once: `a`, `a (2)`... capitals do not tell two apart (Windows, macOS). */
export function uniqueNames(names, taken = []) {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  return names.map((n) => { let x = n; for (let k = 2; used.has(x.toLowerCase()); k++) x = `${n} (${k})`; used.add(x.toLowerCase()); return x; });
}

/** Writes [{folder, files: [{name, data}]}] inside `root`, each in a new folder: nothing that is there is touched. Returns the names of the folders. */
export async function writeFolders(root, sets) {
  const taken = []; for await (const name of root.keys()) taken.push(name);
  const names = uniqueNames(sets.map((s) => s.folder), taken);
  for (const [i, {files}] of sets.entries()) {
    const dir = await root.getDirectoryHandle(names[i], {create: true});
    for (const f of files) { const w = await (await dir.getFileHandle(f.name, {create: true})).createWritable(); await w.write(f.data); await w.close(); }
  }
  return names;
}
