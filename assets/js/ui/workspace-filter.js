// Variable types of the simulators' Workspace and the checkbox filter above the table (shared by EEVL Spice and FastSim).
// The filter only hides rows: scripts and simulations are not affected. No innerHTML.
// API: createKindFilter({host, kinds, tr, storageKey, onChange, defaultHidden}) -> {shows(kind), update(counts), refreshLabels()}.
// Labels: tr('ws.kind.<kind>') in the table's Type column, tr('ws.filter.<kind>') beside each checkbox, tr('ws.filterLabel') for the group.

/** Every type, in the order the rows and the checkboxes are shown. */
export const WORKSPACE_KINDS = ['parameter', 'constant', 'init', 'final', 'measure', 'auto', 'reader'];
/** Types that start hidden (the person turns them on with the checkbox): the signals the simulator records on its own, that nobody asked for. */
export const DEFAULT_HIDDEN_KINDS = ['auto'];

/** Types that have a checkbox only when there is a row of them: most people never use them. */
const OCCASIONAL_KINDS = new Set(['reader']);

/** Rows ordered by type (stable inside each type). */
export const sortByKind = (rows, kindOf = (r) => r.group) => [...rows].sort((a, b) => WORKSPACE_KINDS.indexOf(kindOf(a)) - WORKSPACE_KINDS.indexOf(kindOf(b)));

export function createKindFilter({host, kinds, tr, storageKey, onChange = () => {}, defaultHidden = []}) {
  const doc = host.ownerDocument, hidden = new Set(defaultHidden.filter((k) => kinds.includes(k)));
  // stored: the hidden types, and `+<type>` for a default-hidden type the person turned on
  try {
    for (const k of JSON.parse(localStorage.getItem(storageKey) ?? '[]')) {
      if (typeof k !== 'string') continue;
      if (k.startsWith('+')) hidden.delete(k.slice(1)); else if (kinds.includes(k)) hidden.add(k);
    }
  } catch { /* storage unavailable or damaged: the defaults */ }
  let counts = {};
  const on = new Set();   // the occasional types that have their checkbox now
  const items = kinds.map((kind) => {
    const label = doc.createElement('label'), box = doc.createElement('input'), text = doc.createElement('span');
    box.type = 'checkbox'; box.value = kind; box.checked = !hidden.has(kind);
    box.addEventListener('change', () => {
      box.checked ? hidden.delete(kind) : hidden.add(kind);
      try { localStorage.setItem(storageKey, JSON.stringify([...hidden, ...defaultHidden.filter((k) => kinds.includes(k) && !hidden.has(k)).map((k) => '+' + k)])); } catch { /* the choice lasts for this visit */ }
      onChange();
    });
    label.append(box, text); if (!OCCASIONAL_KINDS.has(kind)) host.append(label);
    return {kind, text, label};
  });
  host.setAttribute('role', 'group');
  function paint() {
    host.setAttribute('aria-label', tr('ws.filterLabel'));
    for (const [i, {kind, text, label}] of items.entries()) {
      text.textContent = `${tr(`ws.filter.${kind}`)} (${counts[kind] ?? 0})`;
      if (!OCCASIONAL_KINDS.has(kind) || !!counts[kind] === on.has(kind)) continue;
      if (counts[kind]) { on.add(kind); items.slice(0, i).findLast((x) => !OCCASIONAL_KINDS.has(x.kind) || on.has(x.kind)).label.after(label); } else { on.delete(kind); label.remove(); }
    }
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
