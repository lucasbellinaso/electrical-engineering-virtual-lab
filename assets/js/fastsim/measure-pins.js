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

/* ---- separador de potências (power_split, PS) ---- */
/** Saídas por teoria (a ordem é a dos pinos): IEEE 1459 (padrão), Fryze e Budeanu. `Q` e `D` do Budeanu são Q_B e D_B; `Ia`, `Iq` do Fryze são as correntes ativa e não ativa (A). */
export const POWER_SPLIT_OUTPUTS = Object.freeze({
  ieee1459: Object.freeze(['P', 'S', 'P1', 'Q1', 'S1', 'PH', 'SN', 'DI', 'DV', 'DH', 'N', 'FP', 'cosphi']),
  fryze: Object.freeze(['P', 'S', 'N', 'FP', 'Ia', 'Iq']),
  budeanu: Object.freeze(['P', 'S', 'Q', 'D', 'FP']),
});
const SPLIT_SHOWN = Object.freeze({
  ieee1459: ['P1', 'Q1', 'S1', 'PH', 'SN', 'DI', 'DV', 'DH', 'FP', 'cosphi'], fryze: ['P', 'N', 'FP'], budeanu: ['P', 'Q', 'D', 'FP'],
});
/** Teoria do separador: 'ieee1459' (padrão), 'fryze' ou 'budeanu'. */
export const powerSplitMethod = (params) => { const m = String(params?.method ?? 'ieee1459').toLowerCase(); return Object.hasOwn(POWER_SPLIT_OUTPUTS, m) ? m : 'ieee1459'; };
/** Saídas do separador de potências; `all` (ou `__all`) devolve todas as da teoria, senão só as com pino (`show_<saída>`). */
export function powerSplitOutputs(params, all = false) {
  const m = powerSplitMethod(params), ids = POWER_SPLIT_OUTPUTS[m];
  if (all || flagOn(params?.__all)) return [...ids];
  return ids.filter((id) => flagOn(params?.[showParam(id)], SPLIT_SHOWN[m].includes(id)));
}
/** Padrão do parâmetro `show_<saída>` do separador (verdadeiro se aparece por padrão em alguma teoria). */
export const powerSplitShownByDefault = (id) => Object.values(SPLIT_SHOWN).some((l) => l.includes(id));
export const POWER_SPLIT_ALL_OUTPUTS = Object.freeze([...new Set(Object.values(POWER_SPLIT_OUTPUTS).flat())]);
export const POWER_SPLIT_PORT_PARAMS = Object.freeze(['input', 'method', ...POWER_SPLIT_ALL_OUTPUTS.map(showParam)]);

/* ---- medidor de harmônicas e THD (harmonic_meter, HM) ---- */
/** Todas as saídas, na ordem dos pinos: vetores `mag` e `fase` (largura hmax + 1; índice 0 = DC, índice h = harmônico h; fase em graus relativa à fundamental), THD, TDD (precisa de `IL`), eficaz total, eficaz da fundamental, média (DC) e f1 usada. */
export const HARMONIC_METER_OUTPUTS = Object.freeze(['mag', 'fase', 'thd', 'tdd', 'rms', 'rms1', 'dc', 'f1out']);
const HM_SHOWN = Object.freeze(['mag', 'fase', 'thd']);
/** Listas de hmax: números prontos ou 'custom' (parâmetro `hmax`). Padrão 50. */
export const HARMONIC_METER_HMAX_LIST = Object.freeze(['25', '33', '40', '50', 'custom']);
/** Entrada: 'signal' (pino u, padrão), 'voltage' (pinos elétricos p e n, voltímetro) ou 'current' (p e n em série, amperímetro). */
export const harmonicMeterInput = (params) => { const v = String(params?.input ?? 'signal').toLowerCase(); return v === 'voltage' || v === 'current' ? v : 'signal'; };
/** Ordem harmônica máxima: a lista (`hmaxList`) ou, em 'custom', o parâmetro `hmax`. */
export function harmonicMeterHmax(params) {
  const l = String(params?.hmaxList ?? '50');
  const n = l === 'custom' ? Number(params?.hmax ?? 50) : Number(l);
  return Number.isInteger(n) && n >= 1 && n <= 200 ? n : 50;
}
/** Largura do pino de saída: vetores têm hmax + 1 elementos. */
export const harmonicMeterWidth = (id, params) => (id === 'mag' || id === 'fase' ? harmonicMeterHmax(params) + 1 : 1);
export function harmonicMeterOutputs(params, all = false) {
  if (all || flagOn(params?.__all)) return [...HARMONIC_METER_OUTPUTS];
  return HARMONIC_METER_OUTPUTS.filter((id) => flagOn(params?.[showParam(id)], HM_SHOWN.includes(id)));
}
export const harmonicMeterShownByDefault = (id) => HM_SHOWN.includes(id);
/** `f1pin`: pino de entrada opcional `f1` (frequência vinda de uma PLL). */
export const harmonicMeterF1Pin = (params) => flagOn(params?.f1pin);
export const HARMONIC_METER_PORT_PARAMS = Object.freeze(['input', 'f1pin', 'hmaxList', 'hmax', ...HARMONIC_METER_OUTPUTS.map(showParam)]);

/* ---- PLL (pll): sincronismo com a rede (SRF-PLL e DSOGI-PLL; trifásica ou monofásica) ---- */
/** Todas as saídas, na ordem dos pinos: ângulo θ (rad, em [−π, π)), ω (rad/s), f (Hz), vd e vq (Park), amplitude da sequência positiva e sinal de travamento (0/1). */
export const PLL_OUTPUTS = Object.freeze(['theta', 'w', 'f', 'vd', 'vq', 'amp', 'locked']);
const PLL_SHOWN = Object.freeze(['theta', 'f']);
export const pllShownByDefault = (id) => PLL_SHOWN.includes(id);
/** Número de fases da entrada: 3 (vetor abc, padrão) ou 1 (sinal `u`). */
export const pllPhases = (params) => (String(params?.fases ?? '3') === '1' ? 1 : 3);
/** Métodos: SRF-PLL (padrão) ou DSOGI-PLL (SOGI-PLL quando fases = 1). */
export const pllMethod = (params) => (String(params?.method ?? 'srf').toLowerCase() === 'dsogi' ? 'dsogi' : 'srf');
/** Ajuste do PI: 'fnzeta' (frequência natural e amortecimento, padrão) ou 'kpti' (ganho proporcional e tempo integral). */
export const pllTuning = (params) => (String(params?.pi ?? 'fnzeta').toLowerCase() === 'kpti' ? 'kpti' : 'fnzeta');
/** Gerador de quadratura da PLL monofásica com SRF: 'sogi' (padrão) ou 'delay' (atraso de 1/4 de ciclo). */
export const pllQuadrature = (params) => (String(params?.quadratura ?? 'sogi').toLowerCase() === 'delay' ? 'delay' : 'sogi');
/** Pino de entrada: `abc` (vetor) ou `u` (sinal). */
export const pllInputPin = (params) => (pllPhases(params) === 1 ? 'u' : 'abc');
export function pllOutputs(params, all = false) {
  if (all || flagOn(params?.__all)) return [...PLL_OUTPUTS];
  return PLL_OUTPUTS.filter((id) => flagOn(params?.[showParam(id)], PLL_SHOWN.includes(id)));
}
export const PLL_PORT_PARAMS = Object.freeze(['fases', ...PLL_OUTPUTS.map(showParam)]);

/* ---- valor eficaz / média (rms_mean, RMS) ---- */
/** Saídas do bloco, na ordem dos pinos: valor eficaz e valor médio. */
export const RMS_MEAN_OUTPUTS = Object.freeze(['rms', 'mean']);
/** Escolha das saídas (`outputs`): ambas (padrão; arquivos antigos têm as duas), só o valor eficaz ou só a média. */
export const RMS_MEAN_CHOICES = Object.freeze(['both', 'rms', 'mean']);
/** Escolha válida de `outputs` (valor desconhecido ou ausente = ambas). */
export const rmsMeanChoice = (params) => { const v = String(params?.outputs ?? 'both').toLowerCase(); return v === 'rms' || v === 'mean' ? v : 'both'; };
/** Saídas com pino do bloco `rms_mean`, na ordem dos pinos. */
export const rmsMeanOutputs = (params) => { const c = rmsMeanChoice(params); return c === 'both' ? [...RMS_MEAN_OUTPUTS] : [c]; };
/** Parâmetros que mudam os pinos do `rms_mean` (o texto do modelo precisa deles para saber as portas, text-model.js). */
export const RMS_MEAN_PORT_PARAMS = Object.freeze(['outputs']);
/** Troca de `outputs`: o fio do pino que some passa para o único pino que sobra (rms <-> mean); devolve {pinoAntigo: pinoNovo}. */
export function rmsMeanPortCarry(before, after) {
  const a = rmsMeanOutputs(before), b = rmsMeanOutputs(after);
  return a.length === 1 && b.length === 1 && a[0] !== b[0] ? { [a[0]]: b[0] } : {};
}

/** Saídas de um medidor da categoria pelo tipo. */
export const METER_OUTPUTS = Object.freeze({ power_meter: powerMeterOutputs, power_split: powerSplitOutputs, harmonic_meter: harmonicMeterOutputs });
