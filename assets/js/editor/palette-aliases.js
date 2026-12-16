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
  tdelay: ['atraso', 'delay', 'retardo', 'e^-s'],
});
/** True when `q` (already folded) is part of an alias of `type`. */
export const aliasMatches = (type, q, fold) => (PALETTE_ALIASES[type] ?? []).some((w) => fold(w).includes(q));
