// A Região SEP como componente do documento do editor (sem portas, como desenhos e notas): o retângulo é a posição e `width`/`height`;
// os dados são parâmetros do componente, portanto a ida e volta JSON do documento, o desfazer e o EVLM reutilizam os mesmos caminhos.
// Os nomes dos parâmetros são os da linguagem EVLM (`f_nom`, `S_base`, `V_base`), para o texto e o componente coincidirem.
import {BASE_PHASES, BASE_DEFAULTS, parsePinValue, formatPinValue, SEP_REGION_TYPE, SEP_REGION_PREFIX, REGION_MODES, REGION_DRAWINGS, REGION_REPRESENTATIONS, REGION_ANALYSES, UNITS, INIT_MODES, MIN_SIZE, REGION_DEFAULTS, normalizeRegion, checkRegionSettings, FLOW_DEFAULTS, FLOW_METHODS, RMS_DEFAULTS, RMS_METHODS, RMS_SYNC_MODELS} from './regions.js?v=1.1.183';
import {regionMessage} from './region-messages.js?v=1.1.183';
import {parseConversion, formatConversion} from './region-conversions.js?v=1.1.183';
import {parseInverters, formatInverters, parseOltcs, formatOltcs, parseRelays, formatRelays, parseSvcs, formatSvcs, parseLoadFreq, formatLoadFreq} from './region-rms-text.js?v=1.1.183';

const union = (o) => [...new Set(Object.values(o).flat())];
const jsonList = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) && v.every((x) => typeof x === 'string'); } catch { return false; } };
const jsonObj = (s) => { if (s === '') return true; try { const v = JSON.parse(s); return v !== null && typeof v === 'object' && !Array.isArray(v); } catch { return false; } };
const MAX = 10_000_000;

const SWEEP = Object.freeze({analysis: ['power-flow'], flow_method: ['sweep']});
export const SEP_REGION_PARAMS = Object.freeze({
  label: {type: 'string', default: ''},   // texto do cabeçalho (não `name`: na EVLM `name` é o identificador da linha)
  width: {type: 'number', min: MIN_SIZE.w, max: MAX, default: 480},
  height: {type: 'number', min: MIN_SIZE.h, max: MAX, default: 320},
  mode: {type: 'enum', options: REGION_MODES, default: REGION_DEFAULTS.mode},
  drawing: {type: 'enum', options: REGION_DRAWINGS, default: REGION_DEFAULTS.drawing},
  representation: {type: 'enum', options: union(REGION_REPRESENTATIONS), default: REGION_DEFAULTS.representation},
  analysis: {type: 'enum', options: union(REGION_ANALYSES), default: REGION_DEFAULTS.analysis},
  flow_method: {type: 'enum', options: FLOW_METHODS, default: FLOW_DEFAULTS.method, since: true, when: {analysis: ['power-flow']}},
  rms_method: {type: 'enum', options: RMS_METHODS, default: RMS_DEFAULTS.method, since: true, when: {analysis: ['rms-dynamics']}},
  rms_sync_model: {type: 'enum', options: RMS_SYNC_MODELS, default: RMS_DEFAULTS.syncModel, since: true, when: {analysis: ['rms-dynamics']}},
  rms_step: {type: 'number', min: 1e-5, max: 1, default: RMS_DEFAULTS.step, unit: 's', since: true, when: {analysis: ['rms-dynamics'], rms_method: ['trapezoidal']}},
  rms_t_stop: {type: 'number', min: 1e-3, max: 1e5, default: RMS_DEFAULTS.tStop, unit: 's', since: true, when: {analysis: ['rms-dynamics']}},
  // proteção, carga com frequência e compensadores da RMS (docs/SEP-RMS-ANATEM.md): uma linha por item, ver region-rms-text.js
  rms_relays: {type: 'string', default: '', multiline: true, since: true, when: {analysis: ['rms-dynamics']}},
  rms_reference: {type: 'string', default: '', since: true, when: {analysis: ['rms-dynamics']}},
  rms_angle_ref: {type: 'string', default: '', since: true, when: {analysis: ['rms-dynamics']}},
  rms_inverters: {type: 'string', default: '', multiline: true, since: true, when: {analysis: ['rms-dynamics']}},
  rms_control_dt: {type: 'number', default: 0, min: 0, max: 1, since: true, when: {analysis: ['rms-dynamics']}},
  rms_oltcs: {type: 'string', default: '', multiline: true, since: true, when: {analysis: ['rms-dynamics']}},
  rms_svcs: {type: 'string', default: '', multiline: true, since: true, when: {analysis: ['rms-dynamics']}},
  rms_load_kpf: {type: 'number', min: -100, max: 100, default: 0, since: true, when: {analysis: ['rms-dynamics']}},
  rms_load_kqf: {type: 'number', min: -100, max: 100, default: 0, since: true, when: {analysis: ['rms-dynamics']}},
  rms_load_freq_loads: {type: 'string', default: '', multiline: true, since: true, when: {analysis: ['rms-dynamics']}},
  flow_tolerance: {type: 'number', min: 1e-12, max: 1e-2, default: FLOW_DEFAULTS.tolerance, unit: 'pu', since: true, when: SWEEP},
  flow_iterations: {type: 'integer', min: 1, max: 10000, default: FLOW_DEFAULTS.maxIter, since: true, when: SWEEP},
  f_nom: {type: 'number', min: 1e-3, max: 1e4, default: REGION_DEFAULTS.fNom, unit: 'Hz'},
  S_base: {type: 'number', min: 1e-3, max: 1e15, default: REGION_DEFAULTS.Sbase, unit: 'VA'},
  V_base: {type: 'number', min: 0, max: 1e9, default: 0, unit: 'V'},   // 0 = sem tensão-base inicial
  unit_power: {type: 'enum', options: UNITS.power, default: REGION_DEFAULTS.units.power},
  unit_voltage: {type: 'enum', options: UNITS.voltage, default: REGION_DEFAULTS.units.voltage},
  unit_impedance: {type: 'enum', options: UNITS.impedance, default: REGION_DEFAULTS.units.impedance},
  init: {type: 'enum', options: INIT_MODES, default: REGION_DEFAULTS.init},
  show_flow: {type: 'boolean', default: false},
  show_flow_buses: {type: 'boolean', default: true},
  show_flow_branches: {type: 'boolean', default: true},
  collapsed: {type: 'boolean', default: false},
  members: {type: 'string', default: '[]', hidden: true, validate: jsonList},   // ids dos componentes da região (JSON); associação explícita
  extra: {type: 'string', default: '', hidden: true, validate: jsonObj},        // dados exclusivos de outros modos (JSON)
  // bases (Etapa B2): cada barra é nomeada por um pino `Comp.pino`; editados pelo painel "Bases e zonas" do FastSim (B3), pelo texto EVLM e pelo arquivo
  phases: {type: 'enum', options: BASE_PHASES, default: BASE_DEFAULTS.phases, hidden: true},                 // trifásico (potência total, tensão de linha) ou monofásico
  anchor: {type: 'string', default: BASE_DEFAULTS.anchor, hidden: true},                                      // pino da barra inicial; a tensão dela é `V_base`
  bases: {type: 'string', default: '[]', hidden: true, validate: jsonList},                                   // bases manuais: JSON ['Comp.pino=Vb', ...]
  conversions: {type: 'string', default: '[]', hidden: true, validate: jsonList},                              // origem das conversões para pu: JSON ['Comp.param=0.05pu@Sb/Vb', ...]
  base_decisions: {type: 'string', default: '[]', hidden: true, validate: jsonList},                          // decisões explícitas por zona: JSON ['Comp.pino=Vb', ...]
});

/**
 * Valores padrão do componente para um modo: a representação e a análise omitidas seguem o modo (EMT não herda sequência positiva nem fluxo de
 * potência). Os padrões do descritor valem para o modo padrão (estacionário). Mesmo critério de `normalizeRegion`.
 */
export function regionParamDefaults(mode = REGION_DEFAULTS.mode) {
  const m = REGION_MODES.includes(mode) ? mode : REGION_DEFAULTS.mode, first = (list, preferred) => (list.includes(preferred) ? preferred : list[0]);
  return {
    ...Object.fromEntries(Object.entries(SEP_REGION_PARAMS).map(([k, s]) => [k, s.default])),
    mode: m, representation: first(REGION_REPRESENTATIONS[m], REGION_DEFAULTS.representation), analysis: first(REGION_ANALYSES[m], REGION_DEFAULTS.analysis),
  };
}

const parseJson = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
/** Modo a que uma análise pertence (cada análise vale em um só modo): diz de que modo vêm a representação e a análise ainda não trocadas. */
export const modeOfAnalysis = (a) => REGION_MODES.find((m) => REGION_ANALYSES[m].includes(a)) ?? 'steady';
const firstValid = (list, saved, current) => (list.includes(saved) ? saved : list.includes(current) ? current : list[0]);

/**
 * Trocar o modo no inspetor: a representação e a análise do modo novo são as que ele tinha ao ser deixado (`extra.<modo>`), ou as atuais se
 * valem nele, ou as primeiras do modo. Só os campos visíveis; `finalize` guarda os do modo deixado.
 */
function derive(params, changed) {
  // o curto-circuito só existe por fase: escolher a análise leva a representação para ABC
  if (changed === 'analysis' && params.analysis === 'short-circuit' && !['abc', '012'].includes(params.representation)) return {set: {representation: 'abc'}};
  if (changed !== 'mode') return {};
  const from = modeOfAnalysis(params.analysis);
  if (from === params.mode) return {};
  const saved = parseJson(params.extra, {})[params.mode] ?? {};
  return {set: {representation: firstValid(REGION_REPRESENTATIONS[params.mode], saved.representation, params.representation), analysis: firstValid(REGION_ANALYSES[params.mode], saved.analysis, params.analysis)}};
}
/** Ao aplicar uma troca de modo, a representação e a análise do modo deixado vão para `extra.<modo>` (nada é descartado). */
function finalize(before, changes) {
  if (changes.mode === undefined || changes.mode === before.mode) return {};
  const extra = parseJson(before.extra, {});
  const kept = extra[before.mode];   // outras propriedades já guardadas para o modo deixado não se perdem
  extra[before.mode] = {...(kept && typeof kept === 'object' ? kept : {}), representation: before.representation, analysis: before.analysis};
  return {extra: JSON.stringify(extra)};
}
/** Regras entre campos: combinação modo, representação e análise, frequência e potência-base (mensagem no idioma da página). */
function check(params) {
  const lang = globalThis.document?.documentElement?.lang || 'pt-BR';
  const probe = {id: 'region', mode: params.mode, representation: params.representation, analysis: params.analysis, fNom: params.f_nom, Sbase: params.S_base, Vbase: params.V_base || null};
  const field = {'region-fnom-invalid': 'f_nom', 'region-sbase-invalid': 'S_base', 'region-vbase-invalid': 'V_base', 'region-analysis-incompatible': 'analysis'};
  const text = [['rms_relays', 'relays', parseRelays(params.rms_relays).errors], ['rms_svcs', 'svcs', parseSvcs(params.rms_svcs).errors], ['rms_oltcs', 'oltcs', parseOltcs(params.rms_oltcs).errors], ['rms_inverters', 'inverters', parseInverters(params.rms_inverters).errors], ['rms_load_freq_loads', 'loadfreq', parseLoadFreq(params.rms_load_freq_loads).errors]].find(([, , e]) => e.length);
  if (params.analysis === 'rms-dynamics' && text) return {param: text[0], message: regionMessage({code: 'region-rms-text-invalid', severity: 'error', id: 'region', what: text[1], line: text[2][0].line, reason: text[2][0].reason}, lang)};
  const d = checkRegionSettings(probe).find((x) => x.severity === 'error');
  return d ? {param: field[d.code] ?? 'representation', message: regionMessage(d, lang)} : null;
}

export const sepRegionDescriptor = Object.freeze({
  prefix: SEP_REGION_PREFIX, label: 'SEP region', region: true, hiddenByDefault: true, status: 'region', ports: [], params: SEP_REGION_PARAMS, derive, finalize, check,
});

/** Componente do documento -> região normalizada `{region, diagnostics}` (o retângulo vem da posição e de width/height). */
export function regionFromComponent(c) {
  const p = c.params ?? {};
  const members = (() => { try { return JSON.parse(p.members ?? '[]'); } catch { return []; } })();
  const extra = (() => { try { return p.extra ? JSON.parse(p.extra) : undefined; } catch { return undefined; } })();
  const entries = (text) => { let l = []; try { l = JSON.parse(text ?? '[]'); } catch { l = []; } return Array.isArray(l) ? l.map((t) => parsePinValue(t) ?? {pin: String(t), Vb: NaN}) : []; };
  const base = {phases: p.phases, anchor: p.anchor ?? '', points: entries(p.bases), decisions: entries(p.base_decisions)};
  const conversions = (() => { let l = []; try { l = JSON.parse(p.conversions ?? '[]'); } catch { l = []; } return Array.isArray(l) ? l.map((t) => parseConversion(t) ?? {component: String(t), param: '', value: NaN}) : []; })();
  return normalizeRegion({
    id: c.id, name: p.label, rect: {x: c.position.x, y: c.position.y, w: p.width, h: p.height}, mode: p.mode, drawing: p.drawing, representation: p.representation,
    analysis: p.analysis, fNom: p.f_nom, Sbase: p.S_base, Vbase: p.V_base ? p.V_base : null,
    units: {power: p.unit_power, voltage: p.unit_voltage, impedance: p.unit_impedance}, init: p.init,
    showFlow: {enabled: p.show_flow, buses: p.show_flow_buses, branches: p.show_flow_branches}, collapsed: p.collapsed, members, extra, base, conversions,
    solver: {method: p.flow_method, tolerance: p.flow_tolerance, maxIter: p.flow_iterations},
    rms: {method: p.rms_method, syncModel: p.rms_sync_model, step: p.rms_step, tStop: p.rms_t_stop, relays: parseRelays(p.rms_relays).list, svcs: parseSvcs(p.rms_svcs).list, oltcs: parseOltcs(p.rms_oltcs).list, inverters: parseInverters(p.rms_inverters).list, controlDt: p.rms_control_dt, reference: p.rms_reference, angleRef: p.rms_angle_ref,
      loadFreq: {...(p.rms_load_kpf ? {kpf: p.rms_load_kpf} : {}), ...(p.rms_load_kqf ? {kqf: p.rms_load_kqf} : {}), ...(Object.keys(parseLoadFreq(p.rms_load_freq_loads).loads).length ? {loads: parseLoadFreq(p.rms_load_freq_loads).loads} : {})}},
  });
}

/** Região -> `{type, position, params}` para `addComponent`/`setParam` (inverso de `regionFromComponent`). */
export function componentFromRegion(r) {
  return {
    type: SEP_REGION_TYPE, position: {x: r.rect.x, y: r.rect.y},
    params: {label: r.name, width: r.rect.w, height: r.rect.h, mode: r.mode, drawing: r.drawing, representation: r.representation, analysis: r.analysis, flow_method: r.solver?.method ?? FLOW_DEFAULTS.method, flow_tolerance: r.solver?.tolerance ?? FLOW_DEFAULTS.tolerance, rms_relays: formatRelays(r.rms?.relays), rms_svcs: formatSvcs(r.rms?.svcs), rms_oltcs: formatOltcs(r.rms?.oltcs), rms_inverters: formatInverters(r.rms?.inverters), rms_control_dt: r.rms?.controlDt ?? 0, rms_reference: r.rms?.reference ?? '', rms_angle_ref: r.rms?.angleRef ?? '', rms_load_kpf: r.rms?.loadFreq?.kpf ?? 0, rms_load_kqf: r.rms?.loadFreq?.kqf ?? 0, rms_load_freq_loads: formatLoadFreq(r.rms?.loadFreq?.loads), flow_iterations: r.solver?.maxIter ?? FLOW_DEFAULTS.maxIter, rms_method: r.rms?.method ?? RMS_DEFAULTS.method, rms_step: r.rms?.step ?? RMS_DEFAULTS.step, rms_t_stop: r.rms?.tStop ?? RMS_DEFAULTS.tStop, f_nom: r.fNom, S_base: r.Sbase,
      V_base: r.Vbase ?? 0, unit_power: r.units.power, unit_voltage: r.units.voltage, unit_impedance: r.units.impedance, init: r.init,
      show_flow: r.showFlow.enabled, show_flow_buses: r.showFlow.buses, show_flow_branches: r.showFlow.branches, collapsed: r.collapsed,
      members: JSON.stringify(r.members), extra: r.extra ? JSON.stringify(r.extra) : '',
      phases: r.base?.phases ?? BASE_DEFAULTS.phases, anchor: r.base?.anchor ?? '', bases: JSON.stringify((r.base?.points ?? []).map(formatPinValue)), base_decisions: JSON.stringify((r.base?.decisions ?? []).map(formatPinValue)),
      conversions: JSON.stringify((r.conversions ?? []).map(formatConversion))},
  };
}

/** Regiões de um estado do documento (na ordem dos componentes; a última fica por cima) com os diagnósticos de todas. */
export function regionsOfState(state) {
  const regions = [], diagnostics = [];
  for (const c of state.components) {
    if (c.type !== SEP_REGION_TYPE) continue;
    const r = regionFromComponent(c);
    diagnostics.push(...r.diagnostics);
    if (r.region) regions.push(r.region);
  }
  return {regions, diagnostics};
}
