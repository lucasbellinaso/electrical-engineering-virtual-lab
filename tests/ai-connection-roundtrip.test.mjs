import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runRequest,withHelpHints} from '../experiments/ai-connection/runner.js';
const catalog = JSON.parse(await readFile(new URL('../experiments/ai-connection/tools.json', import.meta.url), 'utf8'));

test('catalog lists script-studio.help with a runnable example and documents text files', () => {
  const run = catalog.tools.find(t => t.id === 'script-studio.run'), help = catalog.tools.find(t => t.id === 'script-studio.help');
  assert.ok(help && help.status === 'available'); assert.equal(help.example.tool, 'script-studio.help'); assert.ok(help.example.input.name);
  assert.match(run.input.files, /utf8/); assert.ok(run.input.fileEncoding); assert.match(run.output, /help/);
});

test('script-studio.help returns the signature limits and usage forms of one function', async () => {
  const r = await runRequest({tool: 'script-studio.help', input: {name: 'freqz'}});
  assert.equal(r.ok, true); assert.equal(r.result.found, true); assert.equal(r.result.name, 'freqz');
  assert.equal(r.result.maxIn, 3); assert.match(r.result.doc, /Frequency response/); assert.ok(r.result.forms.length > 0);
  assert.match(r.result.text, /Usage forms:/);
  const pt = await runRequest({tool: 'script-studio.help', input: {name: 'freqz', lang: 'pt-BR'}});
  assert.match(pt.result.doc, /Resposta em frequência/);
});

test('script-studio.help suggests names, rejects bad input and runs no script', async () => {
  const miss = await runRequest({tool: 'script-studio.help', input: {name: 'freqzz'}});
  assert.equal(miss.ok, true); assert.equal(miss.result.found, false); assert.ok(miss.result.suggestions.includes('freqz'));
  for (const input of [{}, {name: 'a b'}, {name: 'x'.repeat(65)}, {name: 'freqz', lang: 'fr'}, {name: 'freqz', extra: 1}]) {
    const r = await runRequest({tool: 'script-studio.help', input}); assert.equal(r.ok, false, JSON.stringify(input));
  }
});

test('script-studio.run validates fileEncoding before executing anything', async () => {
  const r = await runRequest({tool: 'script-studio.run', input: {code: 'disp(1)', fileEncoding: 'latin1'}});
  assert.equal(r.ok, false); assert.match(r.error, /Invalid fileEncoding/);
});

test('function errors carry a ready help request; other errors are left alone', async () => {
  const errors = [
    {code: 'tooManyInputs', params: {name: 'freqz', max: 3}, message: "'freqz' accepts at most 3 input argument(s).", line: 1},
    {code: 'undefinedFunction', message: "Undefined function or variable 'butter4'.", line: 2},
    {code: 'undefinedFunction', message: "Undefined function or variable 'zeros'.", line: 3},
    {code: 'syntax', message: 'boom', line: 4}];
  const out = await withHelpHints(errors);
  assert.deepEqual(out[0].help, {tool: 'script-studio.help', input: {name: 'freqz'}});
  assert.equal(out[1].help, undefined);                      // unknown name: no pointless hint
  assert.deepEqual(out[2].help.input, {name: 'zeros'});
  assert.equal(out[3].help, undefined);
  assert.equal(await withHelpHints([{code: 'syntax'}]).then(x => x.length), 1);
});
