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
export const AVAILABLE_ANALYSES = Object.freeze(['power-flow']);
export const UNITS = Object.freeze({power: ['VA', 'kVA', 'MVA', 'pu'], voltage: ['V', 'kV', 'pu'], impedance: ['ohm', 'pu']});
export const INIT_MODES = Object.freeze(['existing', 'steady-state']);
export const MIN_SIZE = Object.freeze({w: 120, h: 80});
export const GRID = 10;

export const REGION_DEFAULTS = Object.freeze({
  name: '', mode: 'steady', representation: 'positive', analysis: 'power-flow', fNom: 60, Sbase: 100e6, Vbase: null,
  units: Object.freeze({power: 'MVA', voltage: 'kV', impedance: 'pu'}), init: 'existing',
  showFlow: Object.freeze({enabled: false, buses: true, branches: true}), collapsed: false,
});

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
  const num = (v, fallback, code, ok = (x) => x > 0) => { if (v === undefined || v === null) return v === null ? null : fallback; if (typeof v === 'number' && Number.isFinite(v) && ok(v)) return v; diagnostics.push(diag(code, 'error', {id, value: v})); return fallback; };
  const units = {};
  for (const k of Object.keys(UNITS)) units[k] = pick(raw.units?.[k], UNITS[k], REGION_DEFAULTS.units[k], 'region-unit-invalid');
  const members = [...new Set(Array.isArray(raw.members) ? raw.members.filter((m) => typeof m === 'string') : [])].sort();
  const flow = isObj(raw.showFlow) ? raw.showFlow : {};
  const region = {
    id, name: typeof raw.name === 'string' ? raw.name : REGION_DEFAULTS.name, rect: {x: r.x, y: r.y, w: r.w, h: r.h},
    mode, representation, analysis, fNom: num(raw.fNom, REGION_DEFAULTS.fNom, 'region-fnom-invalid'),
    Sbase: num(raw.Sbase, REGION_DEFAULTS.Sbase, 'region-sbase-invalid'), Vbase: raw.Vbase === undefined ? null : num(raw.Vbase, null, 'region-vbase-invalid'),
    units, init: pick(raw.init, INIT_MODES, REGION_DEFAULTS.init, 'region-init-invalid'),
    showFlow: {enabled: flow.enabled === true, buses: flow.buses !== false, branches: flow.branches !== false},
    collapsed: raw.collapsed === true, members,
  };
  if (isObj(raw.extra)) region.extra = structuredClone(raw.extra);   // dados exclusivos de outros modos: nunca descartados
  return {region, diagnostics};
}

/** Combinação modo, representação e análise: diagnósticos de bloqueio ou aviso. Não altera a região. */
export function checkRegionSettings(region) {
  const out = [];
  if (!REGION_REPRESENTATIONS[region.mode]?.includes(region.representation)) out.push(diag('region-representation-incompatible', 'error', {id: region.id, mode: region.mode, representation: region.representation}));
  if (!REGION_ANALYSES[region.mode]?.includes(region.analysis)) out.push(diag('region-analysis-incompatible', 'error', {id: region.id, mode: region.mode, analysis: region.analysis}));
  // um fluxo equilibrado em sequência positiva não representa uma falta fase-terra (proposta, seção 3)
  if (region.analysis === 'short-circuit' && region.representation === 'positive') out.push(diag('region-fault-needs-abc-012', 'error', {id: region.id}));
  if (region.analysis === 'power-flow' && !['single', 'positive'].includes(region.representation)) out.push(diag('region-flow-representation', 'error', {id: region.id, representation: region.representation}));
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
  const representation = patch.representation ?? (REGION_REPRESENTATIONS[mode].includes(region.representation) ? region.representation : REGION_REPRESENTATIONS[mode][0]);
  const analysis = patch.analysis ?? (REGION_ANALYSES[mode].includes(region.analysis) ? region.analysis : REGION_ANALYSES[mode][0]);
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

/** Associa componentes a uma região (ou a nenhuma, `to = null`), retirando-os da anterior. Não valida compatibilidade: veja `checkTransfer`. */
export function assignMembers(regions, componentIds, to) {
  const moving = new Set(componentIds);
  return regions.map((r) => {
    const rest = r.members.filter((m) => !moving.has(m));
    const members = r.id === to ? [...new Set([...rest, ...moving])].sort() : rest;
    return members.length === r.members.length && members.every((m, i) => m === r.members[i]) ? r : {...r, members};
  });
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

/**
 * Verifica a transferência de componentes `{id, type}` para a região `to` (ou null). Devolve `{ok, issues}`; com `ok:false` o chamador
 * deve preservar posição e estado anteriores e exibir o motivo (`issues[].code`). `catalog` é o da `sepLibrary`.
 */
export function checkTransfer(items, to, catalog = SEP_CATALOG) {
  const issues = [];
  if (to) for (const it of items) {
    const c = compatibility(it.type, to, catalog);
    if (!c.ok) issues.push(diag(c.reason, 'error', {component: it.id, type: it.type, region: to.id}));
  }
  return {ok: issues.length === 0, issues};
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
 * Categoria permanente "Sistemas Elétricos de Potência (SEP)". Os itens são REFERÊNCIAS ao catálogo de componentes FastSim (`ref`):
 * nunca duplicam definições nem instâncias. `ref: null` marca item futuro (sem componente ainda), sempre desabilitado.
 * `scope`: `shared` (existe fora da região), `region` (exclusivo da região). `analyses`: análises em que o item é válido.
 * `loadModels` (cargas): modelos de carga disponíveis no componente; hoje potência constante, ZIP é extensão futura sem mudar o contrato.
 */
export const SEP_GROUPS = Object.freeze(['region', 'buses', 'generation', 'lines', 'transformers', 'loads', 'switching', 'measurement']);
const ALL = Object.freeze(['transient', 'steady-state', 'power-flow', 'short-circuit', 'rms-dynamics']);
const item = (id, group, ref, o = {}) => Object.freeze({id, group, ref, scope: o.scope ?? 'shared', analyses: o.analyses ?? ALL, symbol: o.symbol ?? null, ...(o.loadModels ? {loadModels: Object.freeze(o.loadModels)} : {})});
export const SEP_CATALOG = Object.freeze([
  item('sep_region', 'region', SEP_REGION_TYPE, {scope: 'region', analyses: ALL}),
  item('bus', 'buses', null, {scope: 'region', analyses: ['steady-state', 'power-flow', 'short-circuit', 'rms-dynamics']}),
  item('equivalent_grid', 'buses', null, {scope: 'region', analyses: ['steady-state', 'power-flow', 'short-circuit', 'rms-dynamics']}),
  item('vsine', 'generation', 'vsine', {symbol: 'source'}),
  item('induction_motor', 'generation', 'induction_motor', {symbol: 'machine'}),
  item('pmsm', 'generation', 'pmsm', {symbol: 'machine'}),
  item('line', 'lines', null, {scope: 'region'}),
  item('transformer3ph', 'transformers', 'transformer3ph', {symbol: 'transformer'}),
  item('resistor', 'loads', 'resistor', {}),
  item('inductor', 'loads', 'inductor', {}),
  item('capacitor', 'loads', 'capacitor', {}),
  item('cpl_dc', 'loads', 'cpl_dc', {analyses: ['transient', 'steady-state', 'power-flow', 'rms-dynamics'], symbol: 'load', loadModels: ['constant-power']}),
  item('switch', 'switching', 'switch', {analyses: ['transient', 'steady-state', 'short-circuit']}),
  item('fault', 'switching', null, {scope: 'region', analyses: ['transient', 'short-circuit']}),
  item('voltmeter', 'measurement', 'voltmeter', {}),
  item('ammeter', 'measurement', 'ammeter', {}),
  item('power_meter', 'measurement', 'power_meter', {}),
]);

/** Item do catálogo por tipo de componente FastSim (ou null). */
export const catalogItemForType = (type, catalog = SEP_CATALOG) => catalog.find((i) => i.ref === type) ?? null;

/**
 * Compatibilidade de um tipo com uma região: `{ok, reason?}`. Itens fora do catálogo SEP são compatíveis (o catálogo restringe só o que declara);
 * item exclusivo da região exige região; item futuro (`ref:null`) nunca é inserível.
 */
export function compatibility(type, region, catalog = SEP_CATALOG) {
  const it = catalogItemForType(type, catalog);
  if (!it) return {ok: true};
  if (it.scope === 'region' && !region) return {ok: false, reason: 'needs-region'};
  if (region && !it.analyses.includes(region.analysis)) return {ok: false, reason: 'analysis-incompatible'};
  return {ok: true};
}

/**
 * Biblioteca SEP para o contexto atual (`region` ativa ou null): grupos com itens `{id, ref, enabled, reason?}`. Itens exclusivos de região
 * ficam visíveis e desabilitados fora dela, com o motivo; o conjunto não depende de seletor global.
 * `known` (opcional): tipos realmente registrados; um `ref` ausente é tratado como futuro.
 */
export function sepLibrary(region, {catalog = SEP_CATALOG, known = null} = {}) {
  return SEP_GROUPS.map((group) => ({group, items: catalog.filter((i) => i.group === group).map((i) => {
    if (i.ref === null || (known && !known.has(i.ref))) return {id: i.id, ref: null, enabled: false, reason: 'not-implemented'};
    if (i.ref === SEP_REGION_TYPE) return {id: i.id, ref: i.ref, enabled: !region || false, reason: region ? 'no-nesting' : undefined};
    const c = compatibility(i.ref, region, catalog);
    return {id: i.id, ref: i.ref, enabled: c.ok, ...(c.ok ? {} : {reason: c.reason})};
  })}));
}

/** Símbolo contextual de um tipo: `unifilar` dentro de uma região com símbolo declarado, `default` no contexto convencional. A identidade e os parâmetros não mudam. */
export function contextualSymbol(type, region, catalog = SEP_CATALOG) {
  const it = catalogItemForType(type, catalog);
  return region && it?.symbol ? {context: 'unifilar', key: it.symbol} : {context: 'default', key: null};
}
