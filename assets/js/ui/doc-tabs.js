// Project tabs for Canvas workspaces; alwaysShow keeps the initial tab and New control visible.
// Pure bookkeeping + a small DOM bar; the page supplies `capture()` (snapshot of the live project) and `restore(snapshot)`.
// No innerHTML: every label goes through textContent.

export const MAX_DOC_TABS = 20;

/** Name that is not in `taken` (case-insensitive): "name", "name (2)", ... */
export function uniqueTabName(name, taken) {
  const used = new Set(taken.map((n) => String(n).toLowerCase()));
  const base = String(name || 'model');
  if (!used.has(base.toLowerCase())) return base;
  for (let k = 2; ; k++) { const c = `${base} (${k})`; if (!used.has(c.toLowerCase())) return c; }
}

/**
 * createDocTabs({host, tr, capture, restore, isPristine, confirmClose, requestClose, save, alwaysShow, onNew, max})
 *  host: element that receives the bar (hidden with a single tab unless alwaysShow).
 *  tr(key, params): needs keys `tabs.label`, `tabs.close`, `tabs.closeAsk`, `tabs.full`, `tabs.modified`.
 *  capture() -> snapshot (any structured-clonable value); restore(snapshot) throws on failure.
 *  isPristine() -> true when the live project is an untouched empty one (an open request then reuses the tab).
 * API: open({name, load}) -> result of load(); a failed load (throws, or returns {ok:false}) leaves the previous project untouched.
 *      markDirty(), markClean(), setActiveName(name), list(), activeId, refreshLabels(), switchTo(id), close(id).
 */
export function createDocTabs({host, tr, capture, restore, isPristine = () => false, confirmClose = (msg) => (typeof globalThis.confirm === 'function' ? globalThis.confirm(msg) : true), requestClose, save, alwaysShow = false, onNew, max = MAX_DOC_TABS, onChange = () => {}}) {
  let seq = 0, quiet = 0;   // quiet: page-driven changes (restore/load) must not mark the project modified
  const quietly = (fn) => { quiet++; try { return fn(); } finally { quiet--; } };
  const tabs = [{id: ++seq, name: 'model', snapshot: null, dirty: false}];
  let active = tabs[0];
  const bar = document.createElement('div'); bar.className = 'eev-tabbar'; bar.setAttribute('role', 'tablist'); bar.hidden = true;
  host.append(bar);

  function render() {
    bar.hidden = !alwaysShow && tabs.length < 2;
    bar.setAttribute('aria-label', tr('tabs.label'));
    bar.replaceChildren();
    for (const t of tabs) {
      const wrap = document.createElement('div'); wrap.className = 'eev-tab-wrap' + (t === active ? ' is-active' : '');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'eev-tab'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(t === active)); b.tabIndex = t === active ? 0 : -1;
      const name = document.createElement('span'); name.className = 'eev-tab-name'; name.textContent = t.name; b.append(name);
      if (t.dirty) { const m = document.createElement('i'); m.className = 'eev-tab-mod'; m.textContent = '●'; m.setAttribute('role', 'img'); m.setAttribute('aria-label', tr('tabs.modified')); b.append(m); }
      b.addEventListener('click', () => switchTo(t.id));
      b.addEventListener('keydown', (e) => {
        const i = tabs.indexOf(t);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; switchTo(n.id); bar.querySelector('[aria-selected=true]')?.focus(); }
        else if (e.key === 'Delete' || (e.key === 'w' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); close(t.id); }
      });
      b.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); close(t.id); } });
      const x = document.createElement('button'); x.type = 'button'; x.className = 'eev-tab-x'; x.textContent = '×'; x.setAttribute('aria-label', tr('tabs.close', {name: t.name})); x.title = tr('tabs.close', {name: t.name});
      x.addEventListener('click', () => close(t.id));
      wrap.append(b, x); bar.append(wrap);
    }
    if (onNew) {
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'eev-tab-x'; add.textContent = '+';
      add.setAttribute('aria-label', tr('tabs.new'));
      add.title = tr('tabs.new'); add.addEventListener('click', onNew);
      bar.append(add);
    }
    bar.querySelector('.is-active')?.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
    onChange();
  }

  function saveActive() { active.snapshot = capture(); }
  function switchTo(id) {
    const t = tabs.find((q) => q.id === id);
    if (!t || t === active) return;
    saveActive();
    const prev = active; active = t;
    try { quietly(() => restore(t.snapshot)); } catch (e) { active = prev; try { quietly(() => restore(prev.snapshot)); } catch { /* keep the page as it is */ } render(); throw e; }
    render();
  }
  function open({name, load, reusePristine = true}) {
    const reuse = reusePristine && isPristine();
    if (!reuse && tabs.length >= max) { const r = {ok: false, message: tr('tabs.full', {max})}; return r; }
    const prev = active;
    let tab = active;
    if (!reuse) { saveActive(); tab = {id: ++seq, name: 'model', snapshot: null, dirty: false}; tabs.push(tab); active = tab; }
    let res, failed = false;
    try { res = quietly(load); failed = res && res.ok === false; } catch (e) { failed = true; res = {ok: false, message: String(e?.message ?? e)}; }
    if (failed) {
      if (!reuse) {
        tabs.splice(tabs.indexOf(tab), 1); active = prev;
        try { quietly(() => restore(prev.snapshot)); } catch { /* the load may not have changed the page */ }
      }
      render(); return res;
    }
    tab.name = uniqueTabName(name, tabs.filter((q) => q !== tab).map((q) => q.name)); tab.dirty = false;
    render(); return res;
  }
  function close(id) {
    const t = tabs.find((q) => q.id === id);
    if (!t || (tabs.length < 2 && !onNew)) return;
    if (t.dirty && requestClose) return closeAfterDecision(t);
    if (t.dirty && !confirmClose(tr('tabs.closeAsk', {name: t.name}))) return;
    removeTab(t);
  }
  let closing = false;
  async function closeAfterDecision(t) {
    if (closing) return;
    closing = true;
    try {
      const decision = await requestClose(t.name);
      if (decision === 'cancel') return;
      if (decision === 'save') {
        switchTo(t.id);
        if (await save?.() === false) return;
      }
      if (decision === 'save' || decision === 'discard') removeTab(t);
    } finally { closing = false; }
  }
  function removeTab(t) {
    if (!tabs.includes(t)) return;
    if (tabs.length < 2) {
      if (!onNew) return;
      quietly(onNew);
      if (tabs.length < 2) return;
    }
    const i = tabs.indexOf(t);
    if (t === active) {
      const next = tabs[i + 1] ?? tabs[i - 1];
      tabs.splice(i, 1); active = next;
      try { quietly(() => restore(next.snapshot)); } catch (e) { render(); throw e; }
    } else tabs.splice(i, 1);
    render();
  }
  return {
    open, close, switchTo, render,
    markDirty() { if (!quiet && !active.dirty) { active.dirty = true; render(); } },
    markClean() { if (active.dirty) { active.dirty = false; render(); } },
    setActiveName(name) { active.name = uniqueTabName(name, tabs.filter((q) => q !== active).map((q) => q.name)); render(); },
    refreshLabels: render,
    list: () => tabs.map((t) => ({id: t.id, name: t.name, dirty: t.dirty, active: t === active})),
    get activeId() { return active.id; },
    get count() { return tabs.length; },
  };
}
