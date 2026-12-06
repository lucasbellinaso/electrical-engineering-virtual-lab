// Compara o runtime do Script Studio com referências geradas offline pelo GNU Octave
// (tests/script-studio/octave/README.md; seção 10 de docs/SCRIPT-STUDIO.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as rt from '../assets/js/script/runtime/runtime.js';
import { cases } from './script-studio/octave/cases.mjs';

const expected = JSON.parse(readFileSync(new URL('./script-studio/octave/runtime.expected.json', import.meta.url), 'utf8'));
const num = (x) => (x === 'Inf' ? Infinity : x === '-Inf' ? -Infinity : x === 'NaN' ? NaN : x);

// Casos da fase 6 (tier 'P2'), de arquivos delimitados (tier 'IO') e do pacote de estatística (tier 'STAT') podem ainda não ter referência: o Octave não roda no ambiente de desenvolvimento do agente, então
// `node scripts/build-octave-refs.mjs` (README desta pasta) é quem as cria. Sem referência o teste fica `todo` (não falha e não
// passa em silêncio) e nada é inventado. Caso P1 sem referência, ou referência sem caso, continua sendo falha.
const hasRef = (c) => Object.prototype.hasOwnProperty.call(expected.results, c.id);
const PENDING_TIERS = ['P2', 'STAT', 'IO'];
const PENDING_TODO = 'referência do Octave pendente: rode node scripts/build-octave-refs.mjs (tests/script-studio/octave/README.md)';

test('toda referência tem um caso; só casos P2 e STAT podem estar sem referência', () => {
  const ids = new Set(cases.map((c) => c.id));
  assert.deepEqual(Object.keys(expected.results).filter((id) => !ids.has(id)), [], 'referência sem caso');
  assert.deepEqual(cases.filter((c) => !hasRef(c) && !PENDING_TIERS.includes(c.tier)).map((c) => c.id), [], 'caso P1 sem referência');
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length, 'ids repetidos');
});

test('casos P2 e STAT sem referência executam no runtime e devolvem um valor (sem comparar com o Octave)', () => {
  for (const c of cases.filter((c) => !hasRef(c))) {
    const got = c.run(rt);
    assert.ok(['double', 'logical', 'char'].includes(rt.classOf(got)), `${c.id}: classe ${rt.classOf(got)}`);
    assert.ok(rt.numelOf(got) > 0, `${c.id}: resultado vazio`);
  }
});

// Tolerância relativa POR ELEMENTO, com piso absoluto de tol·10⁻³·escala (escala = maior |elemento|
// finito da matriz): elementos pequenos ao lado de grandes também são conferidos, e um resíduo de
// arredondamento (6e-16 onde o Octave dá 0) não reprova.
function close(a, b, scale, tol) {
  if (Number.isNaN(b)) return Number.isNaN(a);
  if (!Number.isFinite(b)) return a === b;
  return Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-3 * scale, Number.MIN_VALUE);
}

for (const c of cases) {
  if (!hasRef(c)) {
    test(`Octave: ${c.id} — ${c.octave}`, { todo: PENDING_TODO }, () => {
      assert.fail(PENDING_TODO);
    });
    continue;
  }
  // Cada resultado pode gravar a própria versão do Octave (campo `octave`); sem o campo vale a do arquivo (P1: 8.4.0).
  const ref = expected.results[c.id];
  test(`Octave ${ref.octave ?? expected.octave}: ${c.id} — ${c.octave}`, () => {
    const got = c.run(rt);
    const cls = rt.classOf(got);
    assert.equal(cls, ref.class, 'classe');
    assert.deepEqual(rt.sizeOf(got), ref.size, 'tamanho');
    const m = rt.toMatrix(got);
    const re = ref.re.map(num);
    const im = ref.im ? ref.im.map(num) : null;
    // Complexo com parte imaginária zero continua complexo no Script Studio (questão 4): aceito
    // quando o Octave devolve real, desde que a parte imaginária seja zero.
    if (im) assert.ok(m.im, 'esperava resultado complexo');
    else if (m.im) assert.ok(m.im.every((v) => v === 0), 'parte imaginária deveria ser zero');
    const tol = c.tol ?? 1e-12;
    const scale = Math.max(...re.concat(im || []).filter(Number.isFinite).map(Math.abs), 0);
    for (let k = 0; k < re.length; k++) {
      assert.ok(close(m.re[k], re[k], scale, tol), `re[${k}]: ${m.re[k]} ≠ ${re[k]}`);
      if (im) assert.ok(close(m.im[k], im[k], scale, tol), `im[${k}]: ${m.im[k]} ≠ ${im[k]}`);
    }
  });
}
