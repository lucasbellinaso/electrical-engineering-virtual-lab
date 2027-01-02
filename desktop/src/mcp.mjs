// Local MCP server of EEVL Desktop (D7): the tools of AI Connection (experiments/ai-connection/tools.json) offered to an
// agent of this computer (Claude Code, Codex and other MCP clients) over stdio, run by the installed applications in a
// hidden window of the runtime, with the network blocked. Plain Node, no dependency: the protocol (JSON-RPC 2.0 messages,
// one per line), the tools offered, the person's permissions and the limits. desktop/src/main.mjs runs the tools.
//
// Nothing is offered until the person turns it on in the Launcher (mcp.json in the profile; an administrator can turn it
// off for the computer in policy.json). Reading tools (catalogues, help, checking a model) and running tools (scripts,
// simulations) are allowed separately; the settings are read again at every request, and turning access off in the
// Launcher stops a run under way. The tools are those of the catalogue whose application is installed, and only those
// tested in the desktop (TOOL_APPS); no file or folder of the computer is read: files travel inside the request.
import {posix, win32} from 'node:path';

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
export const MAX_MESSAGE_BYTES = 48 * 1024 * 1024;    // a request may carry files (eevl-files/1: 40 MiB in all)
export const MAX_RESULT_BYTES = 8 * 1024 * 1024;
export const MAX_RUNNING = 1;
export const STOP_WAIT_MS = 15000;                       // how long a new call waits for a cancelled run to stop                          // one run at a time: the agent waits or cancels
export const CALL_TIMEOUT_MS = 120000;                 // above the runner's own deadlines (30 s scripts, 60 s simulations)

// The catalogue's tools tested in the desktop, with the installed package each one needs. A new tool of the catalogue
// stays out until it is added here (and to the D7 check).
export const TOOL_APPS = {
  'script-studio.run': 'script-studio', 'script-studio.help': 'script-studio', 'mrac-design.simulate': 'mrac-design',
  'evlm.catalog': 'fast-sim', 'evlm.validate': 'fast-sim', 'evlm.simulate': 'fast-sim', 'fastsim.sep.run': 'fast-sim',
};
// What only reads: no script, no simulation. Everything else runs code of the applications and needs "run" allowed.
export const READ_TOOLS = new Set(['eevl.apps', 'script-studio.help', 'evlm.catalog', 'evlm.validate']);
// Fields of the catalogue that do not apply here: the project folder of the AI Connection page is a browser's choice.
const DROPPED_FIELDS = {'script-studio.run': ['folder']};

/** MCP names allow letters, digits, _ and -: script-studio.run is offered as script-studio_run. */
export const mcpName = id => id.replaceAll('.', '_');

/** The person's settings (mcp.json in the profile) and the computer's policy: what may be used now. */
export function readSettings(text, policy = {}) {
  let value = {};
  if (text != null) { try { value = JSON.parse(text); } catch { value = {}; } }
  const off = policy.mcp === 'off';
  return {enabled: !off && value?.enabled === true, run: !off && value?.enabled === true && value?.run === true, policyOff: off};
}
/** mcp.json as the Launcher writes it. */
export const writeSettings = ({enabled, run}) => JSON.stringify({enabled: enabled === true, run: enabled === true && run === true}) + '\n';

/** The MCP tools of the installed applications, from the catalogue (JSON Schema built from its field descriptions). */
export function toolsFromCatalog(catalog, installedApps) {
  const installed = new Set(installedApps);
  const tools = [{id: 'eevl.apps', name: 'eevl_apps', title: 'EEVL: installed applications',
    description: 'List the EEVL applications installed in this EEVL Desktop, with the release version. No input.',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false}, fields: []}];
  for (const entry of catalog?.tools ?? []) {
    if (entry?.status !== 'available' || !TOOL_APPS[entry.id] || !installed.has(TOOL_APPS[entry.id])) continue;
    const fields = Object.keys(entry.input ?? {}).filter(k => !(DROPPED_FIELDS[entry.id] ?? []).includes(k));
    const properties = Object.fromEntries(fields.map(k => [k, {description: String(entry.input[k])}]));
    const required = fields.filter(k => !/optional|default/i.test(String(entry.input[k])));
    const example = entry.example ? `\nExample input: ${JSON.stringify(entry.example.input)}` : '';
    tools.push({id: entry.id, name: mcpName(entry.id), title: `${entry.app}: ${entry.id}`,
      description: `${entry.description}${example}\nOutput: ${typeof entry.output === 'string' ? entry.output : JSON.stringify(entry.output ?? {})}`.slice(0, 4000),
      inputSchema: {type: 'object', properties, required, additionalProperties: false}, fields});
  }
  return tools.map(t => ({...t, annotations: {readOnlyHint: READ_TOOLS.has(t.id), destructiveHint: false, idempotentHint: READ_TOOLS.has(t.id), openWorldHint: false}}));
}

const INSTRUCTIONS = 'EEVL Desktop runs the tools of EEVL\'s AI Connection (EEVL Scripts, FastSim .evlm models, MRAC Design) in the '
  + 'applications installed on this computer, without network. Use script-studio_run for generic numerical work; results are '
  + 'sampled for transport and are not scientific validation. Files travel inside the request (input.files); no folder of the '
  + 'computer is read. Access is granted by the person in the EEVL Desktop Launcher and can be withdrawn at any time.';

/**
 * The server. `send(message)` writes one message; `settings()` the current permissions (read at every request);
 * `run(id, input, signal)` runs a catalogue tool and gives its eevl-tools/1 envelope; `apps()` the installed applications.
 * Returns {receive(line), revoke(reason), running()}.
 */
export function createServer({send, settings, run, apps, tools, version, log = () => {}}) {
  const calls = new Map();   // request id -> {controller, tool}
  const waiting = new Map();   // request id -> {controller, tool}: a call waiting for a cancelled run to stop
  let initialized = false;
  const reply = (id, result) => send({jsonrpc: '2.0', id, result});
  const error = (id, code, message) => send({jsonrpc: '2.0', id, error: {code, message}});
  const denied = text => ({content: [{type: 'text', text}], isError: true});
  const allowed = () => { const s = settings(); return tools.filter(t => s.enabled && (READ_TOOLS.has(t.id) || s.run)); };
  const disabledText = () => settings().policyOff
    ? 'The administrators of this computer turned off EEVL Desktop\'s access for AI agents (policy.json).'
    : 'EEVL Desktop\'s access for AI agents is off. The person turns it on in the EEVL Desktop Launcher (AI agents, MCP).';

  async function call(id, params) {
    const tool = tools.find(t => t.name === params?.name);
    const s = settings();
    if (!tool) return reply(id, denied(`Unknown tool ${String(params?.name).slice(0, 80)}. Use tools/list.`));
    if (!s.enabled) return reply(id, denied(disabledText()));
    if (!READ_TOOLS.has(tool.id) && !s.run) return reply(id, denied('Running scripts and simulations is not allowed: the person can allow it in the EEVL Desktop Launcher (AI agents, MCP). Reading tools remain available.'));
    const input = params.arguments ?? {};
    if (typeof input !== 'object' || Array.isArray(input) || input === null) return reply(id, denied('The arguments must be a JSON object.'));
    const extra = Object.keys(input).filter(k => !tool.fields.includes(k));
    if (extra.length) return reply(id, denied(`Fields not accepted by ${tool.name}: ${extra.slice(0, 8).join(', ')}${extra.includes('folder') ? ' (no folder of the computer is read over MCP: send the files in input.files)' : ''}.`));
    if (tool.id === 'eevl.apps') return reply(id, {content: [{type: 'text', text: JSON.stringify(apps())}], structuredContent: apps()});
    // A run that was cancelled keeps its slot until the tools page has stopped it (its answer is dropped); a call that
    // comes meanwhile waits for that instead of being refused. While it waits it is registered like a run (cancellable,
    // stopped by enforce, its id taken), only one call waits at a time, and the permissions are read again before it runs.
    const controller = new AbortController();
    const busy = [...calls.values()];
    if (busy.length >= MAX_RUNNING && busy.every(c => c.controller.signal.aborted)) {
      if (waiting.size) return reply(id, denied('Another EEVL run is under way: wait for it or cancel it (notifications/cancelled).'));
      waiting.set(id, {controller, tool: tool.id});
      let stopWaiting;
      const stopped = new Promise(done => { stopWaiting = done; controller.signal.addEventListener('abort', done, {once: true}); });
      const timer = setTimeout(stopWaiting, STOP_WAIT_MS);
      try { await Promise.race([Promise.all(busy.map(c => c.done)), stopped]); }
      finally { clearTimeout(timer); waiting.delete(id); }
      if (controller.signal.reason?.cancelled) return;   // cancelled by the client while waiting: no answer
      if (controller.signal.aborted) return reply(id, denied(String(controller.signal.reason?.message ?? 'The run was stopped.')));
      const now = settings();
      if (!now.enabled) return reply(id, denied(disabledText()));
      if (!READ_TOOLS.has(tool.id) && !now.run) return reply(id, denied('Running scripts and simulations is not allowed: the person can allow it in the EEVL Desktop Launcher (AI agents, MCP). Reading tools remain available.'));
    }
    if (calls.size >= MAX_RUNNING) return reply(id, denied('Another EEVL run is under way: wait for it or cancel it (notifications/cancelled).'));
    if (calls.has(id)) return error(id, -32600, 'Duplicate request id');
    let settled;
    calls.set(id, {controller, tool: tool.id, done: new Promise(done => { settled = done; })});
    const timer = setTimeout(() => controller.abort(Error('EEVL Desktop stopped the run after 120 s')), CALL_TIMEOUT_MS);
    log('call', {tool: tool.id});
    try {
      const envelope = await run(tool.id, input, controller.signal);
      if (controller.signal.aborted && controller.signal.reason?.cancelled) return;   // cancelled by the client: no answer
      if (controller.signal.aborted) return reply(id, denied(String(controller.signal.reason?.message ?? 'The run was stopped.')));
      const text = JSON.stringify(envelope);
      if (Buffer.byteLength(text) > MAX_RESULT_BYTES) return reply(id, denied(`The result exceeds ${MAX_RESULT_BYTES / 1048576} MiB: ask for fewer points or signals, or files as utf8.`));
      reply(id, {content: [{type: 'text', text}], isError: envelope?.ok === false});
    } catch (e) {
      if (controller.signal.reason?.cancelled) return;
      reply(id, denied(String(controller.signal.aborted ? controller.signal.reason?.message ?? 'The run was stopped.' : e?.message ?? e)));
    } finally {
      clearTimeout(timer);
      if (calls.get(id)?.controller === controller) calls.delete(id);
      settled();
      log('done', {tool: tool.id});
    }
  }

  function handle(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') return error(null, -32600, 'Invalid request');
    const {id, method, params} = message;
    const isRequest = id !== undefined && id !== null;
    if (typeof method !== 'string') return isRequest ? error(id, -32600, 'Invalid request') : undefined;
    if (!isRequest) {
      if (method === 'notifications/initialized') initialized = true;
      else if (method === 'notifications/cancelled') {
        const running = calls.get(params?.requestId) ?? waiting.get(params?.requestId);
        // The page stops the run (its Worker ends) and the answer is dropped; the slot is free once it has stopped.
        if (running) running.controller.abort(Object.assign(Error('cancelled'), {cancelled: true}));
      }
      return undefined;   // other notifications are ignored
    }
    if (typeof id !== 'string' && typeof id !== 'number') return error(null, -32600, 'Invalid request id');
    if (method === 'initialize') {
      const asked = params?.protocolVersion;
      return reply(id, {protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: {tools: {listChanged: false}}, serverInfo: {name: 'eevl-desktop', title: 'EEVL Desktop', version}, instructions: INSTRUCTIONS});
    }
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') {
      const list = allowed().map(({name, title, description, inputSchema, annotations}) => ({name, title, description, inputSchema, annotations}));
      return reply(id, {tools: list});
    }
    if (method === 'tools/call') { if (calls.has(id) || waiting.has(id)) return error(id, -32600, 'Duplicate request id'); call(id, params); return undefined; }
    return error(id, -32601, `Method not found: ${method.slice(0, 80)}`);
  }

  return {
    initialized: () => initialized,
    running: () => calls.size,
    /** One line of stdin: a JSON-RPC message (batches are not part of MCP 2025-06-18). */
    receive(line) {
      if (line === null || Buffer.byteLength(line) > MAX_MESSAGE_BYTES) return error(null, -32600, 'Message too large');
      if (!line.trim()) return;
      let message;
      try { message = JSON.parse(line); } catch { return error(null, -32700, 'Parse error'); }
      handle(message);
    },
    /** The settings changed (the Launcher): every run they no longer allow stops now, with this reason. */
    enforce(reason) {
      const s = settings();
      for (const {controller, tool} of [...calls.values(), ...waiting.values()]) if (!s.enabled || (!READ_TOOLS.has(tool) && !s.run)) controller.abort(Error(reason));
    },
  };
}

/**
 * A run in the hidden tools window: waits for the window (`host()`), unless the run is cancelled or stopped meanwhile,
 * and only then dispatches it. A run stopped before the window is ready never starts. Once dispatched, `dispatch`
 * stops the page's run on abort; if the page has not stopped `stuckMs` after the abort, `onStuck(target)` (closing the
 * window) makes the dispatch end, so the slot is never held by a run that no longer answers.
 */
export async function runAfterHost(host, signal, dispatch, {onStuck = () => {}, stuckMs = 10000} = {}) {
  signal.throwIfAborted();
  let leave;
  const aborted = new Promise((_, fail) => { leave = () => fail(signal.reason); signal.addEventListener('abort', leave, {once: true}); });
  aborted.catch(() => {});
  let target;
  try { target = await Promise.race([host(), aborted]); } finally { signal.removeEventListener('abort', leave); }
  signal.throwIfAborted();
  let stuck = null;
  const onAbort = () => { stuck = setTimeout(() => onStuck(target), stuckMs); };
  signal.addEventListener('abort', onAbort, {once: true});
  try { return await dispatch(target, signal); } finally { signal.removeEventListener('abort', onAbort); clearTimeout(stuck); }
}

/** Splits a text stream into lines (MCP stdio: one JSON message per line); a line longer than `limit` gives null. */
export function lineReader(onLine, {limit = MAX_MESSAGE_BYTES} = {}) {
  let buffered = '', dropping = false;
  return chunk => {
    buffered += chunk;
    let i;
    while ((i = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, i).replace(/\r$/, '');
      buffered = buffered.slice(i + 1);
      if (dropping) dropping = false;   // the end of a line already refused
      else onLine(line);
    }
    if (buffered.length > limit) { buffered = ''; if (!dropping) onLine(null); dropping = true; }
  };
}

/** How an MCP client starts this server: the installed runtime with --eevl-mcp (the Launcher shows it to copy). */
export function clientConfig(executable, {platform = process.platform, prefix = []} = {}) {
  if (!(platform === 'win32' ? win32 : posix).isAbsolute(executable)) throw Error('the runtime path must be absolute');
  // Linux: without a display (an agent in a terminal, a server) the hidden window needs Chromium's headless platform,
  // which only the command line can choose.
  const args = [...prefix, '--eevl-mcp', ...(platform === 'linux' ? ['--ozone-platform=headless'] : [])];
  return {command: executable, args,
    json: JSON.stringify({mcpServers: {eevl: {command: executable, args}}}, null, 2),
    // A Windows path cannot hold a double quote; a POSIX one is quoted for the shell.
    claudeCode: `claude mcp add eevl -- ${[executable, ...args].map(a => !/[\s"'$`\\]/.test(a) ? a : platform === 'win32' ? `"${a}"` : `'${a.replaceAll("'", "'\\''")}'`).join(' ')}`};
}
