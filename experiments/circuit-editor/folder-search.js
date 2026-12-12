// "Buscar na pasta": one dialog that lists everything the open project folder offers (SPICE models and subcircuits), with a search field and a
// kind filter. Opened from the component palette (insert the chosen item as a device or subcircuit instance) and from the diode inspector
// (`kind: 'D'`: the pick becomes the diode's folder model). Reads the catalog from folder-core.js; nothing leaves the browser.
import {folderCatalog, filterCatalog} from './folder-core.js?v=1.1.183';

const KINDS = ['', 'SUBCKT', 'D', 'NPN', 'PNP', 'NMOS', 'PMOS'];
export function initFolderSearch({tr, getFiles, onInsert}) {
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
    kind.replaceChildren(...KINDS.map((k) => { const o = mk('option', '', tr('folderSearch.kind.' + (k || 'all'))); o.value = k; return o; }));
    kind.value = state.kind; kind.disabled = state.fixed;
  }
  function render() {
    const files = getFiles(), status = dlg.querySelector('#fsearch-status'), list = dlg.querySelector('#fsearch-list');
    list.replaceChildren();
    if (!files) { status.textContent = tr('folderSearch.noFolder'); return; }
    const all = folderCatalog(files), shown = filterCatalog(all, dlg.querySelector('#fsearch-query').value, state.kind);
    status.textContent = all.length ? tr('folderSearch.count', {shown: shown.length, total: all.length}) : tr('folderSearch.empty');
    for (const it of shown.slice(0, 300)) {
      const li = mk('li'), b = mk('button', 'ce-fsearch-item'); b.type = 'button';
      b.dataset.name = it.name; b.dataset.path = it.path; b.dataset.kind = it.kind;
      b.append(mk('span', 'ce-fsearch-name', it.name), mk('span', 'ce-fsearch-kind', tr('folderSearch.kind.' + it.kind)),
        mk('span', 'ce-fsearch-meta', `${it.path}${it.type === 'subckt' ? ' · ' + tr('folder.subPins', {pins: it.ports.join(' ') || '–'}) : ''}${it.ambiguous ? ' · ' + tr('folderSearch.ambiguous') : ''}`));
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
