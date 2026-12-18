/** Extra search words of the palette (folded, accent-insensitive by the caller): type id -> words that also find it (docs/SHARED-COMPONENTS.md). */
export const PALETTE_ALIASES = Object.freeze({
  switch: ['contatora', 'contator', 'contactor', 'chave', 'interruptor'],
  math_min: ['mínimo', 'máximo', 'minimum', 'maximum', 'min-max'],
  saturation: ['saturador', 'saturação', 'saturation', 'saturator', 'saturación', 'saturação dinâmica', 'dynamic saturation', 'saturación dinámica',
    'limitador de derivada', 'rate limiter', 'limitador de pendiente',
    'limitador', 'relé', 'relay', 'histerese', 'hysteresis', 'histéresis', 'zona morta', 'dead zone', 'zona muerta', 'folga', 'backlash', 'holgura', 'não linear', 'nonlinear', 'no lineal'],
  abc2dq: ['clarke', 'park', 'abc', 'dq', 'dq0', 'alfabeta', 'alphabeta', 'αβ', 'gama', 'transformada', 'transform', 'transformación'],
  real2complex: ['real para complexo', 'complexo para real', 'módulo e ângulo', 'valor absoluto', 'abs', 'fase', 'complex to real', 'real to complex', 'magnitude', 'angle', 'absolute value', 'ángulo'],
  expression: ['equação', 'equation', 'ecuación', 'expressão', 'expression', 'expresión', 'fórmula', 'formula', 'fcn', 'f(x)'],
  probe: ['scope', 'osciloscópio', 'osciloscopio', 'oscilloscope', 'gravar sinal', 'record signal', 'registrar señal'],
  'wire-probe': ['sonda', 'probe', 'ponta de prova', 'medidor', 'meter', 'medidor de tensão', 'plot', 'gráfico', 'graph', 'gráfica', 'scope', 'osciloscópio', 'osciloscopio', 'oscilloscope'],
  rms_mean: ['rms', 'valor eficaz', 'eficaz', 'média', 'media', 'mean', 'average', 'valor médio', 'valor medio', 'efetivo', 'root mean square', 'medidas elétricas', 'electrical measurements', 'medidas eléctricas'],
  power_meter: ['wattímetro', 'wattimetro', 'wattmeter', 'vatímetro', 'vatimetro', 'watt', 'watts', 'potência', 'potencia', 'power', 'potencia activa', 'fator de potência', 'fator de potencia', 'power factor', 'factor de potencia', 'fp', 'pf', 'cos φ', 'cosphi', 'cos fi', 'energia', 'energy', 'energía', 'kwh', 'wh', 'wm', 'medidas elétricas', 'electrical measurements', 'medidas eléctricas'],
  power_split: ['separador de potências', 'separador de potencias', 'power separator', 'power split', 'ieee 1459', 'ieee1459', 'fryze', 'budeanu', 'potência reativa', 'potencia reactiva', 'reactive power', 'distorção', 'distorcao', 'distortion', 'harmônica', 'fundamental', 'não fundamental', 'ps', 'medidas elétricas', 'electrical measurements', 'medidas eléctricas'],
  pll: ['pll', 'phase locked loop', 'phase-locked loop', 'malha de captura de fase', 'malha de seguimento de fase', 'lazo de seguimiento de fase', 'sincronismo', 'sincronização', 'sincronizacion', 'synchronization', 'srf', 'srf-pll', 'dsogi', 'dsogi-pll', 'sogi', 'sogi-pll', 'ângulo da rede', 'angulo da rede', 'frequência da rede', 'frequencia da rede', 'grid frequency', 'grid angle', 'medidas elétricas', 'electrical measurements', 'medidas eléctricas'],
  harmonic_meter: ['harmônicas', 'harmonicas', 'harmonics', 'armónicos', 'armonicos', 'harmônico', 'thd', 'tdd', 'distorção harmônica', 'distorcao harmonica', 'harmonic distortion', 'distorsión armónica', 'espectro', 'spectrum', 'fft', 'ieee 519', 'hm', 'medidas elétricas', 'electrical measurements', 'medidas eléctricas'],
  voltmeter: ['voltímetro', 'voltmeter', 'tensão', 'voltage', 'tensión'],
  ammeter: ['amperímetro', 'ammeter', 'corrente', 'current', 'corriente'],
  tdelay: ['atraso', 'delay', 'retardo', 'e^-s'],
});
/** True when `q` (already folded) is part of an alias of `type`. */
export const aliasMatches = (type, q, fold) => (PALETTE_ALIASES[type] ?? []).some((w) => fold(w).includes(q));
