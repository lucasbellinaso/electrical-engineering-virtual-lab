// Etapa C2: número de relógio (grupo vetorial) do transformador trifásico. docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 8.3.
// O modelo legado fixa uma orientação de Δ (enrolamento k da fase k à k+1) e liga o enrolamento k do secundário à fase k: dá Dyn11 e Yd1 (Y–Y e Δ–Δ: relógio 0).
// Aqui o número de relógio h (0..11, o secundário atrasa h·30° do primário em sequência positiva) escolhe a ligação por três variações exatas, achadas por fasores:
//   flip1/flip2  orientação do Δ (fase k a k+1 ou a k+2), só nos lados em triângulo;  rot  secundário ligado à fase k+rot (múltiplos de 120°);  pol  terminais do secundário trocados (180°).
// `clockPlan` é PURO e não olha o desenho: a defasagem vem da ligação, nunca do símbolo.
const TAU = 2 * Math.PI, cexp = (a) => ({re: Math.cos(a), im: Math.sin(a)});
const cmul = (a, b) => ({re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re});
const cdiv = (a, b) => { const d = b.re * b.re + b.im * b.im; return {re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d}; };
const csub = (a, b) => ({re: a.re - b.re, im: a.im - b.im});
const phase = (k) => cexp(-TAU * k / 3);   // tensão de fase k em sequência positiva (A = 0°, B = −120°, C = +120°)

/** Avanço (graus, em (−180, 180]) da tensão do terminal `a` do secundário sobre a do terminal `A` do primário, em sequência positiva, para uma ligação. */
export function leadOf({conn1, conn2, flip1 = 0, flip2 = 0, rot = 0, pol = 0}) {
  const d1 = flip1 ? 2 : 1, d2 = flip2 ? 2 : 1;
  const w1 = conn1 === 'D' ? csub(phase(0), phase(d1)) : phase(0);   // tensão do enrolamento 0 do primário
  const u = pol ? {re: -w1.re, im: -w1.im} : w1;                       // enrolamento 0 do secundário (relação 1:1)
  const m = rot % 3;                                                    // o enrolamento 0 liga o terminal m
  const Vm = conn2 === 'D' ? cdiv(u, cmul(phase(m), csub({re: 1, im: 0}, phase(d2)))) : u;   // coeficiente c de V_m = c·phase(m)
  const V0 = conn2 === 'D' ? Vm : cdiv(u, phase(m));                    // tensão do terminal 0 do secundário
  let deg = Math.atan2(V0.im, V0.re) * 180 / Math.PI;
  deg = ((deg + 180) % 360 + 360) % 360 - 180;
  return deg === -180 ? 180 : Math.round(deg * 1e9) / 1e9;
}

/** Número de relógio do modelo legado (sem `clock`): o que o transformador faz hoje. */
export const legacyClock = (conn1, conn2) => { const lead = leadOf({conn1, conn2}); return ((Math.round(-lead / 30) % 12) + 12) % 12; };

/**
 * Ligação que dá o relógio `clock` (0..11) para `conn1`–`conn2`, ou null se o par não alcança (Y–Y e Δ–Δ: relógios pares; Y–Δ e Δ–Y: ímpares).
 * Prefere a menor mudança em relação ao legado, de modo que o legado é sempre a solução do seu próprio relógio.
 */
export function clockPlan(conn1, conn2, clock) {
  const h = Number(clock);
  if (!Number.isInteger(h) || h < 0 || h > 11) return null;
  const want = ((-30 * h + 180) % 360 + 360) % 360 - 180 || 0;
  const cands = [];
  for (let flip1 = 0; flip1 <= (conn1 === 'D' ? 1 : 0); flip1++) for (let flip2 = 0; flip2 <= (conn2 === 'D' ? 1 : 0); flip2++) for (let rot = 0; rot < 3; rot++) for (let pol = 0; pol < 2; pol++) cands.push({flip1, flip2, rot, pol});
  const cost = (c) => c.flip1 * 8 + c.flip2 * 4 + c.rot * 2 + c.pol;   // menor mudança primeiro (legado = custo 0)
  const diff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
  const hit = cands.filter((c) => diff(leadOf({conn1, conn2, ...c}), want === -180 ? 180 : want) < 1e-6).sort((a, b) => cost(a) - cost(b));
  return hit[0] ?? null;
}
export const reachableClocks = (conn1, conn2) => Array.from({length: 12}, (_, h) => h).filter((h) => clockPlan(conn1, conn2, h));
