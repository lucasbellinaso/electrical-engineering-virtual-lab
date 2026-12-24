// Etapa U4: perfil de portas por contexto (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seções 4.1 e 13). Módulo PURO, sem DOM.
// Um componente com perfil alternativo guarda o parâmetro oculto `view` ('conv' = convencional, 'uni' = unifilar; ausente = 'conv'). Em `uni`, os pinos físicos de cada lado
// trifásico são trocados por UMA porta agrupada identificada (`b.e#ABC`) e o neutro vira um pino elétrico próprio. O mapa de compilação abaixo diz a qual pino físico
// cada condutor da porta agrupada corresponde: a compilação achata a porta nos MESMOS pinos do convencional, então a netlist (e a resposta física) não muda.
import {bundleDomain} from './conductors.js?v=1.1.183';
import {lineGroundPin, lineNeutral} from './line-parameters.js?v=1.1.183';
import {bankConnection, loadWye, phaseSet, presentPins, windingPhases} from './phase-sets.js?v=1.1.183';

export const VIEWS = Object.freeze(['conv', 'uni']);
export const viewOf = (params) => (params?.view === 'uni' ? 'uni' : 'conv');

// transformer3ph: lado H (A B C / N), X (a b c / n) e, com três enrolamentos, T (t1 t2 t3 / tn). Um lado em triângulo não tem neutro (como no perfil convencional).
const SIDES = [
  {group: 'H', neutral: 'Hn', pins: ['A', 'B', 'C'], neutralPin: 'N', conn: 'conn1'},
  {group: 'X', neutral: 'Xn', pins: ['a', 'b', 'c'], neutralPin: 'n', conn: 'conn2'},
  {group: 'T', neutral: 'Tn', pins: ['t1', 't2', 't3'], neutralPin: 'tn', conn: 'conn3', when: (p) => String(p.windings) === '3'},
];
// `neutral.pins`: os pinos físicos que o neutro do lado liga. Um pino só (transformador: N, n, tn) ou vários que ficam na MESMA rede (fonte 3φ em Y: an, bn, cn).
const neutralOf = (id, ...pins) => ({id, pin: pins[0], pins});
// lado com só parte das fases (phase-sets.js): o conjunto da porta e os pinos físicos dessas fases
const pinsOf = (set, pins) => ({set, pins: presentPins({phases: set}, pins)}), present = (params, pins) => pinsOf(phaseSet(params), pins);
const PROFILES = {
  transformer3ph: {
    uni: (params = {}) => SIDES.filter((s) => !s.when || s.when(params)).map((s) => ({group: s.group, ...pinsOf(windingPhases(params, SIDES.indexOf(s)), s.pins), neutral: params[s.conn] === 'D' || (params['grounding' + s.conn.slice(-1)] ?? 'pin') !== 'pin' ? null : neutralOf(s.neutral, s.neutralPin)})),   // só o neutro `pin` é uma porta: aterrado (`solid`) e isolado (`open`) não têm
  },
  // fontes trifásicas: três fontes independentes (a/an, b/bn, c/cn). No perfil `uni` são uma fonte em Y: porta `S` (ABC) e `Sn`, o neutro comum que liga os três retornos.
  vsine3p: {uni: () => [{group: 'S', set: 'ABC', pins: ['a', 'b', 'c'], neutral: neutralOf('Sn', 'an', 'bn', 'cn')}]},
  isine3p: {uni: () => [{group: 'S', set: 'ABC', pins: ['a', 'b', 'c'], neutral: neutralOf('Sn', 'an', 'bn', 'cn')}]},
  // máquinas trifásicas: o estator tem só os três terminais (o ponto de estrela é interno), então o perfil `uni` é a porta `S` sem neutro; eixo, theta e campo ficam como estão.
  induction_motor: {uni: () => [{group: 'S', set: 'ABC', pins: ['a', 'b', 'c'], neutral: null}]},
  pmsm: {uni: () => [{group: 'S', set: 'ABC', pins: ['a', 'b', 'c'], neutral: null}]},
  wfsm: {uni: () => [{group: 'S', set: 'ABC', pins: ['a', 'b', 'c'], neutral: null}]},
  cpl_ac3: {uni: (p) => [{group: 'S', ...present(p, ['a', 'b', 'c']), neutral: loadWye(p) ? neutralOf('Sn', 'n') : null}]},   // carga/gerador de potência constante: a, b, c; em estrela (conn = Y, Etapa Z2) também o neutro `n`, pino escalar `Sn` no perfil uni
};

// Banco trifásico R/L/C em derivação ou série (Etapa C4): `a b c` (+ `n` na ligação Yg) em derivação; `a b c` e `a2 b2 c2` em série. No perfil `uni`: porta `P` (e `Q` em série) e o neutro `N` (Yg).
const shuntProfile = (params = {}) => (String(params.role) === 'series'
  ? [{group: 'P', ...present(params, ['a', 'b', 'c']), neutral: null}, {group: 'Q', ...present(params, ['a2', 'b2', 'c2']), neutral: null}]
  : [{group: 'P', ...present(params, ['a', 'b', 'c']), neutral: bankConnection(params) === 'Yg' ? neutralOf('N', 'n') : null}]);
for (const t of ['capacitor3ph', 'inductor3ph', 'resistor3ph']) PROFILES[t] = {uni: shuntProfile};
/** O retorno `n` da rede equivalente e da falta é um pino? Com `grounding` = solid ele é ligado à terra por dentro, sem pino; `pin` é o padrão, também dos desenhos antigos. A mesma regra vale no editor e nos motores. */
export const returnPin = (params = {}) => String(params?.grounding ?? 'pin') !== 'solid';
// rede equivalente (Etapa C5): terminais a, b, c e o neutro/terra de referência n; no perfil `uni`, a porta `S` e o pino elétrico `Sn` (só com `grounding` = pin).
PROFILES.equivalent_grid = {uni: (p) => [{group: 'S', set: 'ABC', pins: ['a', 'b', 'c'], neutral: returnPin(p) ? neutralOf('Sn', 'n') : null}]};
// falta (Etapa C5): mesmos terminais da rede equivalente (a, b, c e a terra de referência n); no perfil `uni`, a porta `F` e o pino `Fn`.
for (const t of ['sep_phasor_meter', 'sep_shunt_current', 'sep_shunt_voltage']) PROFILES[t] = {uni: () => [{group: 'S', set: 'ABC', pins: ['a', 'b', 'c'], neutral: null}]};   // RMS: fonte shunt e medidor de fasor (docs/SEP-RMS-INVERTER.md)
PROFILES.fault = {uni: (p) => [{group: 'F', ...present(p, ['a', 'b', 'c']), neutral: returnPin(p) ? neutralOf('Fn', 'n') : null}]};
// linha (Etapa C5): emissor a, b, c e receptor a2, b2, c2; no perfil `uni`, as portas `P` e `Q` (como no banco em série). O pino `g` (retorno das capacitâncias, só no modelo π com `grounding` = pin) é o `G`.
PROFILES.line = {uni: (params = {}) => [{group: 'P', ...present(params, ['a', 'b', 'c']), neutral: lineNeutral(params) ? neutralOf('Pn', 'pn') : lineGroundPin(params) ? neutralOf('G', 'g') : null}, {group: 'Q', ...present(params, ['a2', 'b2', 'c2']), neutral: lineNeutral(params) ? neutralOf('Qn', 'qn') : null}]};   // com condutor de neutro (`neutral` = wire), os pinos `Pn` e `Qn`, e a terra é interna
// derivação de fases: a porta `P` tem as três fases e a `Q` só as escolhidas em `phases`, cada uma ligada à de mesmo nome (docs/SEP-LATERALS.md)
PROFILES.phase_tap = {uni: (params = {}) => [{group: 'P', set: 'ABC', pins: ['a', 'b', 'c'], neutral: null}, {group: 'Q', ...present({phases: 'A', ...params}, ['a2', 'b2', 'c2']), neutral: null}]};   // sem `phases` escrito vale o padrão do tipo
// regulador de tensão: fonte `P` e carga `Q`; o ponto comum dos autotransformadores é o pino `N` (só com `grounding` = pin)
PROFILES.voltage_regulator = {uni: (params = {}) => [{group: 'P', ...present(params, ['a', 'b', 'c']), neutral: returnPin(params) ? neutralOf('N', 'n') : null}, {group: 'Q', ...present(params, ['a2', 'b2', 'c2']), neutral: null}]};

// chave NA / NF: com três polos, as portas `P` (p, p2, p3) e `Q` (n, n2, n3); com quatro, o polo de neutro fica nos pinos `Pn` (p4) e `Qn` (n4). Com um ou dois polos não há perfil: os pinos são os convencionais.
for (const t of ['switch', 'switch_nc']) PROFILES[t] = {uni: (params = {}) => (Number(params.poles ?? 1) < 3 ? [] : [['P', 'p'], ['Q', 'n']].map(([group, x]) => ({group, ...present(params, [x, `${x}2`, `${x}3`]), neutral: String(params.poles) === '4' ? neutralOf(`${group}n`, `${x}4`) : null})))};

/** O tipo tem perfil unifilar? */
export const hasUniProfile = (type) => Boolean(PROFILES[type]?.uni);

/** Lados do perfil unifilar de um tipo, qualquer que seja o perfil ativo agora (para planejar a conversão). [] se o tipo não tem perfil. */
export const uniSides = (type, params) => PROFILES[type]?.uni?.(params ?? {}) ?? [];

/** Lados trifásicos do perfil ativo: [{group, set, pins, neutral:{id,pin}|null}]. Vazio no perfil convencional ou em tipo sem perfil. */
export function groupsOf(type, params) {
  if (viewOf(params) !== 'uni') return [];
  return PROFILES[type]?.uni?.(params ?? {}) ?? [];
}

/**
 * Pinos físicos de um componente do perfil `uni` escrito por nomes de rede (EVLM, Etapa U5): a porta de grupo `S=bus` vira um pino por condutor, `a=bus.A, b=bus.B, c=bus.C` (a rede
 * do condutor A de `bus` chama-se `bus.A`, a mesma que um pino convencional escreve como `bus.A`), e a porta de neutro vira o(s) seu(s) pino(s) físico(s). `ports` = {pino: rede};
 * devolve {ports, params}: as portas físicas (sem `view`, que só escolhe os pinos) e os parâmetros sem `view`. Sem perfil ativo devolve os mesmos pinos.
 */
export function expandGroupPins(type, params, ports) {
  const {view, ...rest} = params ?? {};
  void view;
  const sides = groupsOf(type, params);
  if (!sides.length) return {ports: {...ports}, params: rest};
  const out = {...ports};
  for (const s of sides) {
    if (s.neutral && out[s.neutral.id] !== undefined) { for (const pin of s.neutral.pins) out[pin] = out[s.neutral.id]; delete out[s.neutral.id]; }
    const net = out[s.group];
    if (net === undefined) continue;
    delete out[s.group];
    [...s.set].forEach((cond, i) => { out[s.pins[i]] = `${net}.${cond}`; });
  }
  return {ports: out, params: rest};
}

/**
 * Mensagens do motor (`X.a: porta não conectada; X.b: …`) com os nomes das portas DESENHADAS: num componente do perfil `uni`, os pinos físicos de um lado viram a porta agrupada (`X.S`), uma vez só, e o
 * retorno a porta de neutro. `find(id)`: o componente do desenho (`{type, params}`) ou null. Os demais trechos não mudam.
 */
export function drawnPinMessage(text, find) {
  const seen = new Set(), named = (id, pin) => {
    const c = find(id), side = c ? groupsOf(c.type, c.params).find((s) => s.pins.includes(pin) || s.neutral?.pins.includes(pin)) : null;
    return side ? `${id}.${side.pins.includes(pin) ? side.group : side.neutral.id}` : null;
  };
  return String(text).split('; ').flatMap((part) => {
    const m = /^(.*?)([^\s.:]+)\.(\w+)(: porta não conectada.*)$/s.exec(part), name = m && named(m[2], m[3]);
    if (!name) return [part];
    if (seen.has(name)) return [];
    seen.add(name);
    return [`${m[1]}${name}${m[4]}`];
  }).join('; ');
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
    if (s.neutral?.id === portId) return s.neutral.pins.length === 1 ? {pin: s.neutral.pin} : {pins: s.neutral.pins};
  }
  return null;
}

/** Pinos físicos que o perfil `uni` esconde (todos os pinos de fase e neutro dos lados): útil para validar que nenhum fio ficou preso a um pino que deixou de existir. */
export function hiddenPhysicalPins(type, params) {
  return groupsOf(type, params).flatMap((s) => [...s.pins, ...(s.neutral ? s.neutral.pins : [])]);
}

/**
 * Portas que mudam de nome quando `view` muda, para o fio acompanhar (`portCarry` do editor): convencional -> unifilar leva cada pino de neutro à porta de neutro (vários pinos
 * de retorno vão à MESMA porta: a rede é a mesma); unifilar -> convencional leva a porta ao primeiro pino físico (os demais ganham fios de amarração na transferência).
 */
export function neutralCarry(type, before, after) {
  const bv = viewOf(before), av = viewOf(after);
  if (bv === av) return {};
  const sides = uniSides(type, {...before, ...after, view: 'uni'}).filter((x) => x.neutral);
  return Object.fromEntries(sides.flatMap((x) => (av === 'uni' ? x.neutral.pins.map((p) => [p, x.neutral.id]) : [[x.neutral.id, x.neutral.pin]])));
}
