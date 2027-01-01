// EEVL Desktop preload (sandboxed, CommonJS as Electron requires for sandboxed preloads). Only local windows get it.
// The page gets a small description of the host: no Node, no Electron objects, no generic channel.
// `installed` lets the page show that the application comes from the installed package (assets/js/offline.js);
// `info()` returns the package that is running. The Launcher (the portal of the package) may also read the catalogue
// states and open an installed application or the online version of one: the main process checks that the sender is the
// top frame of the Launcher and takes the addresses from the package, never from the page.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('eevlDesktop', Object.freeze({
  host: 'electron',
  apiVersion: 3,
  installed: true,
  info: () => ipcRenderer.invoke('eevl:info'),
  catalog: () => ipcRenderer.invoke('eevl:catalog'),
  openApp: id => ipcRenderer.invoke('eevl:open-app', String(id)),
  openOnline: id => ipcRenderer.invoke('eevl:open-online', String(id)),
  // Files the system asked this window to open (file association or shortcut), given once: [{name, size, text} | {name, error}].
  launchFiles: () => ipcRenderer.invoke('eevl:launch-files'),
}));
