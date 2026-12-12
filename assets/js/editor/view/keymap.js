// Pure keyboard mapping of the editor view. Returns an action name or null; the view performs it.
// ev: {key, ctrlKey, metaKey, shiftKey, altKey}
export function keyToAction(ev, {tool = 'select'} = {}) {
  const k = ev.key, mod = ev.ctrlKey || ev.metaKey;
  if (mod) {
    if (ev.altKey) return null;
    const l = k.length === 1 ? k.toLowerCase() : k;
    if (l === 'z') return ev.shiftKey ? 'redo' : 'undo';
    if (l === 'y') return 'redo';
    if (l === 'a') return 'select-all';
    if (l === 'c') return 'copy';
    if (l === 'x') return 'cut';
    if (l === 'v') return 'paste';
    if (l === 'd') return 'duplicate';
    return null;
  }
  if (ev.altKey) return null;
  if (k === 'ContextMenu' || (k === 'F10' && ev.shiftKey)) return 'context-menu';
  switch (k) {
    case 'Escape': return 'cancel';
    case 'Delete': case 'Backspace': return 'delete';
    case '+': case '=': return 'zoom-in';
    case '-': case '_': return 'zoom-out';
    case '0': return 'fit';
    case 'ArrowLeft': return ev.shiftKey ? 'pan-left' : 'nudge-left';
    case 'ArrowRight': return ev.shiftKey ? 'pan-right' : 'nudge-right';
    case 'ArrowUp': return ev.shiftKey ? 'pan-up' : 'nudge-up';
    case 'ArrowDown': return ev.shiftKey ? 'pan-down' : 'nudge-down';
    case 'Enter': return tool === 'insert' ? 'place' : tool === 'wire' ? 'wire-finish' : null;
    case '[': return 'select-prev';
    case ']': return 'select-next';
    default: break;
  }
  if (ev.shiftKey) return k.length === 1 && k.toLowerCase() === 'm' ? 'flip-vertical' : k.length === 1 && k.toLowerCase() === 'r' ? 'rotate-45' : null;   // M = mirror left-right, Shift+M = flip top-bottom
  switch (k.length === 1 ? k.toLowerCase() : k) {
    case 'r': return 'rotate';
    case 'm': return 'mirror';
    case 'f': return 'fit';
    case 'w': return 'tool-wire';
    case 'v': return 'tool-select';
    case 'e': return 'tool-erase';
    case 't': return 'tool-text';
    default: return null;
  }
}
export const NUDGE = Object.freeze({left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1]});
