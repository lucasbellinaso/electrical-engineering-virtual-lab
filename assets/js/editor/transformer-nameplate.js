// Etapa C2: dados de placa do transformador trifásico -> parâmetros do modelo EMT (`transformer3ph`). Módulo PURO. docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 8.3.
// Os valores derivados são calculados UMA vez (quem chama grava os parâmetros e guarda a origem, como em `bases.js`); nada aqui altera o modelo físico.
//   Vw_k   tensão do enrolamento: Vn/√3 em Y, Vn (linha) em Δ        n2 = Vw2/Vw1 (n1 = 1)
//   Zb_k   impedância base do enrolamento: Vw_k² / (Snom/3)           (Y: Vn²/Snom; Δ: 3·Vn²/Snom); num banco incompleto (`phases`), Snom divide-se pelas unidades presentes
//   z%     impedância de curto-circuito, com ângulo atan(x/r); a hipótese declarada de divisão entre enrolamentos é `split` (50/50 por padrão): r1, ll1 no
//          enrolamento 1 e r2, ll2 no 2, cada um na base do seu enrolamento
//   i0%    corrente de magnetização a vazio (pu da nominal): lm = Zb1 / (ω·i0)      P0   perdas a vazio (pu de Snom): rpar = Zb1 / p0
import {evalConstant} from '../fastsim/sample-rate.js';
import {phaseList} from './phase-sets.js?v=1.1.183';

export const NAMEPLATE_FIELDS = Object.freeze(['Snom', 'Vn1', 'Vn2', 'conn1', 'conn2', 'grounding1', 'grounding2', 'zpu', 'xr', 'i0pu', 'p0pu', 'f', 'split']);

/** @returns {{ok:true, params:object, origin:object, derived:object} | {ok:false, code:string, field:string}} */
export function deriveNameplate(plate) {
  const p = {f: 60, split: 0.5, xr: 10, i0pu: 0, p0pu: 0, conn1: 'D', conn2: 'Y', ...plate}, units = phaseList(p).length;   // `phases`: as unidades monofásicas presentes, que dividem Snom
  const bad = (field, code = 'nameplate-invalid') => ({ok: false, code, field});
  const fin = (k) => typeof p[k] !== 'boolean' && p[k] !== null && p[k] !== '' && Number.isFinite(Number(p[k]));   // finito de verdade: Infinity, NaN e '1e309' são recusados
  for (const k of ['Snom', 'Vn1', 'Vn2', 'zpu', 'f']) if (!fin(k) || !(Number(p[k]) > 0)) return bad(k);
  for (const k of ['conn1', 'conn2']) if (p[k] !== 'Y' && p[k] !== 'D') return bad(k);
  for (const k of ['grounding1', 'grounding2']) if (p[k] !== undefined && !['pin', 'solid', 'open'].includes(p[k])) return bad(k);   // aterramento do neutro de um lado em Y (só vale em Y)
  if (!fin('split') || !(Number(p.split) >= 0 && Number(p.split) <= 1)) return bad('split');
  for (const k of ['xr', 'i0pu', 'p0pu']) if (!fin(k) || !(Number(p[k]) >= 0)) return bad(k);
  const w = 2 * Math.PI * Number(p.f), vw = (vn, c) => (c === 'D' ? Number(vn) : Number(vn) / Math.sqrt(3));
  const Vw1 = vw(p.Vn1, p.conn1), Vw2 = vw(p.Vn2, p.conn2), Sph = Number(p.Snom) / units;
  const Zb1 = Vw1 * Vw1 / Sph, Zb2 = Vw2 * Vw2 / Sph;
  const theta = Math.atan(Number(p.xr)), z = Number(p.zpu), rz = z * Math.cos(theta), xz = z * Math.sin(theta);
  const params = {
    n1: 1, n2: Vw2 / Vw1,
    r1: p.split * rz * Zb1, r2: (1 - p.split) * rz * Zb2,
    ll1: p.split * xz * Zb1 / w, ll2: (1 - p.split) * xz * Zb2 / w,
    ...(p.i0pu > 0 ? {lm: Zb1 / (w * Number(p.i0pu))} : {}),
    ...(p.p0pu > 0 ? {rpar: Zb1 / Number(p.p0pu)} : {}),
  };
  if (!Object.values(params).every(Number.isFinite)) return bad('result', 'nameplate-overflow');   // dados finitos que estouram na conversão (extremos)
  const Inom1 = Number(p.Snom) / (Math.sqrt(3) * Number(p.Vn1)), Inom2 = Number(p.Snom) / (Math.sqrt(3) * Number(p.Vn2));
  // escolhas de texto do modelo (enumerações), à parte dos parâmetros numéricos: ligação e aterramento do neutro (este só vale em Y)
  const choices = {conn1: p.conn1, conn2: p.conn2, ...(p.conn1 === 'Y' && p.grounding1 ? {grounding1: p.grounding1} : {}), ...(p.conn2 === 'Y' && p.grounding2 ? {grounding2: p.grounding2} : {})};
  return {ok: true, params, choices, origin: {source: 'nameplate', plate: {...p}}, derived: {Zb1, Zb2, Vw1, Vw2, Inom1, Inom2, Zcc1: z * Zb1}};
}

/**
 * Fonte única da forma de placa do `transformer3ph` (`inputMode = plate`, dois enrolamentos): campos de texto do componente (`Snom`, `Vn1`, `Vn2`, `zpct`, `xr`, `i0pct`, `p0pct`,
 * `fn`, `conn1`, `conn2`) -> os parâmetros elétricos (`n1`, `n2`, `r1`, `r2`, `ll1`, `ll2`, `lm`, `rpar`) como texto. Só números: expressão ou parâmetro simbólico é recusado com o
 * campo. Sem i0 e P0 não há ramo de magnetização (`lm = 0`, `rpar = 0`). Usada pelo inspetor (derive), pela inserção com preset e pela compilação do modelo (qualquer origem: texto
 * EVLM, JSON ou diagrama), de modo que a placa é a fonte e os valores elétricos nunca ficam desatualizados.
 * @returns {{ok:true, set:object} | {ok:false, error:string}}
 */
export function plateModelParams(p, fmt = (v) => String(v)) {
  const keys = ['Snom', 'Vn1', 'Vn2', 'zpct', 'xr', 'i0pct', 'p0pct', 'fn'];
  const v = keys.map((k) => evalConstant(p[k]));
  const bad = keys.find((k, i) => v[i] === null);
  if (bad) return {ok: false, error: `${bad}: a placa aceita só números (não expressões nem parâmetros do modelo)`};
  const [Snom, Vn1, Vn2, zpct, xr, i0, p0, f] = v;
  const d = deriveNameplate({Snom, Vn1, Vn2, zpu: zpct / 100, xr, i0pu: i0 / 100, p0pu: p0 / 100, f, conn1: p.conn1 ?? 'Y', conn2: p.conn2 ?? 'Y', ...(p.phases === undefined ? {} : {phases: p.phases})});
  if (!d.ok) return {ok: false, error: `${{zpu: 'zpct', i0pu: 'i0pct', p0pu: 'p0pct'}[d.field] ?? d.field}: ${d.code}`};   // o campo do usuário, não o da derivação em pu
  const q = d.params;
  return {ok: true, set: {n1: fmt(q.n1), n2: fmt(q.n2), r1: fmt(q.r1), r2: fmt(q.r2), ll1: fmt(q.ll1), ll2: fmt(q.ll2), lm: q.lm !== undefined ? fmt(q.lm) : fmt(0), rpar: q.rpar !== undefined ? fmt(q.rpar) : fmt(0)}};
}
