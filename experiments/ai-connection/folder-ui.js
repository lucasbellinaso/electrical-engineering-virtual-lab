// "Project folder" control of the AI Connection page. The folder handle stays in this browser (IndexedDB); nothing is uploaded.
import {createFolderStore} from '../../assets/js/project-directory-store.js?v=1.1.183';

export function createFolderPicker({pick, forget, statusEl, msg, win = window}) {
  const supported = typeof win.showDirectoryPicker === 'function';
  let store = null, handle = null, permission = 'none', failed = false;
  try { store = win.indexedDB ? createFolderStore(win.indexedDB, 'eevl-ai-connection-folder') : null; } catch { store = null; }
  const text = (key, name = '') => msg(key).replace('{name}', name);
  function render() {
    pick.disabled = !supported; forget.hidden = !handle;
    statusEl.textContent = !supported ? text('folderUnsupported') : failed ? text('folderPickError')
      : !handle ? text('folderNone') : permission === 'granted' ? text('folderReady', handle.name) : text('folderNeedsPermission', handle.name);
  }
  async function refresh() {
    permission = 'none';
    if (handle) { try { permission = await handle.queryPermission({mode: 'readwrite'}); } catch { permission = 'prompt'; } }
    render();
  }
  async function restore() {
    if (!supported || !store) { render(); return; }
    try { handle = (await store.load()) ?? null; } catch { handle = null; }
    await refresh();
  }
  /** Before a run that needs the folder: asks the browser to re-grant access (works from a click). Returns the handle or null. */
  async function ensure() {
    if (!handle) return null;
    if (permission !== 'granted') { try { permission = await handle.requestPermission({mode: 'readwrite'}); } catch { permission = 'prompt'; } render(); }
    return permission === 'granted' ? handle : null;
  }
  pick.addEventListener('click', async () => {
    failed = false;
    try { handle = await win.showDirectoryPicker({mode: 'readwrite'}); if (store) { try { await store.save(handle); } catch { /* keeps it for this visit */ } } await refresh(); }
    catch (e) { if (e?.name !== 'AbortError') failed = true; render(); }
  });
  forget.addEventListener('click', async () => { handle = null; failed = false; try { await store?.clear(); } catch { /* ignore */ } await refresh(); });
  return {restore, render, ensure, get handle() { return handle; }, get supported() { return supported; }};
}
