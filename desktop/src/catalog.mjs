// The catalogue as the Launcher sees it: which applications are installed (local), which only open online, and the
// address of the online version. Plain Node, tested by tests/desktop-catalog.test.mjs; used by the main process.
// The Launcher reuses the portal of the site and data/simulators.json: there is no second list of applications.
import {isSafeRelativePath} from './package-store.mjs';

/** The address of the site, as the package's data/citation.json gives it: https, ending in '/', or null. */
export function siteScope(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    return url.pathname.endsWith('/') ? url.href : null;
  } catch { return null; }
}

/** The Launcher is the portal page at the root of the package (`origin` is like eevl://local). */
export function isLauncherUrl(value, origin) {
  try {
    // Node gives non-special schemes an opaque origin, so compare scheme and host.
    const url = new URL(value), base = new URL(origin);
    return url.protocol === base.protocol && url.host === base.host && (url.pathname === '/' || url.pathname === '/index.html');
  } catch { return false; }
}

/**
 * One entry per application of the catalogue: 'local' when it is installed (it opens from the disk, no network),
 * 'online' otherwise (it opens the site in a separate window and needs a connection). Installed applications also
 * give their size on the disk and the number of files. Applications that are only installed are added too.
 */
export function catalogStates(catalog, installed) {
  const apps = {};
  for (const s of Array.isArray(catalog) ? catalog : []) {
    if (!s || typeof s.id !== 'string' || s.status !== 'available' || !isSafeRelativePath(s.path ?? '')) continue;
    apps[s.id] = {state: 'online', path: s.path, version: typeof s.version === 'string' ? s.version : null};
  }
  for (const a of installed) apps[a.id] = {...(apps[a.id] ?? {version: null}), state: 'local', path: a.entry, bytes: a.bytes, fileCount: a.fileCount};
  return apps;
}

/** The online address of an application: its catalogue path under the site, never outside it. */
export function onlineUrl(catalog, id, site) {
  if (!site) return null;
  const entry = (Array.isArray(catalog) ? catalog : []).find(s => s?.id === id && s.status === 'available');
  if (!entry || !isSafeRelativePath(entry.path ?? '')) return null;
  const url = new URL(entry.path, site).href;
  return url.startsWith(site) ? url : null;
}

/**
 * Where a page may go, whatever started it (a link, a script, a redirect of the server): local pages stay in the local
 * origin (frames may also hold about:, data: and blobs of the local origin); online pages stay under the site's address,
 * and their frames may hold the site, https pages, about:, blob: and data:. `local(url)` says whether an address is the local origin.
 */
export function navigationAllowed({kind, url, isMainFrame, site, local}) {
  if (typeof url !== 'string') return false;
  const onSite = !!site && url.startsWith(site);
  if (kind === 'online') return isMainFrame ? onSite : onSite || /^(?:https:|about:|blob:|data:)/.test(url);
  return local(url) || (!isMainFrame && /^(?:about:blank|about:srcdoc|blob:eevl:\/\/local\/|data:)/.test(url));
}

/** The site address used only by the checks (EEVL_DESKTOP_TEST_SITE): a page of a server on this machine, never the web. */
export function testSiteScope(value) {
  return typeof value === 'string' && /^http:\/\/127\.0\.0\.1:\d{1,5}\/(?:(?!\.+\/)[\w.-]+\/)*$/.test(value) ? value : null;
}
