import test from 'node:test';
import assert from 'node:assert/strict';
import { selectorWeight, splitSelectors, withoutImports } from '../assets/js/lecture/selector.js';

test('a list is separated only by its own commas', () => {
  for (const [text, wanted] of [
    ['.a', ['.a']], ['.a, .b ,\n#c', ['.a', '.b', '#c']], ['.a[data-label="a,b"]', ['.a[data-label="a,b"]']],
    [".a[title='(, ['], .b", [".a[title='(, [']", '.b']], ['[a="\\",x"],b', ['[a="\\",x"]', 'b']], [':is(.a, :not(.b, .c)) > d, e', [':is(.a, :not(.b, .c)) > d', 'e']],
    ['.a\\,b, .c', ['.a\\,b', '.c']], ['.a\\[, .b', ['.a\\[', '.b']], ['[a=b],[c]', ['[a=b]', '[c]']], ['', []], ['.a,,.b,', ['.a', '.b']],
    // Broken text ends the reading, and does not hang it.
    ['.a[b="c, .d', ['.a[b="c, .d']], ['.a(', ['.a(']], ['.a\\', ['.a\\']],
  ]) assert.deepEqual(splitSelectors(text), wanted, text);
});

test('the weight is the one of the browser', () => {
  for (const [selector, ids, classes, elements] of [
    ['*', 0, 0, 0], ['div', 0, 0, 1], ['.a', 0, 1, 0], ['#a', 1, 0, 0], ['ul li.a > b', 0, 1, 3], ['.a.b[c="#d.e f"]', 0, 3, 0], ['a:hover::before', 0, 1, 2],
    [':is(.a, #b) c', 1, 0, 1], [':not(.a):where(#b)', 0, 1, 0], ['li:nth-child(2n + 1)', 0, 1, 1], ['.a\\.b\\#c', 0, 1, 0], ['.resposta-é', 0, 1, 0], ['h1+h2~h3', 0, 0, 3], [':has(> img)', 0, 0, 1],
  ]) assert.equal(selectorWeight(selector), ids * 1e6 + classes * 1e3 + elements, selector);
});

test('an import goes away whole, also with a semicolon in its address', () => {
  for (const line of ['@import "a.css";', "@import 'a;b.css' screen;", '@import url(https://x.example/css2?family=Inter:wght@400;700&display=swap);', '@import url("https://x.example/css2?family=Inter:wght@400;700") layer(a) supports(display: grid);', '@IMPORT url( \'a)b\' );']) {
    assert.equal(withoutImports(`${line}.a{display:none}`), '.a{display:none}', line);
  }
  assert.equal(withoutImports('.a{b:c}'), '.a{b:c}');
});
