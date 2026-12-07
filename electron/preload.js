const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('premiumIptv', Object.freeze({
  getDnsSettings: () => ipcRenderer.invoke('dns:get-settings'),
  setDnsSettings: (settings) => ipcRenderer.invoke('dns:set-settings', settings),
  testDns: (host) => ipcRenderer.invoke('dns:test', host),
  setStreamHeaders: (url, headers) => ipcRenderer.invoke('stream:set-headers', url, headers),
  clearStreamHeaders: () => ipcRenderer.invoke('stream:clear-headers'),
}));
