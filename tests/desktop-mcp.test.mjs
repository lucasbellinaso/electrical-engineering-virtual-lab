// EEVL Desktop D7: the local MCP server without Electron (desktop/src/mcp.mjs): the protocol, the tools offered from the
// AI Connection catalogue, the person's permissions and the administrators' policy, cancellation, revocation and the
// limits. The server in the real runtime, beside the Launcher and with a real client, is checked by check-d7.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MAX_RESULT_BYTES, PROTOCOL_VERSIONS, clientConfig, createServer, lineReader, readSettings, toolsFromCatalog, writeSettings} from '../desktop/src/mcp.mjs';

const catalog = JSON.parse(await readFile(new URL('../experiments/ai-connection/tools.json', import.meta.url), 'utf8'));
const all = ['fast-sim', 'script-studio', 'mrac-design'];

function harness({settings = {enabled: true, run: true}, run, installed = all} = {}) {
  const sent = [];
  let current = {policyOff: false, ...settings};
  const calls = [];
  const server = createServer({send: m => sent.push(m), settings: () => current, tools: toolsFromCatalog(catalog, installed), version: '0.1.0',
    apps: () => ({apps: installed}), run: run ?? (async (id, input) => { calls.push({id, input}); return {protocol: 'eevl-tools/1', tool: id, ok: true, result: {echo: input}}; })});
  let id = 0;
  const send = (method, params) => { const rid = ++id; server.receive(JSON.stringify({jsonrpc: '2.0', id: rid, method, params})); return rid; };
  const answer = async rid => { for (let i = 0; i < 200; i++) { const m = sent.find(x => x.id === rid); if (m) return m; await new Promise(r => setTimeout(r, 5)); } return null; };
  const ask = async (method, params) => answer(send(method, params));
  return {server, sent, calls, send, answer, ask, set: s => { current = {policyOff: false, ...s}; }};
}
const text = m => m.result.content.map(c => c.text).join('');

test('settings: off unless the person turned it on; running is a second choice; the policy closes it', () => {
  assert.deepEqual(readSettings(null), {enabled: false, run: false, policyOff: false});
  assert.deepEqual(readSettings('not json'), {enabled: false, run: false, policyOff: false});
  assert.deepEqual(readSettings('{"run": true}'), {enabled: false, run: false, policyOff: false});
  assert.deepEqual(readSettings('{"enabled": true}'), {enabled: true, run: false, policyOff: false});
  assert.deepEqual(readSettings('{"enabled": "yes", "run": true}'), {enabled: false, run: false, policyOff: false});
  assert.deepEqual(readSettings('{"enabled": true, "run": true}', {mcp: 'off'}), {enabled: false, run: false, policyOff: true});
  assert.deepEqual(JSON.parse(writeSettings({enabled: false, run: true})), {enabled: false, run: false});
});

test('tools: the catalogue tools tested in the desktop whose application is installed, with a schema and MCP names', () => {
  const tools = toolsFromCatalog(catalog, all);
  assert.deepEqual(tools.map(t => t.name), ['eevl_apps', 'script-studio_run', 'script-studio_help', 'mrac-design_simulate', 'evlm_catalog', 'evlm_validate', 'evlm_simulate', 'fastsim_sep_run']);
  for (const tool of tools) assert.match(tool.name, /^[a-zA-Z0-9_-]{1,64}$/);
  const run = tools.find(t => t.name === 'script-studio_run');
  assert.deepEqual(run.inputSchema.required, ['code']);
  assert.equal(run.inputSchema.additionalProperties, false);
  assert.ok(!('folder' in run.inputSchema.properties), 'the folder of the web page is not offered');
  assert.equal(run.annotations.readOnlyHint, false);
  assert.equal(tools.find(t => t.name === 'evlm_catalog').annotations.readOnlyHint, true);
  assert.deepEqual(tools.find(t => t.name === 'mrac-design_simulate').inputSchema.required, []);
  assert.deepEqual(toolsFromCatalog(catalog, ['script-studio']).map(t => t.name), ['eevl_apps', 'script-studio_run', 'script-studio_help']);
  assert.deepEqual(toolsFromCatalog(null, all).map(t => t.name), ['eevl_apps']);
  const unknown = {tools: [{id: 'shell.exec', status: 'available', input: {}}, {id: 'evlm.draw', status: 'planned', input: {}}]};
  assert.deepEqual(toolsFromCatalog(unknown, all).map(t => t.name), ['eevl_apps'], 'a tool not tested in the desktop stays out');
});

test('initialize and the protocol version; ping; unknown methods; malformed messages', async () => {
  const h = harness();
  const init = await h.ask('initialize', {protocolVersion: '2024-11-05', capabilities: {}, clientInfo: {name: 'x', version: '1'}});
  assert.equal(init.result.protocolVersion, '2024-11-05');
  assert.deepEqual(init.result.capabilities, {tools: {listChanged: false}});
  assert.equal((await h.ask('initialize', {protocolVersion: '1999-01-01'})).result.protocolVersion, PROTOCOL_VERSIONS[0]);
  assert.deepEqual((await h.ask('ping')).result, {});
  assert.equal((await h.ask('resources/list')).error.code, -32601);
  h.server.receive('{oops');
  assert.equal(h.sent.at(-1).error.code, -32700);
  h.server.receive('[{"jsonrpc":"2.0","id":9,"method":"ping"}]');
  assert.equal(h.sent.at(-1).error.code, -32600, 'no batches');
  h.server.receive(JSON.stringify({jsonrpc: '2.0', id: {x: 1}, method: 'ping'}));
  assert.equal(h.sent.at(-1).error.code, -32600);
  h.server.receive(null);
  assert.match(h.sent.at(-1).error.message, /too large/);
  const before = h.sent.length;
  h.server.receive(JSON.stringify({jsonrpc: '2.0', method: 'notifications/initialized'}));
  assert.equal(h.sent.length, before, 'notifications get no answer');
  assert.equal(h.server.initialized(), true);
});

test('permissions: off lists nothing; reading only reads; running runs; the policy says who closed it', async () => {
  const h = harness({settings: {enabled: false, run: false}});
  assert.deepEqual((await h.ask('tools/list')).result.tools, []);
  assert.match(text(await h.ask('tools/call', {name: 'evlm_catalog', arguments: {}})), /turns it on in the EEVL Desktop Launcher/);
  h.set({enabled: true, run: false});
  assert.deepEqual((await h.ask('tools/list')).result.tools.map(t => t.name).sort(), ['eevl_apps', 'evlm_catalog', 'evlm_validate', 'script-studio_help']);
  const refused = await h.ask('tools/call', {name: 'script-studio_run', arguments: {code: 'disp(1)'}});
  assert.equal(refused.result.isError, true);
  assert.match(text(refused), /not allowed/);
  assert.equal(h.calls.length, 0, 'nothing ran');
  assert.equal(text(await h.ask('tools/call', {name: 'evlm_catalog', arguments: {}})).includes('"ok":true'), true);
  h.set({enabled: true, run: true});
  const ran = await h.ask('tools/call', {name: 'script-studio_run', arguments: {code: 'disp(1)'}});
  assert.equal(ran.result.isError, false);
  assert.deepEqual(h.calls.at(-1), {id: 'script-studio.run', input: {code: 'disp(1)'}});
  h.set({enabled: false, run: false, policyOff: true});
  assert.match(text(await h.ask('tools/call', {name: 'eevl_apps', arguments: {}})), /administrators/);
});

test('arguments: unknown tools and fields, the web page folder, not an object', async () => {
  const h = harness();
  assert.match(text(await h.ask('tools/call', {name: 'shell_exec', arguments: {}})), /Unknown tool/);
  assert.match(text(await h.ask('tools/call', {name: 'script-studio_run', arguments: {code: 'x', folder: true}})), /no folder of the computer is read/);
  assert.match(text(await h.ask('tools/call', {name: 'evlm_catalog', arguments: {extra: 1}})), /Fields not accepted by evlm_catalog: extra/);
  assert.match(text(await h.ask('tools/call', {name: 'evlm_catalog', arguments: [1]})), /JSON object/);
  assert.equal(h.calls.length, 0);
  const apps = await h.ask('tools/call', {name: 'eevl_apps', arguments: {}});
  assert.deepEqual(apps.result.structuredContent, {apps: all});
});

test('one run at a time; a cancelled run gets no answer and frees the slot once stopped; turning running off stops a run', async () => {
  const pending = [];
  const h = harness({run: (id, input, signal) => new Promise((ok, fail) => {
    pending.push({id, signal});
    signal.addEventListener('abort', () => fail(Error('Cancelled')));
  })});
  const first = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'long'}});
  await new Promise(r => setTimeout(r, 10));
  assert.match(text(await h.ask('tools/call', {name: 'evlm_simulate', arguments: {text: 'x'}})), /Another EEVL run/);
  h.server.receive(JSON.stringify({jsonrpc: '2.0', method: 'notifications/cancelled', params: {requestId: first}}));
  assert.equal(pending[0].signal.aborted, true);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(h.server.running(), 0, 'the slot is free once the run has stopped');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.sent.find(m => m.id === first), undefined, 'no answer to a cancelled request');
  const second = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'long'}});
  await new Promise(r => setTimeout(r, 10));
  h.set({enabled: true, run: false});
  h.server.enforce('The person withdrew the access in the EEVL Desktop Launcher.');
  const stopped = await h.answer(second);
  assert.equal(stopped.result.isError, true);
  assert.match(text(stopped), /withdrew the access/);
});

test('results: an error of the tool is an error result; a result too large is refused', async () => {
  const bad = harness({run: async () => ({protocol: 'eevl-tools/1', tool: 'script-studio.run', ok: false, error: 'Undefined function foo'})});
  const r = await bad.ask('tools/call', {name: 'script-studio_run', arguments: {code: 'foo'}});
  assert.equal(r.result.isError, true);
  assert.match(text(r), /Undefined function foo/);
  const huge = harness({run: async () => ({ok: true, result: 'x'.repeat(MAX_RESULT_BYTES + 1)})});
  assert.match(text(await huge.ask('tools/call', {name: 'script-studio_run', arguments: {code: 'x'}})), /exceeds 8 MiB/);
  const thrown = harness({run: async () => { throw Error('the tools page did not load'); }});
  assert.match(text(await thrown.ask('tools/call', {name: 'script-studio_run', arguments: {code: 'x'}})), /did not load/);
});

test('stdio framing: one message per line, CR LF accepted, an endless line refused once', () => {
  const lines = [];
  const feed = lineReader(l => lines.push(l), {limit: 16});
  feed('{"a":1}\r\n{"b"'); feed(':2}\n');
  assert.deepEqual(lines, ['{"a":1}', '{"b":2}']);
  feed('x'.repeat(20)); feed('y'.repeat(20)); feed('\n{"c":3}\n');
  assert.deepEqual(lines.slice(2), [null, '{"c":3}']);
});

test('client configuration: the installed runtime with --eevl-mcp; headless on Linux', () => {
  const linux = clientConfig('/opt/eevl/runtime/eevl-desktop', {platform: 'linux'});
  assert.deepEqual(linux.args, ['--eevl-mcp', '--ozone-platform=headless']);
  assert.equal(linux.claudeCode, 'claude mcp add eevl -- /opt/eevl/runtime/eevl-desktop --eevl-mcp --ozone-platform=headless');
  const windows = clientConfig('C:\\Program Files\\EEVL\\runtime\\eevl-desktop.exe', {platform: 'win32'});
  assert.deepEqual(windows.args, ['--eevl-mcp']);
  assert.equal(windows.claudeCode, 'claude mcp add eevl -- "C:\\Program Files\\EEVL\\runtime\\eevl-desktop.exe" --eevl-mcp');
  assert.equal(clientConfig("/home/ana's/eevl/runtime/eevl-desktop", {platform: 'linux'}).claudeCode.split(' -- ')[1].split(' ')[0], "'/home/ana'\\''s/eevl/runtime/eevl-desktop'");
  assert.deepEqual(JSON.parse(windows.json), {mcpServers: {eevl: {command: 'C:\\Program Files\\EEVL\\runtime\\eevl-desktop.exe', args: ['--eevl-mcp']}}});
  assert.throws(() => clientConfig('eevl-desktop'), /absolute/);
});

test('a cancelled run keeps its slot until the page has stopped it; a call meanwhile waits for that', async () => {
  let release;
  const h = harness({run: (id, input, signal) => new Promise((ok, fail) => {
    if (input.code === 'slow-stop') signal.addEventListener('abort', () => { release = () => fail(Error('Cancelled')); });
    else ok({protocol: 'eevl-tools/1', ok: true, result: {console: 'quick'}});
  })});
  const first = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'slow-stop'}});
  await new Promise(r => setTimeout(r, 10));
  h.server.receive(JSON.stringify({jsonrpc: '2.0', method: 'notifications/cancelled', params: {requestId: first}}));
  await new Promise(r => setTimeout(r, 10));
  assert.equal(h.server.running(), 1, 'the page has not stopped yet: the slot is still taken');
  const quick = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'disp(1)'}});
  await new Promise(r => setTimeout(r, 30));
  assert.equal(h.sent.find(m => m.id === quick), undefined, 'the new call waits');
  release();
  const answer = await h.answer(quick);
  assert.match(text(answer), /quick/);
  assert.equal(h.sent.find(m => m.id === first), undefined, 'still no answer to the cancelled call');
});

test('a call waiting for a cancelled run: revoked, cancelled or duplicated while it waits, it never runs', async () => {
  const stopping = [], started = [];
  const h = harness({run: (id, input, signal) => new Promise((ok, fail) => {
    started.push(input.code);
    if (input.code.startsWith('slow-stop')) signal.addEventListener('abort', () => { stopping.push(() => fail(Error('Cancelled'))); });
    else ok({protocol: 'eevl-tools/1', ok: true, result: {console: input.code}});
  })});
  const tick = () => new Promise(r => setTimeout(r, 10));
  const cancel = requestId => h.server.receive(JSON.stringify({jsonrpc: '2.0', method: 'notifications/cancelled', params: {requestId}}));
  // Revoked while waiting: the policy closes access and the Launcher enforces it; the waiting call is refused, never run.
  const first = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'slow-stop 1'}});
  await tick(); cancel(first); await tick();
  const second = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'second'}});
  await tick();
  assert.equal(h.sent.find(m => m.id === second), undefined, 'the second call waits');
  // A second caller with the same id, and a third call, while one already waits.
  h.server.receive(JSON.stringify({jsonrpc: '2.0', id: second, method: 'tools/call', params: {name: 'script-studio_run', arguments: {code: 'duplicate'}}}));
  const third = await h.ask('tools/call', {name: 'script-studio_run', arguments: {code: 'third'}});
  assert.match(h.sent.find(m => m.id === second && m.error)?.error.message ?? '', /Duplicate request id/);
  assert.match(text(third), /Another EEVL run is under way/, 'only one call waits');
  h.set({enabled: false, run: false, policyOff: true});
  h.server.enforce('The administrators turned off EEVL Desktop\'s access for AI agents.');
  let refused;
  for (let i = 0; i < 200 && !refused; i++) { refused = h.sent.find(m => m.id === second && m.result); if (!refused) await tick(); }
  assert.equal(refused.result.isError, true);
  assert.match(text(refused), /administrators/);
  stopping.shift()();
  await tick();
  assert.deepEqual(started, ['slow-stop 1'], 'the second call never ran');
  // Cancelled while waiting: no answer, never run.
  h.set({enabled: true, run: true});
  const a = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'slow-stop 2'}});
  await tick(); cancel(a); await tick();
  const b = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'cancelled while waiting'}});
  await tick(); cancel(b); await tick();
  stopping.shift()();
  await new Promise(r => setTimeout(r, 50));
  assert.equal(h.sent.find(m => m.id === b), undefined, 'no answer to a call cancelled while it waited');
  // Settings changed without enforce (read again before running): running turned off while waiting.
  const c = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'slow-stop 3'}});
  await tick(); cancel(c); await tick();
  const d = h.send('tools/call', {name: 'script-studio_run', arguments: {code: 'run turned off'}});
  await tick();
  h.set({enabled: true, run: false});
  stopping.shift()();
  assert.match(text(await h.answer(d)), /not allowed/);
  assert.deepEqual(started, ['slow-stop 1', 'slow-stop 2', 'slow-stop 3'], 'no waiting call ran');
  assert.equal(h.server.running(), 0);
});

test('a run cancelled while the tools window is still opening never starts; a page that does not stop is closed', async () => {
  const {runAfterHost} = await import('../desktop/src/mcp.mjs');
  let openWindow;
  const host = () => new Promise(done => { openWindow = done; });
  const controller = new AbortController();
  let dispatched = 0;
  const running = runAfterHost(host, controller.signal, async () => { dispatched++; return 'ran'; });
  controller.abort(Object.assign(Error('cancelled'), {cancelled: true}));
  await assert.rejects(running, /cancelled/);
  openWindow({});
  await new Promise(r => setTimeout(r, 10));
  assert.equal(dispatched, 0, 'the runner was never invoked');
  // Already stopped before it began: the window is not even waited for.
  const early = new AbortController();
  early.abort(Error('stopped'));
  await assert.rejects(runAfterHost(() => { throw Error('host asked'); }, early.signal, async () => 'ran'), /stopped/);
  // Dispatched, then cancelled, and the page never answers: after stuckMs the window is closed and the run ends.
  const late = new AbortController();
  let closed = null;
  const stuckRun = runAfterHost(async () => ({name: 'window'}), late.signal, (win, signal) => new Promise((ok, fail) => {
    win.close = () => fail(Error('the tools window was closed'));
  }), {stuckMs: 30, onStuck: win => { closed = win; win.close(); }});
  await new Promise(r => setTimeout(r, 5));
  late.abort(Error('cancelled'));
  await assert.rejects(stuckRun, /closed/);
  assert.equal(closed?.name, 'window');
});
