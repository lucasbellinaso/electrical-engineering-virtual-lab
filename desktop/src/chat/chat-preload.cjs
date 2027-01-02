// Preload of the AI chat panel (D8): the panel is the host's own page (desktop/src/chat/chat.html), not a page of a
// package. It gets these calls only; the main process checks that they come from a chat panel.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('eevlChat', Object.freeze({
  state: () => ipcRenderer.invoke('eevl-chat:state'),
  saveSettings: value => ipcRenderer.invoke('eevl-chat:settings', value),
  saveKey: (provider, key) => ipcRenderer.invoke('eevl-chat:key', {provider: String(provider), key: String(key)}),
  forgetKey: provider => ipcRenderer.invoke('eevl-chat:forget-key', String(provider)),
  pickFile: () => ipcRenderer.invoke('eevl-chat:pick-file'),
  send: message => ipcRenderer.invoke('eevl-chat:send', message),
  approve: (id, yes) => ipcRenderer.invoke('eevl-chat:approve', {id: String(id), yes: yes === true}),
  cancel: () => ipcRenderer.invoke('eevl-chat:cancel'),
  clear: () => ipcRenderer.invoke('eevl-chat:clear'),
  close: () => ipcRenderer.invoke('eevl-chat:close'),
  onEvent: listener => { ipcRenderer.on('eevl-chat:event', (_event, message) => listener(message)); },
}));
