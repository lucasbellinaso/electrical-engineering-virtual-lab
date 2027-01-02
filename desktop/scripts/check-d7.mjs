// Check of EEVL Desktop D7 in the real Electron runtime, with the network of the machine removed: the local MCP server
// (desktop/src/mcp.mjs, `eevl-desktop --eevl-mcp`) spoken to over stdio as an agent would, beside an open Launcher.
// Off by default; the Launcher's switches turn reading and running on (the agent sees the tools change); every tool
// of the catalogue offered runs its own example; a run can be cancelled by the client and is stopped when the person
// turns access off in the Launcher; one run at a time; the administrators' policy closes it; malformed messages, unknown
// tools and fields, and the project folder of the web page are refused; nothing reaches the network. Then the same from
// an installed signed release (the runtime of the store, as the Launcher tells the agent to start it).
// --sdk <folder>: also with the official MCP client (@modelcontextprotocol/sdk installed in that folder, not in the repo).
// Usage: xvfb-run -a node desktop/scripts/check-d7.mjs [--expect-no-network] [--sdk <node_modules folder>]
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {attachPage, defaultPackage, desktop, electronBin, launch, networkReachable, readReport, repo, sleep} from './lib/harness.mjs';

const args = process.argv.slice(2);
const expectNoNetwork = args.includes('--expect-no-network');
const sdk = args.includes('--sdk') ? resolve(args[args.indexOf('--sdk') + 1]) : null;
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d7-'));
const summary = {date: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, checks: results};
const cleanEnv = more => {
  const env = {...process.env, NODE_OPTIONS: '', EEVL_DESKTOP_NO_EXTERNAL: '1', ...more};
  for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'NO_PROXY', 'no_proxy']) delete env[k];
  return env;
};
const headless = process.platform === 'linux' ? ['--ozone-platform=headless'] : [];

// An MCP client over stdio, as an agent runs it: one JSON message per line.
function mcp({profile, reportFile, bin = electronBin, appDir = desktop, pkg = defaultPackage, env = {}}) {
  const child = spawn(bin, [...(appDir ? [appDir] : []), '--eevl-mcp', ...headless, `--user-data-dir=${profile}`, ...(pkg ? [`--eevl-package=${pkg}`] : [])],
    {stdio: ['pipe', 'pipe', 'pipe'], env: cleanEnv({EEVL_DESKTOP_REPORT: reportFile, ...env})});
  let buffer = '', stderr = '', id = 0;
  const waiting = new Map(), stray = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      const message = JSON.parse(line);   // anything but JSON on stdout breaks an MCP client
      if (waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id); } else stray.push(message);
    }
  });
  child.stderr.on('data', d => { stderr += d; });
  const exited = new Promise(done => child.once('exit', code => done(code)));
  const raw = text => child.stdin.write(text + '\n');
  const request = (method, params, ms = 90000) => new Promise((ok, fail) => {
    const rid = ++id;
    const timer = setTimeout(() => fail(Error(`${method}: no answer in ${ms} ms\n${stderr.slice(-2000)}`)), ms);
    waiting.set(rid, m => { clearTimeout(timer); ok(m); });
    raw(JSON.stringify({jsonrpc: '2.0', id: rid, method, params}));
  });
  const start = (method, params) => { const rid = ++id; const answer = new Promise(ok => waiting.set(rid, ok)); raw(JSON.stringify({jsonrpc: '2.0', id: rid, method, params})); return {id: rid, answer}; };
  const notify = (method, params) => raw(JSON.stringify({jsonrpc: '2.0', method, params}));
  const call = async (name, args = {}, ms) => (await request('tools/call', {name, arguments: args}, ms)).result;
  const names = async () => (await request('tools/list', {})).result.tools.map(t => t.name);
  const text = result => result.content.map(c => c.text).join('');
  const stop = async () => { child.stdin.end(); const code = await Promise.race([exited, sleep(10000).then(() => 'timeout')]); if (code === 'timeout') child.kill('SIGKILL'); return code; };
  return {child, request, start, notify, call, names, text, raw, stray, stop, exited, stderr: () => stderr, waiting};
}
const initialize = async client => {
  const init = await client.request('initialize', {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'check-d7', version: '1'}});
  client.notify('notifications/initialized');
  return init.result;
};
const LONG = 'x = 0;\nfor k = 1:2e9\n  x = x + 1;\nend\ndisp(x);';

let launcherApp, client;
try {
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');
  const catalog = JSON.parse(await readFile(join(defaultPackage, 'experiments/ai-connection/tools.json'), 'utf8').catch(() => 'null'));
  assert.ok(catalog, 'the local package must hold ai-connection (build-package.mjs ... ai-connection)');

  // --- off by default
  const profile = join(work, 'profile'), reportFile = join(work, 'mcp.jsonl');
  await mkdir(profile, {recursive: true});
  client = mcp({profile, reportFile});
  const init = await initialize(client);
  assert.equal(init.protocolVersion, '2025-06-18');
  assert.equal(init.serverInfo.name, 'eevl-desktop');
  assert.deepEqual(await client.names(), [], 'nothing offered before the person turns it on');
  assert.match(client.text(await client.call('script-studio_run', {code: 'disp(1)'})), /access for AI agents is off/);
  pass('off by default', 'initialize answers; no tool listed; a call says the person turns it on in the Launcher');

  // --- the Launcher (open at the same time, same person) turns reading on, then running
  launcherApp = launch({profile, reportFile: join(work, 'launcher.jsonl')});
  const launcher = await attachPage(launcherApp, url => url.startsWith('eevl://local/index.html'), 'Launcher');
  await launcher.wait("document.querySelector('#desktop-agents')?.dataset.state === 'off'", 'AI agents section');
  const config = await launcher.ev("document.querySelector('.desktop-agents-json').textContent");
  assert.match(config, /"--eevl-mcp"/);
  await launcher.ev("document.querySelector('#desktop-agents input[name=enabled]').click(); true");
  await launcher.wait("document.querySelector('#desktop-agents').dataset.state === 'read'", 'reading on');
  assert.deepEqual(JSON.parse(await readFile(join(profile, 'mcp.json'), 'utf8')), {enabled: true, run: false});
  const readTools = await client.names();
  assert.deepEqual(readTools.sort(), ['eevl_apps', 'evlm_catalog', 'evlm_validate', 'script-studio_help'].sort());
  assert.match(client.text(await client.call('script-studio_run', {code: 'disp(1)'})), /not allowed/);
  const apps = JSON.parse(client.text(await client.call('eevl_apps')));
  assert.ok(apps.apps.some(a => a.id === 'fast-sim'));
  await launcher.ev("document.querySelector('#desktop-agents input[name=run]').click(); true");
  await launcher.wait("document.querySelector('#desktop-agents').dataset.state === 'run'", 'running on');
  const allTools = await client.names();
  for (const name of ['script-studio_run', 'mrac-design_simulate', 'evlm_simulate', 'fastsim_sep_run']) assert.ok(allTools.includes(name), name);
  pass('Launcher switches', `with the Launcher open: reading gives ${readTools.length} tools (a script is refused), running gives ${allTools.length}; the agent's configuration is shown to copy`);

  // --- every tool offered runs the example of the catalogue
  const t0 = Date.now();
  const matrix = await client.call('script-studio_run', {code: 'A = [1 2; 3 4];\ndisp(A*A);'});
  assert.equal(matrix.isError, false);
  assert.match(JSON.parse(client.text(matrix)).result.console, /7\s+10\s+15\s+22/);
  const ran = [];
  for (const entry of catalog.tools.filter(t => allTools.includes(t.id.replaceAll('.', '_')) && t.example)) {
    const result = await client.call(entry.id.replaceAll('.', '_'), entry.example.input);
    const envelope = JSON.parse(client.text(result));
    assert.equal(envelope.ok, true, `${entry.id}: ${client.text(result).slice(0, 300)}`);
    ran.push(entry.id);
  }
  pass('tools run in the installed applications', `A*A in ${Date.now() - t0} ms with the first window; examples of ${ran.join(', ')}`);

  // --- cancellation, one run at a time, turning access off
  const long = client.start('tools/call', {name: 'script-studio_run', arguments: {code: LONG}});
  await sleep(800);
  assert.match(client.text(await client.call('evlm_catalog', {})), /Another EEVL run/);
  client.notify('notifications/cancelled', {requestId: long.id, reason: 'check'});
  const after = Date.now();
  const quick = await client.call('script-studio_run', {code: 'disp(42)'}, 15000);
  assert.match(JSON.parse(client.text(quick)).result.console, /42/);
  await sleep(500);
  assert.equal(client.waiting.has(long.id), true, 'no answer to a cancelled request');
  const cancelMs = Date.now() - after;
  const second = client.start('tools/call', {name: 'script-studio_run', arguments: {code: LONG}});
  await sleep(800);
  await launcher.ev("document.querySelector('#desktop-agents input[name=run]').click(); true");
  await launcher.wait("document.querySelector('#desktop-agents').dataset.state === 'read'", 'running off');
  const stopped = await Promise.race([second.answer, sleep(8000).then(() => null)]);
  assert.ok(stopped, 'the run under way stopped when the person turned running off');
  assert.equal(stopped.result.isError, true);
  assert.match(client.text(stopped.result), /withdrew the access/);
  assert.match(client.text(await client.call('script-studio_run', {code: 'disp(1)'})), /not allowed/);
  await launcher.ev("document.querySelector('#desktop-agents input[name=enabled]').click(); true");
  await launcher.wait("document.querySelector('#desktop-agents').dataset.state === 'off'", 'all off');
  assert.deepEqual(await client.names(), []);
  pass('cancel, one at a time, revoke', `a cancelled run gets no answer and the next one answered in ${cancelMs} ms; a second run is refused while one runs; turning running off in the Launcher stopped the run under way; turning all off empties the list`);

  // --- refused messages
  await launcher.ev("document.querySelector('#desktop-agents input[name=enabled]').click(); true");
  await launcher.ev("(async()=>{while(document.querySelector('#desktop-agents').dataset.state!=='read')await new Promise(r=>setTimeout(r,50));document.querySelector('#desktop-agents input[name=run]').click();return true})()");
  await launcher.wait("document.querySelector('#desktop-agents').dataset.state === 'run'", 'running on again');
  client.raw('this is not JSON');
  await sleep(300);
  assert.ok(client.stray.some(m => m.error?.code === -32700), 'parse error');
  assert.equal((await client.request('resources/list', {})).error.code, -32601);
  assert.match(client.text(await client.call('script-studio_run', {code: 'disp(1)', folder: true})), /no folder of the computer is read/);
  assert.match(client.text(await client.call('shell_exec', {command: 'ls'})), /Unknown tool/);
  assert.match(client.text(await client.call('evlm_catalog', {category: 'x', extra: 1})), /not accepted/);
  pass('refused messages', 'not JSON, an unknown method, the project folder of the web page, an unknown tool and an unknown field');

  // --- nothing from the network; a clean stdout (every line was JSON); the client ending stops the server
  const code = await client.stop();
  assert.equal(code, 0);
  const events = await readReport(reportFile);
  assert.deepEqual(events.filter(e => e.type === 'blocked'), [], 'no request to the network');
  assert.ok(events.some(e => e.type === 'mcp-host' && e.url === 'eevl://local/experiments/ai-connection/index.html'));
  pass('no network, clean stdout, ends with the client', 'no request left the local session; every stdout line was a JSON message; stdin closed, exit 0');

  // --- the administrators' policy closes it
  const policyFile = join(work, 'policy.json');
  await writeFile(policyFile, JSON.stringify({mcp: 'off'}));
  client = mcp({profile, reportFile: join(work, 'policy.jsonl'), env: {EEVL_DESKTOP_POLICY: policyFile}});
  await initialize(client);
  assert.deepEqual(await client.names(), []);
  assert.match(client.text(await client.call('eevl_apps')), /administrators/);
  await client.stop();
  // Turned off in the file while a server runs and a run is under way: the run stops, the next call is refused; a file
  // that cannot be read keeps it off.
  await writeFile(policyFile, JSON.stringify({mcp: 'allowed'}));
  client = mcp({profile, reportFile: join(work, 'policy-live.jsonl'), env: {EEVL_DESKTOP_POLICY: policyFile}});
  await initialize(client);
  assert.ok((await client.names()).includes('script-studio_run'), 'allowed by the policy and by the person');
  const live = client.start('tools/call', {name: 'script-studio_run', arguments: {code: LONG}});
  await sleep(800);
  const revokedAt = Date.now();
  await writeFile(policyFile, JSON.stringify({mcp: 'off'}));
  const revoked = await Promise.race([live.answer, sleep(8000).then(() => null)]);
  assert.ok(revoked, 'the run under way stopped when the administrators turned the access off');
  assert.match(client.text(revoked.result), /administrators of this computer turned off/);
  const revokeMs = Date.now() - revokedAt;
  assert.match(client.text(await client.call('script-studio_run', {code: 'disp(1)'})), /administrators/);
  assert.deepEqual(await client.names(), []);
  await writeFile(policyFile, '{not json');
  await sleep(700);
  assert.match(client.text(await client.call('eevl_apps')), /administrators/, 'an unreadable policy keeps it off');
  await client.stop();
  pass('policy', `{"mcp": "off"} closes it whatever the person chose; set while a run was under way, it stopped the run in ${revokeMs} ms and refused the next call; an unreadable file keeps it closed`);

  // --- the official client (optional: only with --sdk)
  if (sdk) {
    const {Client} = await import(pathToFileURL(join(sdk, '@modelcontextprotocol/sdk/dist/esm/client/index.js')).href);
    const {StdioClientTransport} = await import(pathToFileURL(join(sdk, '@modelcontextprotocol/sdk/dist/esm/client/stdio.js')).href);
    const transport = new StdioClientTransport({command: electronBin, args: [desktop, '--eevl-mcp', ...headless, `--user-data-dir=${profile}`, `--eevl-package=${defaultPackage}`],
      env: cleanEnv({}), stderr: 'ignore'});
    const official = new Client({name: 'check-d7-sdk', version: '1'});
    await official.connect(transport);
    const listed = (await official.listTools()).tools.map(t => t.name);
    const result = await official.callTool({name: 'script-studio_run', arguments: {code: "disp(eig([2 0; 0 3]).');"}});
    assert.match(result.content[0].text, /2\s+3/);
    await official.close();
    pass('official MCP client (@modelcontextprotocol/sdk)', `${listed.length} tools listed; eig ran`);
  }

  // --- from an installed signed release: the runtime of the store, started as the Launcher says
  await launcherApp.child.kill();
  const keys = join(work, 'keys');
  await mkdir(join(keys, 'trust'), {recursive: true});
  const {privateKey, publicKey} = generateKeyPairSync('ed25519');
  await writeFile(join(keys, 'private.pem'), privateKey.export({type: 'pkcs8', format: 'pem'}));
  await writeFile(join(keys, 'trust', 'check.pem'), publicKey.export({type: 'spki', format: 'pem'}));
  const release = join(work, 'release'), installation = join(work, 'installation');
  execFileSync(process.execPath, [join(desktop, 'scripts/build-release.mjs'), 'fast-sim', 'script-studio', 'ai-connection', '--runtime', '--out', release,
    '--key', join(keys, 'private.pem'), '--key-id', 'check', '--channel', 'check'], {stdio: 'ignore'});
  execFileSync(process.execPath, [join(desktop, 'scripts/eevl-install.mjs'), 'install', '--from', release, '--to', installation, '--trust', join(keys, 'trust')], {stdio: 'ignore'});
  const runtime = join(installation, 'runtime', process.platform === 'win32' ? 'eevl-desktop.exe' : 'eevl-desktop');
  const installedProfile = join(work, 'installed-profile');
  await mkdir(installedProfile, {recursive: true});
  await writeFile(join(installedProfile, 'mcp.json'), JSON.stringify({enabled: true, run: true}));
  client = mcp({profile: installedProfile, reportFile: join(work, 'installed.jsonl'), bin: runtime, appDir: null, pkg: null});
  await initialize(client);
  const installedTools = await client.names();
  assert.ok(installedTools.includes('script-studio_run') && installedTools.includes('evlm_simulate'));
  assert.ok(!installedTools.includes('mrac-design_simulate'), 'a tool whose application is not installed is not offered');
  assert.match(JSON.parse(client.text(await client.call('script-studio_run', {code: 'disp(sum(1:10))'}))).result.console, /55/);
  assert.equal(await client.stop(), 0);
  pass('installed release', `the store's runtime with --eevl-mcp: ${installedTools.length} tools (MRAC Design not installed, not offered); a script ran`);
  summary.ok = true;
} catch (error) {
  summary.ok = false;
  summary.error = String(error.stack ?? error);
  console.error(`FAIL  ${error.stack ?? error}`);
  if (client) console.error(client.stderr().split('\n').filter(l => !/dbus|NODE_OPTION/.test(l)).slice(-20).join('\n'));
} finally {
  client?.child.kill();
  launcherApp?.child.kill();
  await mkdir(join(repo, 'artifacts/desktop'), {recursive: true});
  await writeFile(join(repo, 'artifacts/desktop/d7-report.json'), JSON.stringify(summary, null, 2) + '\n');
  await rm(work, {recursive: true, force: true}).catch(() => {});
}
console.log(summary.ok ? '\nD7: ok. Report: artifacts/desktop/d7-report.json' : '\nD7: FAILED');
process.exit(summary.ok ? 0 : 1);
