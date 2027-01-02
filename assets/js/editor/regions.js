// Núcleo puro da Região SEP no Canvas (Etapa A da proposta docs/evlm/PROPOSTA-REGIAO-SEP.md). Sem DOM, sem motor numérico.
// Modelo da região (retângulo + configurações + membros explícitos por id), geometria, contexto ativo pela última interação,
// destino de arraste e catálogo da categoria SEP. A persistência (A2) e a interface (A3/A4) consomem este módulo.
// Os códigos de diagnóstico são estáveis e independentes do idioma; a interface os traduz.

/** Tipo do componente-artefato que carrega a região no documento (sem portas, como desenhos e notas). */
export const SEP_REGION_TYPE = 'sep_region';
export const SEP_REGION_PREFIX = 'SEP';

export const REGION_MODES = Object.freeze(['emt', 'steady', 'rms']);
export const REGION_REPRESENTATIONS = Object.freeze({emt: ['single', 'abc'], steady: ['single', 'positive', 'abc', '012'], rms: ['positive']});
export const REGION_ANALYSES = Object.freeze({emt: ['transient'], steady: ['steady-state', 'power-flow', 'short-circuit'], rms: ['rms-dynamics']});
/** Análises que já têm solucionador no motor puro (docs/SEP-REGION-ADAPTER.md); as demais são válidas no modelo, mas ainda indisponíveis. */
export const AVAILABLE_ANALYSES = Object.freeze(['power-flow', 'short-circuit', 'rms-dynamics']);
export const UNITS = Object.freeze({power: ['VA', 'kVA', 'MVA', 'pu'], voltage: ['V', 'kV', 'pu'], impedance: ['ohm', 'pu']});
/** Método do fluxo de potência: Newton ou varredura radial (docs/SEP-RADIAL-SWEEP.md), com tolerância em pu e limite de iterações. */
export const FLOW_METHODS = Object.freeze(['newton', 'sweep']);
export const FLOW_DEFAULTS = Object.freeze({method: 'newton', tolerance: 1e-9, maxIter: 100});
/** Dinâmica RMS (docs/SEP-RMS-CANVAS.md): integração por Tustin implícito (passo fixo `step`, s) ou ode45, e duração `tStop` (s). */
export const RMS_METHODS = Object.freeze(['trapezoidal', 'ode45']);
export const RMS_SYNC_MODELS = Object.freeze(['transient', 'classic']);   // síncrona de campo: 3ª ordem (queda de fluxo + Xq) ou clássico (fluxo constante)
export const RMS_DEFAULTS = Object.freeze({method: 'trapezoidal', step: 0.005, tStop: 5, syncModel: 'transient'});
export const INIT_MODES = Object.freeze(['existing', 'steady-state']);
export const MIN_SIZE = Object.freeze({w: 120, h: 80});
export const GRID = 10;

/** Desenho da região (plano 4.3): `uni` (unifilar, portas agrupadas; padrão) ou `conv` (multifilar, um pino por condutor). Independe da representação elétrica e da análise. */
export const REGION_DRAWINGS = Object.freeze(['uni', 'conv']);

export const REGION_DEFAULTS = Object.freeze({
  name: '', mode: 'steady', drawing: 'uni', representation: 'positive', analysis: 'power-flow', fNom: 60, Sbase: 100e6, Vbase: null,
  units: Object.freeze({power: 'MVA', voltage: 'kV', impedance: 'pu'}), init: 'existing',
  showFlow: Object.freeze({enabled: false, buses: true, branches: true}), voltageColors: true, collapsed: false,
});

/** Dados de base da região (Etapa B2): fases, barra inicial (`anchor`, com `Vbase`), bases manuais e decisões explícitas. Cada barra é nomeada por um PINO (`Comp.pino`). */
export const BASE_PHASES = Object.freeze(['three', 'single']);
export const BASE_DEFAULTS = Object.freeze({phases: 'three', anchor: '', points: Object.freeze([]), decisions: Object.freeze([])});
const PIN_RE = /^[A-Za-z][A-Za-z0-9_]*\.[A-Za-z][A-Za-z0-9_]*$/;
/** `'TR1.a=69000'` -> `{pin: 'TR1.a', Vb: 69000}` (ou null se o texto não tem essa forma). */
export function parsePinValue(text) {
  const m = /^\s*([^=\s]+)\s*=\s*(\S+)\s*$/.exec(String(text ?? ''));
  return m ? {pin: m[1], Vb: Number(m[2])} : null;
}
export const formatPinValue = ({pin, Vb}) => `${pin}=${Vb}`;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = Number.isSafeInteger;
const diag = (code, severity, details = {}) => ({code, severity, ...details});

// ---------- modelo ----------

/**
 * Valida e completa uma região. Não lança: devolve `{region, diagnostics}`; `region` é null quando a geometria ou o id são inválidos.
 * Dados desconhecidos de modos não escolhidos (`extra`) são preservados sem interpretação.
 */
export function normalizeRegion(raw) {
  const diagnostics = [];
  if (!isObj(raw)) return {region: null, diagnostics: [diag('region-invalid', 'error')]};
  const id = raw.id;
  if (typeof id !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(id) || id.includes('__')) return {region: null, diagnostics: [diag('region-id-invalid', 'error', {id})]};
  const r = raw.rect;
  if (!isObj(r) || ![r.x, r.y, r.w, r.h].every(isInt)) return {region: null, diagnostics: [diag('region-rect-invalid', 'error', {id})]};
  if (r.w < MIN_SIZE.w || r.h < MIN_SIZE.h) return {region: null, diagnostics: [diag('region-too-small', 'error', {id, min: MIN_SIZE})]};
  const pick = (v, list, fallback, code) => { if (v === undefined) return fallback; if (list.includes(v)) return v; diagnostics.push(diag(code, 'error', {id, value: v})); return fallback; };
  const mode = pick(raw.mode, REGION_MODES, REGION_DEFAULTS.mode, 'region-mode-invalid');
  const representation = pick(raw.representation, REGION_REPRESENTATIONS[mode], REGION_REPRESENTATIONS[mode].includes(REGION_DEFAULTS.representation) ? REGION_DEFAULTS.representation : REGION_REPRESENTATIONS[mode][0], 'region-representation-incompatible');
  const analysis = pick(raw.analysis, REGION_ANALYSES[mode], REGION_ANALYSES[mode].includes(REGION_DEFAULTS.analysis) ? REGION_DEFAULTS.analysis : REGION_ANALYSES[mode][0], 'region-analysis-incompatible');
  // fNom e Sbase são obrigatórios e positivos (null é inválido); só Vbase pode ser null (sem tensão-base inicial)
  const num = (v, fallback, code, {nullable = false} = {}) => { if (v === undefined) return fallback; if (v === null && nullable) return null; if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v; diagnostics.push(diag(code, 'error', {id, value: v})); return fallback; };
  const units = {};
  for (const k of Object.keys(UNITS)) units[k] = pick(raw.units?.[k], UNITS[k], REGION_DEFAULTS.units[k], 'region-unit-invalid');
  const members = [...new Set(Array.isArray(raw.members) ? raw.members.filter((m) => typeof m === 'string') : [])].sort();
  const flow = isObj(raw.showFlow) ? raw.showFlow : {};
  // base: só entra na região quando difere do padrão (arquivos antigos ficam idênticos)
  const rawBase = isObj(raw.base) ? raw.base : {}, base = {phases: pick(rawBase.phases, BASE_PHASES, BASE_DEFAULTS.phases, 'region-phases-invalid'), anchor: '', points: [], decisions: []};
  const pinOk = (pin, what) => { if (typeof pin === 'string' && PIN_RE.test(pin)) return true; diagnostics.push(diag('region-base-pin-invalid', 'error', {id, pin, field: what})); return false; };
  if (rawBase.anchor !== undefined && rawBase.anchor !== '') { if (pinOk(rawBase.anchor, 'anchor')) base.anchor = rawBase.anchor; }
  for (const [field, key] of [['bases', 'points'], ['decisions', 'decisions']]) {
    const seen = new Set();
    for (const e of Array.isArray(rawBase[key]) ? rawBase[key] : []) {
      if (!isObj(e) || !pinOk(e.pin, field)) continue;
      if (!(typeof e.Vb === 'number' && Number.isFinite(e.Vb) && e.Vb > 0)) { diagnostics.push(diag('region-base-value-invalid', 'error', {id, pin: e.pin, value: e.Vb, field})); continue; }
      if (seen.has(e.pin)) { diagnostics.push(diag('region-base-duplicate', 'error', {id, pin: e.pin, field})); continue; }
      seen.add(e.pin); base[key].push({pin: e.pin, Vb: e.Vb});
    }
    base[key].sort((a, b) => (a.pin < b.pin ? -1 : a.pin > b.pin ? 1 : 0));
  }
  // conversões para pu (Etapa B4): origem de parâmetros de membros dados em pu ou %; entradas `{component, param, value, unit, Sb, Vb}`
  const conversions = [], seenConv = new Set(), posNum = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  for (const e of Array.isArray(raw.conversions) ? raw.conversions : []) {
    const ref = isObj(e) ? `${e.component}.${e.param}` : String(e);
    if (!isObj(e) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(String(e.component)) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(String(e.param)) || !['pu', '%'].includes(e.unit) || !posNum(e.value) || !posNum(e.Sb) || !posNum(e.Vb)) {
      diagnostics.push(diag('region-conversion-invalid', 'error', {id, entry: ref})); continue;
    }
    if (seenConv.has(ref)) { diagnostics.push(diag('region-conversion-duplicate', 'error', {id, entry: ref})); continue; }
    seenConv.add(ref); conversions.push({component: e.component, param: e.param, value: e.value, unit: e.unit, Sb: e.Sb, Vb: e.Vb});
  }
  conversions.sort((a, b) => { const x = `${a.component}.${a.param}`, y = `${b.component}.${b.param}`; return x < y ? -1 : x > y ? 1 : 0; });
  const region = {
    id, name: typeof raw.name === 'string' ? raw.name : REGION_DEFAULTS.name, rect: {x: r.x, y: r.y, w: r.w, h: r.h},
    mode, drawing: pick(raw.drawing, REGION_DRAWINGS, REGION_DEFAULTS.drawing, 'region-drawing-invalid'), representation, analysis, fNom: num(raw.fNom, REGION_DEFAULTS.fNom, 'region-fnom-invalid'),
    Sbase: num(raw.Sbase, REGION_DEFAULTS.Sbase, 'region-sbase-invalid'), Vbase: raw.Vbase === undefined ? null : num(raw.Vbase, null, 'region-vbase-invalid', {nullable: true}),
    units, init: pick(raw.init, INIT_MODES, REGION_DEFAULTS.init, 'region-init-invalid'),
    showFlow: {enabled: flow.enabled === true, buses: flow.buses !== false, branches: flow.branches !== false}, voltageColors: raw.voltageColors !== false,
    collapsed: raw.collapsed === true, members,
  };
  // método do fluxo: como a base, só entra na região quando difere do padrão
  const rawSolver = isObj(raw.solver) ? raw.solver : {}, solver = {method: pick(rawSolver.method, FLOW_METHODS, FLOW_DEFAULTS.method, 'region-method-invalid'), tolerance: num(rawSolver.tolerance, FLOW_DEFAULTS.tolerance, 'region-tolerance-invalid'), maxIter: num(rawSolver.maxIter, FLOW_DEFAULTS.maxIter, 'region-iterations-invalid')};
  if (!isInt(solver.maxIter)) { diagnostics.push(diag('region-iterations-invalid', 'error', {id, value: solver.maxIter})); solver.maxIter = FLOW_DEFAULTS.maxIter; }
  if (Object.keys(FLOW_DEFAULTS).some((k) => solver[k] !== FLOW_DEFAULTS[k])) region.solver = solver;
  const rawRms = isObj(raw.rms) ? raw.rms : {}, rms = {method: pick(rawRms.method, RMS_METHODS, RMS_DEFAULTS.method, 'region-rms-method-invalid'), syncModel: pick(rawRms.syncModel, RMS_SYNC_MODELS, RMS_DEFAULTS.syncModel, 'region-rms-sync-model-invalid'), step: num(rawRms.step, RMS_DEFAULTS.step, 'region-rms-step-invalid'), tStop: num(rawRms.tStop, RMS_DEFAULTS.tStop, 'region-rms-tstop-invalid')};
  if (!(rms.step > 0)) { diagnostics.push(diag('region-rms-step-invalid', 'error', {id, value: rms.step})); rms.step = RMS_DEFAULTS.step; }
  if (!(rms.tStop > 0)) { diagnostics.push(diag('region-rms-tstop-invalid', 'error', {id, value: rms.tStop})); rms.tStop = RMS_DEFAULTS.tStop; }
  // relés de proteção da RMS (docs/SEP-RMS-ANATEM.md): a lista é validada pelo solucionador, que diz o motivo; aqui só se guardam objetos simples
  if (Array.isArray(rawRms.relays) && rawRms.relays.length) rms.relays = rawRms.relays.filter(isObj).map((o) => JSON.parse(JSON.stringify(o)));
  // cargas que seguem a frequência (kpf, kqf; por carga em `loads`): só números finitos
  if (isObj(rawRms.loadFreq)) {
    const fin = (v) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : undefined), pair = (o) => Object.fromEntries(['kpf', 'kqf'].map((k) => [k, fin(o?.[k])]).filter(([, v]) => v !== undefined));
    const lf = pair(rawRms.loadFreq), per = isObj(rawRms.loadFreq.loads) ? Object.fromEntries(Object.entries(rawRms.loadFreq.loads).filter(([, v]) => isObj(v)).map(([k, v]) => [k, pair(v)])) : {};
    if (Object.keys(lf).length || Object.keys(per).length) rms.loadFreq = {...lf, ...(Object.keys(per).length ? {loads: per} : {})};
  }
  // fontes shunt comandadas e período do controlador (docs/SEP-RMS-INVERTER.md)
  if (Array.isArray(rawRms.inverters) && rawRms.inverters.length) rms.inverters = rawRms.inverters.filter(isObj).map((o) => JSON.parse(JSON.stringify(o)));
  if (rawRms.controlDt !== undefined && rawRms.controlDt !== '' && Number(rawRms.controlDt) > 0) rms.controlDt = Number(rawRms.controlDt);
  if (Array.isArray(rawRms.oltcs) && rawRms.oltcs.length) rms.oltcs = rawRms.oltcs.filter(isObj).map((o) => JSON.parse(JSON.stringify(o)));   // comutadores de tap (docs/SEP-RMS-ANATEM.md)
  if (Array.isArray(rawRms.svcs) && rawRms.svcs.length) rms.svcs = rawRms.svcs.filter(isObj).map((o) => JSON.parse(JSON.stringify(o)));   // compensadores estáticos (docs/SEP-RMS-ANATEM.md)
  // máquina de referência do fluxo inicial (sem barra infinita) e referência dos ângulos ('coi' ou id de máquina): só textos (docs/SEP-RMS-ANATEM.md)
  for (const [k, key] of [['reference', 'reference'], ['angleRef', 'angleRef']]) if (typeof rawRms[k] === 'string' && rawRms[k].trim()) rms[key] = rawRms[k].trim();
  if (rms.relays || rms.loadFreq || rms.svcs || rms.oltcs || rms.inverters || rms.controlDt || rms.reference || rms.angleRef || Object.keys(RMS_DEFAULTS).some((k) => rms[k] !== RMS_DEFAULTS[k])) region.rms = rms;
  if (conversions.length) region.conversions = conversions;
  if (base.phases !== BASE_DEFAULTS.phases || base.anchor || base.points.length || base.decisions.length) region.base = base;
  if (isObj(raw.extra)) region.extra = structuredClone(raw.extra);   // dados exclusivos de outros modos: nunca descartados
  return {region, diagnostics};
}

/** Combinação modo, representação e análise: diagnósticos de bloqueio ou aviso. Não altera a região. */
export function checkRegionSettings(region) {
  const out = [];
  const positive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (!positive(region.fNom)) out.push(diag('region-fnom-invalid', 'error', {id: region.id, value: region.fNom}));
  if (!positive(region.Sbase)) out.push(diag('region-sbase-invalid', 'error', {id: region.id, value: region.Sbase}));
  if (region.Vbase !== null && region.Vbase !== undefined && !positive(region.Vbase)) out.push(diag('region-vbase-invalid', 'error', {id: region.id, value: region.Vbase}));
  if (!REGION_REPRESENTATIONS[region.mode]?.includes(region.representation)) out.push(diag('region-representation-incompatible', 'error', {id: region.id, mode: region.mode, representation: region.representation}));
  if (!REGION_ANALYSES[region.mode]?.includes(region.analysis)) out.push(diag('region-analysis-incompatible', 'error', {id: region.id, mode: region.mode, analysis: region.analysis}));
  // um fluxo equilibrado em sequência positiva não representa uma falta fase-terra (proposta, seção 3)
  if (region.analysis === 'short-circuit' && !['abc', '012'].includes(region.representation)) out.push(diag('region-fault-needs-abc-012', 'error', {id: region.id}));
  if (!AVAILABLE_ANALYSES.includes(region.analysis) && out.length === 0) out.push(diag('analysis-unavailable', 'warning', {id: region.id, analysis: region.analysis}));
  return out;
}

/** Nome do modo do adaptador puro (`compileSepRegion`) ou null quando o modo ainda não é suportado (EMT é o FastSim convencional). */
export function adapterMode(region) {
  if (region.mode === 'rms') return 'rms';
  if (region.mode !== 'steady') return null;
  return region.analysis === 'power-flow' ? 'flow' : 'linear';
}

/**
 * Troca de modo: aplica somente se o conjunto é válido; preserva os dados dos demais modos em `extra.<modo>` (nada é descartado).
 * `patch` pode trazer mode, representation e analysis; omitidos tomam o primeiro valor compatível.
 */
export function changeMode(region, patch) {
  const mode = patch.mode ?? region.mode;
  // ao voltar a um modo já usado, restaura a representação e a análise que ele tinha ao ser deixado (`extra.<modo>`)
  const saved = mode !== region.mode ? region.extra?.[mode] : null;
  const pickFor = (key, list, patchValue) => patchValue ?? (list.includes(saved?.[key]) ? saved[key] : list.includes(region[key]) ? region[key] : list[0]);
  const representation = pickFor('representation', REGION_REPRESENTATIONS[mode], patch.representation);
  const analysis = pickFor('analysis', REGION_ANALYSES[mode], patch.analysis);
  const next = {...region, mode, representation, analysis};
  const issues = checkRegionSettings(next).filter((d) => d.severity === 'error');
  if (issues.length) return {region, diagnostics: issues};
  const extra = structuredClone(region.extra ?? {});
  if (mode !== region.mode) extra[region.mode] = {...(extra[region.mode] ?? {}), representation: region.representation, analysis: region.analysis};
  if (Object.keys(extra).length) next.extra = extra;
  return {region: next, diagnostics: checkRegionSettings(next)};
}

// ---------- geometria ----------

export const rectOf = (region) => region.rect;
export const containsPoint = (rect, p) => p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
export const rectsOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const rectInside = (inner, outer) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
const snap = (v) => Math.round(v / GRID) * GRID;

/** Regiões sob o ponto, da mais alta (última na ordem do documento) à mais baixa. */
export function regionsAt(regions, p) {
  return regions.filter((r) => containsPoint(r.rect, p)).reverse().map((r) => r.id);
}

/** Cabeçalho da região: faixa superior onde ficam nome e resumo; clicar nele abre as propriedades. */
export const HEADER_HEIGHT = 30;
export const headerRect = (region) => ({x: region.rect.x, y: region.rect.y, w: region.rect.w, h: Math.min(HEADER_HEIGHT, region.rect.h)});

/**
 * A região só reage ao clique no cabeçalho ou na borda (faixa de `tol` ao redor do contorno); o interior é fundo comum do Canvas.
 * `rect` em coordenadas do documento.
 */
export function regionFrameHit(rect, p, tol = GRID) {
  if (p.x < rect.x - tol || p.x > rect.x + rect.w + tol || p.y < rect.y - tol || p.y > rect.y + rect.h + tol) return false;
  if (p.y <= rect.y + Math.min(HEADER_HEIGHT, rect.h)) return true;
  const inner = {x: rect.x + tol, y: rect.y + tol, w: rect.w - 2 * tol, h: rect.h - 2 * tol};
  return !(inner.w > 0 && inner.h > 0 && containsPoint(inner, p));
}

export const HANDLES = Object.freeze(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']);
/** Redimensiona pela alça, em coordenadas da grade. Mover a borda NÃO transfere componentes: `members` é preservado. */
export function resizeRegion(region, handle, dx, dy) {
  if (!HANDLES.includes(handle)) return {region, diagnostics: [diag('resize-handle-invalid', 'error', {handle})]};
  let {x, y, w, h} = region.rect;
  if (handle.includes('e')) w = snap(w + dx);
  if (handle.includes('s')) h = snap(h + dy);
  if (handle.includes('w')) { const nx = snap(x + dx), right = x + w; x = Math.min(nx, right - MIN_SIZE.w); w = right - x; }
  if (handle.includes('n')) { const ny = snap(y + dy), bottom = y + h; y = Math.min(ny, bottom - MIN_SIZE.h); h = bottom - y; }
  w = Math.max(w, MIN_SIZE.w); h = Math.max(h, MIN_SIZE.h);
  return {region: {...region, rect: {x, y, w, h}}, diagnostics: []};
}

/** Move a região e devolve o deslocamento a aplicar aos membros (o chamador move os componentes pelo seu comando). */
export function moveRegion(region, dx, dy) {
  const ddx = snap(dx), ddy = snap(dy);
  return {region: {...region, rect: {...region.rect, x: region.rect.x + ddx, y: region.rect.y + ddy}}, delta: {x: ddx, y: ddy}, moved: [...region.members]};
}

// ---------- conjunto de regiões ----------

/**
 * Valida o conjunto: ids únicos, sem aninhamento (primeira versão), cada componente em no máximo uma região, membros existentes.
 * Sobreposição parcial é permitida (destino ambíguo é resolvido em `resolveDropTarget`), aninhamento total não.
 */
export function validateRegionSet(regions, componentIds = null) {
  const out = [], seen = new Set(), owner = new Map(), ids = componentIds ? new Set(componentIds) : null;
  for (const r of regions) {
    if (seen.has(r.id)) out.push(diag('region-id-duplicate', 'error', {id: r.id})); seen.add(r.id);
    for (const m of r.members) {
      if (owner.has(m) && owner.get(m) !== r.id) out.push(diag('member-in-two-regions', 'error', {component: m, regions: [owner.get(m), r.id]})); else owner.set(m, r.id);
      if (ids && !ids.has(m)) out.push(diag('member-unknown', 'error', {region: r.id, component: m}));
    }
  }
  for (let i = 0; i < regions.length; i++) for (let j = 0; j < regions.length; j++) {
    if (i !== j && rectInside(regions[i].rect, regions[j].rect)) out.push(diag('region-nested', 'error', {inner: regions[i].id, outer: regions[j].id}));
  }
  return out;
}

/** Identificador da região de um componente (associação explícita por id), ou null. Nunca inferido pela posição. */
export function regionOfComponent(regions, componentId) {
  return regions.find((r) => r.members.includes(componentId))?.id ?? null;
}

/** Remove de todas as regiões os membros que deixaram de existir (exclusão de componente). */
export function pruneMembers(regions, existingIds) {
  const keep = new Set(existingIds);
  return regions.map((r) => r.members.every((m) => keep.has(m)) ? r : {...r, members: r.members.filter((m) => keep.has(m))});
}

/** Renomeia um componente nos membros (renomear id, colar com novo id). */
export const renameMember = (regions, from, to) => regions.map((r) => r.members.includes(from) ? {...r, members: [...new Set(r.members.map((m) => m === from ? to : m))].sort()} : r);

/** Associa componentes a uma região (ou a nenhuma, `to = null`), retirando-os da anterior. Devolve `{regions, diagnostics}`; destino inexistente não altera nada. Não valida compatibilidade: veja `checkTransfer`. */
export function assignMembers(regions, componentIds, to) {
  if (to !== null && !regions.some((r) => r.id === to)) return {regions, diagnostics: [diag('region-unknown', 'error', {region: to})]};   // destino inexistente: nada sai da origem
  const moving = new Set(componentIds);
  const next = regions.map((r) => {
    const rest = r.members.filter((m) => !moving.has(m));
    const members = r.id === to ? [...new Set([...rest, ...moving])].sort() : rest;
    return members.length === r.members.length && members.every((m, i) => m === r.members[i]) ? r : {...r, members};
  });
  return {regions: next, diagnostics: []};
}

// ---------- destino de arraste e transferência ----------

/**
 * Região que receberia um componente solto em `point`. `status`: `none` (convencional), `region` (destino único) ou `ambiguous`
 * (regiões sobrepostas no ponto: o chamador deve pedir a escolha; nunca decidir pela ordem de percurso).
 */
export function resolveDropTarget(regions, point, {choice = null} = {}) {
  const candidates = regionsAt(regions, point);
  if (!candidates.length) return {status: 'none', id: null, candidates};
  if (candidates.length === 1) return {status: 'region', id: candidates[0], candidates};
  if (choice && candidates.includes(choice)) return {status: 'region', id: choice, candidates};
  return {status: 'ambiguous', id: null, candidates};
}

// ---------- contexto ativo ----------

/**
 * Contexto ativo pela última interação. `event`: `{kind: 'background'|'component'|'connection', point?, componentId?, endpoints?: [componentId...]}`.
 * Hover, navegação na biblioteca e eventos desconhecidos mantêm o contexto (`kind: 'hover'|'library'`). Clicar fora de qualquer região
 * restaura o contexto convencional (null). Um componente que não é membro (mesmo desenhado sobre a região) é contexto convencional.
 */
export function nextActiveRegion(regions, current, event) {
  switch (event?.kind) {
    case 'background': return regionsAt(regions, event.point)[0] ?? null;   // sobreposição: a região visualmente acima
    case 'component': return event.componentId ? regionOfComponent(regions, event.componentId) : null;
    case 'connection': {
      const owners = [...new Set((event.endpoints ?? []).map((c) => regionOfComponent(regions, c)).filter(Boolean))];
      if (owners.length === 1) return owners[0];
      if (owners.length > 1 && event.point) return owners.find((id) => containsPoint(regions.find((r) => r.id === id).rect, event.point)) ?? null;   // fio que cruza a borda não muda de domínio
      return null;
    }
    case 'hover': case 'library': return regions.some((r) => r.id === current) ? current : null;
    default: return regions.some((r) => r.id === current) ? current : null;
  }
}

// ---------- catálogo SEP ----------

/**
 * Categoria permanente "Sistemas Elétricos de Potência (SEP)". Cada item é uma REFERÊNCIA a um componente do catálogo FastSim (`ref`,
 * o item da paleta): nunca duplica definições nem instâncias. Um componente com seletor de tipo (família `variants` do FastSim, como
 * a carga de potência constante da PR 589) lista seus tipos em `variants`, com as análises de cada um; a compatibilidade de uma instância
 * usa o tipo dela, a do item da biblioteca vale se ALGUM tipo serve (o seletor escolhe a variante). `ref: null` marca item futuro.
 * `scope`: `shared` (existe fora da região) ou `region` (exclusivo). `analyses`: análises em que o item é válido.
 * `loadModels` (cargas): potência constante e ZIP; `variantLoadModels` restringe a lista para uma variante (a carga CC não tem ZIP).
 */
export const SEP_GROUPS = Object.freeze(['region', 'buses', 'generation', 'lines', 'transformers', 'loads', 'switching', 'measurement']);
const ALL = Object.freeze(['transient', 'steady-state', 'power-flow', 'short-circuit', 'rms-dynamics']);
const freezeAll = (o) => Object.freeze(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Object.freeze([...v])])));
const item = (id, group, ref, o = {}) => Object.freeze({id, group, ref, scope: o.scope ?? 'shared', ...(o.preset ? {preset: Object.freeze({...o.preset})} : {}), analyses: o.analyses ?? ALL, symbol: o.symbol ?? null,
  ...(o.representations ? {representations: Object.freeze([...o.representations])} : {}), ...(o.variantRepresentations ? {variantRepresentations: freezeAll(o.variantRepresentations)} : {}),
  ...(o.variants ? {variants: freezeAll(o.variants)} : {}), ...(o.loadModels ? {loadModels: Object.freeze(o.loadModels)} : {}), ...(o.variantLoadModels ? {variantLoadModels: freezeAll(o.variantLoadModels)} : {})});
export const SEP_COMPAT = Object.freeze([
  item('sep_region', 'region', SEP_REGION_TYPE, {scope: 'region', analyses: ALL}),
  item('bus', 'buses', 'busbar', {scope: 'region'}),
  // Conversores (plano 6.4, decisão de 22/12/2026): UM botão com seletor de tipo no inspetor; interface de fronteira, acessível dentro e fora da região (`scope: 'boundary'`). Tipos validados: Agrupar e Separar (mux/demux com condutores ABC); os demais entram quando forem validados
  item('converters', 'buses', 'mux', {scope: 'boundary', variants: {mux: ALL, demux: ALL, phase_order: ALL, phase_select: ALL}}),
  item('equivalent_grid', 'buses', 'equivalent_grid', {scope: 'region'}),
  // só a fonte trifásica tem modelo no fluxo e no curto-circuito (sep-flow-network.js); as de uma e duas fases e as controladas valem na região EMT
  item('vsine', 'generation', 'vsine', {symbol: 'source', variants: Object.fromEntries(['vsine', 'vsine2p', 'vsine3p', 'vsinec', 'vsine2pc', 'vsine3pc'].map((t) => [t, t === 'vsine3p' ? ALL : ['transient']]))}),
  item('induction_motor', 'generation', 'induction_motor', {symbol: 'machine'}),
  item('pmsm', 'generation', 'pmsm', {symbol: 'machine', variants: {pmsm: ALL, wfsm: ALL}}),
  item('line', 'lines', 'line', {scope: 'region'}),
  item('dc_line', 'lines', 'line_dc', {scope: 'region', analyses: ['transient', 'power-flow']}),   // linha CC (HVDC, plano 12.1): EMT e o fluxo híbrido CA/CC (em sequência positiva; em ABC e 012 o fluxo a recusa); o curto-circuito e o RMS não têm modelo CC
  // estação conversora do fluxo (HVDC, entrega 3): só no fluxo de potência em sequência positiva (hybrid-flow.js); em EMT, a vsc_station da biblioteca eevl.hvdc
  item('converter_station', 'lines', 'converter_station', {scope: 'region', analyses: ['power-flow'], representations: ['positive']}),
  item('phase_tap', 'lines', 'phase_tap', {scope: 'region'}),   // start of a single-phase or two-phase lateral (docs/SEP-LATERALS.md); refused in positive sequence by the flow (flow-lateral)
  item('transformer3ph', 'transformers', 'transformer3ph', {symbol: 'transformer'}),
  // Transformador de SEP (decisão de 22/12/2026): o mesmo `transformer3ph` por baixo, mas nasce no perfil unifilar com os dados de placa (`inputMode = plate`) e menos campos que o comum; só dentro de uma região
  item('sep_transformer', 'transformers', 'transformer3ph', {scope: 'region', symbol: 'transformer', preset: {inputMode: 'plate'}}),
  item('voltage_regulator', 'transformers', 'voltage_regulator', {scope: 'region'}),   // step voltage regulator (docs/SEP-VOLTAGE-REGULATOR.md)
  item('resistor', 'loads', 'resistor', {}),
  item('inductor', 'loads', 'inductor', {}),
  item('capacitor', 'loads', 'capacitor', {}),
  // PR 589: um só componente de potência constante com seletor de tipo (CC, CA monofásica, CA trifásica). O CC e o monofásico não têm modelo no fluxo.
  item('cpl', 'loads', 'cpl_dc', {symbol: 'load', loadModels: ['constant-power', 'zip'], variantLoadModels: {cpl_dc: ['constant-power']}, variants: {cpl_dc: ['transient'], cpl_ac1: ['transient'], cpl_ac3: ALL}}),
  // Carga do unifilar (P e Q constantes ou ZIP): o mesmo `cpl_ac3` da família acima, já trifásico e com o símbolo de seta; só dentro de uma região
  item('sep_load', 'loads', 'cpl_ac3', {scope: 'region', symbol: 'load', loadModels: ['constant-power', 'zip'], variantLoadModels: {cpl_dc: ['constant-power']}, variants: {cpl_ac3: ALL, cpl_dc: ['transient'], cpl_ac1: ['transient']}}),
  item('switch', 'switching', 'switch', {variants: {switch: ['transient', 'steady-state', 'power-flow', 'short-circuit'], switch_nc: ['transient', 'steady-state', 'power-flow', 'short-circuit'], switch_spdt: ['transient', 'steady-state']}}),
  item('fault', 'switching', 'fault', {scope: 'region', analyses: ['transient', 'short-circuit']}),
  item('dc_fault', 'switching', 'fault_dc', {scope: 'region', analyses: ['transient']}),   // falta CC (HVDC, fatia 4): só na região EMT, como a linha CC
  item('dc_breaker', 'switching', 'breaker_dc', {scope: 'region', analyses: ['transient']}),   // disjuntor CC (HVDC, fatia 5): chave com para-raios, só na região EMT
  // RMS: fontes shunt comandadas (corrente ou tensão com impedância) e medidor de fasor; os sinais vão por fio aos blocos fora da região (docs/SEP-RMS-INVERTER.md)
  item('sep_shunt_current', 'generation', 'sep_shunt_current', {scope: 'region', analyses: ['power-flow', 'rms-dynamics']}),
  item('sep_shunt_voltage', 'generation', 'sep_shunt_voltage', {scope: 'region', analyses: ['power-flow', 'rms-dynamics']}),
  item('sep_phasor_meter', 'measurement', 'sep_phasor_meter', {scope: 'region', analyses: ['power-flow', 'rms-dynamics']}),
  item('voltmeter', 'measurement', 'voltmeter', {}),
  item('ammeter', 'measurement', 'ammeter', {}),
  item('power_meter', 'measurement', 'power_meter', {}),
  // futuros exclusivos da região (sem componente ainda): aparecem desabilitados com o motivo
  item('recloser', 'switching', null, {scope: 'region'}),
  item('relay', 'measurement', null, {scope: 'region'}),
]);
/** Alias de leitura do catálogo de compatibilidade (testes e consumidores anteriores à separação entre compatibilidade e biblioteca visual). */
export const SEP_CATALOG = SEP_COMPAT;

/**
 * Organização VISUAL da biblioteca SEP: só a Região SEP, os itens exclusivos (`scope: 'region'`) e os de fronteira (`scope: 'boundary'`, ex.: Conversores, usáveis dentro e fora da região). Os itens compartilhados (fontes, transformadores,
 * máquinas, cargas, chaves e medidores) continuam em `SEP_COMPAT` (compatibilidade, transferência e símbolo contextual) mas aparecem uma única vez,
 * na categoria original da paleta, e se adaptam à região ativa. Grupos sem itens não existem.
 */
export const SEP_LIBRARY_LAYOUT = Object.freeze(SEP_GROUPS.map((group) => Object.freeze({group, ids: Object.freeze(SEP_COMPAT.filter((i) => i.group === group && i.scope !== 'shared').map((i) => i.id))})).filter((g) => g.ids.length));

/** Tipos FastSim que o item cobre: o `ref` e, se houver seletor de tipo, todas as variantes. */
export const itemTypes = (it) => it.variants ? Object.keys(it.variants) : it.ref ? [it.ref] : [];
/** Item do catálogo de um tipo de componente FastSim, inclusive uma variante do seletor de tipo (ou null). */
export const catalogItemForType = (type, catalog = SEP_CATALOG) => catalog.find((i) => i.ref === type || (i.variants && type in i.variants)) ?? null;
const analysesOf = (it, type) => it.variants?.[type] ?? it.analyses;
/** Representações que o item (ou a variante) admite: sem restrição declarada, qualquer uma (nenhuma combinação é presumida sem declaração). */
const representationsOf = (it, type) => it.variantRepresentations?.[type] ?? it.representations ?? null;

/**
 * Tipos FastSim que NÃO pertencem ao catálogo SEP mas são legitimamente usados dentro de uma região (controle, sinais, medição, domínios mecânico
 * e térmico, anotações, fronteiras entre domínios). A lista é explícita para a auditoria: um tipo registrado que não esteja em `SEP_COMPAT` nem aqui
 * é `unclassified` e falha em `tests/sep-compat-audit.test.mjs`. Estar aqui NÃO diz que o modelo é válido para a análise; só que a região não o bloqueia.
 */
export const SEP_NEUTRAL = Object.freeze({
  // tipo de variante, criado por ferramenta própria da região (o item do catálogo continua `ref: null` na paleta); sem restrição de contexto no tipo
  annotation: ['label', 'drawing', 'note', 'port', 'ground', 'vgnd', 'probe', 'display', 'led', 'scope', 'xyscope', 'gauge', 'bar', 'input', 'cmd_slider', 'cmd_numeric', 'cmd_switch', 'cmd_button', 'cmd_knob', 'cmd_selector', 'cmd_xy'],
  signal: ['constant', 'step', 'sine', 'ramp', 'carrier', 'pulse', 'points', 'random', 'gain', 'sum', 'product', 'saturation', 'tdelay', 'dynamic_saturation',
    'rate_limiter', 'deadzone', 'backlash', 'rms_mean', 'power_split', 'harmonic_meter', 'pll', 'abc2ab', 'ab2abc', 'abc2dq', 'dq2abc', 'ab2dq', 'dq2ab', 'tf', 'ss',
    'integrator', 'filter', 'pid', 'zoh', 'sampler', 'delay', 'delayn', 'circbuf', 'quantizer', 'compare', 'not', 'latch', 'timer', 'sample_hold', 'edge_detect', 'counter', 'fsm', 'deadtime', 'pwm', 'selector', 'logic',
    'minmax', 'expression', 'mathfn', 'divide', 'unwrap', 'lut', 'sigswitch', 'script', 'simple_c', 'c_function', 'blackbox', 'sim_dsp', 'nlss', 'from_file', 'to_file', 'real2complex', 'complex2real',
    'abs_angle', 'absval', 'datatype', 'relay'],
  mechanical: ['mech_ground', 'inertia', 'bearing', 'friction', 'shaft_torque', 'torque_meter', 'gearbox', 'torque_source', 'speed_meter', 'speed_sensor', 'torque_sensor'],
  thermal: ['thermal_ground', 'ambient', 'thermal_resistor', 'thermal_capacitor', 'heat_source', 'heatsink', 'heat_meter', 'temp_sensor'],
  // elétricos fora do catálogo SEP: a região não os bloqueia (fronteira com eletrônica de potência e bipolos adicionais), sem afirmar suporte na análise
  electrical: ['vcontrolled', 'icontrolled', 'nl_resistor', 'diode_curve', 'sat_inductor', 'nl_capacitor', 'cinductor', 'transformer', 'transformer3', 'transformer4',
    'transformer5', 'transformer6', 'vdc', 'idc', 'isine', 'isine3p', 'isinec', 'isine3pc', 'isine2p', 'isine2pc', 'vsine3', 'opamp', 'diode', 'igbt', 'mosfet',
    'thyristor', 'dc_machine', 'pv_generator', 'pv_generatorc', 'cpl_ac3_core', 'cpl_ac1_core', 'capacitor3ph', 'inductor3ph', 'resistor3ph'],
});
const NEUTRAL_TYPES = new Set(Object.values(SEP_NEUTRAL).flat());
/**
 * Componentes de circuito que NÃO são de SEP: dispositivos de chaveamento da eletrônica de potência, fontes controladas, amp-op, transformador monofásico e bobinas acopladas,
 * fontes CC, fontes de corrente CA (o fluxo não tem modelo delas), elementos não lineares, máquina CC e o controle de chaveamento (PWM, portadora, tempo morto). Ficam fora das análises fasoriais e de regime (fluxo de potência, regime permanente, curto-circuito, dinâmica RMS), em cinza com o motivo;
 * só a região EMT (`transient`) os admite. O que é de SEP (itens do catálogo, bancos trifásicos, fonte trifásica de tensão) continua habilitado.
 */
export const SEP_TRANSIENT_ONLY = Object.freeze(['diode', 'igbt', 'mosfet', 'thyristor', 'diode_curve', 'vcontrolled', 'icontrolled', 'opamp', 'transformer', 'transformer3', 'transformer4', 'transformer5', 'transformer6',
  'isine', 'isine2p', 'isine3p', 'isinec', 'isine2pc', 'isine3pc', 'vdc', 'idc', 'nl_resistor', 'sat_inductor', 'nl_capacitor', 'cinductor', 'dc_machine', 'pwm', 'carrier', 'deadtime']);
/**
 * Perfil SEP declarado por um componente personalizado (`sub.*`): quem o chama (a página) registra uma função `(type) => {analyses, representations} | null` que devolve só os perfis JÁ CONFERIDOS
 * (`editor/sep-profile.js`). Sem função registrada ou sem perfil, o tipo continua sem declaração (D5).
 */
let sepProfileProvider = () => null;
export const setSepProfileProvider = (fn) => { sepProfileProvider = typeof fn === 'function' ? fn : () => null; };
/** Como um tipo é tratado pela região: `catalog` (em `SEP_COMPAT`), `neutral` (em `SEP_NEUTRAL`) ou `unclassified` (componente novo, de biblioteca ou personalizado: não verificado). */
export function classifyType(type, catalog = SEP_CATALOG) {
  if (catalogItemForType(type, catalog)) return 'catalog';
  return NEUTRAL_TYPES.has(type) ? 'neutral' : 'unclassified';
}

/**
 * Um perfil SEP conferido (`{analyses, representations, pairs}`, sep-profile.js) diante de uma região: `{ok, reason?}`. Sem perfil, `no-sep-profile` (D5).
 * Serve ao tipo de um submodelo do modelo (pelo provedor) e a um componente de biblioteca ainda não colocado, cujo perfil o aplicativo confere à parte.
 */
export function profileCompatibility(profile, region) {
  if (!profile) return {ok: false, reason: 'no-sep-profile'};
  if (!profile.analyses.includes(region.analysis)) return {ok: false, reason: 'analysis-incompatible'};
  if (!profile.representations.includes(region.representation)) return {ok: false, reason: 'representation-incompatible'};
  // o par declarado e conferido (as listas se cruzam, mas nem todo cruzamento é uma região válida, como curto-circuito em sequência positiva)
  return !profile.pairs || profile.pairs.includes(`${region.analysis}/${region.representation}`) ? {ok: true} : {ok: false, reason: 'representation-incompatible'};
}

/**
 * Compatibilidade de uma INSTÂNCIA (seu tipo, variante incluída) com uma região: `{ok, reason?}`. Tipos neutros (auxiliares permitidos) são compatíveis; tipo sem declaração SEP (`unclassified`) é recusado dentro da região (`no-sep-profile`, D5);
 * item exclusivo da região exige região; uma região nunca entra em outra (sem aninhamento); item futuro (`ref:null`) não é inserível.
 */
export function compatibility(type, region, catalog = SEP_CATALOG) {
  if (type === SEP_REGION_TYPE && region) return {ok: false, reason: 'no-nesting'};
  const it = catalogItemForType(type, catalog);
  if (!it && region && SEP_TRANSIENT_ONLY.includes(type) && region.analysis !== 'transient') return {ok: false, reason: 'analysis-incompatible'};
  // D5 (docs/SEP-REGION-CANVAS.md, "Perfil SEP declarado"): sem declaração SEP (nem no catálogo nem entre os auxiliares permitidos), o componente não entra na região, em nenhuma análise; fora dela nada muda
  if (!it) {
    if (!region || classifyType(type, catalog) !== 'unclassified') return {ok: true};
    return profileCompatibility(sepProfileProvider(type), region);   // componente personalizado com perfil SEP declarado e conferido: vale para as análises e representações declaradas
  }
  if (it.scope === 'region' && !region) return {ok: false, reason: 'needs-region'};
  if (region && !analysesOf(it, type).includes(region.analysis)) return {ok: false, reason: 'analysis-incompatible'};
  const reps = region && representationsOf(it, type);
  if (reps && !reps.includes(region.representation)) return {ok: false, reason: 'representation-incompatible'};
  return {ok: true};
}

/** Como `compatibility`, com a procedência da resposta (`source`: `catalog`, `neutral` ou `unclassified`). Um tipo `unclassified` (componente personalizado ou de biblioteca, sem declaração SEP) é recusado dentro de uma região (`no-sep-profile`) e livre fora dela. */
export const compatibilityInfo = (type, region, catalog = SEP_CATALOG) => ({...compatibility(type, region, catalog), source: classifyType(type, catalog)});

/** Variantes do item de `type` que servem à região (a biblioteca habilita o item se houver alguma; o seletor mostra só essas). */
export function compatibleVariants(type, region, catalog = SEP_CATALOG) {
  const it = catalogItemForType(type, catalog);
  return (it ? itemTypes(it) : [type]).filter((t) => compatibility(t, region, catalog).ok);
}
/** Variante de cada família que nasce numa região de desenho unifilar: a trifásica, porque nele todo componente de potência é trifásico, e a máquina síncrona de campo externo, a dos geradores. */
const SEP_VARIANT = Object.freeze(['vsine3p', 'vsine3pc', 'cpl_ac3', 'wfsm']);
/** Variante que o botão da paleta insere no contexto da região (null se nenhuma serve): a de `SEP_VARIANT` no desenho unifilar; fora dele, a primeira compatível. */
export function defaultVariant(type, region, catalog = SEP_CATALOG) {
  const list = compatibleVariants(type, region, catalog);
  return (region && (region.drawing ?? 'uni') === 'uni' && list.find((t) => SEP_VARIANT.includes(t))) || (list[0] ?? null);
}

/**
 * Verifica a transferência de componentes `{id, type}` para a região `to` (ou null). Devolve `{ok, issues}`; com `ok:false` o chamador
 * deve preservar posição e estado anteriores e exibir o motivo (`issues[].code`).
 */
export function checkTransfer(items, to, catalog = SEP_CATALOG) {
  const issues = [];
  for (const it of items) {   // fora de região (`to` null) só os itens exclusivos são recusados; a própria região vive fora de regiões
    if (!to && it.type === SEP_REGION_TYPE) continue;
    const c = compatibility(it.type, to, catalog);
    if (!c.ok) issues.push(diag(c.reason, 'error', {component: it.id, type: it.type, region: to?.id ?? null}));
  }
  return {ok: issues.length === 0, issues};
}

/**
 * Biblioteca SEP para o contexto atual (`region` ativa ou null; ver `SEP_LIBRARY_LAYOUT`: só itens exclusivos): grupos com itens `{id, ref, enabled, reason?, variants?}`. Itens exclusivos
 * de região ficam visíveis e desabilitados fora dela, com o motivo; não há seletor global. `known` (opcional): tipos registrados; um `ref`
 * ausente é tratado como futuro.
 */
export function sepLibrary(region, {catalog = SEP_CATALOG, known = null} = {}) {
  const shown = new Set(SEP_LIBRARY_LAYOUT.flatMap((g) => g.ids));
  return SEP_LIBRARY_LAYOUT.map(({group}) => ({group, items: catalog.filter((i) => i.group === group && shown.has(i.id)).map((i) => {
    if (i.ref === null || (known && !known.has(i.ref))) return {id: i.id, ref: null, enabled: false, reason: 'not-implemented'};
    // um item da região que parte de um tipo compartilhado (Transformador de SEP, Carga) só existe dentro dela; fora, o tipo está na categoria de origem
    if (!region && i.scope === 'region' && catalogItemForType(i.ref, catalog)?.scope === 'shared') return {id: i.id, ref: i.ref, ...(i.preset ? {preset: i.preset} : {}), enabled: false, reason: 'needs-region'};
    if (i.ref === SEP_REGION_TYPE) return region ? {id: i.id, ref: i.ref, enabled: false, reason: 'no-nesting'} : {id: i.id, ref: i.ref, enabled: true};
    const ok = itemTypes(i).filter((t) => compatibility(t, region, catalog).ok);
    if (ok.length) return {id: i.id, ref: i.ref, enabled: true, ...(i.preset ? {preset: i.preset} : {}), ...(i.variants ? {variants: ok} : {})};
    return {id: i.id, ref: i.ref, enabled: false, reason: compatibility(i.ref, region, catalog).reason};
  })}));
}

/** Símbolo contextual de um tipo (variantes incluídas): `unifilar` dentro de uma região com símbolo declarado, `default` fora. Identidade e parâmetros não mudam. */
export function contextualSymbol(type, region, catalog = SEP_CATALOG) {
  const it = catalogItemForType(type, catalog);
  return region && it?.symbol ? {context: 'unifilar', key: it.symbol} : {context: 'default', key: null};
}
