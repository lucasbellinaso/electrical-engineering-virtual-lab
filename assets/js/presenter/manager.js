// Application-independent session and projection lifecycle. Content stays in adapters.
import { createPresenterHost } from './channel.js?v=1.1.83';
import { requestScreenPlacement, placeOnScreen } from './screens.js?v=1.1.83';

export function createPresenterManager({ presentationUrl, getState, validateState, validateAction,
  getSignature = JSON.stringify, onAction, onStatus, onWarning, onSync, source = globalThis.window } = {}) {
  if (typeof getState !== 'function' || typeof getSignature !== 'function' ||
      typeof validateState !== 'function' || typeof validateAction !== 'function') {
    throw new TypeError('Presentation state, signature and validators must be functions');
  }
  const entry = new URL(presentationUrl);
  let host = null, popup = null, timer = null, status = 'waiting', signature;
  let destroyed = false;
  function report(next) { status = next; onStatus?.(next); }
  function refresh(force = false) {
    // Nobody connected: nothing to send, and the content (a copy with canvas streams, for example) is not taken for nobody. A
    // window that connects asks for the state itself (hello, request).
    if (!host || destroyed || status !== 'connected') return false;
    const state = getState(), next = getSignature(state);
    if (!force && next === signature) return false;
    signature = next;
    const valid = host.publish(state);
    onSync?.(valid);
    return valid;
  }
  function start() {
    if (destroyed) return null;
    if (host) return host.session;
    if (typeof globalThis.BroadcastChannel !== 'function' || !globalThis.crypto?.getRandomValues) {
      onWarning?.('unsupported'); return null;
    }
    onWarning?.('');
    host = createPresenterHost({ getState, validateState, validateAction, onAction, onStatus: report });
    timer = source.setInterval(() => { if (status === 'connected') refresh(); }, 150);
    return host.session;
  }
  function url(preview = false) {
    const session = start();
    if (!session) return null;
    const result = new URL(entry);
    result.searchParams.set('session', session);
    if (preview) result.searchParams.set('preview', '1');
    return result;
  }
  function open() {
    const target = url();
    if (!target) return null;
    if (popup && !popup.closed) { popup.focus(); refresh(true); return popup; }
    // Request permission before window.open consumes the opening gesture.
    const placement = requestScreenPlacement(source);
    try { popup = source.open(target.href, `eevl-presenter-${host.session}`, 'popup=yes,width=1440,height=960'); }
    catch { popup = null; }
    const opened = popup;
    placement.then(bounds => { if (!destroyed && popup === opened) placeOnScreen(opened, bounds); });
    if (!popup) onWarning?.('blocked');
    else { onWarning?.(''); refresh(true); }
    return popup;
  }
  function close() { if (popup && !popup.closed) popup.close(); popup = null; report('waiting'); }
  function stop() {
    if (timer !== null) source.clearInterval(timer);
    timer = null; host?.dispose(); host = null; signature = undefined;
  }
  // Mirror listeners finish processing the event before a forced publication.
  const visibilityChange = () => queueMicrotask(() => refresh(true));
  source.addEventListener('blur', visibilityChange);
  source.document.addEventListener('visibilitychange', visibilityChange);
  source.document.documentElement.addEventListener('pointerleave', visibilityChange);
  source.addEventListener('pagehide', stop);
  return {
    open, close, refresh, previewUrl: () => url(true),
    snapshot: () => ({ session: host?.session || null, status }),
    destroy() {
      if (destroyed) return;
      destroyed = true; stop(); close();
      source.removeEventListener('pagehide', stop);
      source.removeEventListener('blur', visibilityChange);
      source.document.removeEventListener('visibilitychange', visibilityChange);
      source.document.documentElement.removeEventListener('pointerleave', visibilityChange);
    },
  };
}
