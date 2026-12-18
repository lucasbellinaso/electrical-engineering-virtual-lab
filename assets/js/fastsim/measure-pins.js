// Pinos e saídas dos medidores da categoria "Medidas elétricas" do Fast Sim (power_meter, e depois power_split e harmonic_meter).
// Módulo puro, sem DOM: o descritor do editor (editor/domains/fastsim.js) e o bloco do motor (blocks.js) usam a MESMA lista de saídas,
// para que os pinos desenhados e as larguras do motor nunca divirjam. docs/FAST-SIM.md, seção "Medidas elétricas".

/** Valor booleano de um parâmetro (true | 1 | '1' | 'true'); `undefined` usa o padrão. */
export const flagOn = (v, dflt = false) => (v === undefined || v === null || v === '' ? dflt : v === true || v === 1 || v === '1' || v === 'true');

/** Medidor de potência: todas as saídas por modo (a ordem é a dos pinos e a do bloco). Em CC não existem Q, S, FP nem cos φ. */
export const POWER_METER_OUTPUTS = Object.freeze({
  ac: Object.freeze(['P', 'Q', 'S', 'FP', 'cosphi', 'E', 'Ep', 'Em', 'Vrms', 'Irms']),
  dc: Object.freeze(['P', 'E', 'Ep', 'Em', 'Vmean', 'Imean']),
});
/** Saídas com pino por padrão (as demais ficam só como sinais registrados `<medidor>_<saída>`). */
const SHOWN_BY_DEFAULT = Object.freeze({ ac: ['P', 'Q', 'S', 'FP', 'cosphi', 'E'], dc: ['P', 'E'] });

/** Saída com pino por padrão em algum modo? (valor padrão do parâmetro `show_<saída>`.) */
export const powerMeterShownByDefault = (id) => SHOWN_BY_DEFAULT.ac.includes(id) || SHOWN_BY_DEFAULT.dc.includes(id);

/** Modo do medidor: 'ac' (padrão) ou 'dc'. */
export const powerMeterMode = (params) => (String(params?.mode ?? 'ac').toLowerCase() === 'dc' ? 'dc' : 'ac');
/** Entrada do medidor: 'electrical' (4 pinos, padrão) ou 'signals' (sinais v e i). */
export const powerMeterInput = (params) => (String(params?.input ?? 'electrical').toLowerCase() === 'signals' ? 'signals' : 'electrical');
/** Nome do parâmetro que liga o pino de uma saída (`show_P`, `show_cosphi`...). */
export const showParam = (id) => `show_${id}`;

/**
 * Saídas de um medidor de potência. `all` = true devolve todas as do modo (o bloco do motor e as sondas de registro usam essa lista);
 * senão só as que têm pino (parâmetro `show_<saída>`; padrão: P, Q, S, FP, cos φ e E em CA; P e E em CC).
 */
export function powerMeterOutputs(params, all = false) {
  const mode = powerMeterMode(params);
  const ids = POWER_METER_OUTPUTS[mode];
  if (all || flagOn(params?.__all)) return [...ids];
  return ids.filter((id) => flagOn(params?.[showParam(id)], SHOWN_BY_DEFAULT[mode].includes(id)));
}

/** Entradas do medidor de potência depois de expandido (sempre sinais). */
export const POWER_METER_SIGNAL_INPUTS = Object.freeze(['v', 'i']);
/** Pinos elétricos do medidor de potência: corrente em série (ip, in) e tensão em paralelo (vp, vn). */
export const POWER_METER_ELECTRICAL_PINS = Object.freeze(['ip', 'in', 'vp', 'vn']);

/** Parâmetros que mudam os pinos do medidor de potência (o texto do modelo precisa deles para saber as portas, text-model.js). */
export const POWER_METER_PORT_PARAMS = Object.freeze(['input', 'mode', ...[...new Set([...POWER_METER_OUTPUTS.ac, ...POWER_METER_OUTPUTS.dc])].map(showParam)]);
