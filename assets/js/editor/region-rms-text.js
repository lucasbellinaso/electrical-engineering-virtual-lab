// Texto editável dos relés de proteção, das cargas com frequência e dos compensadores estáticos da dinâmica RMS (docs/SEP-RMS-ANATEM.md).
// Cada linha é um item; `#` começa um comentário; `id:` no começo da linha dá o nome. As funções são puras: o inspetor guarda o texto e a região guarda os objetos.
//   relés:      U27: trip G voltage below=6900 delay=0.1          F81: trip G frequency above=62 delay=0.5
//               ERAC1: shed CP,CQ fraction=0.3 below=59.1 delay=0.1 machines=G
//   CER:        CER1: bus=l.a qcap=3e6 qind=1e6 droop=0.04 T=0.05
//   por carga:  CP: kpf=2 kqf=-1
// Limites em Hz e V de linha; potências em var; tempos em s.

const split = (text) => String(text ?? '').split(/\r?\n/).map((raw, k) => ({line: k + 1, body: raw.replace(/#.*$/, '').trim()})).filter((x) => x.body);
const NAME = /^[A-Za-z_][\w.\-]*$/;
/** `id:` do começo da linha, se houver. */
function head(body, fallback) {
  const m = /^([A-Za-z_][\w.\-]*)\s*:\s*(.*)$/.exec(body);
  return m ? {id: m[1], rest: m[2]} : {id: fallback, rest: body};
}
/** Tokens `chave=valor`; devolve também as palavras soltas. */
function tokens(rest) {
  const words = [], kv = {};
  for (const t of rest.split(/\s+/).filter(Boolean)) {
    const m = /^([A-Za-z_]\w*)=(.*)$/.exec(t);
    if (m) kv[m[1]] = m[2]; else words.push(t);
  }
  return {words, kv};
}
const numberOf = (v) => (v === undefined || v === '' ? NaN : Number(v));
const fmt = (v) => String(v);

function numbersIn(kv, keys, errors, line) {
  const out = {};
  for (const k of keys) {
    if (kv[k] === undefined) continue;
    const n = numberOf(kv[k]);
    if (!Number.isFinite(n)) errors.push({line, reason: `${k}=${kv[k]}`}); else out[k] = n;
  }
  return out;
}
function unknown(kv, allowed, errors, line) {
  for (const k of Object.keys(kv)) if (!allowed.includes(k)) errors.push({line, reason: `${k}=`});
}

/** @returns {{list: object[], errors: {line:number, reason:string}[]}} */
export function parseRelays(text) {
  const list = [], errors = [], ids = new Set();
  split(text).forEach(({line, body}, k) => {
    const {id, rest} = head(body, `relay${k + 1}`), {words, kv} = tokens(rest), kind = words[0];
    const before = errors.length;
    if (!NAME.test(id) || ids.has(id)) errors.push({line, reason: `id ${id}`});
    ids.add(id);
    if (kind === 'trip') {
      const [, machine, quantity] = words;
      if (!machine || !['voltage', 'frequency'].includes(quantity) || words.length !== 3) errors.push({line, reason: 'trip <máquina> <voltage|frequency>'});
      unknown(kv, ['below', 'above', 'delay'], errors, line);
      const n = numbersIn(kv, ['below', 'above', 'delay'], errors, line);
      if (n.below === undefined && n.above === undefined) errors.push({line, reason: 'below/above'});
      if (errors.length === before) list.push({id, type: 'trip', machine, quantity, ...n});
    } else if (kind === 'shed') {
      const loads = (words[1] ?? '').split(',').filter(Boolean);
      if (!loads.length || words.length !== 2) errors.push({line, reason: 'shed <carga[,carga]>'});
      unknown(kv, ['fraction', 'below', 'above', 'delay', 'machines'], errors, line);
      const n = numbersIn(kv, ['fraction', 'below', 'above', 'delay'], errors, line);
      if (n.fraction === undefined) errors.push({line, reason: 'fraction'});
      if (n.below === undefined && n.above === undefined) errors.push({line, reason: 'below/above'});
      const machines = kv.machines ? kv.machines.split(',').filter(Boolean) : undefined;
      if (errors.length === before) list.push({id, type: 'shed', loads, ...n, ...(machines ? {machines} : {})});
    } else errors.push({line, reason: `tipo ${kind ?? ''}`.trim()});
  });
  return {list, errors};
}
export function formatRelays(list) {
  return (Array.isArray(list) ? list : []).map((r) => {
    const opts = (keys) => keys.filter((k) => r[k] !== undefined).map((k) => `${k}=${fmt(r[k])}`);
    if (r.type === 'trip') return [`${r.id}:`, 'trip', r.machine, r.quantity, ...opts(['below', 'above', 'delay'])].join(' ');
    return [`${r.id}:`, 'shed', (r.loads ?? []).join(','), ...opts(['fraction', 'below', 'above', 'delay']), ...(r.machines ? [`machines=${r.machines.join(',')}`] : [])].join(' ');
  }).join('\n');
}

export function parseSvcs(text) {
  const list = [], errors = [], ids = new Set();
  split(text).forEach(({line, body}, k) => {
    const {id, rest} = head(body, `svc${k + 1}`), {words, kv} = tokens(rest), before = errors.length;
    if (!NAME.test(id) || ids.has(id)) errors.push({line, reason: `id ${id}`});
    ids.add(id);
    if (words.length) errors.push({line, reason: words[0]});
    unknown(kv, ['bus', 'qcap', 'qind', 'droop', 'T'], errors, line);
    const n = numbersIn(kv, ['qcap', 'qind', 'droop', 'T'], errors, line);
    if (!kv.bus) errors.push({line, reason: 'bus'});
    if (!(n.qcap > 0 || n.qind > 0)) errors.push({line, reason: 'qcap/qind'});
    if (n.qcap < 0 || n.qind < 0 || n.droop <= 0 || n.T <= 0) errors.push({line, reason: 'qcap/qind/droop/T'});
    if (errors.length === before) list.push({id, bus: kv.bus, ...n});
  });
  return {list, errors};
}
export function formatSvcs(list) {
  return (Array.isArray(list) ? list : []).map((q) => [`${q.id}:`, `bus=${q.bus}`, ...['qcap', 'qind', 'droop', 'T'].filter((k) => q[k] !== undefined).map((k) => `${k}=${fmt(q[k])}`)].join(' ')).join('\n');
}

/** Comutadores de tap sob carga: `OLTC1: transformer=T1 vref=1.0 deadband=0.01 step=0.0125 steps=8 delay=30 tapDelay=5` (vref, banda e passo em pu; delay e tapDelay em s). */
export function parseOltcs(text) {
  const list = [], errors = [], ids = new Set(), KEYS = ['vref', 'deadband', 'step', 'steps', 'delay', 'tapDelay'];
  split(text).forEach(({line, body}, k) => {
    const {id, rest} = head(body, `oltc${k + 1}`), {words, kv} = tokens(rest), before = errors.length;
    if (!NAME.test(id) || ids.has(id)) errors.push({line, reason: `id ${id}`});
    ids.add(id);
    if (words.length) errors.push({line, reason: words[0]});
    unknown(kv, ['transformer', ...KEYS], errors, line);
    const n = numbersIn(kv, KEYS, errors, line);
    if (!kv.transformer) errors.push({line, reason: 'transformer'});
    if (n.vref <= 0 || n.step <= 0 || n.deadband < 0 || n.delay < 0 || n.tapDelay < 0 || (n.steps !== undefined && !(Number.isInteger(n.steps) && n.steps > 0))) errors.push({line, reason: KEYS.join('/')});
    if (n.deadband !== undefined && n.deadband < (n.step ?? 0.0125) / 2) errors.push({line, reason: 'deadband < step/2'});
    if (errors.length === before) list.push({id, transformer: kv.transformer, ...n});
  });
  return {list, errors};
}
export function formatOltcs(list) {
  return (Array.isArray(list) ? list : []).map((q) => [`${q.id}:`, `transformer=${q.transformer}`, ...['vref', 'deadband', 'step', 'steps', 'delay', 'tapDelay'].filter((k) => q[k] !== undefined).map((k) => `${k}=${fmt(q[k])}`)].join(' ')).join('\n');
}

/** Fontes shunt comandadas: `INV1: bus=l.a kind=current P=1.5e6 Q=3e5 g=0 b=0` (corrente, com admitância g + jb em paralelo, S) ou `INV2: bus=l.a kind=voltage P=1e6 Q=0 r=1.5 x=6` (fem com r + jx em série, Ω). */
export function parseInverters(text) {
  const list = [], errors = [], ids = new Set(), KEYS = ['P', 'Q', 'g', 'b', 'r', 'x'];
  split(text).forEach(({line, body}, k) => {
    const {id, rest} = head(body, `inv${k + 1}`), {words, kv} = tokens(rest), before = errors.length;
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(id) || ids.has(id)) errors.push({line, reason: `id ${id}`});
    ids.add(id);
    if (words.length) errors.push({line, reason: words[0]});
    unknown(kv, ['bus', 'kind', ...KEYS], errors, line);
    const n = numbersIn(kv, KEYS, errors, line);
    if (!kv.bus) errors.push({line, reason: 'bus'});
    if (!['current', 'voltage'].includes(kv.kind)) errors.push({line, reason: `kind ${kv.kind ?? ''}`.trim()});
    if (kv.kind === 'voltage' && !(Math.hypot(n.r ?? 0, n.x ?? 0) > 0)) errors.push({line, reason: 'r/x'});
    if (kv.kind === 'current' && (n.g < 0)) errors.push({line, reason: 'g'});
    if (errors.length === before) list.push({id, bus: kv.bus, kind: kv.kind, ...n});
  });
  return {list, errors};
}
export function formatInverters(list) {
  return (Array.isArray(list) ? list : []).map((q) => [`${q.id}:`, `bus=${q.bus}`, `kind=${q.kind}`, ...['P', 'Q', 'g', 'b', 'r', 'x'].filter((k) => q[k] !== undefined).map((k) => `${k}=${fmt(q[k])}`)].join(' ')).join('\n');
}

/** Coeficientes por carga: `CP: kpf=2 kqf=-1` -> {CP: {kpf: 2, kqf: -1}}. */
export function parseLoadFreq(text) {
  const loads = {}, errors = [];
  split(text).forEach(({line, body}) => {
    const m = /^([A-Za-z_][\w.\-]*)\s*:\s*(.*)$/.exec(body);
    if (!m) { errors.push({line, reason: 'carga:'}); return; }
    const {words, kv} = tokens(m[2]), before = errors.length;
    if (words.length) errors.push({line, reason: words[0]});
    unknown(kv, ['kpf', 'kqf'], errors, line);
    const n = numbersIn(kv, ['kpf', 'kqf'], errors, line);
    if (!Object.keys(n).length) errors.push({line, reason: 'kpf/kqf'});
    if (errors.length === before) loads[m[1]] = n;
  });
  return {loads, errors};
}
export function formatLoadFreq(loads) {
  return Object.entries(loads ?? {}).map(([id, v]) => [`${id}:`, ...['kpf', 'kqf'].filter((k) => v[k] !== undefined).map((k) => `${k}=${fmt(v[k])}`)].join(' ')).join('\n');
}
