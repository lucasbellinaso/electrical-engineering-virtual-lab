// Adaptador FastSim ↔ motor do tutorial guiado: o único ponto que conhece o FastSim (o motor e os passos não importam app.js).
// `host` é montado por app.js (host.* abaixo); aqui ficam a aba própria do tutorial, as ações «Fazer por mim» e os eventos que avançam os passos.
export const TOUR_ORIGIN = 'tour';
const TUTORIAL_FILES = {build: 'tour-rc-build.evlm', view: 'tour-rc.evlm'};
const PROBE = {name: 'vc', port: 'C1.p'};
const WIRE = {from: {componentId: 'R1', portId: 'n'}, to: {componentId: 'C1', portId: 'p'}};
const RESULT_WAIT_MS = 20000;

const sameEnd = (e, f) => e?.componentId === f.componentId && e?.portId === f.portId;

export function createFastSimTourAdapter(host) {
  const $ = (sel) => document.querySelector(sel);
  const listeners = new Map();   // evento → Set(cb)
  const cleanups = [];
  let path = 'build';
  const emit = (name) => { for (const f of [...(listeners.get(name) ?? [])]) f(); };

  // ------------------------------------------------------------ eventos
  let autoProbe = null;   // {label, removed}: a sonda posta pelo tutorial junto com o fio dele (um passo de «desfazer» só)
  const hasTourProbe = () => host.probes().some((p) => p.name === PROBE.name && !p.vars && p.net === PROBE.port);
  function syncAutoProbe(kind) {
    if (kind === 'undo' && !hasWire() && hasTourProbe()) { host.setProbes(host.probes().filter((p) => p.name !== PROBE.name)); autoProbe.removed = true; }
    else if (kind === 'redo' && autoProbe.removed && hasWire() && !host.probes().some((p) => p.name === PROBE.name)) { host.addProbe(PROBE.port, PROBE.name); autoProbe.removed = false; }
  }
  let prev = host.stack.state ?? host.doc.state;
  cleanups.push(host.stack.subscribe((ev) => {
    const now = ev.state ?? host.doc.state, before = ev.previous ?? prev;
    // Desfazer/refazer o fio que o tutorial pôs leva junto a sonda posta com ele (a sonda mora no modelo, fora do histórico do documento).
    if ((ev.type === 'undo' || ev.type === 'redo') && autoProbe?.label && ev.label === autoProbe.label) syncAutoProbe(ev.type);
    if (ev.type === 'do' && now && before) {
      if ((now.components?.length ?? 0) > (before.components?.length ?? 0)) emit('component:added');
      if ((now.wires?.length ?? 0) > (before.wires?.length ?? 0)) emit('wire:added');
    }
    prev = now;
  }));
  const onTourEvent = (e) => {
    const name = e.detail;
    if (name === 'probe:added') normalizeProbe();
    if (name === 'tab:changed' && !host.isTourTab()) emit('tab:left');
    emit(name);
  };
  document.addEventListener('fastsim:tour-event', onTourEvent);
  cleanups.push(() => document.removeEventListener('fastsim:tour-event', onTourEvent));
  const insp = host.view.inspector.element;
  const mo = new MutationObserver(() => { if (!insp.hidden) emit('inspector:opened'); });
  mo.observe(insp, {attributes: true, attributeFilter: ['hidden']});
  cleanups.push(() => mo.disconnect());
  const simDialog = $('#sim-dialog'), onSimClose = () => emit('sim:configured');
  simDialog.addEventListener('close', onSimClose);
  cleanups.push(() => simDialog.removeEventListener('close', onSimClose));

  // ------------------------------------------------------------ modelo do tutorial
  const hasWire = () => host.doc.state.wires.some((w) => (sameEnd(w.from, WIRE.from) && sameEnd(w.to, WIRE.to)) || (sameEnd(w.from, WIRE.to) && sameEnd(w.to, WIRE.from)))
    || host.doc.nets().some((n) => n.ports.some((p) => sameEnd(p, WIRE.from)) && n.ports.some((p) => sameEnd(p, WIRE.to)));
  const hasProbe = () => host.probes().some((p) => !p.vars && host.sameNet(p.net, PROBE.port));
  /** Uma sonda posta pelo estudante na rede do capacitor passa a se chamar `vc` (o script `post` usa esse nome). */
  function normalizeProbe() {
    const list = host.probes();
    if (list.length !== 1 || list[0].name === PROBE.name || list[0].vars || !host.sameNet(list[0].net, PROBE.port)) return;
    host.setProbes([{...list[0], name: PROBE.name}]);
  }
  let wireLabel = null;   // rótulo do passo de desfazer do fio que o tutorial acabou de pôr
  async function ensureWire() {
    if (hasWire()) return false;
    const label = host.tr('tour.undo');
    host.stack.transaction(label, (s) => { s.addWire(structuredClone(WIRE)); });
    wireLabel = label;
    return true;
  }
  async function ensureProbe() {
    if (hasProbe() || host.probes().some((p) => p.name === PROBE.name)) return false;
    if (!hasWire()) return false;
    const paired = !!wireLabel && host.stack.undoLabel === wireLabel;
    host.addProbe(PROBE.port, PROBE.name);
    autoProbe = {label: paired ? wireLabel : null, removed: false};
    if (!paired) host.say(host.tourText('tour.probeAdded'));
    return true;
  }
  let completed = false;
  /** Antes de rodar, garante o circuito do tutorial (fio e sonda). Diz numa linha quando completou algo que o estudante pulou. */
  async function ensureComplete() {
    const a = await ensureWire(), b = await ensureProbe();
    if (a || b) host.say(host.tourText('tour.completed'));
    completed = true;
  }
  /** Abre o tutorial: se a aba própria ainda existe (retomada), volta a ela sem recarregar o modelo, para não apagar o trabalho nem o histórico de desfazer. */
  async function openTutorial(chosen = path) {
    const id = host.tourTab?.();
    if (id == null) return loadTutorial(chosen);
    path = chosen;
    if (!host.isTourTab()) host.selectProjectTab(id);
    return true;
  }
  async function loadTutorial(chosen = path) {
    path = chosen; autoProbe = null; wireLabel = null;
    const text = await (await fetch(new URL(TUTORIAL_FILES[path], import.meta.url), {cache: 'no-cache'})).text();
    const name = host.tourText('tour.tabName');
    const res = host.isTourTab() ? host.reloadHere(text, TUTORIAL_FILES[path]) : host.openModelText(text, TUTORIAL_FILES[path], name, TOUR_ORIGIN);
    return res?.ok !== false;
  }

  // ------------------------------------------------------------ contexto dos passos
  const click = (el) => el?.click();
  const waitFor = (event, ms) => new Promise((resolve) => {
    const set = listeners.get(event) ?? new Set(); listeners.set(event, set);
    const done = (ok) => { set.delete(f); clearTimeout(timer); resolve(ok); };
    const f = () => done(true), timer = setTimeout(() => done(false), ms);
    set.add(f);
  });
  const ctx = {
    $, host,
    isPhone: () => adapter.isPhone(),
    compEl: (id) => host.view.svg.querySelector(`g.eev-comp[data-id="${CSS.escape(id)}"]`),
    showLeftTab(key) { host.shell.expand('left'); host.selectTab('edit', key); if (adapter.isPhone()) host.mobile.showPanel(key === 'components' ? 'parts' : 'model'); },
    showScript(role) { host.selectScriptTab(role); },
    showRight(tab) { host.shell.expand('right'); host.setWsTab(tab); if (adapter.isPhone()) host.mobile.showPanel('ws'); },
    showConsole() { if (adapter.isPhone()) host.mobile.showPanel('console'); },
    showCanvas() { if (adapter.isPhone()) host.mobile.showPanel('canvas'); },
    /** Phone: the ⋯ menu holds the tutorial entry; open it to point at the item. */
    openMenu() { if (!$('#ce-menu').classList.contains('is-open')) $('#ce-menu-btn').click(); },
    closeMenu() { host.mobile?.closeMenu?.(true); },
    showPaletteItem(type) {
      ctx.showLeftTab('components');
      const item = $(`.ce-pal[data-type="${type}"]`), sec = item?.closest('.fs-cat');
      if (sec?.hidden) sec.hidden = false;   // a group the user hid from the palette: shown until the tutorial closes (onTourClosed)
      const btn = sec?.querySelector('.fs-cat-btn');
      if (btn && btn.getAttribute('aria-expanded') === 'false') btn.click();
      item?.scrollIntoView?.({block: 'nearest'});
    },
    openInspector(id) { if (host.doc.getComponent(id)) host.view.inspector.show(id); },
    closeInspector() { host.view.inspector.hide?.(); },
    openSim() { host.openSimDialog(); },
    closeSim() { if (simDialog.open) simDialog.close(); },
    ensureWire, ensureProbe,
    /** Devolve `true` se a simulação terminou, `false` se não houve resultado no prazo (o motor não marca o passo como feito). */
    async run(restore) {
      await ensureComplete();
      const done = waitFor('sim:finished', RESULT_WAIT_MS); host.runSimulation();
      const ok = await done;
      if (!ok) host.say(host.tourText('tour.noResult'));
      else restore?.();   // no celular o FastSim vai sozinho para o Workspace ao terminar: volta ao painel que o passo destaca
      return ok;
    },
    async runScript(role) {
      ctx.showScript(role);
      if (role === 'post' && !host.hasResult() && !(await ctx.run(() => { ctx.showLeftTab('scripts'); ctx.showScript(role); }))) return false;
      const done = waitFor('script:ran', RESULT_WAIT_MS); click($('#script-run'));
      const ok = await done;
      if (!ok) host.say(host.tourText('tour.noResult'));
      return ok;
    },
    async plot() { if (!host.hasResult() && !(await ctx.run(() => ctx.showRight('workspace')))) return false; host.plotSignals([PROBE.name], {fresh: true}); return true; },
    async saveRun() { if (!host.hasResult() && !(await ctx.run(() => ctx.showRight('workspace')))) return false; host.saveCurrentRun(); return true; },
    pathChooser(doc, t) {
      const box = doc.createElement('fieldset'); box.className = 'gt-paths';
      for (const key of ['build', 'view']) {
        const label = doc.createElement('label'), input = doc.createElement('input');
        input.type = 'radio'; input.name = 'gt-path'; input.value = key; input.checked = key === path;
        input.addEventListener('change', async () => { if (input.checked && key !== path) { await loadTutorial(key); } });
        const span = doc.createElement('span'); span.textContent = t(`tour.welcome.${key}`);
        label.append(input, span); box.append(label);
      }
      return box;
    },
    endLinks(doc, t, close) {
      const box = doc.createElement('div'); box.className = 'gt-links';
      const a = doc.createElement('a'); a.href = 'help.html'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = t('tour.end.help');
      const ex = doc.createElement('button'); ex.type = 'button'; ex.textContent = t('tour.end.examples');
      ex.addEventListener('click', () => { close('done'); $('#examples-btn').focus(); });
      const shut = doc.createElement('button'); shut.type = 'button'; shut.textContent = t('tour.end.close');
      shut.addEventListener('click', () => { close('done'); host.closeActiveTab(); });
      box.append(a, ex, shut);
      return box;
    },
  };

  /** Pede que o resultado exista (passos 10 a 16): roda o modelo do tutorial se preciso. */
  async function ensure(requires, step) {
    if (requires !== 'result' || host.hasResult()) return;
    // No celular o FastSim vai sozinho para o Workspace ao terminar a simulação: o passo refaz a preparação para voltar ao painel que ele destaca.
    await ctx.run(() => step?.before?.(ctx, {phone: adapter.isPhone()}));
  }

  const adapter = {
    ctx,
    isPhone: () => !!host.mobile?.isPhone(),
    phoneQuery: window.matchMedia('(max-width: 900px)'),
    showView: (view) => host.mobile?.showPanel(view),
    ensure,
    events: {subscribe(name, cb) { const set = listeners.get(name) ?? new Set(); listeners.set(name, set); set.add(cb); return () => set.delete(cb); }},
    isDone: (name) => (name === 'wire:added' ? hasWire() : name === 'probe:added' ? hasProbe() : name === 'sim:finished' ? host.hasResult() : false),
    mountPoint: () => (simDialog.open ? simDialog : null),
    /** Phone: the bottom tab bar stays visible under the sheet. */
    insets: () => (adapter.isPhone() ? {bottom: Math.round($('.ce-nav')?.getBoundingClientRect().height ?? 0)} : {}),
    loadTutorial, openTutorial,
    get path() { return path; },
    dispose() { cleanups.splice(0).forEach((f) => f()); ctx.closeSim(); ctx.closeInspector(); },
  };
  return adapter;
}
