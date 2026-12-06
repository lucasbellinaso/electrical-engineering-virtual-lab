// Fase 5: análise de tipos (types.js) e caminho nativo do modo rápido.
// 1) As listas de types.js são verdadeiras: constantes e funções devolvem sempre o tipo declarado (ou erro).
// 2) Casos de borda dos escalares (NaN, -0, Inf, divisão por zero, domínio, intervalos do for) dão a mesma
//    saída, o mesmo workspace e o mesmo erro, na mesma linha, nos dois modos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import { NUM_CONSTANTS, BOOL_CONSTANTS, NUM_FUNCTIONS } from '../assets/js/script/translate/types.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

const rt = { ...runtime, ...support };

test('constantes de types.js têm o tipo declarado', () => {
  for (const n of NUM_CONSTANTS) assert.equal(typeof rt.callFunction(n, [], 1)[0], 'number', n);
  for (const n of BOOL_CONSTANTS) assert.equal(typeof rt.callFunction(n, [], 1)[0], 'boolean', n);
});

const SAMPLES = [0, -0, 1, -1, 2, -2, 0.5, -0.5, 3, -7, 1e-300, -1e-300, 1e300, -1e300, Infinity, -Infinity, NaN,
  Math.PI, -Math.E, 123.456, 2 ** 53, -(2 ** 53), 4.5, -4.5, 1e-10];

test('funções de types.js NUM_FUNCTIONS: number em todas as combinações de amostras (ou erro do script)', () => {
  for (const [name, arity] of NUM_FUNCTIONS) {
    const e = rt.lookup(name);
    assert.ok(e, name);
    assert.ok(arity >= e.minIn && arity <= e.maxIn, `${name}: aridade ${arity}`);
    const combos = arity === 1 ? SAMPLES.map((x) => [x]) : SAMPLES.flatMap((x) => SAMPLES.map((y) => [x, y]));
    for (const args of combos) {
      let v;
      try { v = rt.one(rt.callFunction(name, args, 1), name); } catch (err) {
        assert.ok(err instanceof Error && err.code, `${name}(${args}): exceção sem código`);
        // callNum dá o mesmo erro
        assert.throws(() => (arity === 1 ? rt.callNum1(name, ...args) : rt.callNum2(name, ...args)), (e2) => e2.code === err.code);
        continue;
      }
      assert.equal(typeof v, 'number', `${name}(${args.join(', ')}) devolveu ${typeof v}`);
      const fast = arity === 1 ? rt.callNum1(name, ...args) : rt.callNum2(name, ...args);
      assert.ok(Object.is(fast, v), `${name}(${args.join(', ')}): callNum ${fast} ≠ ${v}`);
    }
  }
});

test('operadores do caminho nativo: mesmo resultado bit a bit que o runtime', () => {
  const pairs = SAMPLES.flatMap((x) => SAMPLES.map((y) => [x, y]));
  for (const [a, b] of pairs) {
    assert.ok(Object.is(rt.plus(a, b), a + b));
    assert.ok(Object.is(rt.minus(a, b), a - b));
    assert.ok(Object.is(rt.times(a, b), a * b));
    assert.ok(Object.is(rt.mtimes(a, b), a * b));
    assert.ok(Object.is(rt.rdivide(a, b), a / b));
    assert.ok(Object.is(rt.mrdivide(a, b), a / b));
    assert.equal(rt.lt(a, b), a < b); assert.equal(rt.le(a, b), a <= b);
    assert.equal(rt.gt(a, b), a > b); assert.equal(rt.ge(a, b), a >= b);
    assert.equal(rt.eq(a, b), a === b); assert.equal(rt.ne(a, b), a !== b);
    let p;
    try { p = rt.power(a, b); } catch { p = 'erro'; }
    let q;
    try { q = rt.mpower(a, b); } catch { q = 'erro'; }
    assert.ok(Object.is(p, q), `mpower(${a}, ${b})`);
  }
  for (const a of SAMPLES) {
    assert.ok(Object.is(rt.uminus(a), -a));
    assert.ok(Object.is(rt.power(a, 2), a * a), `power(${a}, 2)`);
    assert.ok(Object.is(rt.mpower(a, 2), a * a));
  }
});

async function run(src, mode) {
  const r = translate(src, { mode, validate: true });
  if (!r.ok) return { compile: r.errors.map((e) => e.code) };
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null);
  let out = '';
  const io = { env, decls: Object.create(null), format: 'long', lang: 'pt-BR', write(t) { out += t; }, display() {}, publish() {}, setFormat() {}, clc() {}, clearVars() {} };
  rt.setSession({ format: () => 'long', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) });
  rt.setOutputSink((t) => { out += t; });
  rt.setActiveIo(io);
  let err = null;
  try {
    if (mode === 'fast') mod.main(rt, env, io);
    else { const g = mod.main(rt, env, io); while (!g.next().done); }
  } catch (e) { err = `${e.code}@${e.line}`; } finally { rt.setOutputSink(null); rt.setSession(null); }
  const vars = {};
  for (const k of Object.keys(env).sort()) {
    const v = env[k];
    vars[k] = typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : typeof v === 'boolean' ? `b${v}` : rt.formatValue(v, { format: 'long' });
  }
  return { out, err, vars };
}

const P = (e) => `fprintf('%.17g\\n', ${e});`;
const EDGE = {
  'divisão por zero e NaN': `a = 1/0; b = -1/0; c = 0/0; d = -0; e = 1/d; ${P('a')} ${P('b')} ${P('c')} ${P('e')}\nf = c == c; g = c ~= c; h = c < 1; disp([f g h])`,
  '-0 em comparação e soma': 'a = -0; b = 0; c = a == b; d = a + b; e = a * -1; f = 1 / (a - 0);\nfprintf("%d %g %g %g\\n", c, d, e, f)',
  'potência com domínio': 'x = -8; y = x^2; z = x^3; w = (-2)^0.5;',
  'potência de 1 com Inf e NaN': `a = 1^Inf; b = 1^NaN; c = 2^-1074; d = 10^308 * 10; ${P('a')} ${P('b')} ${P('c')} ${P('d')}`,
  'x^2 de valores extremos': `a = 1e200^2; b = (-3)^2; c = 0.1^2; d = (1e-200)^2; ${P('a')} ${P('b')} ${P('c')} ${P('d')}`,
  'for com passo fracionário': 's = 0; n = 0;\nfor k = 0:0.1:1\n  s = s + k; n = n + 1;\nend\nfprintf("%d %.17g %.17g\\n", n, s, k)',
  'for com último elemento corrigido (0:0.1:0.3)': 'for k = 0:0.1:0.3\n  fprintf("%.17g\\n", k);\nend',
  'for decrescente e vazio': 'c = 0;\nfor k = 10:-3:1\n  c = c + k;\nend\nfor j = 1:0\n  c = 1000;\nend\nfprintf("%d %d\\n", c, k)',
  'for com passo infinito': 'c = 0;\nfor k = 1:Inf:5\n  c = c + k;\nend\ndisp(c)',
  'for com NaN dá erro na linha': 'c = 0;\nfor k = 1:NaN\n  c = c + 1;\nend',
  'for com início infinito dá erro': 'for k = -Inf:1:0\n  c = 1;\nend',
  'for grande sem alocar (mais que 1e7)': 'c = 0;\nfor k = 1:20000000\n  c = c + 1;\nend\ndisp(c)',
  'variável do laço alterada no corpo': 'c = 0;\nfor k = 1:3\n  k = k * 10; c = c + k;\nend\nfprintf("%d %d\\n", c, k)',
  'variável só num ramo': 'if 1 > 2\n  x = 1;\nend\ny = x + 1;',
  'variável lida antes de atribuída no laço': 'for k = 1:3\n  if k > 1\n    s = s + k;\n  end\n  s = k;\nend\ndisp(s)',
  'tipo muda de escalar para matriz': 'x = 1; x = x + 1; x = [x x]; y = x + 1; disp(y)',
  'escalar vira complexo': 'z = 2; z = z * 1i; w = z + 1; disp(w)',
  'lógico em aritmética': 'a = true; b = a + 1; c = a * 3; d = -a; e = ~a; f = a & true; disp([b c d e f])',
  'condição NaN é erro': 'x = NaN;\nif x\n  y = 1;\nend',
  'condição lógica e número': 'x = 3;\nif x > 2 && x < 5\n  y = 1;\nelse\n  y = 2;\nend\nwhile x\n  x = x - 1;\nend\nfprintf("%d %d\\n", x, y)',
  'mod rem atan2 hypot': `a = mod(-7, 3); b = rem(-7, 3); c = atan2(-1, -1); d = hypot(3e200, 4e200); e = mod(5, 0); ${P('a')} ${P('b')} ${P('c')} ${P('d')} ${P('e')}`,
  'sqrt e log de negativo dão erro': 'x = -4; y = sqrt(x);',
  'log de zero': `a = log(0); b = log10(1e-320); ${P('a')} ${P('b')}`,
  'arredondamentos': `a = round(-2.5); b = fix(-2.7); c = floor(-0.5); d = ceil(-0.5); e = sign(-0); ${P('a')} ${P('b')} ${P('c')} ${P('d')} ${P('e')}`,
  'constantes': `a = pi * 2; b = eps + 1; c = realmax * 2; d = -Inf + Inf; ${P('a')} ${P('b')} ${P('c')} ${P('d')}`,
  'função do usuário com escalares': 'r = f(3, 4);\nfprintf("%.17g\\n", r)\nfunction y = f(a, b)\n  y = 0;\n  for k = 1:a\n    y = y + b / k;\n  end\nend',
  'função com parâmetro faltando': 'r = f(3);\nfunction y = f(a, b)\n  y = a + b;\nend',
  'saída não atribuída': 'r = f(1);\nfunction y = f(a)\n  if a > 2\n    y = 1;\n  end\nend',
  'ans e exibição': 'x = 2; x + 1; y = ans * 2; disp(y)',
  'switch com escalar': 'x = 3;\nswitch x\n  case 1\n    y = 10;\n  case 3\n    y = 30;\n  otherwise\n    y = 0;\nend\ndisp(y)',
  'break e continue no laço nativo': 's = 0;\nfor k = 1:10\n  if k == 3\n    continue;\n  end\n  if k > 6\n    break;\n  end\n  s = s + k;\nend\nfprintf("%d %d\\n", s, k)',
  'declaração int violada': 'int n = 1\nfor k = 1:3\n  n = n + 0.5;\nend',
  'transposta de escalar': "x = 3; y = x'; z = x.'; disp(y + z)",
};

for (const [name, src] of Object.entries(EDGE)) {
  test(`depuração e rápido iguais (fase 5): ${name}`, async () => {
    const d = await run(src, 'debug');
    const f = await run(src, 'fast');
    assert.deepEqual(f, d);
  });
}
