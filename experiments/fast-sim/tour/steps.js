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
    {id: 'layout-left', before: (c) => c.showLeftTab('components'), target: '#dock-left', prefer: 'right'},
    {id: 'layout-center', target: '#col-center', prefer: 'right'},
    {id: 'layout-right', before: (c) => c.showRight('workspace'), target: '#dock-right', prefer: 'left'},
    {id: 'layout-console', target: '#panel-console', prefer: 'top'},
    {id: 'toolbar', target: ['#tool-select', '#tool-wire', '#tool-erase', '#tool-text', '#tool-drawing'], prefer: 'bottom'},
    {id: 'palette', before: (c) => c.showLeftTab('components'), target: '#palette-body', prefer: 'right', advanceOn: 'component:added'},
    {id: 'variants', before: (c) => c.openInspector('V1'), target: '.ce-insp-win', prefer: 'left', advanceOn: 'inspector:opened'},
    {id: 'wiring', before: (c) => { c.closeInspector(); }, target: comps('R1', 'C1'),
      prefer: 'bottom', advanceOn: 'wire:added', doIt: async (c) => { await c.ensureWire(); }},
    {id: 'probe', before: (c) => c.showPaletteItem('wire-probe'), target: '.ce-pal[data-type="wire-probe"]', prefer: 'right', advanceOn: 'probe:added', doIt: async (c) => { await c.ensureProbe(); }},
    {id: 'simtype', before: (c) => c.openSim(), target: '#sim-fields', prefer: 'left', advanceOn: 'sim:configured'},
    {id: 'init', before: (c) => { c.closeSim(); c.showLeftTab('scripts'); c.showScript('init'); }, target: ['#stab-init', '#script-run', '#script-host'], prefer: 'right',
      advanceOn: 'script:ran', doIt: (c) => c.runScript('init')},
    {id: 'run', before: (c) => c.closeSim(), target: ['#run-sim', '#run-progress', '#run-status'], prefer: 'bottom', advanceOn: 'sim:finished', doIt: (c) => c.run()},
    {id: 'workspace', before: (c) => c.showRight('workspace'), requires: 'result', target: '#panel-workspace', prefer: 'left'},
    {id: 'figures', before: (c) => c.showRight('workspace'), requires: 'result', target: ['#ws-newfig', '#fig-host'], prefer: 'left', advanceOn: 'figure:created', doIt: (c) => c.plot()},
    {id: 'post', before: (c) => { c.showLeftTab('scripts'); c.showScript('post'); }, requires: 'result', target: ['#stab-post', '#analysis-host', '#script-run'], prefer: 'right',
      advanceOn: 'script:ran', doIt: (c) => c.runScript('post')},
    {id: 'runs', before: (c) => c.showRight('workspace'), requires: 'result', target: ['#ws-saverun', '#wtab-cmp'], prefer: 'left', advanceOn: 'run:saved', doIt: (c) => c.saveRun()},
    {id: 'files', before: (c) => c.showLeftTab('components'), target: ['#act-new', '#act-open-file', '#act-save-file', '#example-select'], prefer: 'bottom'},
    {id: 'help', target: '#ce-menu-btn', prefer: 'left'},
    {id: 'end', extra: ({doc, ctx, t, close}) => ctx.endLinks(doc, t, close)},
  ];
}
