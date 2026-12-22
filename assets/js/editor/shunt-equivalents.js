// Etapa C4 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seções 9.2 a 9.4): equivalências puras de banco de capacitores, reator e resistor trifásicos em derivação.
// Módulo único, sem DOM e sem motor numérico, usado pela interface, pelas expansões e pelos testes, para não copiar fórmulas.
//
// Convenções: `Qn` / `Pn` são potências TRIFÁSICAS totais, `VL` é a tensão RMS de LINHA, `fn` a frequência nominal (dado de placa). Ligações: 'Y' (neutro isolado), 'Yg' (aterrado)
// e 'D' (triângulo); Y e Yg têm os mesmos valores por elemento (a diferença é só o caminho de sequência zero), e o triângulo vê a tensão de linha.
// Cada função devolve o valor POR ELEMENTO (uma fase do banco): C, L ou R.

export const CONNECTIONS = Object.freeze(['Y', 'Yg', 'D']);

export class ShuntError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'ShuntError'; this.code = code; this.details = details; }
}
const need = (name, v, {allowZero = false} = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || (allowZero ? v < 0 : v <= 0)) throw new ShuntError('shunt-invalid-input', `${name} deve ser um número finito ${allowZero ? '≥ 0' : '> 0'} (valor: ${v}).`, {name, value: v});
  return v;
};
const conn = (c) => { if (!CONNECTIONS.includes(c)) throw new ShuntError('shunt-invalid-connection', `Ligação desconhecida: ${c} (use Y, Yg ou D).`, {value: c}); return c; };
const omega = (fn) => 2 * Math.PI * need('fn', fn);
/** Fator de tensão sobre cada elemento: estrela vê V_L/√3 e triângulo vê V_L. */
const elementVoltage = (c, VL) => (conn(c) === 'D' ? need('VL', VL) : need('VL', VL) / Math.sqrt(3));

/**
 * Capacitância por elemento que dá `Qn` (trifásica) na tensão de linha `VL`, em `fn`. Sem resistência série: C_Y = Qn/(ω VL²) e C_Δ = C_Y/3.
 * Com `Rs` (série, por elemento) e `Qn` definida nos terminais do ramo: X = [Ve² + √(Ve⁴ − 4 Qe² Rs²)]/(2 Qe), C = 1/(ω X); existe só se Ve² ≥ 2 Qe Rs.
 */
export function capacitanceFromQ({Qn, VL, fn, connection = 'Y', Rs = 0}) {
  need('Qn', Qn); need('Rs', Rs, {allowZero: true});
  const w = omega(fn), Ve = elementVoltage(connection, VL), Qe = Qn / 3;
  if (Rs === 0) return Qe / (w * Ve * Ve);
  // discriminante Ve⁴ − 4 Qe² Rs² = (Ve² − 2 Qe Rs)(Ve² + 2 Qe Rs): fatorado, não perde precisão perto do limite físico Ve² = 2 Qe Rs (onde X = Rs). Um resíduo de
  // arredondamento (relativo ≤ 1e-12) na fronteira vale zero; acima disso o caso é inviável.
  const tol = 1e-12 * Ve * Ve, raw = Ve * Ve - 2 * Qe * Rs, gap = Math.abs(raw) <= tol ? 0 : raw;
  if (gap < -tol) throw new ShuntError('shunt-rs-too-large', `Não existe C: Rs = ${Rs} Ω é grande demais para ${Qn} var em ${VL} V (exige Ve² ≥ 2·Qe·Rs).`, {Rs, Qn, VL});
  const disc = gap * (Ve * Ve + 2 * Qe * Rs);
  const X = (Ve * Ve + Math.sqrt(disc)) / (2 * Qe);
  return 1 / (w * X);
}

/** Potência reativa trifásica (magnitude) de um banco de capacitância `C` por elemento e `Rs` série: 3 · Ve² ωC / (1 + (ωC Rs)²), na frequência `f` (padrão `fn`). */
export function reactiveFromCapacitance({C, VL, fn, f = fn, connection = 'Y', Rs = 0}) {
  need('C', C); need('Rs', Rs, {allowZero: true});
  omega(fn); const w = omega(f), Ve = elementVoltage(connection, VL), wc = w * C;
  return 3 * Ve * Ve * wc / (1 + (wc * Rs) ** 2);
}

/** Perda ativa por elemento de um ramo C em série com Rs, na tensão de elemento do banco: Ve² Rs/(Rs² + X²). */
export function capacitorLossPerElement({C, VL, fn, connection = 'Y', Rs = 0}) {
  need('C', C); need('Rs', Rs, {allowZero: true});
  const X = 1 / (omega(fn) * C), Ve = elementVoltage(connection, VL);
  return Ve * Ve * Rs / (Rs * Rs + X * X);
}

/** Indutância por elemento de um reator que absorve `Qn`: L_Y = VL²/(ω Qn) e L_Δ = 3 · L_Y. */
export function inductanceFromQ({Qn, VL, fn, connection = 'Y'}) {
  need('Qn', Qn); const w = omega(fn), Ve = elementVoltage(connection, VL);
  return 3 * Ve * Ve / (w * Qn);
}
/** Reativo trifásico absorvido por um reator de indutância `L` por elemento. */
export function reactiveFromInductance({L, VL, fn, f = fn, connection = 'Y'}) {
  need('L', L); omega(fn); const w = omega(f), Ve = elementVoltage(connection, VL);
  return 3 * Ve * Ve / (w * L);
}

/** Resistência por elemento de um resistor trifásico de potência `Pn`: R_Y = VL²/Pn e R_Δ = 3 · R_Y. */
export function resistanceFromP({Pn, VL, connection = 'Y'}) {
  need('Pn', Pn); const Ve = elementVoltage(connection, VL);
  return 3 * Ve * Ve / Pn;
}
/** Potência ativa trifásica de um resistor de `R` por elemento. */
export function powerFromResistance({R, VL, connection = 'Y'}) {
  need('R', R); const Ve = elementVoltage(connection, VL);
  return 3 * Ve * Ve / R;
}

/** Em pu: a suscetância (ou condutância) do banco é Qn/Sb (ou Pn/Sb), independente da ligação. */
export const puFromPower = (power, Sb) => need('power', power, {allowZero: true}) / need('Sb', Sb);
export const powerFromPu = (pu, Sb) => need('pu', pu, {allowZero: true}) * need('Sb', Sb);

/**
 * Valor equivalente ao mudar de ligação com a MESMA potência: devolve o valor por elemento na ligação `to`, dado o valor por elemento em `from`
 * ('C': C_Y = 3 C_Δ; 'L' e 'R': L_Δ = 3 L_Y). Y e Yg não mudam. Vale para elementos IGUAIS nas três fases.
 */
export function convertConnection({kind, value, from, to}) {
  need('value', value); conn(from); conn(to);
  if (kind !== 'C' && kind !== 'L' && kind !== 'R') throw new ShuntError('shunt-invalid-kind', `kind deve ser C, L ou R (valor: ${kind}).`, {value: kind});   // antes do retorno antecipado: Y → Yg também recusa
  const wye = (c) => c !== 'D';
  if (wye(from) === wye(to)) return value;
  const toDelta = wye(from), factor = kind === 'C' ? 1 / 3 : 3;   // C_Δ = C_Y/3; L_Δ = 3 L_Y; R_Δ = 3 R_Y
  return toDelta ? value * factor : value / factor;
}
