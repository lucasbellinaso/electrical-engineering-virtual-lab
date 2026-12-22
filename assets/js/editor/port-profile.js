// Etapa U4: perfil de portas por contexto (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seções 4.1 e 13). Módulo PURO, sem DOM.
// Um componente com perfil alternativo guarda o parâmetro oculto `view` ('conv' = convencional, 'uni' = unifilar; ausente = 'conv'). Em `uni`, os pinos físicos de cada lado
// trifásico são trocados por UMA porta agrupada identificada (`b.e#ABC`) e o neutro vira um pino elétrico próprio. O mapa de compilação abaixo diz a qual pino físico
// cada condutor da porta agrupada corresponde: a compilação achata a porta nos MESMOS pinos do convencional, então a netlist (e a resposta física) não muda.
import {bundleDomain} from './conductors.js?v=1.1.183';

export const VIEWS = Object.freeze(['conv', 'uni']);
export const viewOf = (params) => (params?.view === 'uni' ? 'uni' : 'conv');

// transformer3ph: lado H (A B C / N), X (a b c / n) e, com três enrolamentos, T (t1 t2 t3 / tn). Um lado em triângulo não tem neutro (como no perfil convencional).
const SIDES = [
  {group: 'H', neutral: 'Hn', pins: ['A', 'B', 'C'], neutralPin: 'N', conn: 'conn1'},
  {group: 'X', neutral: 'Xn', pins: ['a', 'b', 'c'], neutralPin: 'n', conn: 'conn2'},
  {group: 'T', neutral: 'Tn', pins: ['t1', 't2', 't3'], neutralPin: 'tn', conn: 'conn3', when: (p) => String(p.windings) === '3'},
];
const PROFILES = {
  transformer3ph: {
    uni: (params = {}) => SIDES.filter((s) => !s.when || s.when(params)).map((s) => ({group: s.group, set: 'ABC', pins: s.pins, neutral: params[s.conn] === 'D' ? null : {id: s.neutral, pin: s.neutralPin}})),
  },
};

/** O tipo tem perfil unifilar? */
export const hasUniProfile = (type) => Boolean(PROFILES[type]?.uni);

/** Lados trifásicos do perfil ativo: [{group, set, pins, neutral:{id,pin}|null}]. Vazio no perfil convencional ou em tipo sem perfil. */
export function groupsOf(type, params) {
  if (viewOf(params) !== 'uni') return [];
  return PROFILES[type]?.uni?.(params ?? {}) ?? [];
}

/** Domínio da porta agrupada de um lado: 'b.e#ABC'. */
export const groupDomain = (side) => bundleDomain(side.set).domain;

/**
 * Mapa de compilação de uma porta do perfil `uni`: porta de grupo -> {conductors: {A: 'A', B: 'B', C: 'C'}} (condutor -> pino físico);
 * neutro -> {pin: 'N'}. Retorna null para uma porta que não é do perfil.
 */
export function compileMap(type, params, portId) {
  for (const s of groupsOf(type, params)) {
    if (s.group === portId) return {conductors: Object.fromEntries([...s.set].map((c, i) => [c, s.pins[i]]))};
    if (s.neutral?.id === portId) return {pin: s.neutral.pin};
  }
  return null;
}

/** Pinos físicos que o perfil `uni` esconde (todos os pinos de fase e neutro dos lados): útil para validar que nenhum fio ficou preso a um pino que deixou de existir. */
export function hiddenPhysicalPins(type, params) {
  return groupsOf(type, params).flatMap((s) => [...s.pins, ...(s.neutral ? [s.neutral.pin] : [])]);
}
