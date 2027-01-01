// Decisions of the desktop host that need no Electron (tested by tests/desktop-host-rules.test.mjs): which files the
// runtime opens at start (shortcuts and file associations), which permissions a page gets, and where a window goes when
// the screen it was on disappears (a projector unplugged during a class).
import {extname, isAbsolute} from 'node:path';

// Formats already established by the applications (docs/FILE-PROTOCOL.md, docs/EVLIB.md): the application that opens them.
export const FILE_TYPES = Object.freeze({'.evlm': 'fast-sim', '.evlib': 'fast-sim'});
export const MAX_LAUNCH_BYTES = 20 * 1048576;

/** Paths of the command line that are files to open: absolute (the system passes them so) with a known extension. */
export function launchFiles(argv) {
  return argv.filter(a => typeof a === 'string' && !a.startsWith('-') && isAbsolute(a) && Object.hasOwn(FILE_TYPES, extname(a).toLowerCase()))
    .map(path => ({path, app: FILE_TYPES[extname(path).toLowerCase()]}));
}

/**
 * Permissions of a local page. Pages of the installed package get full screen and the clipboard (as on the web), the
 * placement of the projection on another screen (presenter mode, Window Management API) and the files and folders the
 * person picks in the system dialog (File System Access API; Chromium asks only after a pick or a gesture). Everything
 * else (camera, microphone, location, notifications, devices) is refused, and online pages get nothing.
 */
export function allowPermission({kind, permission, local, details = {}}) {
  if (kind !== 'local' || !local) return false;
  if (['fullscreen', 'clipboard-sanitized-write', 'window-management'].includes(permission)) return true;
  if (permission === 'fileSystem') return typeof details.filePath === 'string' && isAbsolute(details.filePath);
  return false;
}

const intersects = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/**
 * Where a window goes after the displays changed: nowhere if it still shows on some display, otherwise centred on the
 * primary display's work area, no larger than it.
 */
export function rescueBounds(bounds, displays, primary) {
  if (displays.some(d => intersects(bounds, d.workArea ?? d.bounds))) return null;
  const area = primary.workArea ?? primary.bounds;
  const width = Math.min(bounds.width, area.width), height = Math.min(bounds.height, area.height);
  return {x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height};
}
