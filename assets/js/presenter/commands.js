const COMMANDS = new Set(['open', 'close', 'closeAnnotations']);
export function validPresenterCommand(detail) {
  return detail && Object.keys(detail).length === 4 && detail.version === 1 &&
    typeof detail.session === 'string' && /^[a-f0-9]{32}$/.test(detail.session) &&
    COMMANDS.has(detail.command) && !!detail.source;
}

// Synchronous same-origin dispatch preserves the user's opening gesture.
// This carries only window controls, never application execution or file actions.
export function dispatchPresenterCommand({ target, source = window, session, command }) {
  const detail = { version: 1, session, command, source };
  if (!validPresenterCommand(detail)) return false;
  try {
    if (source.location.origin !== target.location.origin) return false;
    target.dispatchEvent(new target.CustomEvent('eevl-presenter-command', { detail }));
    return true;
  } catch { return false; }
}
