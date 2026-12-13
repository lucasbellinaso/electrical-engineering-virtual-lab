// Layouts da função de transferência do Fast Sim (polinomial, zpk, paralela): leitura e escrita dos campos de texto e conversão
// entre layouts SÓ quando numericamente segura (core/tf-sections.js). Sem DOM; usado pelo editor (derive do tipo tf).
import { evalConstant } from './sample-rate.js';
import { tf2zpk, zpk2tf } from '../core/analysis.js';
import { polyToZpk, zpkToParallel } from '../core/tf-sections.js';

export const TF_FORMS = Object.freeze(['polynomial', 'zpk', 'parallel']);
/** Campos de cada layout (a ordem é a do inspetor). `p` e `pc` são compartilhados por zpk e paralela. */
export const TF_FORM_FIELDS = Object.freeze({
  polynomial: ['num', 'den'],
  zpk: ['z', 'zc', 'p', 'pc', 'k'],
  parallel: ['r', 'rc', 'p', 'pc', 'd'],
});
export const TF_FIELD_DEFAULTS = Object.freeze({ num: '[1]', den: '[1e-3 1]', z: '[]', zc: '[]', p: '[-1000]', pc: '[]', k: '1000', r: '[1000]', rc: '[]', d: '0' });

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
const rows = (a) => (a.length ? `[${a.map(([x, y]) => `${f(x)} ${f(y)}`).join('; ')}]` : '[]');
const pairsOf = (v) => { const a = parseVector(v); if (!a || a.length % 2) return null; const out = []; for (let i = 0; i < a.length; i += 2) out.push([a[i], a[i + 1]]); return out; };

/**
 * Converte os campos de `params` do layout `from` para `to`, só quando for seguro e possível. Devolve `{set, note}` (valores de texto dos campos
 * do novo layout) ou `null` (os campos do novo layout ficam como estão; nada do layout antigo é apagado: voltar a ele restaura os dados).
 *  - polynomial -> zpk: `roots` (grau ≤ 10, raízes que reproduzem os coeficientes);
 *  - zpk -> parallel: resíduos de polos distintos e separados; `domain` 'discrete' usa a forma de residuez, os outros a de residue;
 *  - todos os outros caminhos: sem conversão (polinômios de grau alto são mal condicionados).
 */
export function convertTfLayout(params, from, to, domain = 'continuous') {
  if (from === 'polynomial' && to === 'zpk') {
    const n = parseVector(params.num), d = parseVector(params.den);
    if (!n || !d || !n.length || !d.length) return null;
    const r = polyToZpk(n, d, undefined, tf2zpk, zpk2tf);
    if (!r.ok) return { note: r.reason };
    return { set: { z: vec(r.z), zc: rows(r.zc), p: vec(r.p), pc: rows(r.pc), k: f(r.k) } };
  }
  if (from === 'zpk' && to === 'parallel') {
    const z = parseVector(params.z), p = parseVector(params.p), k = num(params.k), zc = pairsOf(params.zc), pc = pairsOf(params.pc);
    if (!z || !p || k === null || !zc || !pc) return null;
    const r = zpkToParallel({ z, zc, p, pc, k }, domain === 'discrete' ? 'z' : 's');
    if (!r.ok) return { note: r.reason };
    return { set: { r: vec(r.r), rc: rows(r.rc), p: vec(r.p), pc: rows(r.pc), d: f(r.d) } };
  }
  return null;
}
