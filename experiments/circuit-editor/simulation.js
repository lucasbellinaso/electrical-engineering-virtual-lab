// Simulation panel of the circuit editor (Simulink-style): a type list (operating point, AC, transient), the settings of the chosen type
// (total time, steps, UIC / sweep, points, frequencies) and a Play button. The settings are stored in the document (meta.analysis, one undo
// entry) and therefore appear as the SPICE cards .ac/.tran in the netlist text, and the other way round. The solve runs in the analysis
// Worker; the figures go to the EEVL Scripts' own Figures panel (tabs, grid, datatips, PNG/SVG, expand, separate window), passed in as `figures`.
// No eval, no innerHTML.
import {enhanceIntegerField} from '../../assets/js/ui/int-stepper.js?v=1.1.183';
import {acBodeSpec, tranWaveformSpec, mergeStepSpecs} from '../../assets/js/circuits/analysis-figures.js';
import {parseEngineeringNumber, formatEngineeringNumber} from '../../assets/js/editor/domains/analog.js?v=1.1.183';
import {parseEngineeringQuantity} from '../../assets/js/engineering-notation.js?v=1.1.183';
import {analysisLines} from '../../assets/js/editor/domains/analog-sync.js?v=1.1.183';
import {validateTran} from '../../assets/js/circuits/linear-transient.js';
import {acFrequencyGrid} from '../../assets/js/circuits/linear-ac.js';
import {dcSweepValues} from '../../assets/js/circuits/dc-sweep.js';
import {tranSignals, acSignals} from '../../assets/js/circuits/meter-signals.js';
import {variableRow, measureRows} from './workspace-view.js?v=1.1.183';
import {signalIdentifier, signalIdentifierCollisions} from '../../assets/js/circuits/circuit-workspace.js?v=1.1.183';
import {strokeIcon} from '../../assets/js/ui/icons.js?v=1.1.183';
import {minSourcePeriod} from '../../assets/js/fastsim/min-ts.js';
import {mountSimulationTypes, mountSimulationSummary} from '../../assets/js/ui/simulation-types.js?v=1.1.183';

export const SIM_TYPES = Object.freeze(['op', 'dc', 'ac', 'tran']);
const KINDS = ['dc', 'ac', 'tran'];   // the analyses with settings (the operating point has none)
export const SIM_DEFAULTS = Object.freeze({tran: {tstop: '10m', tstep: '', tsave: '', tstart: '0', tmax: '0', uic: false}, ac: {sweep: 'dec', points: '20', fstart: '10', fstop: '1M'}, dc: {source: '', start: '0', stop: '10', step: '0.1'}});
const AUTO_STEPS = 500; // an empty "output step" means total time / 500

/** True only when every sample on the shared independent axis agrees within strict floating point rounding. */
export function sameStepAxes(runs, tolerance = 1e-12) {
  if (!Array.isArray(runs) || !runs.length) return false;
  for (const axis of ['t', 'f', 'x']) {
    const first = runs[0]?.[axis];
    if (first == null) { if (runs.some((run) => run?.[axis] != null)) return false; continue; }
    for (const run of runs) {
      const values = run?.[axis];
      if (!values || values.length !== first.length) return false;
      for (let i = 0; i < first.length; i++) {
        const a = Number(first[i]), b = Number(values[i]);
        if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > tolerance * Math.max(Math.abs(a), Math.abs(b), Number.MIN_VALUE)) return false;
      }
    }
  }
  return true;
}

/** The "save step" field, in seconds: a bare number is in µs (as in the FastSim), a unit or SPICE suffix is read as time. '' = 0 (all points). */
export function parseSaveStep(text) {
  const raw = String(text ?? '').trim();
  if (raw === '') return 0;
  if (/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(raw)) return Number(raw.replace(',', '.')) * 1e-6;
  try { return parseEngineeringQuantity(raw, 's'); } catch { return NaN; }
}
const saveStepText = (seconds) => (seconds > 0 ? String(Number((seconds * 1e6).toPrecision(12))) : '');

/** Parse a settings form ({field: text}) of `kind`; returns {ok, value?, errors:{field:code}} (codes: number, positive, integer, order, start, sweep). */
export function parseSettings(kind, form) {
  const errors = {};
  const num = (k, {allowEmpty = false} = {}) => {
    const raw = String(form[k] ?? '').trim();
    if (raw === '') { if (!allowEmpty) errors[k] = 'number'; return undefined; }
    try { const unit = kind === 'tran' ? 's' : kind === 'ac' && k !== 'points' ? 'Hz' : kind === 'dc' && k !== 'source' ? (/^i/i.test(String(form.source ?? '')) ? 'A' : 'V') : ''; const v = parseEngineeringQuantity(raw, unit); if (Number.isFinite(v)) return v; } catch { /* below */ }
    errors[k] = 'number'; return undefined;
  };
  if (kind === 'tran') {
    const tstop = num('tstop'), tstepIn = num('tstep', {allowEmpty: true}), tstart = num('tstart', {allowEmpty: true}) ?? 0, tmax = num('tmax', {allowEmpty: true}) ?? 0;
    const tsave = parseSaveStep(form.tsave);
    if (!Number.isFinite(tsave) || tsave < 0) errors.tsave = 'number';
    if (tstop !== undefined && !(tstop > 0)) errors.tstop = 'positive';
    if (tstepIn !== undefined && !(tstepIn > 0)) errors.tstep = 'positive';
    if (tstart < 0) errors.tstart = 'positive';
    if (tmax < 0) errors.tmax = 'positive';
    if (!errors.tstop && !errors.tstart && tstart >= tstop) errors.tstart = 'start';
    if (Object.keys(errors).length) return {ok: false, errors};
    const value = {tstep: tstepIn ?? tstop / AUTO_STEPS, tstop, ...(tstart ? {tstart} : {}), ...(tmax ? {tmax} : {}), ...(form.uic ? {uic: true} : {})};
    try { validateTran(value); } catch { return {ok: false, errors: {tstop: 'positive'}}; }
    return {ok: true, value: tsave > 0 ? {...value, tsave} : value};
  }
  if (kind === 'dc') {
    const source = String(form.source ?? '').trim(), start = num('start'), stop = num('stop'), step = num('step');
    if (!source) errors.source = 'dcsource';
    if (start !== undefined && stop !== undefined && step !== undefined) { try { dcSweepValues({start, stop, step}); } catch { errors.step = 'dcstep'; } }
    if (Object.keys(errors).length) return {ok: false, errors};
    return {ok: true, value: {source, start, stop, step}};
  }
  if (kind === 'ac') {
    const sweep = String(form.sweep ?? 'dec');
    if (!['dec', 'oct', 'lin'].includes(sweep)) errors.sweep = 'sweep';
    const points = num('points'), fstart = num('fstart'), fstop = num('fstop');
    if (points !== undefined && !(Number.isSafeInteger(points) && points >= 1)) errors.points = 'integer';
    if (fstart !== undefined && !(fstart > 0)) errors.fstart = 'positive';
    if (fstop !== undefined && !(fstop > 0)) errors.fstop = 'positive';
    if (!errors.fstart && !errors.fstop && fstop < fstart) errors.fstop = 'order';
    if (Object.keys(errors).length) return {ok: false, errors};
    try { acFrequencyGrid({sweep, points, fstart, fstop}); } catch { return {ok: false, errors: {points: 'integer'}}; }
    return {ok: true, value: {sweep, points, fstart, fstop}};
  }
  return {ok: true, value: true};
}
/** Two stored cards are the same when every field agrees to a relative 1e-9 (the SPICE-suffix parser is not exact to the last bit). */
export function sameSettings(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => k in b && (typeof a[k] === 'number' && typeof b[k] === 'number' ? Math.abs(a[k] - b[k]) <= 1e-9 * Math.max(Math.abs(a[k]), Math.abs(b[k])) : a[k] === b[k]));
}
/** Form texts of a stored card (the inverse of parseSettings, with SPICE-suffix numbers). */
export function settingsToForm(kind, value) {
  if (kind === 'tran') return {tstop: formatEngineeringNumber(value.tstop), tstep: formatEngineeringNumber(value.tstep), tsave: saveStepText(value.tsave), tstart: formatEngineeringNumber(value.tstart ?? 0), tmax: formatEngineeringNumber(value.tmax ?? 0), uic: Boolean(value.uic)};
  if (kind === 'dc') return {source: value.source, start: formatEngineeringNumber(value.start), stop: formatEngineeringNumber(value.stop), step: formatEngineeringNumber(value.step)};
  if (kind === 'ac') return {sweep: value.sweep, points: String(value.points), fstart: formatEngineeringNumber(value.fstart), fstop: formatEngineeringNumber(value.fstop)};
  return {};
}

/**
 * @param {{doc:object, stack:object, tr:(k:string,p?:object)=>string, analysis:{submit:Function}, buildCircuit:()=>string|null,
 *   nodeLabel:(node:string)=>string, runOperatingPoint:()=>Promise<void>, clearOperatingPoint:()=>void, figures:{apply:Function},
 *   onResults?:()=>void, onWorkspace?:(rows:{name:string,values:string[],size:string,cls:string}[])=>void, root:ParentNode}} o
 */
export function initSimulation({doc, stack, tr, analysis, onMessage = () => {}, onRunStart, directives = () => [], buildCircuit, nodeLabel, runOperatingPoint, clearOperatingPoint, figures, meters = () => [], looseNodes = () => null, showLooseNodes = () => {}, sources = () => [], onResults = () => {}, onWorkspace = () => {}, root = document}) {
  const $ = (id) => root.querySelector(id);
  const typeSel = $('#sim-type'), play = $('#run-op'), stop = $('#stop-sim'), status = $('#an-status'), config = $('#sim-config'), dialog = $('#sim-dialog');
  const typeButtons = mountSimulationTypes(typeSel, {label:()=>tr('simType')});
  { const pts = $('#sim-ac-points'); if (pts) enhanceIntegerField(pts, {minusLabel: tr('inspector.stepDown'), plusLabel: tr('inspector.stepUp')}); }   // AC points: whole number with − / +
  const groups = {dc: $('#sim-dc'), ac: $('#sim-ac'), tran: $('#sim-tran')};
  let abort = null, last = null, running = false, nextFig = 1;
  const simulationFigureIds = new Set();
  const FIG_KEEP = 8;   // figure tabs kept, like the EEVL Scripts: the oldest one closes beyond this

  const type = () => typeSel.value;
  const input = (kind, k) => $(`#sim-${kind}-${k}`);
  const summary = mountSimulationSummary(play, {root:dialog, config, read:()=>{
    const field=(kind,key)=>{const e=input(kind,key);return e.getAttribute('aria-invalid')==='true'?'':e.value;};
    const kind=type(), source=field('dc','source');
    const component=doc.state.components.find(c=>c.id===source);
    const unit=component?.type==='isource'?'A':['vsource','vgnd'].includes(component?.type)?'V':'';
    const tstop=field('tran','tstop');
    let dt=''; if(kind==='tran'){   // output step; empty means total time / AUTO_STEPS (the engine's internal step is adaptive)
      dt=field('tran','tstep'); if(!dt&&tstop){try{dt=String(parseEngineeringQuantity(tstop,'s')/AUTO_STEPS);}catch{}}
    }
    const periodic=kind==='tran'?minSourcePeriod(doc.state.components,(v,unit)=>parseEngineeringQuantity(String(v),unit)):null;   // shortest period of the periodic sources (the PWM of SPICE)
    return {type:kind,minTs:periodic?.Ts,end:kind==='ac'?field('ac','fstop'):tstop,source,start:kind==='ac'?field('ac','fstart'):field('dc','start'),stop:field('dc','stop'),step:field('dc','step'),unit,dt,title:kind==='tran'&&dt?[tr('sim_summary_step'),periodic&&tr('sim_summary_minTs')].filter(Boolean).join('\n'):undefined};
  }});
  const FIELDS = {dc: ['source', 'start', 'stop', 'step'], tran: ['tstop', 'tstep', 'tsave', 'tstart', 'tmax', 'uic'], ac: ['sweep', 'points', 'fstart', 'fstop']};
  const readForm = (kind) => Object.fromEntries(FIELDS[kind].map((k) => [k, k === 'uic' ? input(kind, k).checked : input(kind, k).value]));
  function writeForm(kind, f) { for (const k of FIELDS[kind]) { const e = input(kind, k); if (k === 'uic') e.checked = Boolean(f[k]); else e.value = f[k] ?? ''; } }
  const stored = (kind) => doc.state.meta?.analysis?.[kind];

  function showErrors(kind, errors) {
    for (const k of FIELDS[kind]) {
      const e = input(kind, k), msg = $(`#sim-${kind}-${k}-err`), code = errors[k];
      if (code) e.setAttribute('aria-invalid', 'true'); else e.removeAttribute('aria-invalid');
      msg.textContent = code ? tr('simErr_' + code) : ''; msg.hidden = !code;
    }
  }
  /** The sweep source list follows the circuit's V / I sources; the stored (or chosen) one stays selected while it exists. */
  function fillSources() {
    const sel = input('dc', 'source'), list = sources(), want = sel.value || stored('dc')?.source || '';
    if (list.join('|') === [...sel.options].map((o) => o.value).join('|')) return;
    sel.replaceChildren(...list.map((id) => { const o = document.createElement('option'); o.value = o.textContent = id; return o; }));
    sel.value = list.includes(want) ? want : (list[0] ?? '');
  }
  function syncUi() {
    fillSources();
    for (const [k, g] of Object.entries(groups)) g.hidden = type() !== k;
    play.disabled = running; stop.disabled = !running; stop.hidden = !running;
    typeSel.disabled = running; config.disabled = running;
    typeButtons.refresh();
    // The toolbar shows only the icon of the chosen type; the accessible name carries the words.
    const key = {op: 'simOp', dc: 'simDc', ac: 'simAc', tran: 'simTran'}[type()], name = `${tr('simConfigTip')}: ${tr(key)}`;
    if (config.dataset.shown !== type()) { config.querySelector('svg')?.replaceWith(strokeIcon('sim-' + type(), {className: 'ce-icon'})); config.dataset.shown = type(); }
    config.title = name; config.setAttribute('aria-label', name);
    summary.refresh();
  }
  // The stored cards of the document fill the form (typing .tran in the netlist text updates the fields), unless the user is typing there.
  function syncFromDoc() {
    fillSources();
    for (const kind of KINDS) {
      const card = stored(kind);
      if (!card || groups[kind].contains(root.activeElement ?? document.activeElement)) continue;
      const wanted = settingsToForm(kind, card), now = readForm(kind);
      if (kind === 'tran' && !card.tstep) continue;
      const cur = parseSettings(kind, now);
      if (!cur.ok || !sameSettings(cur.value, card)) writeForm(kind, wanted);
    }
    summary.refresh();
  }
  function clear(markStale = false) {
    abort?.abort(); last = null;
    // Preserve comparison tabs. Label only plots from the model just invalidated.
    if (markStale && simulationFigureIds.size) {
      const {active, figures: open} = figures.snapshot();
      const ops = open.filter(f => simulationFigureIds.has(f.id)).map(({id, spec}) => ({
        op: 'set', id, spec: {...spec, sgtitle: [tr('anStaleFigure'), spec.sgtitle].filter(Boolean).join(' · ')},
      }));
      if (ops.length) figures.apply({type: 'fig', ops, current: active});
      simulationFigureIds.clear();
    }
    status.replaceChildren(); delete status.dataset.result;
  }
  /** Localized text of AC_BEHAVIORAL_NONDIFFERENTIABLE from its structured details (worker or direct call); the solver's
   * English message is the fallback. `where`: the boundary (operator or function name as written) and the sensed voltages. */
  const acNondifferentiableMessage = (e) => {
    const d = e?.details;
    if (!d) return tr('opError', {message: String(e?.message ?? e)});
    const num = (v) => (Number.isFinite(v) ? shortNum(v) : String(v)), label = (n) => (nodeLabel ? nodeLabel(n) : n);
    const cmp = ['>', '<', '>=', '<=', '=', '==', '!='];
    const parts = (d.boundaries ?? []).map((b) => (cmp.includes(b.origin) ? `${num(b.value)} ${b.origin} ${num(b.threshold)}` : `${String(b.origin).toUpperCase()}: ${num(b.value)} ≈ ${num(b.threshold)}`));
    for (const [n, v] of Object.entries(d.voltages ?? {})) parts.push(`V(${label(n)}) = ${num(v)}`);
    return tr('anAcNondiff', {source: d.source, line: d.lineNumber, where: parts.join('; ')});
  };
  /** The status line shows the latest message; `onMessage` (the Warnings / Output panel) keeps them all: errors and warnings in Warnings, the rest in Output. */
  const message = (text, cls) => { const p = document.createElement('p'); if (cls) p.className = cls; p.textContent = text; status.replaceChildren(p); if (text !== tr('opRunning')) onMessage(text, cls === 'ce-err' ? 'error' : cls === 'ce-warn' ? 'warn' : 'info'); };
  const shortNum = (v) => formatEngineeringNumber(Number(Number(v).toPrecision(6)));   // 6 significant digits: a measure is not exact to more
  /** The `.meas` values of the run as a small table under the status line (a measure that failed shows why). */
  function showMeasures(measures) {
    status.querySelector('.ce-measures')?.remove();
    if (!measures?.length) return;
    const wrap = document.createElement('div'); wrap.className = 'ce-measures';
    const h = document.createElement('p'); h.className = 'ce-meas-title'; h.textContent = tr('anMeasures'); wrap.append(h);
    const table = document.createElement('table'), head = document.createElement('tr');
    for (const k of ['anMeasName', 'anMeasValue']) { const th = document.createElement('th'); th.textContent = tr(k); head.append(th); }
    table.append(head);
    for (const m of measures) {
      const row = document.createElement('tr'), a = document.createElement('td'), b = document.createElement('td');
      a.textContent = m.name; b.textContent = m.error ? m.message : shortNum(m.value);
      if (m.error) { b.className = 'ce-err'; row.dataset.error = m.error; }
      row.append(a, b); table.append(row);
      onMessage(`${m.name} = ${m.error ? m.message : shortNum(m.value)}`, m.error ? 'warn' : 'info');
    }
    wrap.append(table); status.append(wrap);
  }
  /** A step table: the measures of every `.step` value side by side (one row per measure, one column per value). */
  function showStepMeasures(steps) {
    const names = [...new Set(steps.runs.flatMap((r) => r.measures.map((m) => m.name)))];
    if (!names.length) return;
    status.querySelector('.ce-measures')?.remove();
    const wrap = document.createElement('div'); wrap.className = 'ce-measures';
    const h = document.createElement('p'); h.className = 'ce-meas-title'; h.textContent = tr('anMeasures'); wrap.append(h);
    const table = document.createElement('table'), head = document.createElement('tr'), th0 = document.createElement('th');
    th0.textContent = tr('anMeasName'); head.append(th0);
    for (const v of steps.values) { const th = document.createElement('th'); th.textContent = `${steps.name}=${formatEngineeringNumber(v)}`; head.append(th); }
    table.append(head);
    for (const n of names) {
      const row = document.createElement('tr'), a = document.createElement('td'); a.textContent = n; row.append(a);
      for (const r of steps.runs) { const m = r.measures.find((x) => x.name === n), td = document.createElement('td'); td.textContent = !m ? '' : m.error ? '—' : shortNum(m.value); if (m?.error) td.title = m.message; if (m) onMessage(`${n} [${steps.name}=${formatEngineeringNumber(r.value)}] = ${m.error ? m.message : shortNum(m.value)}`, m.error ? 'warn' : 'info'); row.append(td); }
      table.append(row);
    }
    wrap.append(table); status.append(wrap);
  }

  /** The figures of the final script: their ids are renumbered into this panel's tabs so they never replace a simulation figure. */
  function showScriptFigures(figureOps) {
    const ids = new Map(), map = (id) => { if (!ids.has(id)) ids.set(id, nextFig++); return ids.get(id); };
    const ops = figureOps.map((o) => ('id' in o ? {...o, id: map(o.id), ...(o.spec ? {spec: {...o.spec, id: ids.get(o.id)}} : {})} : o));
    if (ops.length) figures.apply({type: 'fig', ops, current: ops.findLast((o) => o.op === 'set')?.id ?? 0});
  }

  /** A new tab in the EEVL Scripts' Figures panel (the oldest closes beyond FIG_KEEP). */
  function showFigure(spec) {
    const id = nextFig++, ops = [];
    if (id - FIG_KEEP >= 1) ops.push({op: 'close', id: id - FIG_KEEP});
    ops.push({op: 'set', id, spec: {...spec, id}});
    figures.apply({type: 'fig', ops, current: id});
    simulationFigureIds.add(id);
    if (id - FIG_KEEP >= 1) simulationFigureIds.delete(id - FIG_KEEP);
    return id;
  }

  /** Write the validated settings of `kind` into the document (one undo entry); returns false when the form is invalid. */
  function commit(kind) {
    const r = parseSettings(kind, readForm(kind));
    showErrors(kind, r.ok ? {} : r.errors);
    if (!r.ok) return null;
    if (!sameSettings(stored(kind), r.value)) {
      const st = doc.state, meta = {...(st.meta ?? {}), analysis: {...(st.meta?.analysis ?? {}), [kind]: r.value}};
      stack.applyState({...st, meta}, 'simulação');
    }
    return r.value;
  }

  async function run(kind) {
    onRunStart?.();   // the messages of an earlier run are not this run's (the app empties the Warnings list)
    const value = commit(kind);
    if (!value) { message(tr('simFixFields'), 'ce-err'); return; }
    let circuit; try { circuit = await buildCircuit(kind); } catch (e) { clear(); message(String(e?.message ?? e), 'ce-err'); return; }   // the initial script or a field expression failed
    const card = analysisLines({[kind]: value}).join('\n') || null;
    clear();
    const extra = directives(), hasMeas = extra.some((x) => new RegExp(`^\\.meas(ure)?\\s+${kind}\\s`, 'i').test(x));
    if (circuit && !meters().length && !hasMeas) { message(tr('anNothingMeasured'), 'ce-warn'); return; }   // nothing chosen to be measured: explain how instead of plotting everything
    if (!circuit || !card) { message(tr('opNoNetlist'), 'ce-err'); return; }
    const loose = circuit ? looseNodes() : null;   // a node without a DC path to ground: refuse, as ngspice does, instead of plotting ~1e9 V
    if (loose) { message(tr('anNoDcPath', {nodes: loose.nodes.join(', ')}), 'ce-err'); showLooseNodes(loose); return; }
    message(tr('opRunning'));
    abort = new AbortController(); const mine = abort;
    running = true; syncUi();
    try {
      // The card goes before .end; sources keep their waveform/AC specification.
      const netlist = circuit.replace(/\n\.end\s*$/i, `\n${[card, ...extra].join('\n')}\n.end\n`);
      const {result: r, measures, steps, diagnostics = []} = await analysis.submit({kind, netlist}, {signal: mine.signal});
      if (mine.signal.aborted) return;
      if (kind === 'tran' && !r.converged) { message(tr('anNotConverged', {reason: r.reason}), 'ce-err'); return; }
      if (kind === 'dc' && r.failed.length === r.sweep.length) { message(tr('anNotConverged', {reason: 'DC'}), 'ce-err'); return; }
      // A DC sweep plots like a transient with the swept source value on the x axis.
      const res = kind === 'dc' ? {time: r.sweep, nodes: r.nodes, nodeVoltages: r.nodeVoltages, branchCurrents: r.branchCurrents} : r;
      const sweepAxis = kind === 'dc' ? tr(value.source[0].toUpperCase() === 'V' ? 'anSweepAxisV' : 'anSweepAxisA', {source: value.source}) : tr('anTime');
      // The figures show what was chosen to be measured: meters in the circuit and the V / I / node-voltage boxes of the properties.
      let stepSignalsMismatch = false;
      const shownAs = {t: 't', x: 'x', f: 'f'};   // variable of the final script -> name in the Workspace table (the signal as written in the figures)
      const ms = meters(), outs = [], sig = {};   // sig: the signals as variables of the final script (t / x / f and one vector per measured signal)
      const rawSignals = kind === 'ac'
        ? [...new Set(ms.filter((m) => m.kind === 'volt' || m.kind === 'amp').flatMap((m) => [`${m.signal ?? m.id}_mag`, `${m.signal ?? m.id}_phase`]))]
        : [...new Set(ms.filter((m) => m.kind === 'volt' || m.kind === 'amp').map((m) => m.signal ?? m.id))];
      const collisions = signalIdentifierCollisions(rawSignals, [kind === 'ac' ? 'f' : kind === 'dc' ? 'x' : 't', ...(steps ? [steps.name] : [])]);
      if (collisions.length) { const e = new Error(tr('anSignalNameCollision', {names: collisions.map((c) => c.names.join(' / ')).join(', ')})); e.code = 'SIGNAL_NAME_COLLISION'; throw e; }
      // one builder result per kind of meter (volt / amp) for a run; with a `.step` every value is a run, labelled "<signal> [<name>=<value>]"
      const build = (rr, tag, into) => {
        const rres = kind === 'dc' ? {time: rr.sweep, nodes: rr.nodes, nodeVoltages: rr.nodeVoltages, branchCurrents: rr.branchCurrents} : rr, list = [];
        for (const k of ['volt', 'amp']) {
          if (!ms.some((m) => m.kind === k)) continue;
          const labels = kind === 'ac'
            ? {freq: tr('anFreq'), mag: tr(k === 'volt' ? 'anMagDb' : 'anMagDbI'), phase: tr('anPhase')}
            : {time: sweepAxis, volt: tr(k === 'volt' ? 'anVolt' : 'anCurrent')};
          const label = tag ? (n) => `${n} [${tag}]` : (n) => n;
          {
            const sig = into;
            if (kind === 'ac') { const s = acSignals(rr, ms, k); sig.f = Float64Array.from(s.frequencies); for (const n of s.nodes) { sig[`${signalIdentifier(n)}_mag`] = Float64Array.from(s.magnitudeDb[n]); sig[`${signalIdentifier(n)}_phase`] = Float64Array.from(s.phaseDeg[n]); shownAs[`${signalIdentifier(n)}_mag`] = `${n}_mag`; shownAs[`${signalIdentifier(n)}_phase`] = `${n}_phase`; } }
            else { const s = tranSignals(rres, ms, k); sig[kind === 'dc' ? 'x' : 't'] = Float64Array.from(s.time); for (const n of s.nodes) { sig[signalIdentifier(n)] = Float64Array.from(s.nodeVoltages[n]); shownAs[signalIdentifier(n)] = n; } }
          }
          list.push(kind === 'ac' ? acBodeSpec(acSignals(rr, ms, k), {label, labels}) : tranWaveformSpec(tranSignals(rres, ms, k), {label, labels, xunit: kind === 'dc' ? null : 's'}));
        }
        return list;
      };
      if (steps) {
        const runSigs = steps.runs.map(() => ({}));
        const per = steps.runs.map((run, i) => build(run.result, `${steps.name}=${formatEngineeringNumber(run.value)}`, runSigs[i]));
        // The final script gets a matrix only when every run has the same points and identical independent axes.
        const keys = Object.keys(runSigs[0]);
        if (keys.every((k) => runSigs.every((s) => s[k]?.length === runSigs[0][k].length)) && sameStepAxes(runSigs)) {
          for (const k of keys) sig[k] = k === 'f' || k === 't' || k === 'x' ? runSigs[0][k] : {columns: runSigs.map((s) => s[k])};
          sig[signalIdentifier(steps.name)] = Float64Array.from(steps.values);
        } else stepSignalsMismatch = true;
        for (let i = 0; i < per[0].length; i++) outs.push(mergeStepSpecs(per.map((l) => l[i])));
      } else outs.push(...build(r, '', sig));
      const out = {shown: outs.flatMap((o) => o.shown), hidden: outs.reduce((n, o) => n + o.hidden, 0)};
      last = {kind, ...(outs[0] ?? {}), shown: out.shown, signals: stepSignalsMismatch || !outs.length ? null : sig};
      if (mine.signal.aborted) return;
      for (const o of outs) showFigure(o.spec);
      // the measured signals and the .meas values are variables of the Workspace table (name, size, class), as in MATLAB
      const signalRows = !outs.length || stepSignalsMismatch ? [] : Object.entries(sig).map(([k, v]) => { const cols = v?.columns ? v.columns.length : 1, n = v?.columns ? v.columns[0].length : v.length; return variableRow({name: shownAs[k] ?? k, text: `matrix ${n}x${cols}`}); });
      const measRows = measureRows(steps ? steps.runs.map((run) => run.measures) : [measures], shortNum);
      if (outs.length || measRows.length) onWorkspace([...signalRows, ...measRows]);
      if (outs.length) onResults();
      message(out.hidden ? tr('anSignalsHidden', {shown: out.shown.length, total: out.shown.length + out.hidden}) : tr('anDone', {n: out.shown.length}));
      if (stepSignalsMismatch) message(tr('anStepAxesMismatch'), 'ce-warn');
      if (kind === 'dc' && r.failed.length) message(tr('anSweepFailed', {n: r.failed.length}), 'ce-err');
      if (!outs.length) message(tr('anMeasuresOnly'));
      if (diagnostics.some((d) => d.code === 'behavioral-b-resistor-approximation')) {
        const warning = document.createElement('p'); warning.className = 'ce-warn'; warning.dataset.code = 'behavioral-b-resistor-approximation';
        warning.textContent = tr('irApproxWarning'); status.append(warning);
      }
      if (diagnostics.some((d) => d.code === 'behavioral-table-approximation')) {
        const warning = document.createElement('p'); warning.className = 'ce-warn'; warning.dataset.code = 'behavioral-table-approximation';
        warning.textContent = tr('tableApproxWarning'); status.append(warning);
      }
      if (steps) showStepMeasures(steps); else showMeasures(measures);
      status.dataset.result = JSON.stringify({kind, signals: out.shown, points: kind === 'ac' ? r.frequencies.length : res.time.length});
    } catch (e) {
      if (e?.name === 'AbortError') return;
      const code = e?.code;
      if (code === 'SIGNAL_NAME_COLLISION') { message(e.message, 'ce-err'); return; }
      if (code === 'BJT_GP_ANALYSIS_UNSUPPORTED') { message(tr('anBjtGpUnsupported'), 'ce-err'); return; }
      if (code === 'DDT_CONTROLLED_UIC_UNSUPPORTED') { message(tr('ddtUicUnsupported'), 'ce-err'); return; }
      if (code === 'AC_BEHAVIORAL_NONDIFFERENTIABLE') { message(acNondifferentiableMessage(e), 'ce-err'); return; }
      message(code === 'DC_SWEEP_SOURCE' ? tr('simErr_dcsource') : code === 'DC_SWEEP_STEP' || code === 'DC_SWEEP_POINTS' ? tr('simErr_dcstep') : code === 'AC_NO_SOURCE' ? tr('anNoAcSource') : code === 'AC_OP_NOT_CONVERGED' || code === 'TRAN_OP_NOT_CONVERGED' ? tr('anBiasFailed', {message: String(e.message)}) : tr('opError', {message: String(e?.message ?? e)}), 'ce-err');
    } finally {
      if (abort === mine) { running = false; syncUi(); }
    }
  }
  /** Play: the chosen type decides what runs (operating point = the table of node voltages). */
  async function playNow() {
    if (running) return;
    const kind = type();
    if (kind === 'op') { clear(); await runOperatingPoint(); return; }
    clearOperatingPoint();
    await run(kind);
  }
  function stopNow() { if (!running) return; abort?.abort(); running = false; syncUi(); message(tr('simStopped')); }

  typeSel.addEventListener('change', () => {
    clear(); clearOperatingPoint(); syncUi();
    for (const k of KINDS) showErrors(k, {});
  });
  for (const kind of KINDS) for (const k of FIELDS[kind]) {
    const e = input(kind, k);
    e.addEventListener('change', () => { if (!running) { clear(); commit(kind); if (k === 'tsave') { const s = parseSaveStep(e.value); if (s > 0) e.value = saveStepText(s); } /* text typed by the user (with n, u, m, k, M, G) stays exactly as written */ } });
    e.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && e.tagName === 'INPUT' && e.type !== 'checkbox') { ev.preventDefault(); e.dispatchEvent(new Event('change', {bubbles: true})); dialog.close(); playNow(); } });
  }
  play.addEventListener('click', playNow);
  // The toolbar icon opens the setup; simulation runs from the toolbar.
  config.addEventListener('click', () => { if (!running && !dialog.open) dialog.showModal(); });
  for (const id of ['#sim-close', '#sim-done']) $(id).addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => config.focus({preventScroll: true}));
  stop.addEventListener('click', stopNow);
  for (const kind of KINDS) writeForm(kind, SIM_DEFAULTS[kind]);
  syncUi();
  return {
    /** The document changed: the results no longer belong to it. */
    refresh: syncFromDoc, clear: () => clear(true), showFigure, showScriptFigures,
    /** Results of the project tab: {data (structured-clonable), dom (status nodes)}; null while a run is in progress or when there are none. */
    exportState() {
      if (running || !(last || simulationFigureIds.size || status.childNodes.length)) return null;
      return {data: {last, nextFig, ids: [...simulationFigureIds], result: status.dataset.result ?? null}, dom: {status: [...status.childNodes].map((n) => n.cloneNode(true))}};
    },
    /** Puts the results of a project tab back (null: none). A run in progress is cancelled. Figures are restored by the panel itself. */
    importState(s) {
      const old = abort; abort = null; old?.abort(); running = false;
      last = s?.data.last ?? null; nextFig = s?.data.nextFig ?? 1;
      simulationFigureIds.clear(); for (const id of s?.data.ids ?? []) simulationFigureIds.add(id);
      status.replaceChildren(...(s?.dom.status ?? []).map((n) => n.cloneNode(true)));
      if (s?.data.result) status.dataset.result = s.data.result; else delete status.dataset.result;
      syncUi();
    },
    /** A language or theme change redraws the current figure; the figure itself is not recomputed. */
    redraw: () => { for (const k of KINDS) { const r = parseSettings(k, readForm(k)); if (!r.ok) showErrors(k, r.errors); } config.dataset.shown = ''; syncUi(); },
    play: playNow, stop: stopNow, setType: (t) => { if (SIM_TYPES.includes(t)) { typeSel.value = t; typeSel.dispatchEvent(new Event('change')); } },
    get type() { return type(); }, get running() { return running; }, get last() { return last; },
  };
}
