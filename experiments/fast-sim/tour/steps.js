// Passos do tutorial «Comece por aqui» do FastSim (docs/GUIDED-TOUR.md; plano: docs/FASTSIM-PLANO-MELHORIAS.md, Item 1, seção 1.6).
// Textos em tour-locales.json (`tour.<id>.title|text`); aqui ficam ids, alvos, ações e eventos. O motor é assets/js/ui/guided-tour.js.
// `ctx` é o contexto do adaptador (adapter.js); nenhum passo importa app.js.

/** Eventos do FastSim além dos do motor (validação dos passos). */
export const TOUR_EVENTS = Object.freeze(['click', 'component:added', 'component:selected', 'wire:added', 'probe:added', 'inspector:opened',
  'sim:configured', 'sim:finished', 'script:ran', 'figure:created', 'run:saved']);

/** Retângulo (ou lista de) do que o passo destaca no diagrama: o grupo SVG de cada componente. */
const comps = (...ids) => (ctx) => ids.map((id) => ctx.compEl(id)).filter(Boolean);

export function buildSteps() {
  return [
    {id: 'welcome', extra: ({doc, ctx, t}) => ctx.pathChooser(doc, t)},
    {id: 'layout-left', before: (c) => c.showLeftTab('components'), target: '#dock-left', prefer: 'right', phone: {target: ['#tab-folder', '#tab-components', '#tab-scripts', '#tab-model']}},
    {id: 'layout-center', before: (c) => c.showCanvas(), target: '#col-center', prefer: 'right', phone: {target: '.ce-toolbar'}},
    {id: 'layout-right', before: (c) => c.showRight('workspace'), target: '#dock-right', prefer: 'left', phone: {target: '#ws-tabs'}},
    {id: 'layout-console', before: (c) => c.showConsole(), target: '#panel-console', prefer: 'top', phone: {target: '#panel-console [role="tablist"]'}},
    {id: 'toolbar', before: (c) => c.showCanvas(), target: ['#tool-select', '#tool-wire', '#tool-erase', '#tool-text', '#tool-drawing'], prefer: 'bottom'},
    {id: 'palette', before: (c) => c.showLeftTab('components'), target: '#palette-body', prefer: 'right', advanceOn: 'component:added', phone: {target: ['#palette-search', '#cats-toggle']}},
    {id: 'variants', before: (c) => { c.showCanvas(); c.openInspector('V1'); }, target: '.ce-insp-win', prefer: 'left', advanceOn: 'inspector:opened', phone: {target: '.ce-insp-win .eev-inspector-head'}},
    {id: 'wiring', before: (c) => { c.showCanvas(); c.closeInspector(); }, target: comps('R1', 'C1'),
      prefer: 'bottom', advanceOn: 'wire:added', doIt: async (c) => { await c.ensureWire(); }},
    {id: 'probe', before: (c) => c.showPaletteItem('wire-probe'), target: '.ce-pal[data-type="wire-probe"]', prefer: 'right', advanceOn: 'probe:added', doIt: async (c) => { await c.ensureProbe(); }},
    {id: 'simtype', before: (c) => { c.showCanvas(); c.openSim(); }, target: '#sim-fields', prefer: 'left', advanceOn: 'sim:configured', phone: {target: (c) => c.$('#sim-fields')?.firstElementChild}},
    {id: 'init', before: (c) => { c.closeSim(); c.showLeftTab('scripts'); c.showScript('init'); }, target: ['#stab-init', '#script-run', '#script-host'], prefer: 'right',
      advanceOn: 'script:ran', doIt: (c) => c.runScript('init'), phone: {target: ['#stab-init', '#script-run']}},
    {id: 'run', before: (c) => { c.closeSim(); c.showCanvas(); }, target: ['#run-sim', '#run-progress', '#run-status'], prefer: 'bottom', advanceOn: 'sim:finished', doIt: (c) => c.run(() => c.showCanvas()), phone: {target: '#run-sim'}},
    {id: 'workspace', before: (c) => c.showRight('workspace'), requires: 'result', target: '#panel-workspace', prefer: 'left'},
    {id: 'figures', before: (c) => c.showRight('workspace'), requires: 'result', target: ['#ws-newfig', '#fig-host'], prefer: 'left', advanceOn: 'figure:created', doIt: (c) => c.plot(), phone: {target: '#ws-newfig'}},
    {id: 'post', before: (c) => { c.showLeftTab('scripts'); c.showScript('post'); }, requires: 'result', target: ['#stab-post', '#analysis-host', '#script-run'], prefer: 'right',
      advanceOn: 'script:ran', doIt: (c) => c.runScript('post')},
    {id: 'runs', before: (c) => c.showRight('workspace'), requires: 'result', target: ['#ws-saverun', '#wtab-cmp'], prefer: 'left', advanceOn: 'run:saved', doIt: (c) => c.saveRun()},
    {id: 'widgets', before: (c) => c.showPaletteItem('cmd_slider'), target: '.ce-pal[data-type="cmd_slider"]', prefer: 'right'},
    {id: 'files', before: (c) => { c.showLeftTab('components'); c.showCanvas(); }, target: ['#act-new', '#act-open-file', '#act-save-file', '#examples-btn'], prefer: 'bottom'},
    {id: 'help', before: (c) => { c.showCanvas(); if (c.isPhone()) c.openMenu(); }, target: '#ce-menu-btn', prefer: 'left', phone: {target: '#menu-tour'}},
    {id: 'end', before: (c) => c.closeMenu(), extra: ({doc, ctx, t, close}) => ctx.endLinks(doc, t, close)},
  ];
}
