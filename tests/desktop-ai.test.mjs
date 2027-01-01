// EEVL Desktop D8: the AI chat without Electron (desktop/src/ai.mjs): settings, addresses, the conversation translated to
// Anthropic's and OpenAI's APIs (and local OpenAI-compatible models), their answers read back, headers and limits. The
// panel, the secure storage, the approvals and the requests themselves are checked in the runtime by check-d8.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DEFAULT_LOCAL_URL, MAX_TOOL_RESULT_CHARS, checkChatSettings, contextText, endpoint, localUrl, parseResponse, readChatSettings, requestBody, requestHeaders, toolResultText} from '../desktop/src/ai.mjs';
import {toolsFromCatalog} from '../desktop/src/mcp.mjs';

const tools = toolsFromCatalog(JSON.parse(await readFile(new URL('../experiments/ai-connection/tools.json', import.meta.url), 'utf8')), ['script-studio', 'fast-sim']);
const anthropic = {provider: 'anthropic', model: 'claude-x', url: null}, openai = {provider: 'openai', model: 'gpt-x', url: null};
const local = {provider: 'local', model: 'llama3.2', url: DEFAULT_LOCAL_URL};
const conversation = [
  {role: 'user', text: 'Quanto é 6*7?', context: {app: {id: 'fast-sim', name: 'EEVL FastSim'}, files: [{name: 'a.csv', text: 't,v\n0,1'}]}},
  {role: 'assistant', text: 'Vou calcular.', calls: [{id: 'c1', name: 'script-studio_run', input: {code: 'disp(6*7)'}}, {id: 'c2', name: 'evlm_catalog', input: {}}]},
  {role: 'tool', id: 'c1', name: 'script-studio_run', text: '{"ok":true,"result":{"console":"42\\n"}}', isError: false},
  {role: 'tool', id: 'c2', name: 'evlm_catalog', text: 'The person did not approve this run.', isError: true},
  {role: 'assistant', text: 'É 42.', calls: []},
  {role: 'user', text: 'Obrigado'},
];

test('settings: nothing configured by default; provider, model and the address of a local model are checked', () => {
  assert.deepEqual(readChatSettings(null), {provider: null, model: '', url: null});
  assert.deepEqual(readChatSettings('{"provider":"nope"}'), {provider: null, model: '', url: null});
  assert.deepEqual(checkChatSettings({provider: 'anthropic', model: ' claude-x '}), anthropic);
  assert.deepEqual(checkChatSettings({provider: 'local', model: 'llama3.2'}), local);
  assert.throws(() => checkChatSettings({provider: 'openai', model: ''}), /model/);
  assert.throws(() => checkChatSettings({provider: 'openai', model: 'a b'}), /model/);
  assert.equal(localUrl('http://localhost:11434/v1/'), 'http://localhost:11434/v1');
  assert.equal(localUrl('https://models.example.edu/v1'), 'https://models.example.edu/v1');
  assert.throws(() => localUrl('http://192.168.0.10:11434/v1'), /this computer/);
  assert.throws(() => localUrl('https://user:pw@example.edu/v1'), /invalid/);
  assert.throws(() => localUrl('https://example.edu/v1?key=1'), /invalid/);
  assert.throws(() => localUrl('file:///etc/passwd'), /https/);
});

test('endpoints: the official addresses; a local model\'s own; the checks may replace only the host', () => {
  assert.equal(endpoint(anthropic), 'https://api.anthropic.com/v1/messages');
  assert.equal(endpoint(openai), 'https://api.openai.com/v1/chat/completions');
  assert.equal(endpoint(local), 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(endpoint(anthropic, 'http://127.0.0.1:9/'), 'http://127.0.0.1:9/v1/messages');
});

test('context: only what the person chose, files marked as data', () => {
  assert.equal(contextText(null), '');
  const text = contextText(conversation[0].context);
  assert.match(text, /EEVL application "EEVL FastSim" \(fast-sim\)/);
  assert.match(text, /<file name="a.csv">\nt,v\n0,1\n<\/file>/);
  assert.match(contextText({files: [{name: 'x"><y', text: ''}]}), /<file name="xy">/);
});

test('Anthropic: system apart, tool_use and tool_result (results of one turn together), tools with input_schema', () => {
  const body = requestBody(anthropic, conversation, tools);
  assert.equal(body.model, 'claude-x');
  assert.match(body.system, /EEVL Desktop/);
  assert.deepEqual(body.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant', 'user']);
  assert.match(body.messages[0].content[0].text, /EEVL FastSim[\s\S]*Quanto é 6\*7\?$/);
  assert.deepEqual(body.messages[1].content.map(c => c.type), ['text', 'tool_use', 'tool_use']);
  assert.deepEqual(body.messages[2].content, [
    {type: 'tool_result', tool_use_id: 'c1', content: '{"ok":true,"result":{"console":"42\\n"}}'},
    {type: 'tool_result', tool_use_id: 'c2', content: 'The person did not approve this run.', is_error: true}]);
  assert.ok(body.tools.every(t => t.name && t.input_schema?.type === 'object'));
  assert.equal(requestBody(anthropic, [{role: 'user', text: 'oi'}], []).tools, undefined);
  assert.deepEqual(requestHeaders(anthropic, 'k'), {'content-type': 'application/json', 'x-api-key': 'k', 'anthropic-version': '2023-06-01'});
});

test('OpenAI and local models: system message, tool_calls with JSON arguments, tool messages, function tools', () => {
  for (const settings of [openai, local]) {
    const body = requestBody(settings, conversation, tools);
    assert.deepEqual(body.messages.map(m => m.role), ['system', 'user', 'assistant', 'tool', 'tool', 'assistant', 'user']);
    assert.deepEqual(body.messages[2].tool_calls[0], {id: 'c1', type: 'function', function: {name: 'script-studio_run', arguments: '{"code":"disp(6*7)"}'}});
    assert.equal(body.messages[4].content, 'Error: The person did not approve this run.');
    assert.ok(body.tools.every(t => t.type === 'function' && t.function.parameters.type === 'object'));
  }
  assert.deepEqual(requestHeaders(openai, 'k'), {'content-type': 'application/json', authorization: 'Bearer k'});
  assert.deepEqual(requestHeaders(local, null), {'content-type': 'application/json'});
});

test('answers read back: text and tool calls; errors of the provider; unexpected shapes', () => {
  assert.deepEqual(parseResponse(anthropic, {content: [{type: 'text', text: 'a'}, {type: 'tool_use', id: 't', name: 'evlm_catalog', input: {category: 'x'}}], stop_reason: 'tool_use'}),
    {text: 'a', calls: [{id: 't', name: 'evlm_catalog', input: {category: 'x'}}], stop: 'tool_use'});
  assert.deepEqual(parseResponse(openai, {choices: [{finish_reason: 'tool_calls', message: {content: null, tool_calls: [{id: 'c', function: {name: 'eevl_apps', arguments: '{}'}}]}}]}),
    {text: '', calls: [{id: 'c', name: 'eevl_apps', input: {}}], stop: 'tool_calls'});
  assert.deepEqual(parseResponse(local, {choices: [{message: {content: 'x', tool_calls: [{function: {name: 'f', arguments: 'not json'}}]}}]}).calls[0],
    {id: 'call-0', name: 'f', input: {__invalid: 'not json'}}, 'bad arguments become a field the tool refuses');
  assert.throws(() => parseResponse(anthropic, {type: 'error', error: {type: 'authentication_error', message: 'invalid x-api-key'}}), /invalid x-api-key/);
  assert.throws(() => parseResponse(openai, {error: {message: 'quota'}}), /quota/);
  assert.throws(() => parseResponse(openai, {}), /unexpected/);
});

test('tool results to the model are cut when very long', () => {
  assert.equal(toolResultText({ok: true}), '{"ok":true}');
  const long = toolResultText({ok: true, data: 'x'.repeat(MAX_TOOL_RESULT_CHARS)});
  assert.ok(long.length < MAX_TOOL_RESULT_CHARS + 80);
  assert.match(long, /\[cut: \d+ characters in all\]$/);
});

test('the differences shown before a change of the open model; the FastSim tools of the panel', async () => {
  const {lineDiff, FASTSIM_TOOLS} = await import('../desktop/src/ai.mjs');
  const before = 'evlm 1\nmodel m\n  simulation = transient(\n    tStop=0.1,\n    dt=1e-6,\n  )\nend\n';
  const diff = lineDiff(before, before.replace('tStop=0.1', 'tStop=0.25'));
  assert.deepEqual([diff.added, diff.removed], [1, 1]);
  assert.match(diff.text, /^- {5}tStop=0\.1,\n\+ {5}tStop=0\.25,$/m);
  assert.match(diff.text, /^…$/m, 'far lines are left out');
  assert.equal(lineDiff(before, before).text.includes('+ '), false);
  // A long model with one change: compared in full (only the changed middle line by line), every change in the text.
  const long = Array.from({length: 15000}, (_, i) => `  R${i} = resistor(${i})`).join('\n');
  const changed = long.replace('R7000 = resistor(7000)', 'R7000 = resistor(7001)').replace('R14000 = resistor(14000)', 'R14000 = resistor(1)');
  const big = lineDiff(long, changed);
  assert.deepEqual([big.added, big.removed], [2, 2]);
  assert.match(big.text, /^- {3}R7000 = resistor\(7000\)\n\+ {3}R7000 = resistor\(7001\)$/m);
  assert.match(big.text, /^\+ {3}R14000 = resistor\(1\)$/m);
  assert.equal(lineDiff('x\n'.repeat(25000), 'y'), null, 'a text over the line limit is not offered');
  assert.equal(lineDiff(Array.from({length: 3000}, (_, i) => `a${i}`).join('\n'), Array.from({length: 3000}, (_, i) => `b${i}`).join('\n')), null, 'a changed middle too large to compare in full is not offered, never a partial diff');
  assert.deepEqual(FASTSIM_TOOLS.map(t => t.name), ['fastsim_model_read', 'fastsim_model_apply']);
  for (const tool of FASTSIM_TOOLS) assert.match(tool.name, /^[a-zA-Z0-9_-]{1,64}$/);
});

test('an answer is read up to the limit in bytes, as it comes: no content-length and multibyte text do not get past it', async () => {
  const {readLimited} = await import('../desktop/src/ai.mjs');
  const stream = (parts, headers = {}) => new Response(new ReadableStream({start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); }}), {headers});
  assert.equal(await readLimited(stream(['{"a":', '"çã"}']), 100), '{"a":"çã"}');
  // 40 characters of 2 bytes: 80 bytes, over a limit of 60 that counting characters would pass.
  await assert.rejects(readLimited(stream(['ç'.repeat(20), 'ç'.repeat(20)]), 60), /too large/);
  let pulled = 0;
  const endless = new Response(new ReadableStream({pull(c) { pulled++; c.enqueue(new Uint8Array(1024)); }}));
  await assert.rejects(readLimited(endless, 10 * 1024), /too large/);
  assert.ok(pulled < 20, `stopped reading after the limit (${pulled} chunks)`);
  await assert.rejects(readLimited(stream(['x'], {'content-length': '999999'}), 1000), /too large/, 'a declared size over the limit is refused at once');
  // A character split across two chunks is decoded whole.
  const bytes = new TextEncoder().encode('ç');
  const split = new Response(new ReadableStream({start(c) { c.enqueue(bytes.slice(0, 1)); c.enqueue(bytes.slice(1)); c.close(); }}));
  assert.equal(await readLimited(split, 10), 'ç');
});

test('the destination of a message is provider, model and address; its host is shown', async () => {
  const {destinationOf, destinationHost} = await import('../desktop/src/ai.mjs');
  const a = destinationOf({provider: 'local', model: 'm1', url: 'http://127.0.0.1:11434/v1'});
  assert.notEqual(a, destinationOf({provider: 'local', model: 'm2', url: 'http://127.0.0.1:11434/v1'}), 'another model');
  assert.notEqual(a, destinationOf({provider: 'local', model: 'm1', url: 'http://192.168.0.9:11434/v1'}), 'another address');
  assert.notEqual(destinationOf({provider: 'anthropic', model: 'x'}), destinationOf({provider: 'openai', model: 'x'}), 'another provider');
  assert.equal(destinationHost(a), '127.0.0.1:11434');
  assert.equal(destinationHost(destinationOf({provider: 'anthropic', model: 'x'})), 'api.anthropic.com');
  assert.equal(destinationOf({provider: null}), null);
});
