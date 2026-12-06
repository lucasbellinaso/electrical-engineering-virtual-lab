import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { sprintfCore, resetWarningState } from '../assets/js/script/runtime/fn-text.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { takeOutput, takeWarnings } from '../assets/js/script/runtime/io.js';
import { fromRows, toRows, complexScalar, isComplex, empty, makeMatrix } from '../assets/js/script/runtime/value.js';

const call = (name, ...args) => callFunction(name, args)[0];
const sp = (...args) => call('sprintf', ...args);
const err = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const row = (...v) => fromRows([v]);
const col = (...v) => fromRows(v.map((x) => [x]));

test('sprintf: inteiros, flags, largura e precisão', () => {
  assert.equal(sp('%d', 42), '42');
  assert.equal(sp('%i', -7), '-7');
  assert.equal(sp('%5d|', 42), '   42|');
  assert.equal(sp('%-5d|', 42), '42   |');
  assert.equal(sp('%05d', 42), '00042');
  assert.equal(sp('%+d', 4), '+4');
  assert.equal(sp('% d', 4), ' 4');
  assert.equal(sp('%.3d', 5), '005');
  assert.equal(sp('%d', 12345678901), '12345678901');
  assert.equal(sp('%d', true), '1');
  assert.equal(sp('%u', 7), '7');
  assert.equal(sp('%x %X %o', 255, 255, 8), 'ff FF 10');
  assert.equal(sp('%#x %#o', 255, 8), '0xff 010');
  assert.equal(sp('%5s|%-5s|', 'ab', 'cd'), '   ab|cd   |');
  assert.equal(sp('%.2s', 'abcdef'), 'ab');
  assert.equal(sp('%%|%d%%', 50), '%|50%');
});

test('sprintf: ponto flutuante', () => {
  assert.equal(sp('%f', Math.PI), '3.141593');
  assert.equal(sp('%.2f', 2.675), '2.67');
  assert.equal(sp('%8.3f|', -1.5), '  -1.500|');
  assert.equal(sp('%08.3f', -1.5), '-001.500');
  assert.equal(sp('%.0f', 2.5), '3');
  assert.equal(sp('%e', 12345.678), '1.234568e+04');
  assert.equal(sp('%E', 0.00012), '1.200000E-04');
  assert.equal(sp('%.2e', 1e100), '1.00e+100');
  assert.equal(sp('%g', 100000), '100000');
  assert.equal(sp('%g', 1e6), '1e+06');
  assert.equal(sp('%g', 0.0001), '0.0001');
  assert.equal(sp('%g', 0.00001), '1e-05');
  assert.equal(sp('%g', 0.5), '0.5');
  assert.equal(sp('%.3g', Math.PI), '3.14');
  assert.equal(sp('%G', 1e-10), '1E-10');
  assert.equal(sp('%#g', 1), '1.00000');
  assert.equal(sp('%f', 1e21), '1000000000000000000000.000000');
  assert.equal(sp('%f', -0), '-0.000000');
});

test('sprintf: Inf, NaN e valores não inteiros em %d', () => {
  assert.equal(sp('%d', Infinity), 'Inf');
  assert.equal(sp('%f', -Infinity), '-Inf');
  assert.equal(sp('%g', NaN), 'NaN');
  assert.equal(sp('%6.2f|', NaN), '   NaN|');
  assert.equal(sp('%06d', Infinity), '   Inf');
  assert.equal(sp('%d', 1.5), '1.500000e+00');
  assert.equal(sp('%i', 0.1), '1.000000e-01');
  assert.equal(sp('%x', 2.5), '2.500000e+00');
});

test('sprintf: texto, %c e %s com números', () => {
  assert.equal(sp('%s', 'abc'), 'abc');
  assert.equal(sp('%s', 65), 'A');
  assert.equal(sp('%s', Math.PI), '3.141593e+00');
  assert.equal(sp('%c', 66), 'B');
  assert.equal(sp('%c%c%c', 'abc'), 'abc');
  assert.equal(sp('%d', 'abc'), '979899');
  assert.equal(sp('%d,', 'ab'), '97,98,');
  assert.equal(sp('%s,', 'ab', 'cd'), 'ab,cd,');
  assert.equal(sp('%s', Infinity), 'Inf');
  assert.equal(sp('%s', ''), '');
});

test('sprintf: reciclagem, argumentos esgotados e vazios', () => {
  assert.equal(sp('%d,', row(1, 2, 3)), '1,2,3,');
  assert.equal(sp('%d %d\n', fromRows([[1, 2], [3, 4]])), '1 3\n2 4\n');
  assert.equal(sp('%d, %d\n', 1, 2, 3), '1, 2\n3, ');
  assert.equal(sp('%s=%d;', 'a', 1, 'b'), 'a=1;b=');
  assert.equal(sp('hello', 1, 2), 'hello');
  assert.equal(sp('x=%d y=%d', 1), 'x=1 y=');
  assert.equal(sp('a%db', fromRows([[]])), 'ab');
  assert.equal(sp('%d'), '');
  assert.equal(sp('val: %d\n'), 'val: \n');
  assert.equal(sp('%d %s', 1, 'x', 2, 'y'), '1 x2 y');
  assert.equal(sp('%d', col(1, 2), true), '121');
});

test('sprintf: * em largura e precisão, escapes, complexo', () => {
  assert.equal(sp('%*d|', 5, 3), '    3|');
  assert.equal(sp('%-*d|', 4, 3), '3   |');
  assert.equal(sp('%*d|', -4, 3), '3   |');
  assert.equal(sp('%.*f', 2, Math.PI), '3.14');
  assert.equal(sp('%*.*f', 8, 2, Math.PI), '    3.14');
  assert.equal(sp('a\\tb\\n'), 'a\tb\n');
  assert.equal(sp('\\\\ \\a\\b\\f\\r\\v'), '\\ \x07\b\f\r\v');
  assert.equal(sp('\\101\\x42'), 'AB');
  assert.equal(sp('%d%%\\q'), '%\\q');
  assert.equal(sp('%d', complexScalar(3, 4)), '3');
  assert.equal(sp('%ld', 5), '5');
  assert.equal(sp('100%'), '100%');
  assert.equal(sprintfCore('%d-%d', [1, 2]), '1-2');
});

test('sprintf/fprintf: erros e saída', () => {
  assert.equal(err(() => sp(5)).code, 'badArgument');
  assert.equal(err(() => sp('%d', { type: 'function' })).code, 'typeError');
  takeOutput();
  assert.equal(call('fprintf', 'oi %d\\n', 3), 5);
  assert.equal(takeOutput(), 'oi 3\n');
  assert.equal(call('fprintf', 1, 'x=%g\\n', 2.5), 6);
  assert.equal(takeOutput(), 'x=2.5\n');
  call('fprintf', 2, 'erro\\n');
  assert.equal(takeOutput(), 'erro\n');
  assert.equal(call('fprintf', 'só texto\\n'), 10);
  assert.equal(takeOutput(), 'só texto\n');
  assert.equal(call('fprintf', 'á'), 2);
  takeOutput();
  assert.equal(err(() => call('fprintf', 3, 'x')).code, 'badArgument');
  assert.equal(err(() => call('fprintf', 1)).code, 'badArgument');
  assert.equal(err(() => call('fprintf', 1, 2)).code, 'badArgument');
  assert.equal(takeOutput(), '');
});

test('num2str: escalares', () => {
  assert.equal(call('num2str', Math.PI), '3.1416');
  assert.equal(call('num2str', 123.456), '123.456');
  assert.equal(call('num2str', -0.5), '-0.5');
  assert.equal(call('num2str', 5), '5');
  assert.equal(call('num2str', -12), '-12');
  assert.equal(call('num2str', 1e10), '10000000000');
  assert.equal(call('num2str', 1e-5), '1e-05');
  assert.equal(call('num2str', 0.1), '0.1');
  assert.equal(call('num2str', 12345.6789), '12345.6789');
  assert.equal(call('num2str', true), '1');
  assert.equal(call('num2str', false), '0');
  assert.equal(call('num2str', Infinity), 'Inf');
  assert.equal(call('num2str', -Infinity), '-Inf');
  assert.equal(call('num2str', NaN), 'NaN');
  assert.equal(call('num2str', 'abc'), 'abc');
  assert.equal(call('num2str', fromRows([[]])), '');
  assert.equal(call('num2str', Math.PI, 8), '3.1415927');
  assert.equal(call('num2str', 12345, 3), '1.23e+04');
  assert.equal(call('num2str', Math.PI, '%10.5f'), '3.14159');
  assert.equal(call('num2str', 42, '%05d'), '00042');
});

test('num2str: vetores e complexos', () => {
  assert.equal(call('num2str', row(1, 2, 3)), '1  2  3');
  assert.equal(call('num2str', row(10, 200, 3)), '10  200    3');
  assert.equal(call('num2str', row(-1, 2)), '-1   2');
  assert.equal(call('num2str', row(1.5, 2.5)), '1.5         2.5');
  assert.equal(call('num2str', row(1, 0)), '1  0');
  assert.equal(err(() => call('num2str', col(1, 2))).code, 'charRows');
  assert.equal(call('num2str', row(Math.PI, 1), 3), '3.14         1');
  assert.equal(call('num2str', complexScalar(3, 4)), '3+4i');
  assert.equal(call('num2str', complexScalar(1.5, -2.25)), '1.5-2.25i');
  assert.equal(call('num2str', complexScalar(0, 1)), '0+1i');
  assert.equal(err(() => call('num2str', fromRows([[1, 2], [3, 4]]))).code, 'charRows');
  assert.equal(err(() => call('num2str', 1, -1)).code, 'badArgument');
  assert.equal(err(() => call('num2str', 1, 1.5)).code, 'badArgument');
  assert.equal(err(() => call('num2str', { type: 'function' })).code, 'typeError');
});

test('mat2str', () => {
  assert.equal(call('mat2str', fromRows([[1, 2], [3, 4.5]])), '[1 2;3 4.5]');
  assert.equal(call('mat2str', row(1, 2, 3)), '[1 2 3]');
  assert.equal(call('mat2str', col(1, 2, 3)), '[1;2;3]');
  assert.equal(call('mat2str', 5), '5');
  assert.equal(call('mat2str', Math.PI), '3.14159265358979');
  assert.equal(call('mat2str', Math.PI, 4), '3.142');
  assert.equal(call('mat2str', row(Infinity, -Infinity, NaN)), '[Inf -Inf NaN]');
  assert.equal(call('mat2str', true), 'true');
  assert.equal(call('mat2str', complexScalar(1, 2)), '1+2i');
  assert.equal(call('mat2str', complexScalar(1.5, -2)), '1.5-2i');
  assert.equal(call('mat2str', fromRows([[1, 2]], [[3, -4]])), '[1+3i 2-4i]');
  assert.equal(call('mat2str', fromRows([[]])), 'zeros(1,0)');
  assert.equal(call('mat2str', empty()), 'zeros(0,0)');
  assert.equal(call('mat2str', 'abc'), '"abc"');
  assert.equal(err(() => call('mat2str', 1, -1)).code, 'badArgument');
  const b = makeMatrix(1, 2, Float64Array.of(1, 0), null, true);
  assert.equal(call('mat2str', b), '[true false]');
});

test('strcmp, strcmpi, strncmp, strncmpi', () => {
  assert.equal(call('strcmp', 'abc', 'abc'), true);
  assert.equal(call('strcmp', 'abc', 'ABC'), false);
  assert.equal(call('strcmp', 'abc', 'abcd'), false);
  assert.equal(call('strcmp', '', ''), true);
  assert.equal(call('strcmp', 'a', 97), false);
  assert.equal(call('strcmp', 1, 1), false);
  assert.equal(call('strcmpi', 'abc', 'ABC'), true);
  assert.equal(call('strcmpi', 'abc', 'abd'), false);
  assert.equal(call('strcmpi', 5, 'a'), false);
  assert.equal(call('strncmp', 'abcd', 'abxx', 2), true);
  assert.equal(call('strncmp', 'abcd', 'abxx', 3), false);
  assert.equal(call('strncmp', 'ab', 'ab', 3), false);
  assert.equal(call('strncmp', 'abc', 5, 1), false);
  assert.equal(call('strncmpi', 'ABcd', 'abXX', 2), true);
  assert.equal(call('strncmpi', 'ABcd', 'abXX', 3), false);
  assert.equal(err(() => call('strncmp', 'a', 'a', 0)).code, 'badArgument');
  assert.equal(err(() => call('strncmpi', 'a', 'a', 1.5)).code, 'badArgument');
});

test('strcat, upper, lower, strtrim, strrep', () => {
  assert.equal(call('strcat', 'a', 'b', 'c'), 'abc');
  assert.equal(call('strcat', 'a ', ' b ', 'c\t\n'), 'a bc');
  assert.equal(call('strcat', 'x', ''), 'x');
  assert.equal(call('strcat', 'solo'), 'solo');
  assert.equal(err(() => call('strcat', 'a', 1)).code, 'badArgument');
  assert.equal(call('upper', 'abC1'), 'ABC1');
  assert.equal(call('lower', 'AbC1'), 'abc1');
  assert.equal(call('upper', 5), 5);
  assert.equal(call('lower', ''), '');
  assert.equal(call('strtrim', '  a b \t\n'), 'a b');
  assert.equal(call('strtrim', '   '), '');
  assert.equal(call('strtrim', '\0 x\0'), 'x');
  assert.equal(err(() => call('strtrim', 5)).code, 'badArgument');
  assert.equal(call('strrep', 'a-b-c', '-', '+'), 'a+b+c');
  assert.equal(call('strrep', 'abc abc', 'bc', ''), 'a a');
  assert.equal(call('strrep', 'abc 2 def 22 ghi 222 jkl 2222', '22', '*'), 'abc 2 def * ghi ** jkl ***');
  assert.equal(call('strrep', 'abc', '', 'x'), 'abc');
  assert.equal(call('strrep', '', 'a', 'b'), '');
  assert.equal(call('strrep', 'abc', 'abc', ''), '');
  assert.equal(err(() => call('strrep', 'a', 'b', 1)).code, 'badArgument');
});

test('str2double', () => {
  assert.equal(call('str2double', '3.14'), 3.14);
  assert.equal(call('str2double', ' 2.5 '), 2.5);
  assert.equal(call('str2double', '1e3'), 1000);
  assert.equal(call('str2double', '1.5E-3'), 0.0015);
  assert.equal(call('str2double', '1d2'), 100);
  assert.equal(call('str2double', '-.5'), -0.5);
  assert.equal(call('str2double', '+7'), 7);
  assert.equal(call('str2double', '5.'), 5);
  assert.equal(call('str2double', '1,200'), 1200);
  assert.equal(call('str2double', 'Inf'), Infinity);
  assert.equal(call('str2double', '-inf'), -Infinity);
  assert.equal(call('str2double', 'Infinity'), Infinity);
  assert.ok(Number.isNaN(call('str2double', 'NaN')));
  assert.ok(Number.isNaN(call('str2double', 'abc')));
  assert.ok(Number.isNaN(call('str2double', '')));
  assert.ok(Number.isNaN(call('str2double', '1 2')));
  assert.ok(Number.isNaN(call('str2double', '1e')));
  assert.ok(Number.isNaN(call('str2double', '12,34')));
  assert.ok(Number.isNaN(call('str2double', 5)));
  // Texto complexo: erro (o tipo do resultado nao pode depender do texto; ver o comentario de fn-text.js, item 11).
  for (const t of ['3+4i', '3 - 4j', '2i', '-i', '1+i', '1.5e1-2.5e-1i']) {
    assert.equal(err(() => call('str2double', t)).code, 'badArgument', t);
  }
});

test('error: identificador, formato e mensagem exata', () => {
  let e = err(() => call('error', 'algo deu errado'));
  assert.equal(e.code, 'userError');
  assert.equal(e.message, 'algo deu errado');
  assert.deepEqual(e.params, { identifier: '', message: 'algo deu errado' });
  e = err(() => call('error', 'valor %d inválido', 3));
  assert.equal(e.message, 'valor 3 inválido');
  e = err(() => call('error', 'Meu:erro', 'x=%g\\n', 2.5));
  assert.deepEqual(e.params, { identifier: 'Meu:erro', message: 'x=2.5\n' });
  assert.equal(e.message, 'x=2.5\n');
  e = err(() => call('error', 'literal %d \\n'));
  assert.equal(e.message, 'literal %d \\n');
  e = err(() => call('error', 'Erro: %d', 5));
  assert.deepEqual(e.params, { identifier: '', message: 'Erro: 5' });
  e = err(() => call('error', 'a:b'));
  assert.deepEqual(e.params, { identifier: '', message: 'a:b' });
  e = err(() => call('error', 'a:b', 'texto'));
  assert.deepEqual(e.params, { identifier: 'a:b', message: 'texto' });
  assert.equal(call('error', '').rows, 0);
  assert.equal(err(() => call('error', 5)).code, 'badArgument');
});

test('warning: emite, estado on/off e não interrompe', () => {
  resetWarningState();
  takeWarnings();
  const r = call('warning', 'Ganho %g', 120);
  assert.equal(r.rows, 0);
  assert.deepEqual(takeWarnings(), [{ identifier: '', message: 'Ganho 120' }]);
  call('warning', 'P:q', 'oi %d', 1);
  assert.deepEqual(takeWarnings(), [{ identifier: 'P:q', message: 'oi 1' }]);
  call('warning', 'off', 'P:q');
  call('warning', 'P:q', 'oi');
  call('warning', 'outro');
  assert.deepEqual(takeWarnings(), [{ identifier: '', message: 'outro' }]);
  call('warning', 'on', 'P:q');
  call('warning', 'P:q', 'oi');
  assert.equal(takeWarnings().length, 1);
  call('warning', 'off', 'all');
  call('warning', 'x');
  assert.equal(takeWarnings().length, 0);
  call('warning', 'on', 'all');
  call('warning', '');
  assert.equal(takeWarnings().length, 0);
  call('warning', 'x');
  assert.equal(takeWarnings().length, 1);
  resetWarningState();
});

test('assert', () => {
  assert.equal(call('assert', true).rows, 0);
  assert.equal(call('assert', 1, 'nunca').rows, 0);
  assert.equal(call('assert', row(1, 2, 3)).rows, 0);
  let e = err(() => call('assert', false));
  assert.equal(e.code, 'userError');
  assert.equal(e.message, 'Asserção falhou.');
  e = err(() => call('assert', row(1, 0)));
  assert.equal(e.message, 'Asserção falhou.');
  e = err(() => call('assert', fromRows([[]])));
  assert.equal(e.code, 'userError');
  e = err(() => call('assert', 0, 'x deve ser positivo'));
  assert.equal(e.message, 'x deve ser positivo');
  e = err(() => call('assert', 0, 'x=%d, esperado >0', -3));
  assert.equal(e.message, 'x=-3, esperado >0');
  e = err(() => call('assert', false, 'Pkg:id', 'falhou %s', 'aqui'));
  assert.deepEqual(e.params, { identifier: 'Pkg:id', message: 'falhou aqui' });
  assert.equal(err(() => call('assert', 1, 2)).code, 'badArgument');
  assert.equal(err(() => call('assert', 1, 2, 0.1)).code, 'badArgument');
});

test('metadados e aridade', () => {
  const names = ['sprintf', 'fprintf', 'num2str', 'mat2str', 'strcmp', 'strcmpi', 'strncmp', 'strncmpi', 'strcat', 'upper', 'lower', 'strtrim', 'strrep', 'str2double', 'error', 'warning', 'assert'];
  for (const n of names) {
    const e = lookup(n);
    assert.ok(e, n);
    assert.ok(e.doc.length > 5 && e.example.length > 2, n);
    assert.ok(e.minIn <= e.maxIn && e.maxOut >= 1, n);
    assert.equal(typeof e.pure, 'boolean');
  }
  for (const n of ['fprintf', 'warning', 'error', 'assert']) assert.equal(lookup(n).pure, false, n);
  for (const n of ['sprintf', 'num2str', 'strcmp', 'strrep', 'str2double']) assert.equal(lookup(n).pure, true, n);
  for (const n of ['strcmp', 'strcmpi', 'strncmp', 'strncmpi']) assert.equal(lookup(n).retKind, 'logical');
  assert.equal(lookup('str2double').retKind, 'double');
  assert.equal(lookup('sprintf').retKind, 'char');
  assert.equal(lookup('strncmp').minIn, 3);
  assert.equal(err(() => callFunction('sprintf', [])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('strcmp', ['a'])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('strcmp', ['a', 'b', 'c'])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('num2str', [1, 2, 3])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('strrep', ['a', 'b'])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('sprintf', ['a'], 2)).code, 'tooManyOutputs');
});

test('argumentos não são alterados', () => {
  const A = row(1.5, 2.5);
  const copy = Array.from(A.re);
  sp('%f', A);
  call('num2str', A);
  call('mat2str', A);
  assert.deepEqual(Array.from(A.re), copy);
});
