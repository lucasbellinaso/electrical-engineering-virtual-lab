// Núcleo puro de bases, unidades e zonas da Região SEP (Etapa B da proposta docs/evlm/PROPOSTA-REGIAO-SEP.md, seção 4).
// Sem DOM e sem motor numérico: conversões SI/pu, mudança de base e formação de zonas de base por conectividade, com propagação pelas
// relações nominais de tensão de linha dos enrolamentos. Os códigos de diagnóstico são estáveis e independentes do idioma.
//
// Convenções (proposta, seção 4): trifásico usa potência total e tensão RMS de linha, Zb = Vb²/Sb, Ib = Sb/(√3·Vb);
// monofásico usa a potência e a tensão do circuito, sem √3: Zb = Vb²/Sb, Ib = Sb/Vb.

export const PHASES = Object.freeze(['three', 'single']);
/** Unidades SI aceitas por grandeza (fator para a unidade de base do SI); `pu` vale para todas e exige uma base. */
export const SI_UNITS = Object.freeze({
  power: Object.freeze({VA: 1, kVA: 1e3, MVA: 1e6}),
  voltage: Object.freeze({V: 1, kV: 1e3}),
  current: Object.freeze({A: 1, kA: 1e3}),
  impedance: Object.freeze({ohm: 1, mohm: 1e-3, kohm: 1e3}),
});
export const KINDS = Object.freeze(Object.keys(SI_UNITS));
/** Tolerância relativa para comparar tensões-base (a mesma relação nominal por caminhos diferentes). */
export const BASE_TOLERANCE = 1e-9;

export class BaseError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'BaseError'; this.code = code; this.details = details; }
}
const diag = (code, severity, details = {}) => ({code, severity, ...details});
const finitePositive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

// ---------- valores de base ----------

/** Valores-base de uma zona: `{Sb, Vb, phases, Zb, Ib}`. Lança `BaseError` se Sb ou Vb não são números finitos positivos. */
export function baseValues({Sb, Vb, phases = 'three'}) {
  if (!PHASES.includes(phases)) throw new BaseError('phases-invalid', `phases deve ser ${PHASES.join(' ou ')}: ${phases}`, {phases});
  if (!finitePositive(Sb)) throw new BaseError('sbase-invalid', 'A potência-base deve ser um número finito maior que zero.', {Sb});
  if (!finitePositive(Vb)) throw new BaseError('vbase-invalid', 'A tensão-base deve ser um número finito maior que zero.', {Vb});
  return {Sb, Vb, phases, Zb: (Vb * Vb) / Sb, Ib: phases === 'three' ? Sb / (Math.sqrt(3) * Vb) : Sb / Vb};
}
/** Escala (SI por 1 pu) de uma grandeza numa base. */
export function scaleOf(kind, base) {
  const b = baseValues(base);
  switch (kind) {
    case 'power': return b.Sb;
    case 'voltage': return b.Vb;
    case 'current': return b.Ib;
    case 'impedance': return b.Zb;
    default: throw new BaseError('kind-invalid', `Grandeza desconhecida: ${kind}`, {kind});
  }
}

// ---------- grandezas, unidades e exibição ----------

function checkUnit(kind, unit) {
  if (!SI_UNITS[kind]) throw new BaseError('kind-invalid', `Grandeza desconhecida: ${kind}`, {kind});
  if (unit !== 'pu' && !(unit in SI_UNITS[kind])) throw new BaseError('unit-invalid', `Unidade inválida para ${kind}: ${unit}`, {kind, unit});
}
/**
 * Grandeza como foi informada: valor, unidade e a base de origem (só faz sentido em pu, mas é guardada sempre que existe).
 * Ela não muda ao trocar a unidade exibida nem ao redefinir a base: as funções abaixo devolvem uma nova grandeza.
 */
export function makeQuantity(kind, value, unit, base = null) {
  checkUnit(kind, unit);
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new BaseError('value-invalid', 'O valor deve ser um número finito.', {value});
  if (unit === 'pu') { if (!base) throw new BaseError('base-missing', 'Um valor em pu exige a base de origem.', {kind}); baseValues(base); }
  return Object.freeze({kind, value, unit, base: base ? Object.freeze({...base}) : null});
}
/** Valor físico no SI (V, A, VA, ohm): converte uma única vez, usando a base de origem se a unidade é pu. */
export function toSI(q) {
  if (q.unit === 'pu') return q.value * scaleOf(q.kind, q.base);
  return q.value * SI_UNITS[q.kind][q.unit];
}
/** Valor exibido em `unit` (usa `base` para pu, ou a de origem). A grandeza guardada não muda: trocar a unidade exibida preserva o circuito físico. */
export function display(q, unit, base = q.base) {
  checkUnit(q.kind, unit);
  const si = toSI(q);
  if (unit === 'pu') { if (!base) throw new BaseError('base-missing', 'Exibir em pu exige uma base.', {kind: q.kind}); return si / scaleOf(q.kind, base); }
  return si / SI_UNITS[q.kind][unit];
}
/**
 * Redefine a base de uma grandeza. `mode`:
 * - `physical` (padrão): o valor FÍSICO se conserva; em pu o número muda para a nova base, em SI só a base de referência muda.
 * - `reinterpret`: o número em pu se conserva e passa a valer na nova base (o valor físico muda); é uma decisão deliberada e exige `unit` pu.
 */
export function redefineBase(q, newBase, {mode = 'physical'} = {}) {
  baseValues(newBase);
  if (mode === 'reinterpret') {
    if (q.unit !== 'pu') throw new BaseError('reinterpret-needs-pu', 'Só dados em pu podem ser reinterpretados numa nova base.', {unit: q.unit});
    return makeQuantity(q.kind, q.value, 'pu', newBase);
  }
  if (mode !== 'physical') throw new BaseError('mode-invalid', `mode deve ser physical ou reinterpret: ${mode}`, {mode});
  if (q.unit !== 'pu') return makeQuantity(q.kind, q.value, q.unit, newBase);
  return makeQuantity(q.kind, toSI(q) / scaleOf(q.kind, newBase), 'pu', newBase);
}

// ---------- mudança de base de impedâncias ----------

/** Porcentagem -> pu (divide por 100 ANTES de mudar de base). */
export const percentToPu = (percent) => percent / 100;
/**
 * Zpu,nova = Zpu,placa · (Sb,nova / Sb,placa) · (Vb,placa / Vb,nova)², no mesmo lado do transformador.
 * `plate` e `target`: `{Sb, Vb}`. Exemplo: 8 % em 50 MVA e a mesma tensão -> 0,16 pu em 100 MVA.
 */
export function rebaseImpedance(zpu, plate, target) {
  if (!finitePositive(plate?.Sb) || !finitePositive(plate?.Vb) || !finitePositive(target?.Sb) || !finitePositive(target?.Vb)) throw new BaseError('base-invalid', 'Sb e Vb de placa e de destino devem ser números finitos maiores que zero.', {plate, target});
  return zpu * (target.Sb / plate.Sb) * (plate.Vb / target.Vb) ** 2;
}

// ---------- zonas de base ----------

/**
 * Zonas de base por conectividade e propagação das tensões-base. Entrada (`net`):
 * - `buses`: `[{id, Vb?}]` barras; `Vb` explícito (V de linha) é uma base manual daquela barra.
 * - `ties`: `[{id, a, b}]` linhas e impedâncias: mantêm as duas barras na mesma zona (não mudam o nível de tensão).
 * - `transformers`: `[{id, windings: [{bus, Vn}]}]` com `Vn` a tensão nominal de LINHA do enrolamento (V). Separam zonas. O tap e o
 *   deslocamento angular pertencem ao modelo elétrico e NÃO entram na base.
 * `options`: `anchor: {bus, Vb}` barra inicial e sua base; `Sb`, `phases` (para Zb e Ib); `decisions: {[zoneId]: Vb}` resolve
 * explicitamente uma zona em conflito de laço.
 * Devolve `{zones, busBase, edges, diagnostics}`. A topologia é a nominal: manobras e faltas não alteram a escala. Nada depende da
 * ordem de percurso: um conflito nunca é resolvido por quem foi visitado primeiro.
 */
export function formZones(net, options = {}) {
  const diagnostics = [], buses = [...(net.buses ?? [])].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const known = new Set(buses.map((b) => b.id));
  const optionsOk = {Sb: options.Sb === undefined || finitePositive(options.Sb), phases: options.phases === undefined || PHASES.includes(options.phases)};
  if (!optionsOk.Sb) diagnostics.push(diag('sbase-invalid', 'error', {Sb: options.Sb}));
  if (!optionsOk.phases) diagnostics.push(diag('phases-invalid', 'error', {phases: options.phases}));
  for (const t of net.ties ?? []) for (const end of [t.a, t.b]) if (!known.has(end)) diagnostics.push(diag('bus-unknown', 'error', {ref: t.id, bus: end}));
  for (const tr of net.transformers ?? []) for (const w of tr.windings ?? []) {
    if (!known.has(w.bus)) diagnostics.push(diag('bus-unknown', 'error', {ref: tr.id, bus: w.bus}));
    if (!finitePositive(w.Vn)) diagnostics.push(diag('winding-voltage-invalid', 'error', {transformer: tr.id, bus: w.bus, Vn: w.Vn}));
  }
  // 1. zonas: componentes conexos pelas ligações que não mudam o nível de tensão
  const parent = new Map(buses.map((b) => [b.id, b.id]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const t of net.ties ?? []) if (known.has(t.a) && known.has(t.b)) { const ra = find(t.a), rb = find(t.b); if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb); }
  const byRoot = new Map();
  for (const b of buses) { const r = find(b.id); if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push(b.id); }
  const zones = [...byRoot.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, ids]) => ({id: `Z:${ids[0]}`, buses: ids.sort(), Vb: null, source: null, path: [], status: 'unanchored'}));
  const zoneOf = new Map(); for (const z of zones) for (const id of z.buses) zoneOf.set(id, z);
  const zoneById = new Map(zones.map((z) => [z.id, z]));

  // 2. arestas de transformador entre zonas: enrolamento 1 contra cada outro, razão nominal de tensões de linha
  const edges = [];
  for (const tr of net.transformers ?? []) {
    const ws = (tr.windings ?? []).filter((w) => known.has(w.bus) && finitePositive(w.Vn));
    for (let i = 1; i < ws.length; i++) {
      const a = zoneOf.get(ws[0].bus), b = zoneOf.get(ws[i].bus), ratio = ws[i].Vn / ws[0].Vn;
      if (a === b) { diagnostics.push(diag('transformer-same-zone', 'error', {transformer: tr.id, buses: [ws[0].bus, ws[i].bus], zone: a.id})); continue; }
      edges.push({transformer: tr.id, from: a.id, to: b.id, fromBus: ws[0].bus, toBus: ws[i].bus, nominalRatio: ratio, residual: 1});
    }
  }
  edges.sort((x, y) => (x.transformer + x.toBus < y.transformer + y.toBus ? -1 : 1));

  // 3. bases manuais: duas bases diferentes na mesma zona são incompatíveis
  const manual = new Map();   // zona -> {Vb, buses}
  const anchors = [...buses.filter((b) => b.Vb !== undefined && b.Vb !== null).map((b) => ({bus: b.id, Vb: b.Vb, kind: 'manual'})), ...(options.anchor ? [{bus: options.anchor.bus, Vb: options.anchor.Vb, kind: 'anchor'}] : [])];
  const bad = new Set();
  for (const an of anchors) {
    if (!known.has(an.bus)) { diagnostics.push(diag('bus-unknown', 'error', {ref: 'anchor', bus: an.bus})); continue; }
    if (!finitePositive(an.Vb)) { diagnostics.push(diag('base-voltage-invalid', 'error', {bus: an.bus, Vb: an.Vb})); continue; }
    const z = zoneOf.get(an.bus), cur = manual.get(z.id);
    if (!cur) manual.set(z.id, {Vb: an.Vb, buses: [an.bus], kind: an.kind});
    else if (Math.abs(cur.Vb - an.Vb) > BASE_TOLERANCE * cur.Vb) { cur.buses.push(an.bus); cur.conflict = true; bad.add(z.id); }
    else cur.buses.push(an.bus);
  }
  for (const zid of [...bad].sort()) {
    const z = zoneById.get(zid), m = manual.get(zid);
    diagnostics.push(diag('base-incompatible-in-zone', 'error', {zone: zid, buses: m.buses.sort(), voltages: anchors.filter((a) => m.buses.includes(a.bus)).map((a) => ({bus: a.bus, Vb: a.Vb}))}));
    z.status = 'conflict';
  }

  // 4. propagação a partir das zonas-raiz (decisão explícita, base manual ou barra inicial) pelas razões nominais. Uma raiz tem a sua base e
  // não é atravessada: a diferença para a relação nominal é a relação residual (passo 5). Nada depende da ordem de percurso.
  const decided = new Map();
  for (const [zid, v] of Object.entries(options.decisions ?? {})) {
    if (!zoneById.has(zid)) diagnostics.push(diag('decision-zone-unknown', 'error', {zone: zid}));
    else if (!finitePositive(v)) diagnostics.push(diag('decision-invalid', 'error', {zone: zid, Vb: v}));
    else decided.set(zid, v);
  }
  const roots = zones.filter((z) => (decided.has(z.id) || manual.has(z.id)) && !bad.has(z.id)), isRoot = new Set(roots.map((z) => z.id));
  const adj = new Map(zones.map((z) => [z.id, []]));
  for (const e of edges) { adj.get(e.from).push({to: e.to, ratio: e.nominalRatio}); adj.get(e.to).push({to: e.from, ratio: 1 / e.nominalRatio}); }
  for (const list of adj.values()) list.sort((p, q) => (p.to < q.to ? -1 : p.to > q.to ? 1 : 0));
  const reach = new Map(zones.map((z) => [z.id, []]));   // zona -> [{Vb, path, origin}] por raiz que a alcança sem atravessar outra raiz
  for (const root of roots) {
    const rootVb = decided.get(root.id) ?? manual.get(root.id).Vb, seen = new Map([[root.id, {Vb: rootVb, path: [root.id]}]]), queue = [root.id];
    while (queue.length) {
      const cur = queue.shift(), st = seen.get(cur);
      for (const n of adj.get(cur)) {
        if (seen.has(n.to) || isRoot.has(n.to)) continue;
        seen.set(n.to, {Vb: st.Vb * n.ratio, path: [...st.path, n.to]}); queue.push(n.to);
      }
    }
    for (const [zid, st] of seen) if (zid !== root.id) reach.get(zid).push({Vb: st.Vb, path: st.path, origin: root.id});
  }
  for (const z of zones) {
    if (bad.has(z.id)) continue;
    const own = decided.get(z.id) ?? manual.get(z.id)?.Vb ?? null;
    if (own !== null) { z.Vb = own; z.source = decided.has(z.id) ? 'decision' : manual.get(z.id).kind === 'anchor' ? 'anchor' : 'manual'; z.path = [z.id]; z.status = 'resolved'; continue; }
    const c = reach.get(z.id).sort((p, q) => (p.origin < q.origin ? -1 : 1));
    if (!c.length) continue;   // sem âncora: segue sem base
    const ref = c[0].Vb;
    if (c.every((x) => Math.abs(x.Vb - ref) <= BASE_TOLERANCE * ref)) { z.Vb = ref; z.source = 'propagated'; z.path = c[0].path; z.status = 'resolved'; }
    else z.status = 'conflict';   // duas raízes chegam com valores diferentes: laço entre âncoras
  }
  // laços e transformadores em paralelo: toda aresta com ao menos uma ponta propagada deve fechar com a razão nominal, e só duas raízes (bases
  // manuais, decisões ou âncora) podem divergir da relação nominal (relação residual). Senão, TODAS as zonas propagadas daquele conjunto ficam sem base.
  const resolved = (zid) => zoneById.get(zid).Vb !== null, propagated = (zid) => zoneById.get(zid).source === 'propagated';
  const mismatch = (e) => Math.abs(zoneById.get(e.to).Vb - zoneById.get(e.from).Vb * e.nominalRatio) > BASE_TOLERANCE * zoneById.get(e.to).Vb;
  const badEdges = edges.filter((e) => resolved(e.from) && resolved(e.to) && (propagated(e.from) || propagated(e.to)) && mismatch(e));
  const groupOf = new Map(), groups = [];
  const visit = (zid, g) => { if (groupOf.has(zid)) return; groupOf.set(zid, g); g.zones.push(zid); for (const n of adj.get(zid)) if (propagated(n.to)) visit(n.to, g); };
  for (const e of badEdges) { const seed = [e.from, e.to].find(propagated); if (!groupOf.has(seed)) { const g = {zones: [], edges: []}; groups.push(g); visit(seed, g); } }
  for (const e of badEdges) groupOf.get([e.from, e.to].find(propagated)).edges.push(e);
  const tree = new Map(zones.map((z) => [z.id, {Vb: z.Vb, path: z.path}]));
  for (const g of groups) {
    const ids = g.zones.sort();
    diagnostics.push(diag('base-loop-inconsistent', 'error', {zone: ids[0], zones: ids, buses: ids.flatMap((id) => zoneById.get(id).buses).sort(),
      edges: g.edges.map((e) => ({transformer: e.transformer, from: e.from, to: e.to, nominalRatio: e.nominalRatio, VbFrom: tree.get(e.from).Vb, VbTo: tree.get(e.to).Vb, expectedTo: tree.get(e.from).Vb * e.nominalRatio})),
      candidates: ids.map((id) => ({zone: id, Vb: tree.get(id).Vb, path: tree.get(id).path, origin: tree.get(id).path[0]}))}));
    for (const id of ids) { const z = zoneById.get(id); z.Vb = null; z.source = null; z.path = []; z.status = 'conflict'; }
  }
  for (const z of zones) if (z.status === 'conflict' && !groupOf.has(z.id) && !bad.has(z.id)) {
    diagnostics.push(diag('base-loop-inconsistent', 'error', {zone: z.id, zones: [z.id], buses: z.buses, edges: [], candidates: reach.get(z.id).map((x) => ({zone: z.id, Vb: x.Vb, path: x.path, origin: x.origin}))}));
  }
  // 5. relação residual: uma base manual num enrolamento pode diferir da relação nominal (a diferença fica no modelo em pu)
  for (const e of edges) {
    const a = zoneById.get(e.from), b = zoneById.get(e.to);
    if (a.Vb === null || b.Vb === null) continue;
    e.residual = (b.Vb / a.Vb) / e.nominalRatio;
    if (Math.abs(e.residual - 1) > BASE_TOLERANCE) diagnostics.push(diag('base-residual-ratio', 'info', {transformer: e.transformer, from: e.from, to: e.to, nominalRatio: e.nominalRatio, residual: e.residual}));
  }
  for (const z of zones) if (z.status === 'unanchored') diagnostics.push(diag('base-unanchored', 'error', {zone: z.id, buses: z.buses}));
  // 6. valores por barra
  const busBase = new Map();
  for (const z of zones) for (const id of z.buses) {
    const v = z.Vb !== null && options.Sb !== undefined && optionsOk.Sb && optionsOk.phases ? baseValues({Sb: options.Sb, Vb: z.Vb, phases: options.phases ?? 'three'}) : null;
    busBase.set(id, {zone: z.id, Vb: z.Vb, ...(v ? {Zb: v.Zb, Ib: v.Ib} : {})});
  }
  const rank = {error: 0, warning: 1, info: 2};
  diagnostics.sort((p, q) => rank[p.severity] - rank[q.severity] || (p.code < q.code ? -1 : p.code > q.code ? 1 : 0));
  return {zones, busBase, edges, diagnostics, ok: !diagnostics.some((d) => d.severity === 'error')};
}
