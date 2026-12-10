// Phone layout of the circuit editor, following the EEVL Scripts pattern (experiments/scripts/app.js: narrowMq,
// placeLiteControls, menus, showPanel): one compact top bar with a ⋯ popover, the canvas full-bleed, and the panels as views
// switched by a bottom tab bar. The inspector is not a tab: it opens as a sheet over the canvas. Same breakpoint as the shell's NARROW.
// No eval, no innerHTML; every control keeps its id, so the desktop code paths are untouched.
export const PHONE_QUERY = '(max-width: 900px)';
// Four tabs, like EEVL Scripts' bar (Editor, Console, Workspace, Figures): the inspector is a sheet over the schematic, not a tab.
const VIEWS = ['canvas', 'parts', 'netlist', 'op'];
const SECONDARY = ['act-undo', 'act-redo', 'act-example'];

/** Options let other apps (Fast Sim) reuse the pattern with their own ids: secondary = ids moved into the popover, runButton = id clicked by the menu's run item, views = the bottom-tab targets, runView = the view shown after Run. */
export function initMobile({layout, view, secondary = SECONDARY, runButton = 'run-op', views = VIEWS, runView = 'op'}) {
  const $ = (id) => document.getElementById(id);
  const mq = matchMedia(PHONE_QUERY);
  const tabs = [...document.querySelectorAll('.ce-tab')];
  const menu = {box: $('ce-menu'), btn: $('ce-menu-btn'), pop: $('ce-menu-pop')};
  const header = document.querySelector('.ce-top'), toolbar = document.querySelector('.ce-toolbar');
  // Secondary tools move into the ⋯ popover on phones (EEVL Scripts' ordering rule: essentials stay in the bar, the rest in the menu).
  const homes = secondary.filter((id) => $(id)).map((id) => { const b = $(id), slot = document.createComment(id); b.before(slot); return {b, slot}; });
  for (const {b} of homes) {
    const shortcut = b.id === 'act-undo' ? 'Ctrl+Z' : b.id === 'act-redo' ? 'Ctrl+Y' : null;
    if (shortcut) { const key = document.createElement('kbd'); key.textContent = shortcut; key.setAttribute('aria-hidden','true'); b.append(key); }
  }

  const isOpen = () => menu.box.classList.contains('is-open');
  function closeMenu(restoreFocus) {
    if (!isOpen()) return;
    menu.box.classList.remove('is-open'); menu.btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) menu.btn.focus();
  }
  const items = () => [...menu.pop.querySelectorAll('button:not(:disabled), select:not(:disabled), summary:not([aria-disabled="true"])')].filter((x) => x.getClientRects().length > 0);
  function openMenu() {
    const r = menu.btn.getBoundingClientRect();
    menu.pop.style.top = `${Math.round(r.bottom + 4)}px`;
    menu.pop.style.left = `${Math.max(8, Math.min(Math.round(r.left), document.documentElement.clientWidth - 248))}px`;
    menu.pop.style.right = 'auto';
    menu.box.classList.add('is-open'); menu.btn.setAttribute('aria-expanded', 'true');
    items()[0]?.focus();
  }
  menu.btn.addEventListener('click', () => (isOpen() ? closeMenu(true) : openMenu()));
  menu.pop.addEventListener('click', (e) => { if (e.target.closest('button')) closeMenu(false); });
  menu.box.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      const list = items(), i = list.indexOf(document.activeElement);
      if (i < 0 || document.activeElement.tagName === 'SELECT') return;
      e.preventDefault();
      list[e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus();
    }
  }, true);
  menu.box.addEventListener('focusout', (e) => { if (isOpen() && e.relatedTarget && !menu.box.contains(e.relatedTarget)) closeMenu(false); });
  document.addEventListener('pointerdown', (e) => { if (isOpen() && !menu.box.contains(e.target)) closeMenu(false); });
  window.addEventListener('resize', () => closeMenu(false));

  // Undo and redo share the overflow menu at every width; other secondary controls retain their phone behavior.
  function placeControls() {
    const run = $('menu-run-op');
    for (const {b, slot} of homes) {
      if (mq.matches || b.id === 'act-undo' || b.id === 'act-redo') { if (b.parentNode !== menu.pop) menu.pop.insertBefore(b, run); }
      else if (b.parentNode !== slot.parentNode) slot.after(b);
    }
    if (!mq.matches) closeMenu(false);
    menu.btn.hidden = false;
    toolbar.dataset.placing = String(view.getTool() === 'insert');
  }
  const syncPlacement = () => { toolbar.dataset.placing = String(view.getTool() === 'insert'); };
  view.subscribeEditing(syncPlacement);

  let current = 'canvas';
  function showPanel(name, {focus = false} = {}) {
    if (!views.includes(name)) return;
    current = name; layout.dataset.panel = name;
    for (const t of tabs) { const on = t.dataset.target === name; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; }
    if (focus) tabs.find((t) => t.dataset.target === name)?.focus();
  }
  for (const t of tabs) {
    t.addEventListener('click', () => showPanel(t.dataset.target));
    t.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(t); let j = -1;
      if (e.key === 'ArrowRight') j = (i + 1) % tabs.length; else if (e.key === 'ArrowLeft') j = (i + tabs.length - 1) % tabs.length;
      if (j >= 0) { e.preventDefault(); tabs[j].focus(); tabs[j].click(); }
    });
  }
  // Run OP from the menu: results live in the OP view.
  $('menu-run-op').addEventListener('click', () => { $(runButton).click(); showPanel(runView); });
  // Inspector: a sheet over the canvas while the canvas view is shown (CSS keys on [data-panel=canvas] and the panel's content).
  function onInspectorChange(open) { layout.dataset.sheet = open ? 'open' : ''; if (open && mq.matches && current !== 'canvas') showPanel('canvas'); }

  // Virtual keyboard (iOS lacks interactive-widget): follow the visual viewport like EEVL Scripts.
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      const vv = window.visualViewport, shrunk = mq.matches && Math.abs(vv.height - window.innerHeight) > 80;
      document.body.style.height = shrunk ? `${Math.round(vv.height)}px` : '';
      if (shrunk) window.scrollTo(0, 0);
    });
  }
  mq.addEventListener('change', () => { placeControls(); if (!mq.matches) { layout.dataset.panel = 'canvas'; showPanel('canvas'); } });
  placeControls();

  return {
    isPhone: () => mq.matches,
    showPanel, onInspectorChange,
    /** Back to the canvas after arming a tool from the palette. */
    toCanvas() { if (mq.matches) showPanel('canvas'); },
    current: () => current,
    closeMenu,
  };
}
