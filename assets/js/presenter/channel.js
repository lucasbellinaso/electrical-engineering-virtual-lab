// Same-origin transport; application content is accepted only by explicit validators.
function requireValidators(validateState, validateAction) {
  if (typeof validateState !== 'function' || typeof validateAction !== 'function') throw new TypeError('Presentation validators are required');
}

const VERSION = 1, INTERVAL = 2000, TIMEOUT = 8000;
const validSession = s => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s);
function randomId() {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
}
function channel(session) { return new BroadcastChannel(`eevl-presenter-v1:${session}`); }
function statusCallback(callback) {
  let previous;
  return value => { if (value !== previous) { previous = value; callback?.(value); } };
}
function validEnvelope(m, session) { return m && typeof m === 'object' && m.version === VERSION && m.session === session; }

export function createPresenterHost({ session, getState, onAction, onStatus, validateState, validateAction } = {}) {
  requireValidators(validateState, validateAction);
  const report = statusCallback(onStatus);
  if (!session && globalThis.crypto?.getRandomValues) session = randomId();
  if (!validSession(session) || typeof globalThis.BroadcastChannel !== 'function') {
    report('unsupported');
    return { session, publish: () => false, dispose() {} };
  }
  const bc = channel(session), clients = new Map();
  let disposed = false, seq = 0;
  const post = message => bc.postMessage({ version: VERSION, session, ...message });
  function publish(state) {
    if (disposed) return false;
    if (arguments.length === 0) state = getState();
    if (!validateState(state)) return false;
    post({ type: 'state', seq: ++seq, state });
    return true;
  }
  bc.onmessage = ({ data: m }) => {
    if (disposed || !validEnvelope(m, session) || !validSession(m.client) || !Number.isSafeInteger(m.seq) || m.seq < 1 || !['hello', 'request', 'action', 'bye'].includes(m.type)) return;
    const prior = clients.get(m.client);
    if (prior && m.seq <= prior.seq) return;
    if (m.type === 'action' && !validateAction(m.action)) return;
    if (m.type === 'bye') { clients.set(m.client, { seq: m.seq, seen: 0 }); if (![...clients.values()].some(c => c.seen)) report('waiting'); return; }
    clients.set(m.client, { seq: m.seq, seen: Date.now() });
    report('connected');
    if (m.type === 'action' && onAction?.(m.action) === true) return;
    publish();
  };
  const timer = setInterval(() => {
    const now = Date.now();
    for (const client of clients.values()) if (client.seen && now - client.seen > TIMEOUT) client.seen = 0;
    if (![...clients.values()].some(c => c.seen)) report('waiting');
  }, INTERVAL);
  report('waiting');
  return { session, publish, dispose() { if (disposed) return; post({ type: 'closed' }); disposed = true; clearInterval(timer); bc.close(); report('disconnected'); } };
}

export function createPresenterClient({ session, onState, onStatus, validateState, validateAction } = {}) {
  requireValidators(validateState, validateAction);
  const report = statusCallback(onStatus);
  if (!validSession(session) || typeof globalThis.BroadcastChannel !== 'function' || !globalThis.crypto?.getRandomValues) {
    report('unsupported');
    return { sendAction: () => false, requestState: () => false, destroy() {} };
  }
  const bc = channel(session), client = randomId();
  let disposed = false, seq = 0, lastState = 0, lastSeen = 0;
  const post = (type, extra = {}) => { if (disposed) return false; bc.postMessage({ version: VERSION, session, client, seq: ++seq, type, ...extra }); return true; };
  const requestState = () => post('request');
  bc.onmessage = ({ data: m }) => {
    if (disposed || !validEnvelope(m, session)) return;
    if (m.type === 'closed') { lastSeen = 0; report('disconnected'); return; }
    if (m.type !== 'state' || !Number.isSafeInteger(m.seq) || m.seq <= lastState || !validateState(m.state)) return;
    lastState = m.seq; lastSeen = Date.now(); report('connected'); onState?.(m.state);
  };
  const visibility = () => { if (globalThis.document?.visibilityState === 'visible') requestState(); };
  globalThis.document?.addEventListener('visibilitychange', visibility);
  const timer = setInterval(() => {
    if (lastSeen && Date.now() - lastSeen > TIMEOUT) { lastSeen = 0; report('disconnected'); }
    if (globalThis.document?.visibilityState !== 'hidden') requestState();
  }, INTERVAL);
  report('waiting'); post('hello');
  return { sendAction(action) { return validateAction(action) && post('action', { action }); }, requestState, destroy() { if (disposed) return; post('bye'); disposed = true; clearInterval(timer); globalThis.document?.removeEventListener('visibilitychange', visibility); bc.close(); report('disconnected'); } };
}
