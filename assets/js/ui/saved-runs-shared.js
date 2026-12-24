// "Comparar" com as execuções salvas das outras abas (só leitura). O estado por aba é proposital: cada aba guarda as suas execuções e continua assim;
// aqui só se monta, para o painel Comparar, uma visão que soma às execuções da aba as das outras abas abertas, com o nome da aba no rótulo.
// A visão tem a interface de leitura do repositório (list, get, reference); as execuções de outras abas têm id negativo, único por aba e execução, e `tab` (nome da aba).
export const FOREIGN_STRIDE = 100000;
export const TAB_LABEL_MAX = 24;   // a tab named after an example has a long title: the label of the run keeps the start of it
const short = (name) => (name.length > TAB_LABEL_MAX ? name.slice(0, TAB_LABEL_MAX - 1).trimEnd() + '…' : name);

/** @param own the saved-runs store of the active tab. @param peek () => [{id, name, state}] with the exported saved-runs state of each other tab. */
export function createSharedRunsView(own, peek) {
  const foreign = () => {
    const out = [], taken = new Map();
    for (const tab of peek() ?? []) for (const run of tab.state?.runs ?? []) {
      let name = `${run.name} (${short(tab.name)})`;   // two tabs that start alike, or two runs with one name, get a counter below
      const n = taken.get(name) ?? 0; taken.set(name, n + 1);
      if (n) name += ` #${n + 1}`;
      out.push({...run, id: -(tab.id * FOREIGN_STRIDE + run.id), name, tab: tab.name, foreign: true});
    }
    return out;
  };
  return {
    list: () => [...own.list(), ...foreign()],
    get: (id) => (id < 0 ? foreign().find((r) => r.id === id) ?? null : own.get(id)),
    reference: () => own.reference(),
    foreignCount: () => foreign().length,
  };
}
