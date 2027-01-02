// Período de amostragem herdado (Ts = -1, a convenção do Simulink) nos blocos discretos do FastSim. Sem DOM e sem dependência de aplicativo:
// o motor (model.js, compileModel) e o editor (inherit-ts-estimate.js, para mostrar o Ts herdado no inspetor) usam o mesmo algoritmo sobre um grafo
// genérico de nós. docs/FAST-SIM.md, "Tempo discreto e múltiplas taxas", "Ts herdado".
//
// Regras:
//  - um bloco com Ts = -1 toma o período (e o offset) do sinal que entra nele; com várias entradas discretas, o MENOR Ts (o mais rápido);
//  - a taxa de um sinal vem do bloco que o produz: bloco amostrado (Ts > 0: dtf, delay, zoh, amostrador…) dá o seu {Ts, offset};
//    `constant` não conta; bloco puro ou algébrico sem estado (ganho, soma, mux, Clarke/Park…) passa adiante a taxa das suas entradas (a menor, se forem várias);
//    outro bloco que herda passa adiante o Ts que herdou; os demais (fontes no tempo, tf contínua, integrador, sensores) são de tempo contínuo;
//  - `auto` (domain = 'auto' do Sample and Hold e dos flip-flops): discreto só se todas as entradas não constantes têm UMA mesma taxa {Ts, offset}; entrada contínua,
//    só constantes, taxas diferentes ou laço sem taxa: o bloco é contínuo, sem erro.
//  - entrada de tempo contínuo: erro (não há período para herdar); só constantes: erro; laço sem nenhum bloco com Ts definido: erro.
//  - em laço de realimentação (atraso que herda, cuja entrada depende da própria saída), a entrada que volta pelo laço é ignorada e valem as demais.
//  - o editor, que só avalia expressões constantes, pode ter blocos amostrados de Ts desconhecido ('unknown'): o Ts herdado fica desconhecido até simular.

/** Valor de Ts que pede a herança. */
export const INHERIT_TS = -1;

/** O valor de Ts pede herança: o número -1 ou o texto "-1" (com espaços). */
export function isInheritTs(v) {
  if (typeof v === 'number') return v === INHERIT_TS;
  if (typeof v === 'string') { const s = v.trim(); return s !== '' && Number(s) === INHERIT_TS; }
  if (Array.isArray(v) && v.length === 1) return isInheritTs(Array.isArray(v[0]) && v[0].length === 1 ? v[0][0] : v[0]);
  return false;
}

const same = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));

/** Núcleo da resolução (sem nós `auto`; um nó `auto` aqui é a sonda estrita de um bloco de domínio automático). */
function resolveCore(nodes) {
  const byId = new Map();
  for (const n of nodes) byId.set(n.id, n);
  const done = new Map();          // id -> taxa da saída: {Ts, offset, from} | 'const' | {continuous: id} | null (indefinida: só laço)
  const visiting = new Set();
  const PENDING = Symbol('pending');

  /** Combinação das entradas de um nó (puro ou que herda): a menor taxa discreta; contínua vence; só constantes -> 'const'; só laço -> null. */
  const combine = (node, strict = false) => {
    let best = null, unknown = null, constant = false, pending = false, mixed = false;
    for (let k = 0; k < (node.ins ?? []).length; k++) {
      const src = node.ins[k];
      if (src === undefined || src === null) continue;
      const r = rateOf(src);
      if (r === PENDING || r === null) { pending = true; continue; }
      if (r === 'const') { constant = true; continue; }
      if (r.continuous) return { continuous: r.continuous, input: k };
      if (r.unknown) { unknown ??= r; continue; }
      if (strict && best && !(same(r.Ts, best.Ts) && same(r.offset ?? 0, best.offset ?? 0))) mixed = true;
      if (!best || r.Ts < best.Ts && !same(r.Ts, best.Ts)) best = r;
    }
    if (unknown) return unknown;
    if (mixed) return { mixed: true };
    if (best) return best;
    if (pending) return null;
    return constant ? 'const' : null;
  };

  const rateOf = (id) => {
    if (done.has(id)) return done.get(id);
    const node = byId.get(id);
    if (!node) return { continuous: id };
    if (visiting.has(id)) return PENDING;
    let r;
    if (node.kind === 'sampled') r = { Ts: node.rate.Ts, offset: node.rate.offset ?? 0, from: id };
    else if (node.kind === 'unknown') r = { Ts: NaN, offset: NaN, from: id, unknown: true };
    else if (node.kind === 'const') r = 'const';
    else if (node.kind === 'continuous') r = { continuous: id };
    else {
      visiting.add(id);
      r = combine(node, node.kind === 'auto');
      visiting.delete(id);
      if (node.kind === 'inherit' && r && r.continuous) r = { continuous: r.continuous };   // a saída de quem falhou não propaga outra mensagem
      if (r && r.input !== undefined) r = { continuous: r.continuous };
      if (r === null && hasPendingLoop(node)) return null;   // dentro de um laço ainda em resolução: não fixa
    }
    done.set(id, r);
    return r;
  };
  const hasPendingLoop = (node) => (node.ins ?? []).some((s) => s !== undefined && s !== null && visiting.has(s));

  const rates = new Map(), errors = [], autoStatus = new Map();
  for (const node of byId.values()) {
    if (node.kind === 'auto') {   // probe of an automatic-domain block (see resolveInheritedTs): strict combination of its inputs, never an error
      visiting.add(node.id);
      const r = combine(node, true);
      visiting.delete(node.id);
      if (r && r !== 'const' && r.continuous === undefined && !r.mixed) rates.set(node.id, { Ts: r.Ts, offset: r.offset ?? 0, from: r.from, ...(r.unknown ? { unknown: true } : {}) });
      else autoStatus.set(node.id, r === null ? 'pending' : 'cont');   // null: nothing known yet (only blocks still unresolved or a loop); otherwise continuous, mixed rates or only constants
      continue;
    }
    if (node.kind !== 'inherit') continue;
    visiting.add(node.id);
    const r = combine(node);
    visiting.delete(node.id);
    if (r && r.continuous !== undefined) { errors.push({ id: node.id, reason: 'continuous', input: r.input, from: r.continuous }); done.set(node.id, { continuous: node.id }); continue; }
    if (r === 'const') { errors.push({ id: node.id, reason: 'const' }); done.set(node.id, 'const'); continue; }
    if (!r) { errors.push({ id: node.id, reason: 'loop' }); continue; }
    const out = { Ts: r.Ts, offset: r.offset ?? 0, from: r.from, ...(r.unknown ? { unknown: true } : {}) };
    rates.set(node.id, out);
    done.set(node.id, out);
  }
  return { rates, errors, autoStatus };
}

/**
 * Resolve o Ts dos nós que herdam.
 * @param {Iterable<{id:string, kind:'inherit'|'sampled'|'unknown'|'const'|'pure'|'continuous', rate?:{Ts:number, offset?:number}, ins:(string|undefined|null)[]}>} nodes
 *   `ins[k]` é o id do nó que produz a entrada k (undefined/null: entrada sem fonte, ignorada). `rate` só nos nós 'sampled'; 'unknown' é um bloco amostrado
 *   cujo Ts ainda não se sabe (editor). Um id que não está em `nodes` é tomado como de tempo contínuo (sensor das redes físicas).
 * @returns {{rates: Map<string, {Ts:number, offset:number, from:string, unknown?:true}>, errors: {id:string, reason:'continuous'|'const'|'loop', input?:number, from?:string}[]}}
 *   `from` em `rates`: o bloco amostrado de onde o período veio (com `unknown`, Ts e offset são NaN); em `errors`: o bloco de tempo contínuo que chega à
 *   entrada `input` (0-based).
 */
export function resolveInheritedTs(nodes) {
  const autos = nodes.filter((n) => n.kind === 'auto');
  if (!autos.length) { const { rates, errors } = resolveCore(nodes); return { rates, errors }; }
  // Automatic domain (Sample and Hold, flip-flops): a block is discrete, with the rate of its inputs, only if every non-constant input has ONE and the same rate;
  // continuous inputs, different rates or only constants make it continuous, without error. Blocks that read each other (registers in a ring) are resolved by
  // iterating the whole set to a fixed point, so the result never depends on the order of declaration: pass n sees the result of pass n-1 for the automatic blocks.
  const PROBE = '\u0000auto:';
  let state = new Map(autos.map((n) => [n.id, 'pending']));   // 'pending' | 'cont' | {Ts, offset, from}
  const stub = (n, s) => (s === 'pending' ? { id: n.id, kind: 'pure', ins: [] } : s === 'cont' ? { id: n.id, kind: 'continuous', ins: n.ins } : { id: n.id, kind: s.unknown ? 'unknown' : 'sampled', ...(s.unknown ? {} : { rate: { Ts: s.Ts, offset: s.offset } }), ins: n.ins });
  const pass = (st) => {
    const list = nodes.map((n) => (n.kind === 'auto' ? stub(n, st.get(n.id)) : n));
    for (const n of autos) list.push({ id: PROBE + n.id, kind: 'auto', ins: n.ins });
    const res = resolveCore(list), next = new Map();
    for (const n of autos) next.set(n.id, forced.has(n.id) ? 'cont' : res.rates.get(PROBE + n.id) ?? res.autoStatus.get(PROBE + n.id) ?? 'cont');
    return next;
  };
  // unknown rates (editor: a Ts that only the simulation knows) carry NaN: they are equal to each other by category, never by number
  const same = (a, b) => a === b || (typeof a === 'object' && typeof b === 'object' && !!a.unknown === !!b.unknown && (a.unknown || (a.Ts === b.Ts && a.offset === b.offset)));
  const forced = new Set();   // definitive continuous blocks: those nothing reached (a loop without a source) or that did not settle; continuous is absorbing, so it propagates to the blocks that read them
  for (let round = 0; round <= autos.length + 1; round++) {
    let unstable = [];
    for (let i = 0; i < autos.length + 4; i++) {
      const next = pass(state);
      unstable = autos.filter((n) => !same(next.get(n.id), state.get(n.id)));
      state = next;
      if (!unstable.length) break;
    }
    if (unstable.length) { for (const n of unstable) forced.add(n.id); state = pass(state); continue; }   // only the blocks that did not settle become continuous; independent parts keep their rates
    const pending = autos.filter((n) => state.get(n.id) === 'pending');
    if (!pending.length) break;
    for (const n of pending) forced.add(n.id);
    state = pass(state);
  }
  for (const n of autos) if (state.get(n.id) === 'pending') state.set(n.id, 'cont');
  const final = resolveCore(nodes.map((n) => (n.kind === 'auto' ? stub(n, state.get(n.id)) : n)));
  const rates = new Map(final.rates);
  for (const n of autos) { const s = state.get(n.id); if (s !== 'cont') rates.set(n.id, { Ts: s.Ts, offset: s.offset ?? 0, from: s.from, ...(s.unknown ? { unknown: true } : {}) }); }
  return { rates, errors: final.errors };
}

/** Texto (pt-BR) de um erro de `resolveInheritedTs`, para a mensagem do motor. */
export function inheritErrorText(e) {
  const head = `${e.id}: não foi possível herdar o período de amostragem`;
  if (e.reason === 'continuous' && /^__wm/.test(String(e.from))) return `${head}: a entrada vem dos pinos elétricos do medidor, uma medida contínua; defina Ts no bloco ou use a entrada por sinais depois de um amostrador`;
  if (e.reason === 'continuous') return `${head}: a entrada ${(e.input ?? 0) + 1} vem de ${e.from}, que é de tempo contínuo; defina Ts no bloco ou ponha um amostrador antes`;
  if (e.reason === 'const') return `${head}: as entradas só recebem constantes; defina Ts no bloco`;
  return `${head}: a entrada só vem de um laço sem nenhum bloco com Ts definido; defina Ts em algum bloco do laço`;
}
