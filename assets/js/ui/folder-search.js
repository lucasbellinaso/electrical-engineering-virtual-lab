// "Buscar na pasta": one dialog, shared by EEVL Spice and FastSim, that lists everything the open project folder offers (Spice: models and
// subcircuits; FastSim: component model files), with a search field and a kind filter. `getItems()` returns the catalog items
// ({type, kind, name, path, ports, params, description?, ambiguous?}) or null when no folder is open; `kinds` are the filter choices ('' = all).
// Opened from the component palette (`onInsert(item)`) or from an inspector (`open({kind, pick})`: the pick replaces the insertion).
// Nothing leaves the browser.
const words = (it) => `${it.name} ${it.path} ${(it.ports ?? []).join(' ')} ${it.kind} ${it.description ?? ''}`.toLowerCase();
/** Items whose name, file, pins, kind or description contain every word of `query` (case-insensitive), optionally of one kind. */
export function filterItems(items, query = '', kind = '') {
  const ws = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return (items ?? []).filter((it) => (!kind || it.kind === kind) && ws.every((w) => words(it).includes(w)));
}
export function initFolderSearch({tr, getItems, kinds = [''], onInsert}) {
  let dlg = null, state = {kind: '', fixed: false, pick: null};
  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  function build() {
    dlg = mk('dialog', 'ce-fsearch'); dlg.setAttribute('aria-labelledby', 'fsearch-title');
    const head = mk('div', 'ce-fsearch-head'), title = mk('h2', '', ''); title.id = 'fsearch-title';
    const close = mk('button', 'ce-btn', ''); close.type = 'button'; close.dataset.act = 'close';
    head.append(title, close);
    const q = mk('input'); q.type = 'search'; q.autocomplete = 'off'; q.id = 'fsearch-query';
    const kind = mk('select'); kind.id = 'fsearch-kind';
    const row = mk('div', 'ce-fsearch-row'), lq = mk('label'), lk = mk('label');
    lq.append(mk('span', 'ce-sr'), q); lk.append(mk('span', 'ce-sr'), kind); row.append(lq, lk);
    const list = mk('ul', 'ce-fsearch-list'); list.setAttribute('role', 'list'); list.id = 'fsearch-list';
    const status = mk('p', 'ce-hint'); status.id = 'fsearch-status'; status.setAttribute('aria-live', 'polite');
    dlg.append(head, row, status, list);
    document.body.append(dlg);
    close.addEventListener('click', () => dlg.close());
    q.addEventListener('input', render); kind.addEventListener('change', () => { state.kind = kind.value; render(); });
    dlg.addEventListener('close', () => { state.pick = null; });
  }
  function labels() {
    dlg.querySelector('#fsearch-title').textContent = tr('folderSearch.title');
    dlg.querySelector('[data-act="close"]').textContent = tr('folderSearch.close');
    dlg.querySelector('#fsearch-query').placeholder = tr('folderSearch.placeholder');
    dlg.querySelector('#fsearch-query').setAttribute('aria-label', tr('folderSearch.placeholder'));
    const kind = dlg.querySelector('#fsearch-kind'); kind.setAttribute('aria-label', tr('folderSearch.kind'));
    kind.replaceChildren(...kinds.map((k) => { const o = mk('option', '', tr('folderSearch.kind.' + (k || 'all'))); o.value = k; return o; }));
    kind.value = state.kind; kind.disabled = state.fixed;
  }
  function render() {
    const all = getItems(), status = dlg.querySelector('#fsearch-status'), list = dlg.querySelector('#fsearch-list');
    list.replaceChildren();
    if (!all) { status.textContent = tr('folderSearch.noFolder'); return; }
    const shown = filterItems(all, dlg.querySelector('#fsearch-query').value, state.kind);
    status.textContent = all.length ? tr('folderSearch.count', {shown: shown.length, total: all.length}) : tr('folderSearch.empty');
    for (const it of shown.slice(0, 300)) {
      const li = mk('li'), b = mk('button', 'ce-fsearch-item'); b.type = 'button';
      b.dataset.name = it.name; b.dataset.path = it.path; b.dataset.kind = it.kind;
      b.append(mk('span', 'ce-fsearch-name', it.name), mk('span', 'ce-fsearch-kind', tr('folderSearch.kind.' + it.kind)),
        mk('span', 'ce-fsearch-meta', `${it.path}${it.type === 'subckt' ? ' · ' + tr('folder.subPins', {pins: it.ports.join(' ') || '–'}) : ''}${it.description ? ' · ' + it.description : ''}${it.ambiguous ? ' · ' + tr('folderSearch.ambiguous') : ''}`));
      b.addEventListener('click', () => {
        const pick = state.pick, r = pick ? pick(it) : onInsert(it);
        if (r?.ok === false) { status.textContent = r.message || tr('folderSearch.failed', {name: it.name}); return; }
        dlg.close();
      });
      li.append(b); list.append(li);
    }
  }
  return {
    /** open({kind?: 'D'|..., pick?: (item) => void|{ok:false,message}}): `kind` fixes the filter; `pick` replaces the default insertion. */
    open({kind = '', pick = null} = {}) {
      if (!dlg) build();
      state = {kind, fixed: !!kind && !!pick, pick};
      labels(); dlg.querySelector('#fsearch-query').value = ''; render();
      if (!dlg.open) dlg.showModal();
      dlg.querySelector('#fsearch-query').focus();
    },
    refreshLabels() { if (dlg) { labels(); render(); } },
    isOpen: () => !!dlg?.open,
  };
}
