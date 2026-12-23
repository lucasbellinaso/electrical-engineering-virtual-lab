// Fases presentes num componente trifásico da SEP (docs/SEP-LATERALS.md): o parâmetro `phases` diz quais das três existem ('ABC' = todas, o padrão, que não muda nada). Núcleo puro, usado pelo editor, pela simulação
// temporal e pelo fluxo de potência, para que os três concordem sobre quais pinos existem. A fase é a do nome do pino: num ramal da fase B só há os pinos `b`, `b2`; nada é renumerado.
import {clockPlan} from '../fastsim/clock.js';

/** Conjuntos de fases, na forma canônica dos condutores (evlm/conductors.js). */
export const PHASE_SETS = Object.freeze(['ABC', 'AB', 'BC', 'AC', 'A', 'B', 'C']);
/** Conjunto de fases do componente; um valor desconhecido vale ABC no desenho e é recusado na compilação do modelo (model.js). */
export const phaseSet = (params) => { const s = String(params?.phases ?? 'ABC'); return PHASE_SETS.includes(s) ? s : 'ABC'; };
/** Índices das fases presentes: 0 = A, 1 = B, 2 = C. */
export const phaseList = (params) => [...phaseSet(params)].map((x) => 'ABC'.indexOf(x));
/** Ramal: falta pelo menos uma das três fases. */
export const isLateral = (params) => phaseSet(params) !== 'ABC';
/** Os pinos das fases presentes de uma lista na ordem A, B, C. */
export const presentPins = (params, pins) => phaseList(params).map((k) => pins[k]);

/** Ligação efetiva de um banco em derivação: com uma fase só não há triângulo nem estrela isolada, e o elemento fica entre a fase e o neutro `n`. */
export const bankConnection = (params) => (phaseSet(params).length === 1 ? 'Yg' : String(params?.connection ?? 'Y'));
/** A carga liga-se entre fase e neutro? Com uma fase só, sempre; senão conforme `conn`. */
export const loadWye = (params) => params?.conn === 'Y' || phaseSet(params).length === 1;
/** Polos de uma chave (0 = A … 3 = neutro). Com um ou dois polos eles não têm fase; com três ou quatro, são os das fases presentes, e o quarto é o neutro. */
export function switchPoles(params) {
  const n = Math.min(4, Math.max(1, Math.trunc(Number(params?.poles)) || 1));
  return n < 3 ? Array.from({length: n}, (_, k) => k) : [...phaseList(params), ...(n === 4 ? [3] : [])];
}

/**
 * Ligação do enrolamento `side` (0, 1, 2) da perna `leg` de um transformador trifásico: `[fase, fase ou null, invertido]`, com null = neutro. A perna k existe se a fase k está em `phases`. Sem relógio (`clock` = auto)
 * o enrolamento em triângulo vai da fase k à k+1; o relógio troca terminais conforme clock.js.
 */
export function legTerminals(params, side, leg) {
  const three = String(params?.windings ?? '2') === '3', hour = String(params?.clock ?? 'auto'), conn = (k) => String(params?.[`conn${k}`] ?? 'Y');
  const plan = !three && hour !== 'auto' ? clockPlan(conn(1), conn(2), hour) : null, rot = plan && side === 1 ? plan.rot : 0, flip = plan && side < 2 ? plan[`flip${side + 1}`] : 0, m = (leg + rot) % 3;
  return [m, conn(side + 1) === 'D' ? (m + (flip ? 2 : 1)) % 3 : null, Boolean(plan && side === 1 && plan.pol)];
}
/** Conjunto de fases de um lado do transformador: as que as pernas presentes ligam. Uma perna em triângulo liga duas fases: uma unidade só, com o primário entre A e B e o secundário entre a e o neutro, tem os lados AB e A. */
export function windingPhases(params, side) {
  if (!isLateral(params)) return 'ABC';
  const seen = new Set(phaseList(params).flatMap((leg) => legTerminals(params, side, leg).slice(0, 2).filter((k) => k !== null)));
  return [...'ABC'].filter((_, k) => seen.has(k)).join('');
}
