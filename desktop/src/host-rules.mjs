// Decisions of the desktop host that need no Electron (tested by tests/desktop-host-rules.test.mjs): which files the
// runtime opens at start (shortcuts and file associations) and how it reads them, which permissions a page gets, and where a window goes when
// the screen it was on disappears (a projector unplugged during a class).
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {basename, extname, isAbsolute, resolve} from 'node:path';

// Formats already established by the applications (docs/FILE-PROTOCOL.md, docs/EVLIB.md): the application that opens them.
export const FILE_TYPES = Object.freeze({'.evlm': 'fast-sim', '.evlib': 'fast-sim'});
// The same limit as the FastSim editor's Open (MAX_FILE_BYTES in experiments/fast-sim/model-core.js).
export const MAX_LAUNCH_BYTES = 24 * 1048576;

/**
 * Paths of a command line that are files to open: a known extension, not a flag. A relative path (`eevl-desktop aula.evlm`
 * typed in a terminal) is resolved against the folder of the process that received it: the first process's own, or the
 * working directory Electron gives with a second start. Without that folder, a relative path is left out.
 */
export function launchFiles(argv, cwd) {
  const files = [];
  for (const arg of argv) {
    if (typeof arg !== 'string' || !arg || arg.startsWith('-')) continue;
    const ext = extname(arg).toLowerCase();
    if (!Object.hasOwn(FILE_TYPES, ext)) continue;
    if (!isAbsolute(arg) && !(typeof cwd === 'string' && isAbsolute(cwd))) continue;
    files.push({path: isAbsolute(arg) ? resolve(arg) : resolve(cwd, arg), app: FILE_TYPES[ext]});
  }
  return files;
}

/**
 * Read one file given by the system, with the limit enforced on what is actually read (one open file, never a second
 * look by name; a file that grows during the read is refused). Never throws: each file gets its own answer,
 * {name, size, text} or {name, error: 'missing' | 'denied' | 'too-big' | 'unreadable'}. Opened without blocking, so a
 * pipe or a device with a model's name cannot stop the runtime. `afterStat` is for the tests (a file changed mid-read).
 */
export async function readLaunchFile(path, {limit = MAX_LAUNCH_BYTES, afterStat = null} = {}) {
  const name = basename(path);
  let handle = null;
  try {
    handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const info = await handle.stat();
    if (!info.isFile()) return {name, error: 'missing'};
    if (info.size > limit) return {name, size: info.size, error: 'too-big'};
    if (afterStat) await afterStat();
    const chunks = [];
    let total = 0;
    for (;;) {
      const chunk = Buffer.alloc(Math.min(1048576, limit + 1 - total));
      const {bytesRead} = await handle.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      chunks.push(chunk.subarray(0, bytesRead));
      total += bytesRead;
      if (total > limit) return {name, size: total, error: 'too-big'};
    }
    return {name, size: total, text: new TextDecoder('utf-8').decode(Buffer.concat(chunks, total))};
  } catch (error) {
    const code = error?.code;
    return {name, error: ['ENOENT', 'ENOTDIR', 'EISDIR', 'ELOOP'].includes(code) ? 'missing' : ['EACCES', 'EPERM'].includes(code) ? 'denied' : 'unreadable'};
  } finally {
    await handle?.close().catch(() => {});
  }
}

/**
 * The installed application whose own document `url` is (its entry, as the package lists it), or null. Only these
 * documents hold the privileges below: not the Launcher, not the help or other pages of the package, not a frame.
 */
export function documentApp(url, apps) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'eevl:' || u.host !== 'local') return null;
  let path;
  try { path = decodeURIComponent(u.pathname).replace(/^\/+/, ''); } catch { return null; }
  return apps.find(a => a.entry === path)?.id ?? null;
}

/**
 * Permissions of a page. Local pages get full screen and the clipboard (as on the web). Two privileges go only to the
 * top frame of an installed application's own document, in its own window (`trusted`: the requesting document and the
 * window's document are the same application entry): the placement of the projection on another screen (presenter
 * mode, Window Management API) and the files and folders the person picks in the system dialog (File System Access
 * API, with the path the system gives). A frame (same origin or opaque), another page of the package or a request
 * without its origin gets neither. Everything else (camera, microphone, location, notifications, devices) is refused,
 * and online pages get nothing.
 */
export function allowPermission({kind, permission, local, mainFrame = false, trusted = false, details = {}}) {
  if (kind !== 'local' || !local) return false;
  if (['fullscreen', 'clipboard-sanitized-write'].includes(permission)) return true;
  if (permission === 'window-management') return mainFrame === true && trusted === true;
  if (permission === 'fileSystem') return mainFrame === true && trusted === true && typeof details.filePath === 'string' && isAbsolute(details.filePath);
  return false;
}

/**
 * The check Chromium makes for a file or folder the person picked in the system dialog (reading, then writing). It says
 * neither the window nor the frame (Electron gives no webContents for it), only the origin: granted for the local
 * origin and an absolute path of the system; the pick in the dialog is the consent. When a window is known, it must be
 * a local window showing an installed application's own document. Asking for more without the dialog
 * (handle.requestPermission) goes through allowPermission, which knows the frame.
 */
export function allowFileSystemCheck({hasWindow, kind, local, windowApp, details = {}}) {
  if (local !== true || typeof details.filePath !== 'string' || !isAbsolute(details.filePath)) return false;
  return !hasWindow || (kind === 'local' && typeof windowApp === 'string');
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
