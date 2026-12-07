const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('premiumIptv', Object.freeze({
  getDnsSettings: () => ipcRenderer.invoke('dns:get-settings'),
  setDnsSettings: (settings) => ipcRenderer.invoke('dns:set-settings', settings),
  testDns: (host) => ipcRenderer.invoke('dns:test', host),
  setPlaybackCookies: (url, cookieHeader) => ipcRenderer.invoke('playback:set-cookies', url, cookieHeader),
}));
