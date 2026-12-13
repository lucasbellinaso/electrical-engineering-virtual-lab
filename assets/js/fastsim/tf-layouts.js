// Layouts da função de transferência do Fast Sim (polinomial, zpk, paralela): leitura e escrita dos campos de texto e conversão
// entre layouts SÓ quando numericamente segura (core/tf-sections.js). Sem DOM; usado pelo editor (derive do tipo tf).
import { evalConstant } from './sample-rate.js';
import { tf2zpk, zpk2tf } from '../core/analysis.js';
import { polyToZpk, zpkToParallel } from '../core/tf-sections.js';

export const TF_FORMS = Object.freeze(['polynomial', 'zpk', 'parallel']);
/** Campos de cada layout (a ordem é a do inspetor). `p` e `pc` são compartilhados por zpk e paralela. */
export const TF_FORM_FIELDS = Object.freeze({
  polynomial: ['num', 'den'],
  zpk: ['z', 'p', 'k'],
  parallel: ['r', 'p', 'd'],
});
export const TF_FIELD_DEFAULTS = Object.freeze({ num: '[1]', den: '[1e-3 1]', z: '[]', p: '[-1000]', k: '1000', r: '[1000]', d: '0' });

const num = (s) => evalConstant(s);
/** "[1 2 3]", "[1, 2; 3 4]" (linhas) ou número -> number[] (achatado) ou null se não for constante. */
export function parseVector(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  if (s[0] !== '[') { const v = num(s); return v === null ? null : [v]; }
  if (s.at(-1) !== ']') return null;
  const body = s.slice(1, -1).trim();
  if (!body) return [];
  const out = [];
  for (const tok of body.split(/[\s,;]+/).filter(Boolean)) { const v = num(tok); if (v === null) return null; out.push(v); }
  return out;
}
const f = (v) => String(Number(Number(v).toPrecision(12)));
const vec = (a) => `[${a.map(f).join(' ')}]`;
/** Um elemento complexo "-1+2j", "3.5e-2-4i", "2j", "-j" ou um número constante -> [re, im]; null se não for constante. */
function parseComplexToken(tok) {
  const m = /^(.*?)([+-]?)((?:\d+\.?\d*|\.\d+)?(?:[eE][+-]?\d+)?)([ij])$/.exec(tok);
  if (!m) { const v = num(tok); return v === null ? null : [v, 0]; }
  // separa parte real e imaginária: o último + ou - que não segue um expoente 'e'
  const body = tok.slice(0, -1);
  let cut = -1;
  for (let i = body.length - 1; i > 0; i--) if ((body[i] === '+' || body[i] === '-') && !/[eE]/.test(body[i - 1])) { cut = i; break; }
  const reTxt = cut < 0 ? '' : body.slice(0, cut), imTxt = cut < 0 ? body : body.slice(cut);
  const re = reTxt === '' ? 0 : num(reTxt), im = imTxt === '' || imTxt === '+' ? 1 : imTxt === '-' ? -1 : num(imTxt);
  return re === null || im === null ? null : [re, im];
}
/** "[1 -1+2j -1-2j]" (sintaxe do Scripts, sem espaços dentro de um elemento) -> [[re, im], ...]; null se não for constante. */
export function parseComplexVector(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  const toks = s[0] === '[' ? (s.at(-1) === ']' ? s.slice(1, -1).trim().split(/[\s,;]+/).filter(Boolean) : null) : [s];
  if (!toks) return null;
  const out = [];
  for (const t of toks) { const c = parseComplexToken(t); if (!c) return null; out.push(c); }
  return out;
}
/** [[re, im], ...] -> "[-5 -1+2j -1-2j]" (sintaxe do Scripts). */
export function formatComplexVector(list) {
  const one = ([re, im]) => (Math.abs(im) <= 0 ? f(re) : `${f(re)}${im < 0 ? '-' : '+'}${f(Math.abs(im))}j`);
  return `[${list.map(one).join(' ')}]`;
}

/**
 * Converte os campos de `params` do layout `from` para `to`, só quando for seguro e possível. Devolve `{set, note}` (valores de texto dos campos
 * do novo layout) ou `null` (os campos do novo layout ficam como estão; nada do layout antigo é apagado: voltar a ele restaura os dados).
 *  - polynomial -> zpk: `roots` (grau ≤ 10, raízes que reproduzem os coeficientes);
 *  - zpk -> parallel: resíduos de polos distintos e separados; `domain` 'discrete' usa a forma de residuez, os outros a de residue;
 *  - todos os outros caminhos: sem conversão (polinômios de grau alto são mal condicionados).
 * Raízes e resíduos complexos saem na sintaxe do Scripts ("-1+2j"), em pares conjugados.
 */
export function convertTfLayout(params, from, to, domain = 'continuous') {
  if (from === 'polynomial' && to === 'zpk') {
    const n = parseVector(params.num), d = parseVector(params.den);
    if (!n || !d || !n.length || !d.length) return null;
    const r = polyToZpk(n, d, undefined, tf2zpk, zpk2tf);
    if (!r.ok) return { note: r.reason };
    return { set: { z: formatComplexVector(r.z), p: formatComplexVector(r.p), k: f(r.k) } };
  }
  if (from === 'zpk' && to === 'parallel') {
    const z = parseComplexVector(params.z), p = parseComplexVector(params.p), k = num(params.k);
    if (!z || !p || k === null) return null;
    const r = zpkToParallel({ z, p, k }, domain === 'discrete' ? 'z' : 's');
    if (!r.ok) return { note: r.reason };
    return { set: { r: formatComplexVector(r.r), p: formatComplexVector(r.p), d: f(r.d) } };
  }
  return null;
}
