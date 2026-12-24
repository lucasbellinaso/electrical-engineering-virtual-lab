import {bindContextMenu, openContextMenu} from './figures/context-menu.js?v=1.1.57';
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
 * createDocTabs({host, tr, capture, restore, captureAux, restoreAux, isPristine, confirmClose, requestClose, save, alwaysShow, onNew, max})
 *  host: element that receives the bar (hidden with a single tab unless alwaysShow).
 *  tr(key, params): needs keys `tabs.label`, `tabs.close`, `tabs.closeAsk`, `tabs.full`, `tabs.modified`.
 *  capture() -> snapshot (any structured-clonable value); restore(snapshot) throws on failure.
 *  isPristine() -> true when the live project is an untouched empty one (an open request then reuses the tab).
 * API: open({name, load}) -> result of load(); a failed load (throws, or returns {ok:false}) leaves the previous project untouched.
 *      duplicate(), markDirty(), markClean(), setActiveName(name), list(), activeId, activeName, revision,
 *      fileHandle, setFileHandle(handle), refreshLabels(), switchTo(id), close(id).
 *      peekStates(name): the state of a provider kept for the other tabs, read-only.
 *      registerState(name, {capture, restore, clone}): extra per-tab state (simulation results, figures, ...). capture() runs when the tab is left,
 *        restore(value) when it is entered (value null = a fresh tab: clear). clone(value) is used by duplicate() (default structuredClone; return null for "start empty").
 *        Optional size(value) -> bytes and budget (bytes): the states of the least recently used tabs are dropped (onEvict(tabName)) past the budget.
 *        Several providers coexist; registering a name again replaces it. setAuxiliaryState({capture, restore}) is registerState('aux', ...).
 */
export function createDocTabs({host, tr, capture, restore, captureAux = null, restoreAux = null, isPristine = () => false, confirmClose = (msg) => (typeof globalThis.confirm === 'function' ? globalThis.confirm(msg) : true), requestClose, save, alwaysShow = false, onNew, max = MAX_DOC_TABS, onChange = () => {}}) {
  const providers = new Map();   // name -> {capture, restore, clone}
  if (captureAux || restoreAux) providers.set('aux', {capture: captureAux ?? (() => null), restore: restoreAux ?? (() => {}), clone: structuredClone});
  const captureStates = () => { const o = {}; for (const [n, p] of providers) o[n] = p.capture(); return o; };
  const restoreStates = (states) => { for (const [n, p] of providers) p.restore(states?.[n] ?? null); };
  let seq = 0, quiet = 0;   // quiet: page-driven changes (restore/load) must not mark the project modified
  const quietly = (fn) => { quiet++; try { return fn(); } finally { quiet--; } };
  const tabs = [{id: ++seq, name: 'model', snapshot: null, dirty: false}];
  let active = tabs[0];
  let dragId = null;
  const shell = document.createElement('div'); shell.className = 'eev-tabs-shell'; shell.hidden = true;
  const bar = document.createElement('div'); bar.className = 'eev-tabbar'; bar.setAttribute('role', 'tablist');
  const add = document.createElement('button'); add.type='button'; add.className='eev-tab-control eev-tab-add'; add.textContent='+';
  if(onNew) add.addEventListener('click',onNew); else add.hidden=true;
  const list = document.createElement('button'); list.type='button'; list.className='eev-tab-control eev-tab-list'; list.textContent='⌄'; list.hidden=true;
  list.setAttribute('aria-haspopup','menu');
  shell.append(bar,add,list); host.append(shell);
  list.addEventListener('click',()=>openContextMenu({
    title:tr('tabs.label'),anchor:list,returnFocus:list,
    items:tabs.map(t=>({id:`tab-go-${t.id}`,label:t.name,icon:t===active?'✓':'',hint:t.dirty?'●':'',onSelect:()=>{switchTo(t.id);bar.querySelector('[aria-selected=true]')?.focus();}})),
  }));
  function layout(reveal=false) {
    if(shell.hidden || !shell.clientWidth) return;
    const available=shell.clientWidth-(onNew?add.offsetWidth:0);
    list.hidden=bar.scrollWidth<=available+1;
    if(!reveal) return;
    const selected=bar.querySelector('.is-active');
    if(!selected)return;
    const r=bar.getBoundingClientRect(), s=selected.getBoundingClientRect();
    if(s.left<r.left)bar.scrollLeft+=s.left-r.left;
    else if(s.right>r.right)bar.scrollLeft+=s.right-r.right;
  }
  bar.addEventListener('wheel',e=>{if(bar.scrollWidth<=bar.clientWidth || Math.abs(e.deltaX)>=Math.abs(e.deltaY) || e.ctrlKey)return;bar.scrollLeft+=e.deltaY*(e.deltaMode===1?16:1);e.preventDefault();},{passive:false});
  if(typeof ResizeObserver==='function')new ResizeObserver(()=>layout(true)).observe(shell);
  else globalThis.window?.addEventListener('resize',()=>layout(true));

  function render() {
    shell.hidden = !alwaysShow && tabs.length < 2;
    bar.setAttribute('aria-label', tr('tabs.label'));
    list.setAttribute('aria-label',tr('tabs.label'));list.title=tr('tabs.label');
    add.setAttribute('aria-label',tr('tabs.new'));add.title=tr('tabs.new');
    bar.replaceChildren();
    for (const t of tabs) {
      const wrap = document.createElement('div'); wrap.className = 'eev-tab-wrap' + (t === active ? ' is-active' : '');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'eev-tab'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(t === active)); b.tabIndex = t === active ? 0 : -1;
      b.setAttribute('draggable','true');
      b.addEventListener('dragstart',e=>{dragId=t.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(t.id));});
      b.addEventListener('dragend',()=>{dragId=null;});
      wrap.addEventListener('dragover',e=>{if(dragId!==null){e.preventDefault();e.dataTransfer.dropEffect='move';}});
      wrap.addEventListener('drop',e=>{
        if(dragId===null)return;e.preventDefault();
        const from=tabs.findIndex(q=>q.id===dragId), target=tabs.indexOf(t), rect=wrap.getBoundingClientRect();
        let to=target+(e.clientX>rect.left+rect.width/2?1:0);if(from<to)to--;
        if(from>=0 && to>=0 && to<tabs.length && from!==to){const [item]=tabs.splice(from,1);tabs.splice(to,0,item);render();}
        dragId=null;
      });
      const name = document.createElement('span'); name.className = 'eev-tab-name'; name.textContent = t.name; b.append(name);
      if (t.dirty) { const m = document.createElement('i'); m.className = 'eev-tab-mod'; m.textContent = '●'; m.setAttribute('role', 'img'); m.setAttribute('aria-label', tr('tabs.modified')); b.append(m); }
      b.addEventListener('click', () => switchTo(t.id));
      b.addEventListener('keydown', (e) => {
        const i = tabs.indexOf(t);
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); move(t.id, e.key === 'ArrowRight' ? 1 : -1); bar.querySelector('[aria-selected=true]')?.focus(); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') { e.preventDefault(); const n = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length-1] : tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; switchTo(n.id); bar.querySelector('[aria-selected=true]')?.focus(); }
        else if (e.key === 'Delete' || (e.key === 'w' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); close(t.id); }
      });
      b.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
      wrap.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); close(t.id); } });
      wrap.setAttribute('data-tab-id',String(t.id));
      const x = document.createElement('button'); x.type = 'button'; x.className = 'eev-tab-x'; x.textContent = '×'; x.setAttribute('aria-label', tr('tabs.close', {name: t.name})); x.title = tr('tabs.close', {name: t.name});
      x.addEventListener('click', () => close(t.id));
      wrap.append(b, x); bar.append(wrap);
    }
    layout(true);
    onChange(active.origin);
  }

  let clock = 0;
  /** Per-provider memory budgets: past `budget` bytes (sum of the tabs' `size(value)`), the states of the least recently left tabs are dropped (never `keep`). */
  function enforceBudgets(keep) {
    for (const [name, p] of providers) {
      if (!p.size || !p.budget) continue;
      const held = tabs.filter((t) => t.states?.[name] != null);
      let total = held.reduce((n, t) => n + (t.sizes?.[name] ?? 0), 0);
      for (const t of held.filter((q) => q !== keep).sort((a, b) => (a.leftAt ?? 0) - (b.leftAt ?? 0))) {
        if (total <= p.budget) break;
        total -= t.sizes?.[name] ?? 0; t.states[name] = null; p.onEvict?.(t.name);
      }
    }
  }
  function saveActive() {
    active.snapshot = capture(); active.states = captureStates(); active.leftAt = ++clock; active.sizes = {};
    for (const [n, p] of providers) if (p.size && active.states[n] != null) active.sizes[n] = p.size(active.states[n]);
    enforceBudgets(active);
  }
  function switchTo(id) {
    const t = tabs.find((q) => q.id === id);
    if (!t || t === active) return;
    saveActive();
    const prev = active; active = t;
    try { quietly(() => { restore(t.snapshot); restoreStates(t.states); }); } catch (e) { active = prev; try { quietly(() => { restore(prev.snapshot); restoreStates(prev.states); }); } catch { /* keep the page as it is */ } render(); throw e; }
    render();
  }
  function open({name, load, reusePristine = true, origin = null}) {
    const reuse = reusePristine && isPristine();
    if (!reuse && tabs.length >= max) { const r = {ok: false, message: tr('tabs.full', {max})}; return r; }
    const prev = active;
    let tab = active;
    if (!reuse) { saveActive(); tab = {id: ++seq, name: 'model', snapshot: null, dirty: false}; tabs.push(tab); active = tab; }
    let res, failed = false;
    try { res = quietly(() => { if (!reuse) restoreStates(null); return load(); }); failed = res && res.ok === false; } catch (e) { failed = true; res = {ok: false, message: String(e?.message ?? e)}; }
    if (failed) {
      if (!reuse) {
        tabs.splice(tabs.indexOf(tab), 1); active = prev;
        try { quietly(() => { restore(prev.snapshot); restoreStates(prev.states); }); } catch { /* the load may not have changed the page */ }
      }
      render(); return res;
    }
    tab.origin = origin;
    tab.fileHandle = null; tab.generation = (tab.generation ?? 0) + 1;
    tab.name = uniqueTabName(name, tabs.filter((q) => q !== tab).map((q) => q.name)); tab.dirty = false;
    render(); return res;
  }
  function close(id) {
    const t = tabs.find((q) => q.id === id);
    if (!t || (tabs.length < 2 && !onNew)) return false;
    if (t.dirty && requestClose) return closeAfterDecision(t);
    if (t.dirty && !confirmClose(tr('tabs.closeAsk', {name: t.name}))) return false;
    removeTab(t); return true;
  }
  let closing = false;
  async function closeAfterDecision(t) {
    if (closing) return false;
    closing = true;
    try {
      const decision = await requestClose(t.name);
      if (decision === 'cancel') return false;
      if (decision === 'save') {
        switchTo(t.id);
        if (await save?.() === false) return false;
      }
      if (decision === 'save' || decision === 'discard') { removeTab(t); return true; }
      return false;
    } finally { closing = false; }
  }
  function move(id, delta) {
    const i=tabs.findIndex(t=>t.id===id), j=i+delta;
    if(i<0 || j<0 || j>=tabs.length)return false;
    [tabs[i],tabs[j]]=[tabs[j],tabs[i]];render();return true;
  }
  async function closeOthers(id) {
    if(!tabs.some(t=>t.id===id))return;
    for(const t of [...tabs]) if(t.id!==id && await close(t.id)===false)return;
  }
  function setTabActions({labels, saveAs, rename, duplicate, onError=console.error}) {
    bindContextMenu(bar,'.eev-tab-wrap',wrap=>{
      const id=Number(wrap.dataset.tabId), t=tabs.find(q=>q.id===id);if(!t)return null;
      const i=tabs.indexOf(t), l=labels();
      const act=fn=>()=>{switchTo(id);fn();};
      return {title:t.name,returnFocus:wrap.querySelector('.eev-tab'),items:[
        {arrows:{left:{id:'tab-move-left',label:l.left,disabled:i===0,onSelect:()=>move(id,-1)},right:{id:'tab-move-right',label:l.right,disabled:i===tabs.length-1,onSelect:()=>move(id,1)}}},
        {id:'tab-save',label:l.save,onSelect:act(()=>save?.())},
        {id:'tab-saveas',label:l.saveAs,onSelect:act(()=>saveAs?.())},
        {id:'tab-rename',label:l.rename,onSelect:act(()=>rename?.())},
        {id:'tab-duplicate',label:l.duplicate,onSelect:act(()=>duplicate?.())},
        {separator:true},
        {id:'tab-close',label:l.close,hint:l.middle,onSelect:()=>close(id)},
        {id:'tab-close-others',label:l.closeOthers,disabled:tabs.length<2,onSelect:()=>closeOthers(id)},
      ]};
    });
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
      try { quietly(() => { restore(next.snapshot); restoreStates(next.states); }); } catch (e) { render(); throw e; }
    } else tabs.splice(i, 1);
    render();
  }
  return {
    open, close, closeOthers, move, switchTo, render, setTabActions,
    duplicate() {
      if (tabs.length >= max) return {ok:false, message:tr('tabs.full', {max})};
      saveActive(); const prev=active;
      const copy={id:++seq, name:uniqueTabName(prev.name,tabs.map((q)=>q.name)), snapshot:structuredClone(prev.snapshot), leftAt:++clock, sizes:{...prev.sizes}, states:Object.fromEntries([...providers].map(([n, p]) => [n, p.clone(prev.states?.[n] ?? null)])), dirty:true};
      tabs.push(copy); active=copy;
      try { quietly(() => { restore(copy.snapshot); restoreStates(copy.states); }); }
      catch (error) { tabs.pop(); active=prev; try { quietly(() => { restore(prev.snapshot); restoreStates(prev.states); }); } catch { /* retain available state */ } render(); return {ok:false, message:String(error?.message ?? error)}; }
      render(); return {ok:true};
    },
    markDirty() { if (!quiet) { active.revision=(active.revision ?? 0)+1; if (!active.dirty) { active.dirty = true; render(); } } },
    markClean() { if (active.dirty) { active.dirty = false; render(); } },
    setActiveName(name) { active.name = uniqueTabName(name, tabs.filter((q) => q !== active).map((q) => q.name)); render(); },
    refreshLabels: render,
    list: () => tabs.map((t) => ({id: t.id, name: t.name, dirty: t.dirty, active: t === active})),
    get activeId() { return active.id; },
    get activeName() { return active.name; },
    get revision() { return active.revision ?? 0; },
    get generation() { return active.generation ?? 0; },
    get fileHandle() { return active.fileHandle ?? null; },
    setFileHandle(handle) { active.fileHandle = handle ?? null; },
    registerState(name, {capture: captureState, restore: restoreState, clone = structuredClone, size = null, budget = 0, onEvict = null}) { providers.set(name, {size, budget, onEvict, capture: captureState, restore: restoreState, clone: (v) => (v == null ? null : clone(v))}); },
    setAuxiliaryState({capture: captureState, restore: restoreState}) { providers.set('aux', {capture: captureState, restore: restoreState, clone: (v) => (v == null ? null : structuredClone(v))}); },
    get count() { return tabs.length; },
    /** Read-only look at the state a provider kept for each OTHER tab (the active tab's own is live in the page): [{id, name, state}] for the tabs that hold one. */
    peekStates(name) { return tabs.filter((t) => t !== active && t.states?.[name] != null).map((t) => ({id: t.id, name: t.name, state: t.states[name]})); },
  };
}
