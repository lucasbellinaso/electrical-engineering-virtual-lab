// Origem das conversões para pu da Região SEP (Etapa B4): quando um parâmetro de impedância de um membro foi dado em pu ou em % numa base, a região
// guarda COMO ele foi informado (valor, unidade e a base Sb/Vb de origem). O parâmetro do componente continua sendo o valor em SI que o motor usa;
// o registro só documenta a origem e permite conferir, rebasear ou reinterpretar. Nada aqui muda a equação de nenhum componente. Módulo puro.
import {baseValues, rebaseImpedance} from './bases.js?v=1.1.183';

/** Parâmetros que aceitam registro de origem, por tipo de componente: resistência `R`, indutância `L` e capacitância `C` de dois terminais. */
export const CONVERSION_PARAMS = Object.freeze({resistor: Object.freeze(['R']), inductor: Object.freeze(['L']), capacitor: Object.freeze(['C'])});
/** Parâmetros que aceitam valor em pu escrito direto no campo (B5): os de dois terminais, o elemento dos bancos trifásicos (`input=element`) a impedância da falta (L em pu é a reatância na frequência da região) e a impedância total da linha. A primeira letra diz a grandeza: R, X, L ou C. */
export const PU_FIELD_PARAMS = Object.freeze({...CONVERSION_PARAMS, resistor3ph: Object.freeze(['R']), inductor3ph: Object.freeze(['L']), capacitor3ph: Object.freeze(['C']), fault: Object.freeze(['Rf', 'Rg', 'Lf', 'Lg']), line: Object.freeze(['R1t', 'X1t', 'R0t', 'X0t'])});
/** Fator da impedância de UM elemento do banco para a base por fase: em triângulo em derivação o elemento vale 3× (a Y equivalente é a impedância de base); o resto vale 1. */
export const bankFactor = (type, params = {}) => (type in PU_FIELD_PARAMS && !(type in CONVERSION_PARAMS) && String(params.role) !== 'series' && String(params.connection) === 'D' ? 3 : 1);
/** O campo `param` de um componente `type` não aceita pu: parâmetro fora da lista, ou banco trifásico com entrada por potência (o valor do elemento não é o dado). */
export const puFieldUnsupported = (type, param, params = {}) => !PU_FIELD_PARAMS[type]?.includes(param) || (!(type in CONVERSION_PARAMS) && String(params.input) === 'power');
export const CONVERSION_UNITS = Object.freeze(['pu', '%']);
/** Registro: `Comp.param=<valor><pu|%>@<Sb>/<Vb>`; Sb em VA (total) e Vb em V (de linha). */
const RE = /^([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*)=([0-9.]+(?:[eE][+-]?\d+)?)(pu|%)@([0-9.]+(?:[eE][+-]?\d+)?)\/([0-9.]+(?:[eE][+-]?\d+)?)$/;
const pos = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** `'R1.R=0.05pu@100e6/13800'` -> `{component, param, value, unit, Sb, Vb}`, ou null se o texto não segue a gramática ou os números não são positivos. */
export function parseConversion(text) {
  const m = RE.exec(String(text ?? '').trim());
  if (!m) return null;
  const c = {component: m[1], param: m[2], value: Number(m[3]), unit: m[4], Sb: Number(m[5]), Vb: Number(m[6])};
  return pos(c.value) && pos(c.Sb) && pos(c.Vb) ? c : null;
}
export const formatConversion = (c) => `${c.component}.${c.param}=${c.value}${c.unit}@${c.Sb}/${c.Vb}`;
/** Valor em pu (a porcentagem é dividida por 100 ANTES de qualquer mudança de base). */
export const puOf = (c) => (c.unit === '%' ? c.value / 100 : c.value);

/**
 * Valor em SI do parâmetro que o registro descreve, na frequência `fNom`: `R = z·Zb`; `L = z·Zb/(2πf)`; `C = 1/(2πf·z·Zb)`, com `Zb = Vb²/Sb`.
 * (L é a reatância em pu e C a reatância capacitiva em pu, as formas usuais; a frequência é a da região.)
 */
export function conversionToSI(c, type, {fNom, factor = 1}) {
  if (!PU_FIELD_PARAMS[type]?.includes(c.param)) return null;
  const z = puOf(c), {Zb} = baseValues({Sb: c.Sb, Vb: c.Vb}), w = 2 * Math.PI * fNom;
  if (!pos(fNom) && !/^[RX]/.test(c.param)) return null;
  switch (c.param[0]) {
    case 'R': case 'X': return factor * z * Zb;
    case 'L': return (factor * z * Zb) / w;
    case 'C': return 1 / (w * z * Zb * factor);
    default: return null;
  }
}

/**
 * Muda a base de um registro. `physical`: o valor físico se conserva (o parâmetro não muda) e o número em pu passa a valer na nova base
 * (`z·(Sb,nova/Sb,antiga)·(Vb,antiga/Vb,nova)²`, também para C, que é a reatância capacitiva em pu). `reinterpret`: o número em pu se conserva e o
 * valor físico muda (decisão deliberada). Devolve o novo registro, sempre em pu.
 */
export function rebaseConversion(c, target, {mode = 'physical'} = {}) {
  baseValues(target);
  const z = puOf(c);
  if (mode === 'reinterpret') return {...c, value: z, unit: 'pu', Sb: target.Sb, Vb: target.Vb};
  if (mode !== 'physical') throw new Error(`mode deve ser physical ou reinterpret: ${mode}`);
  return {...c, value: rebaseImpedance(z, {Sb: c.Sb, Vb: c.Vb}, target), unit: 'pu', Sb: target.Sb, Vb: target.Vb};
}

const REL = 1e-6;
const diag = (code, severity, details = {}) => ({code, severity, ...details});
/**
 * Confere os registros da região contra os componentes. `comps`: `[{id, type, params, pins}]` (a netlist do editor ou do texto); `zoneBase(component)`
 * devolve a base `{Sb?, Vb}` da zona do componente, ou null (bases não declaradas). Diagnósticos:
 * `conversion-component-unknown`, `conversion-param-unsupported`, `conversion-param-not-numeric` (aviso: expressão ou texto), `conversion-value-diverges`
 * (o parâmetro não é mais o valor que a origem dá: edição manual) e `conversion-base-changed` (a base da zona ou da região mudou depois da conversão).
 */
export function checkConversions(region, comps, {zoneBase = () => null} = {}) {
  const out = [], by = new Map(comps.map((c) => [c.id, c]));
  for (const c of region.conversions ?? []) {
    const ref = `${c.component}.${c.param}`, comp = by.get(c.component);
    if (!comp || !region.members.includes(c.component)) { out.push(diag('conversion-component-unknown', 'error', {ref, component: c.component})); continue; }
    if (!CONVERSION_PARAMS[comp.type]?.includes(c.param)) { out.push(diag('conversion-param-unsupported', 'error', {ref, type: comp.type})); continue; }
    const now = Number(comp.params?.[c.param]);
    const expected = conversionToSI(c, comp.type, {fNom: region.fNom});
    if (!Number.isFinite(now)) out.push(diag('conversion-param-not-numeric', 'warning', {ref, value: comp.params?.[c.param] ?? ''}));
    else if (expected !== null && Math.abs(now - expected) > REL * Math.abs(expected)) out.push(diag('conversion-value-diverges', 'warning', {ref, current: Number(now.toPrecision(6)), expected: Number(expected.toPrecision(6))}));
    const zb = zoneBase(c.component);
    const Vz = zb?.Vb, Sz = region.Sbase;
    if ((pos(Vz) && Math.abs(Vz - c.Vb) > REL * c.Vb) || (pos(Sz) && Math.abs(Sz - c.Sb) > REL * c.Sb)) {
      out.push(diag('conversion-base-changed', 'warning', {ref, from: `${c.Sb}/${c.Vb}`, to: `${Sz}/${pos(Vz) ? Vz : c.Vb}`}));
    }
  }
  return out;
}

/**
 * Campos escritos em pu ou % (`R='0.05pu'`) conferidos contra as regiões: `regions`: regiões normalizadas; `comps`: `[{id, type, params, pins}]`; `zoneBase(regionId, componentId)`
 * devolve a base da zona do componente ou null. Erros: `pu-field-unsupported` (parâmetro ou tipo que não aceita pu), `pu-field-no-region` (componente fora de qualquer região)
 * e `pu-field-no-base` (a zona do componente não tem base).
 */
export function checkPuFields(regions, comps, {zoneBase = () => null} = {}) {
  const out = [], pu = /^\s*(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*(?:pu|%)\s*$/i;
  for (const c of comps) for (const [k, v] of Object.entries(c.params ?? {})) {
    if (typeof v !== 'string' || !pu.test(v)) continue;
    const ref = `${c.id}.${k}`, region = regions.find((r) => r.members.includes(c.id));
    if (puFieldUnsupported(c.type, k, c.params)) out.push(diag('pu-field-unsupported', 'error', {ref, type: c.type, component: c.id}));
    else if (!region) out.push(diag('pu-field-no-region', 'error', {ref, component: c.id}));
    else if (!pos(zoneBase(region.id, c.id)?.Vb)) out.push(diag('pu-field-no-base', 'error', {ref, component: c.id, region: region.id}));
  }
  return out;
}
