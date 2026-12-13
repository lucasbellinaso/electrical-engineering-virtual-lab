// Leitura de taxa de amostragem para o desenho dos blocos discretos do Fast Sim (sem DOM, sem variáveis do modelo).
// O único campo editável é o período Ts (número ou expressão, como nos demais parâmetros); fs = 1/Ts (Hz) e ωs = 2π/Ts (rad/s)
// são apenas resultados de cálculo mostrados abaixo do bloco. A simulação usa o Ts já avaliado pelo motor (com as variáveis do init);
// aqui só se avaliam expressões constantes (números, pi, + - * / ^ e parênteses). Com variáveis, devolve null (nada a mostrar).

/** Valor numérico de uma expressão constante, ou null se tiver variáveis, funções ou erro de sintaxe. */
export function evalConstant(src) {
  const s = String(src ?? '').trim();
  if (!s || s.length > 200) return null;
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const bad = () => { throw new SyntaxError('x'); };
  function primary() {
    ws();
    if (s[i] === '(') { i++; const v = add(); ws(); if (s[i] !== ')') bad(); i++; return v; }
    const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(s.slice(i));
    if (m) { i += m[0].length; return Number(m[0]); }
    if (/^pi(?![\w.])/.test(s.slice(i))) { i += 2; return Math.PI; }
    return bad();
  }
  function unary() { ws(); if (s[i] === '-') { i++; return -unary(); } if (s[i] === '+') { i++; return unary(); } return power(); }
  function power() { const b = primary(); ws(); if (s[i] === '^') { i++; return b ** unary(); } return b; }
  function mul() { let v = unary(); for (;;) { ws(); if (s[i] === '*') { i++; v *= unary(); } else if (s[i] === '/') { i++; v /= unary(); } else return v; } }
  function add() { let v = mul(); for (;;) { ws(); if (s[i] === '+') { i++; v += mul(); } else if (s[i] === '-') { i++; v -= mul(); } else return v; } }
  try { const v = add(); ws(); return i === s.length && Number.isFinite(v) ? v : null; } catch { return null; }
}

const fmt = (v) => String(Number(v.toPrecision(5)));

/** {fs, ws} em texto ("10000 Hz", "62832 rad/s") para um Ts constante > 0; senão null. */
export function rateReadout(TsExpr) {
  const Ts = evalConstant(TsExpr);
  if (!(Ts > 0)) return null;
  return { fs: `${fmt(1 / Ts)} Hz`, ws: `${fmt(2 * Math.PI / Ts)} rad/s` };
}

/** Number of native intervals between recorded samples, allowing for rounding at exact multiples. */
export function recordingStride(interval, period) {
  const ratio = interval / period;
  const nearest = Math.round(ratio);
  if (Number.isFinite(ratio) && Math.abs(ratio - nearest) <= 4 * Number.EPSILON * ratio) return Math.max(1, nearest);
  return Math.max(1, Math.ceil(ratio));
}
