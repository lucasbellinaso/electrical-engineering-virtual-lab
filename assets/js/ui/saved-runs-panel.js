// Small list of saved runs: a checkbox per run to overlay it on the plots, rename, remove, "clear all". No innerHTML. Generic (the page
// supplies the store from saved-runs.js, the strings and what to do when the selection changes).
// `selectable: false` hides the checkboxes (Fast Sim: the Compare tab picks the runs shown). createSavedRunsPanel({host, store, tr, onSelect, selectable}) -> {render(), selected(): number[], setSelected(ids)}
const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const mb = (b) => (b / 1048576 < 0.1 ? '<0.1' : (b / 1048576).toFixed(1)) + ' MB';

export function createSavedRunsPanel({host, store, tr, onSelect = () => {}, selectable = true}) {
  let chosen = new Set();
  function render() {
    const runs = store.list();
    for (const id of [...chosen]) if (!runs.some((r) => r.id === id)) chosen.delete(id);
    host.replaceChildren(); host.hidden = !runs.length;
    if (!runs.length) return;
    const ul = mk('ul', 'fs-runs-list');
    for (const r of runs) {
      const li = mk('li', 'fs-run'), id = `run-ov-${r.id}`;
      const cb = mk('input'); cb.type = 'checkbox'; cb.id = id; cb.checked = chosen.has(r.id);
      cb.addEventListener('change', () => { cb.checked ? chosen.add(r.id) : chosen.delete(r.id); onSelect([...chosen]); });
      const label = mk(selectable ? 'label' : 'span', 'fs-run-name', r.name); if (selectable) label.htmlFor = id; label.title = `${new Date(r.time).toLocaleTimeString()} · ${mb(r.bytes)}${r.decimated ? ' · ' + tr('runs.decimated') : ''}`;
      const star = mk('button', 'ce-btn fs-mini fs-run-star', store.reference() === r.id ? '★' : '☆'); star.type = 'button'; star.setAttribute('aria-pressed', String(store.reference() === r.id)); star.title = tr('runs.reference');
      star.addEventListener('click', () => store.setReference(store.reference() === r.id ? null : r.id));
      const ren = mk('button', 'ce-btn fs-mini', tr('runs.rename')); ren.type = 'button';
      ren.addEventListener('click', () => { const n = globalThis.prompt?.(tr('runs.renamePrompt'), r.name); if (n) store.rename(r.id, n); });
      const del = mk('button', 'ce-btn fs-mini', tr('runs.remove')); del.type = 'button'; del.setAttribute('aria-label', `${tr('runs.remove')} ${r.name}`);
      del.addEventListener('click', () => { const was = chosen.delete(r.id); store.remove(r.id); if (was) onSelect([...chosen]); });
      li.append(...(selectable ? [cb] : []), label, star, ren, del); ul.append(li);
    }
    const all = mk('button', 'ce-btn fs-mini', tr('runs.clear')); all.type = 'button';
    all.addEventListener('click', () => { const had = chosen.size; chosen.clear(); store.clear(); if (had) onSelect([]); });
    host.append(mk('h3', 'fs-runs-title', `${tr('runs.title')} (${runs.length}/${store.limits.maxRuns}, ${mb(store.totalBytes())})`), ul, all);
  }
  return {render, selected: () => [...chosen], setSelected(ids) { chosen = new Set(ids); render(); }};
}
