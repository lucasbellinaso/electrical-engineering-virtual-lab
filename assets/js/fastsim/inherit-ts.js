// Período de amostragem herdado (Ts = -1, a convenção do Simulink) nos blocos discretos do FastSim. Sem DOM e sem dependência de aplicativo:
// o motor (model.js, compileModel) e o editor (inherit-ts-estimate.js, para mostrar o Ts herdado no inspetor) usam o mesmo algoritmo sobre um grafo
// genérico de nós. docs/FAST-SIM.md, "Tempo discreto e múltiplas taxas", "Ts herdado".
//
// Regras:
//  - um bloco com Ts = -1 toma o período (e o offset) do sinal que entra nele; com várias entradas discretas, o MENOR Ts (o mais rápido);
//  - a taxa de um sinal vem do bloco que o produz: bloco amostrado (Ts > 0: dtf, delay, zoh, amostrador…) dá o seu {Ts, offset};
//    `constant` não conta; bloco puro (ganho, soma, mux…) passa adiante a taxa das suas entradas (a menor, se forem várias);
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
      if (node.kind === 'auto') {   // automatic domain: discrete only when every non-constant input has one and the same rate; otherwise the block is continuous (never an error)
        if (r === null && hasPendingLoop(node)) return null;
        r = r && r !== 'const' && r.continuous === undefined && !r.mixed ? r : { continuous: id };
      }
      if (node.kind === 'inherit' && r && r.continuous) r = { continuous: r.continuous };   // a saída de quem falhou não propaga outra mensagem
      if (r && r.input !== undefined) r = { continuous: r.continuous };
      if (r === null && hasPendingLoop(node)) return null;   // dentro de um laço ainda em resolução: não fixa
    }
    done.set(id, r);
    return r;
  };
  const hasPendingLoop = (node) => (node.ins ?? []).some((s) => s !== undefined && s !== null && visiting.has(s));

  const rates = new Map(), errors = [];
  for (const node of byId.values()) {
    if (node.kind === 'auto') {
      const r = rateOf(node.id);
      if (r && r.continuous === undefined) rates.set(node.id, { Ts: r.Ts, offset: r.offset ?? 0, from: r.from, ...(r.unknown ? { unknown: true } : {}) });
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
  return { rates, errors };
}

/** Texto (pt-BR) de um erro de `resolveInheritedTs`, para a mensagem do motor. */
export function inheritErrorText(e) {
  const head = `${e.id}: não foi possível herdar o período de amostragem`;
  if (e.reason === 'continuous' && /^__wm/.test(String(e.from))) return `${head}: a entrada vem dos pinos elétricos do medidor, uma medida contínua; defina Ts no bloco ou use a entrada por sinais depois de um amostrador`;
  if (e.reason === 'continuous') return `${head}: a entrada ${(e.input ?? 0) + 1} vem de ${e.from}, que é de tempo contínuo; defina Ts no bloco ou ponha um amostrador antes`;
  if (e.reason === 'const') return `${head}: as entradas só recebem constantes; defina Ts no bloco`;
  return `${head}: a entrada só vem de um laço sem nenhum bloco com Ts definido; defina Ts em algum bloco do laço`;
}
