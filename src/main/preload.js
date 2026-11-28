'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  providers: () => ipcRenderer.invoke('providers:list'),
  search: (provider, query) => ipcRenderer.invoke('search', provider, query),
  start: (opts) => ipcRenderer.invoke('stream:start', opts),
  stop: () => ipcRenderer.invoke('stream:stop'),
  onStats: (cb) => ipcRenderer.on('stats', (_e, data) => cb(data)),
  onStatus: (cb) => ipcRenderer.on('status', (_e, data) => cb(data))
});
