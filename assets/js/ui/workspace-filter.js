// Variable types of the simulators' Workspace and the checkbox filter above the table (shared by EEVL Spice and Fast Sim).
// The filter only hides rows: scripts and simulations are not affected. No innerHTML.
// API: createKindFilter({host, kinds, tr, storageKey, onChange}) -> {shows(kind), update(counts), refreshLabels()}.
// Labels: tr('ws.kind.<kind>') in the table's Type column, tr('ws.filter.<kind>') beside each checkbox, tr('ws.filterLabel') for the group.

/** Every type, in the order the rows and the checkboxes are shown. */
export const WORKSPACE_KINDS = ['parameter', 'constant', 'init', 'final', 'measure'];

/** Rows ordered by type (stable inside each type). */
export const sortByKind = (rows, kindOf = (r) => r.group) => [...rows].sort((a, b) => WORKSPACE_KINDS.indexOf(kindOf(a)) - WORKSPACE_KINDS.indexOf(kindOf(b)));

export function createKindFilter({host, kinds, tr, storageKey, onChange = () => {}}) {
  const doc = host.ownerDocument, hidden = new Set();
  try { for (const k of JSON.parse(localStorage.getItem(storageKey) ?? '[]')) if (kinds.includes(k)) hidden.add(k); } catch { /* storage unavailable or damaged: everything shown */ }
  let counts = {};
  const items = kinds.map((kind) => {
    const label = doc.createElement('label'), box = doc.createElement('input'), text = doc.createElement('span');
    box.type = 'checkbox'; box.value = kind; box.checked = !hidden.has(kind);
    box.addEventListener('change', () => {
      box.checked ? hidden.delete(kind) : hidden.add(kind);
      try { localStorage.setItem(storageKey, JSON.stringify([...hidden])); } catch { /* the choice lasts for this visit */ }
      onChange();
    });
    label.append(box, text); host.append(label);
    return {kind, text};
  });
  host.setAttribute('role', 'group');
  function paint() {
    host.setAttribute('aria-label', tr('ws.filterLabel'));
    for (const {kind, text} of items) text.textContent = `${tr(`ws.filter.${kind}`)} (${counts[kind] ?? 0})`;
  }
  paint();
  return {
    shows: (kind) => !hidden.has(kind),
    update(next) { counts = next; paint(); },
    refreshLabels: paint,
  };
}

/** {kind: number of rows}. */
export const countKinds = (rows, kindOf = (r) => r.group) => rows.reduce((c, r) => { const k = kindOf(r); c[k] = (c[k] ?? 0) + 1; return c; }, {});
