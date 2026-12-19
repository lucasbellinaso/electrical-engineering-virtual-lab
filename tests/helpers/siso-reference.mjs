// Carrega as funções numéricas ORIGINAIS do SISO (o arquivo fornecido em Control Systems/,
// preservado byte a byte e conferido por hash em docs/provenance.json) num contexto isolado
// (vm), para testes de regressão antes/depois da extração. O app integrado
// (simulators/control-systems/siso/) evolui e é comparado com esta referência.
// Não executa a interface: só avalia declarações de funções/constantes puras.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const file = new URL('../../Control Systems/SisoApp - projeto de controladores.html', import.meta.url);
const html = readFileSync(file, 'utf8');
const script = html.slice(html.indexOf('<script>\n') + 9, html.lastIndexOf('</script>'));
const lines = script.split('\n');
const at = (marker) => lines.findIndex((l) => l.startsWith(marker));
// Trechos numéricos puros: polinômios/raízes/matrizes/estado (ptrim … pade) e FR/margens.
const a = at('function ptrim'), b = at('/* ------------------------- parser de polinômios');
const c = at('function makeFR'), d = at('function charFreq');
if ([a, b, c, d].some((i) => i < 0)) throw new Error('Marcadores do SISO não encontrados');
const code = [
  "'use strict'; const TWO_PI = 2 * Math.PI, R2D = 180 / Math.PI;",
  lines.slice(a, b).join('\n'),
  lines.slice(c, d).join('\n'),
  `({ptrim, pmul, padd, pscale, pdeg, plead, pprod, polyFromRoots, roots, aberth, matchRoots,
     zeros2, eye, mmul, madd, mscale, msolve, expm, charpoly, tf2ss, c2d, pade,
     makeFR, logspace, bisect, margins})`
].join('\n');

export const siso = vm.runInNewContext(code, {Math, Float64Array, Array, Error, isFinite});

// Modelo do aplicativo no original: fmt, parser de campos, planta processada e fatores do
// controlador. computePlant lê o global `state`; o chamador passa a configuração da planta.
const f0 = at('/* ------------------------- formatação'), f1 = at('function sup(');
const q0 = at('/* ------------------------- parser de polinômios'), q1 = at('/* ------------------------- estado da aplicação');
const r0 = at('/* ------------------------- planta ------'), r1 = at('function factorStr');
if ([f0, f1, q0, q1, r0, r1].some((i) => i < 0)) throw new Error('Marcadores do modelo SISO não encontrados');
const modelCode = [
  "'use strict'; const TWO_PI = 2 * Math.PI, R2D = 180 / Math.PI;",
  lines.slice(f0, f1).join('\n'),
  lines.slice(a, b).join('\n'),
  lines.slice(q0, q1).join('\n'),
  lines.slice(r0, r1).join('\n'),
  `({fmt, fmtC, closedLoopSS, simulate, parsePoly, parseExpr, parseComplex, parseList, factorPoly,
     computePlant: (plant) => { state.plant = plant; return computePlant(); }})`
].join('\n');
export const sisoModel = vm.runInNewContext(modelCode, {Math, Float64Array, Array, Error, isFinite, Number, String, Set, Infinity, NaN, state: {}});
