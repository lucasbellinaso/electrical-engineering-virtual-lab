import test from 'node:test';
import assert from 'node:assert/strict';
import {appendScriptLines} from '../assets/js/ui/context-menu.js';

test('appendScriptLines: empty script gets the lines, a script with content gets a blank line first, trailing blanks are trimmed', () => {
  assert.equal(appendScriptLines('', ['figure;', 'plot(t, x);']), 'figure;\nplot(t, x);\n');
  assert.equal(appendScriptLines(undefined, ['a;']), 'a;\n');
  assert.equal(appendScriptLines('n = 1;\n\n', ['figure;']), 'n = 1;\n\nfigure;\n');
});
