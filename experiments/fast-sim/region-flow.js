// Fluxo de potência (docs/SEP-FLOW-CANVAS.md) e curto-circuito (docs/SEP-SHORT-CIRCUIT.md) das Regiões SEP na página do FastSim: guarda o último resultado de cada região, desenha as anotações sobre o circuito e
// preenche o painel "Fluxo de potência". O cálculo é do Worker (fastsim/sep-flow.js) e os textos e posições de editor/region-flow-model.js.
import {busNames, flowLabelPlan, flowSignature, flowTables, isFaultStudy} from '../../assets/js/editor/region-flow-model.js?v=1.1.183';
import {regionMessage} from '../../assets/js/editor/region-messages.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg', LEVELS = ['Scc', 'three', 'single', 'pair', 'pairGround', 'xr'], SC_COLUMNS = new Set(['fault', 'pre', ...LEVELS]);
const svgText = (cls, x, y, text) => { const t = document.createElementNS(NS, 'text'); t.setAttribute('class', cls); t.setAttribute('x', String(x)); t.setAttribute('y', String(y)); t.textContent = text; return t; };
const h = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v === null || v === undefined || v === false) continue; if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : String(v)); } n.append(...kids.flat().filter(Boolean)); return n; };

/**
 * `ctx`: `{svg, doc, registry, tr, lang(), regions() (as regiões do fluxo, normalizadas), netlist() (do documento atual), model(), reportOf(region) (bases e zonas), setParam(id, nome, valor)}`.
 */
export function createRegionFlow(ctx) {
  const {svg, doc, registry, tr} = ctx, layer = document.createElementNS(NS, 'g');
  layer.setAttribute('class', 'fs-flow-labels'); layer.setAttribute('pointer-events', 'none'); layer.setAttribute('aria-hidden', 'true');   // o painel traz os mesmos valores em tabelas
  svg.append(layer);
  let results = new Map(), frame = 0;   // id da região -> {result, signature}
  const signature = (region) => { try { return flowSignature(region, ctx.netlist(), ctx.model()); } catch { return null; } };   // diagrama em edição que não compila: o resultado não vale
  const entry = (region) => { const e = results.get(region.id); return e ? {...e, stale: e.signature !== signature(region)} : null; };
  /** Caixas, em coordenadas do desenho, dos símbolos e dos textos já no SVG (nomes, valores, marcas dos condutores, Vb): as anotações desviam delas. */
  function occupied() {
    const m = layer.getScreenCTM()?.inverse(), out = [];
    if (!m) return out;
    for (const n of svg.querySelectorAll('text, .eev-comp :is(path, rect, circle, ellipse, line, polyline, polygon)')) {
      if (layer.contains(n) || n.closest('[data-region]') || n.closest('defs')) continue;
      const r = n.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) out.push({x: m.a * r.left + m.e, y: m.d * r.top + m.f, w: m.a * r.width, h: m.d * r.height});   // a vista só amplia e desloca
    }
    return out;
  }
  const names = (result) => busNames(result, doc.state, registry, doc.nets());

  function draw() {
    layer.replaceChildren();
    let taken = null;
    for (const region of ctx.regions()) {
      const e = results.size ? entry(region) : null;
      if (!e?.result.ok || !region.showFlow.enabled) continue;
      if (e.stale) { layer.append(svgText('fs-flow-stale', region.rect.x + 8, region.rect.y + 44, `⚠ ${tr(isFaultStudy(region) ? 'sc.staleShort' : 'flow.staleShort')}`)); continue; }
      for (const l of flowLabelPlan(region, e.result, {state: doc.state, registry, report: ctx.reportOf(region), names: names(e.result), taken: (taken ??= occupied())})) {
        const g = document.createElementNS(NS, 'g');
        g.setAttribute('class', `fs-flow-label fs-flow-${l.kind}`); g.setAttribute('data-flow', l.key);
        l.lines.forEach((t, i) => g.append(svgText('', l.x, l.y + 9.5 + 12 * i, t)));
        layer.append(g);
      }
    }
  }
  /** Agrupa várias mudanças seguidas num só desenho. */
  function refresh() { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; draw(); }); }

  const messages = (result) => result.diagnostics.map((d) => ({severity: d.severity, text: regionMessage(result.buses.length ? withNames(d, names(result)) : d, ctx.lang())}));
  const withNames = (d, map) => { const n = (id) => map.get(id)?.name ?? id; return {...d, ...(d.bus ? {bus: n(d.bus)} : {}), ...(d.buses ? {buses: d.buses.map(n)} : {})}; };

  function renderPanel(body, region) {
    const study = isFaultStudy(region);
    body.replaceChildren(h('h3', {class: 'fs-bases-title', text: tr(study ? 'sc.title' : 'flow.title').replace('{id}', region.id)}));
    const box = (param, on, label, disabled = false) => {
      const i = h('input', {type: 'checkbox', checked: on, disabled, id: `sep-flow-${param}`});
      i.addEventListener('change', () => ctx.setParam(region.id, param, i.checked));
      return h('label', {class: 'fs-flow-show'}, i, h('span', {text: tr(label)}));
    };
    const s = region.showFlow;
    body.append(h('div', {class: 'fs-flow-shows'}, box('show_flow', s.enabled, 'flow.show'), box('show_flow_buses', s.buses, 'flow.showBuses', !s.enabled), box('show_flow_branches', s.branches, 'flow.showBranches', !s.enabled)));
    const e = entry(region);
    if (!e) { body.append(h('p', {class: 'ce-hint', role: 'status', text: tr('flow.none')})); return; }
    const r = e.result, state = !r.ok ? 'failed' : e.stale ? 'stale' : 'ok';
    body.append(h('p', {class: 'fs-flow-state', role: 'status', 'data-state': state, text: tr(state !== 'ok' ? 'flow.' + state : study ? 'sc.ok' : r.method === 'sweep' ? 'flow.sweepOk' : 'flow.ok').replace('{n}', r.iterations)}));
    const list = messages(r);
    if (list.length) body.append(h('ul', {class: 'fs-bases-messages'}, list.map((m) => h('li', {'data-severity': m.severity}, h('strong', {text: tr(m.severity === 'error' ? 'bases.error' : 'bases.warning') + ': '}), m.text))));
    if (state !== 'ok') return;
    const t = flowTables(region, r, {report: ctx.reportOf(region), names: names(r)});
    const units = {...t.units}, head = (c) => tr((SC_COLUMNS.has(c) ? 'sc.col.' : 'flow.col.') + c) + (units[c] ? ` (${units[c]})` : '');
    const table = (id, caption, cols, rows) => h('table', {class: 'fs-bases-zones', id}, h('caption', {text: tr(caption)}), h('thead', {}, h('tr', {}, cols.map((c) => h('th', {scope: 'col', text: head(c)})))),
      h('tbody', {}, rows.map((cells) => h('tr', {}, cells.map((v, i) => h(i ? 'td' : 'th', {scope: i ? null : 'row', text: v}))))));
    const pu = region.units.voltage === 'pu', element = (x) => (x.kind === 'source' ? `${x.element} (${tr('flow.source')})` : x.state ? `${x.element} (${tr('flow.switch.' + x.state)})` : x.machine ? `${x.element} (${tr('flow.machine.' + x.machine[0]).replace('{v}', x.machine[1]).replace('{f}', x.machine[2] ?? '')})` : x.element);
    /** Linhas por fase ou por sequência: o nome ocupa todas as linhas do grupo. */
    const grouped = (id, caption, cols, groups) => h('table', {class: 'fs-bases-zones', id}, h('caption', {text: tr(caption)}), h('thead', {}, h('tr', {}, cols.map((c) => h('th', {scope: 'col', text: head(c)})))),
      groups.map(({name, rows}) => h('tbody', {}, rows.map((cells, i) => h('tr', {}, i ? null : h('th', {scope: 'rowgroup', rowspan: rows.length, text: name}), cells.map((v) => h('td', {text: v})))))));
    const totals = table('sep-flow-totals', 'flow.totals', ['total', 'P', 'Q'], ['source', 'load', ...(t.totals.machine ? ['machine'] : []), 'loss', ...(t.totals.ground ? ['ground'] : []), ...(t.totals.fault ? ['fault'] : [])].map((k) => [tr((k === 'fault' ? 'sc.total.' : 'flow.total.') + k), t.totals[k].P, t.totals[k].Q]));
    const regulators = t.regulators.length ? [grouped('sep-flow-regulators', 'flow.regulators', ['regulator', 'phase', 'tap', 'u'], t.regulators.map((q) => ({name: q.name, rows: q.rows.map((x) => [x.phase, x.tap, x.u])}))), h('p', {class: 'ce-hint', text: tr('flow.regulatorsHint')})] : [];
    if (t.byPhase) {
      const kind = region.representation === '012' ? 'sequence' : 'phase';
      if (study) {   // as correntes vêm antes das tensões e das potências: são o que se procura nesta análise
        Object.assign(units, t.faultUnits);
        if (t.faults.length) body.append(grouped('sep-flow-faults', 'sc.faults', ['fault', kind, 'I', 'angle'], t.faults.map((f) => ({name: `${f.id} (${f.type}) · ${f.bus}`, rows: f.rows.map((x) => [x.phase === 'ground' ? tr('sc.col.ground') : x.phase, x.I, x.angle])}))));
        body.append(table('sep-flow-levels', 'sc.levels', ['bus', ...LEVELS], t.levels.map((l) => [l.bus, ...LEVELS.map((k) => l[k])])), h('p', {class: 'ce-hint', text: tr('sc.levelsHint')}));
        units.I = t.units.I;
      }
      const columns = [...(study ? ['pre'] : []), 'V', ...(pu ? [] : ['pu']), 'angle'];
      body.append(grouped('sep-flow-buses', study ? 'sc.busesPhase' : 'flow.busesPhase', ['bus', kind, ...columns], t.buses.map((b) => ({name: b.name, rows: b.rows ? b.rows.map((x) => [x.phase, ...columns.map((k) => x[k])]) : [['', ...columns.map(() => '—')]]}))),
        table('sep-flow-unbalance', 'flow.unbalance', ['bus', 'unbalance'], t.buses.filter((b) => b.rows).map((b) => [b.name, b.unbalance])),
        grouped('sep-flow-terminals', 'flow.terminals', ['element', kind, 'P', 'Q', 'I'], t.terminals.map((x) => ({name: `${element(x)} · ${x.bus}`, rows: x.rows ? x.rows.map((v) => [v.phase, v.P, v.Q, v.I]) : [['', x.P, x.Q, x.I]]}))),
        ...(t.neutrals.length ? [table('sep-flow-neutrals', 'flow.neutrals', ['neutral', 'bus', 'Vn', 'angle', 'I'], t.neutrals.map((q) => [q.name, q.bus, q.Vn, q.angle, q.I])), h('p', {class: 'ce-hint', text: tr('flow.neutralsHint')})] : []), ...regulators,
        h('p', {class: 'ce-hint', text: tr(study ? 'sc.signs' : 'flow.signs')}), totals);
      return;
    }
    body.append(table('sep-flow-buses', 'flow.buses', pu ? ['bus', 'V', 'angle'] : ['bus', 'V', 'pu', 'angle'], t.buses.map((b) => (pu ? [b.name, b.V, b.angle] : [b.name, b.V, b.pu, b.angle]))),
      table('sep-flow-terminals', 'flow.terminals', ['element', 'bus', 'P', 'Q', 'I'], t.terminals.map((x) => [element(x), x.bus, x.P, x.Q, x.I])),
      ...regulators, h('p', {class: 'ce-hint', text: tr('flow.signs')}),
      totals);
  }

  return {
    refresh, renderPanel, messages,
    /** Assinaturas das regiões no instante em que o cálculo é pedido: uma edição durante o cálculo já o deixa desatualizado. */
    signatures: (regions) => new Map(regions.map((r) => [r.id, signature(r)])),
    set(list, signs) { results = new Map(list.map((result) => [result.region, {result, signature: signs.get(result.region)}])); refresh(); },
    has: (id) => results.has(id), stateOf: (region) => { const e = entry(region); return e && {...e}; },
    clear() { results = new Map(); refresh(); },
    capture: () => (results.size ? results : null), restore(saved) { results = saved ?? new Map(); refresh(); },
  };
}
