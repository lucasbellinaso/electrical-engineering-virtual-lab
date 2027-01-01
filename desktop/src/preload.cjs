// EEVL Desktop preload (sandboxed, CommonJS as Electron requires for sandboxed preloads).
// The page gets a small, read-only description of the host: no Node, no Electron objects, no generic channel.
// `installed` lets the page show that the application comes from the installed package (assets/js/offline.js);
// `info()` returns the package that is running (application, commit, package hash) and the runtime versions.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('eevlDesktop', Object.freeze({
  host: 'electron',
  apiVersion: 1,
  installed: true,
  info: () => ipcRenderer.invoke('eevl:info'),
}));
