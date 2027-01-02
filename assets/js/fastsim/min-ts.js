// Menor período (Ts mínimo) entre os sistemas da simulação do FastSim: blocos amostrados (Ts > 0) e geradores de PWM
// (portadora `carrier` e `pulse` por frequência ou período). É o passo "ideal" de referência: dt deve dividir o Ts mínimo
// com folga para que todas as amostragens e comutações caiam em instantes da grade de simulação.
// Sem DOM; os mesmos critérios servem ao motor (parâmetros já avaliados) e ao editor (estimativa antes de simular).
import { evalConstant } from './sample-rate.js';

const positive = (x) => (Number.isFinite(x) && x > 0 ? x : null);

/**
 * Período de um componente/bloco: `{Ts, kind}` com kind 'sampled' (tempo discreto), 'pwm' (portadora ou pulso periódico) ou null.
 * @param {string} type  tipo do bloco
 * @param {object} params  parâmetros (valores brutos; `ev` os converte em número, ou devolve null se não resolvidos)
 * @param {(v:any)=>number|null} ev
 */
export function periodOf(type, params = {}, ev = Number) {
  const num = (v) => { if (v === undefined || v === null || v === '') return null; const x = ev(v); return typeof x === 'number' ? x : null; };
  if (type === 'carrier') { const f = positive(num(params.f)); return f ? { Ts: 1 / f, kind: 'pwm' } : null; }
  if (type === 'pulse') {
    const T = params.timing === 'freq' ? (positive(num(params.f)) ? 1 / num(params.f) : null) : positive(num(params.per));
    return T ? { Ts: T, kind: 'pwm' } : null;
  }
  if (type === 'unwrap' && String(params.mode ?? 'unwrap').toLowerCase() === 'wrap') return null;   // wrap has no state: domain, Ts and offset are ignored
  if (['timer', 'sample_hold', 'latch', 'lut', 'edge_detect', 'counter', 'fsm', 'unwrap', 'rate_limiter', 'relay', 'backlash'].includes(type) && params.domain !== 'discrete') return null;
  if (type === 'sampler' || params.Ts !== undefined) { const Ts = positive(num(params.Ts)); return Ts ? { Ts, kind: 'sampled' } : null; }
  return null;
}

/** O menor período entre os itens `{id, type, params}`: `{Ts, id, type, kind}` ou null se não há sistema amostrado nem PWM. */
export function minSamplingPeriod(items, ev = Number) {
  let best = null;
  for (const it of items ?? []) {
    let r; try { r = periodOf(it.type, it.params ?? {}, ev); } catch { r = null; }
    if (r && (!best || r.Ts < best.Ts)) best = { Ts: r.Ts, id: it.id, type: it.type, kind: r.kind };
  }
  return best;
}

/** Valores escalares numéricos de constantes/parâmetros de um modelo (para resolver expressões simples como `1/fsw`). */
function scalarsOf(m) {
  const vars = {};
  for (const group of [m?.constants, m?.parameters]) {
    for (const [k, v] of Object.entries(group ?? {})) {
      const x = group === m?.parameters ? v?.value : v;
      const n = typeof x === 'number' ? x : evalConstant(x);
      if (Number.isFinite(n)) vars[k] = n;
    }
  }
  return vars;
}

/**
 * Estimativa estática (antes de simular) a partir do modelo salvo: diagrama raiz e submodelos. Avalia números, pi, + - * / ^ e as
 * constantes/parâmetros numéricos do modelo; o que depender de scripts fica de fora (o motor dá o valor exato ao simular).
 */
export function estimateMinTs(model) {
  const rootVars = scalarsOf(model), items = [];
  const scan = (diagram, vars, prefix) => {
    for (const c of diagram?.components ?? []) items.push({ id: prefix + c.id, type: c.type, params: c.params ?? {}, vars });
  };
  scan(model?.diagram, rootVars, '');
  for (const [name, sub] of Object.entries(model?.submodels ?? {})) scan(sub?.diagram, { ...rootVars, ...scalarsOf(sub) }, `${name}/`);
  let best = null;
  for (const it of items) {
    const r = minSamplingPeriod([it], (v) => (typeof v === 'number' ? v : evalConstant(v, it.vars)));
    if (r && (!best || r.Ts < best.Ts)) best = r;
  }
  return best;
}

/**
 * Spice: o SPICE não tem sistemas discretos; o análogo do PWM são as fontes periódicas (quadrada, triangular, dente de serra por
 * frequência; PULSE por período). Devolve o menor período `{Ts, id}` entre as fontes do documento, ou null.
 * @param {{id:string, params?:object}[]} components
 * @param {(text:string, unit:string)=>number} parse  leitor de números com sufixo SPICE/SI ("10k" → 1e4)
 */
export function minSourcePeriod(components, parse) {
  let best = null;
  for (const c of components ?? []) {
    const p = c.params ?? {};
    let T = null;
    try {
      if (p.mode === 'square' || p.mode === 'triangle' || p.mode === 'sawtooth') { const f = parse(p.freq ?? '1k', 'Hz'); T = f > 0 ? 1 / f : null; }
      else if (p.mode === 'pulse') { const per = parse(p.per ?? '1m', 's'); T = per > 0 ? per : null; }
    } catch { T = null; }
    if (T && Number.isFinite(T) && (!best || T < best.Ts)) best = { Ts: T, id: c.id };
  }
  return best;
}
