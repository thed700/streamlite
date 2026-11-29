'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  isDesktop: true,
  providers: () => ipcRenderer.invoke('providers:list'),
  search: (provider, query) => ipcRenderer.invoke('search', provider, query),
  start: (opts) => ipcRenderer.invoke('stream:start', opts),
  stop: () => ipcRenderer.invoke('stream:stop'),
  searchSubtitles: (query) => ipcRenderer.invoke('subtitles:search', query),
  fetchSubtitle: (url) => ipcRenderer.invoke('subtitles:fetch', url),
  openVlc: (url) => ipcRenderer.invoke('player:vlc', url),
  download: (url) => ipcRenderer.invoke('download:start', url),
  remoteInfo: () => ipcRenderer.invoke('remote:info'),
  remoteSet: (on) => ipcRenderer.invoke('remote:set', on),
  cacheInfo: () => ipcRenderer.invoke('cache:info'),
  cacheSet: (gb) => ipcRenderer.invoke('cache:set', gb),
  cacheClear: () => ipcRenderer.invoke('cache:clear'),
  discordSet: (on) => ipcRenderer.invoke('discord:set', on),
  discordUpdate: (payload) => ipcRenderer.invoke('discord:update', payload),
  discordClear: () => ipcRenderer.invoke('discord:clear'),
  debridTest: (opts) => ipcRenderer.invoke('debrid:test', opts),
  debridCheck: (opts) => ipcRenderer.invoke('debrid:check', opts),
  appVersion: () => ipcRenderer.invoke('app:version'),
  checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  onStats: (cb) => ipcRenderer.on('stats', (_e, data) => cb(data)),
  onStatus: (cb) => ipcRenderer.on('status', (_e, data) => cb(data)),
  onDownload: (cb) => ipcRenderer.on('download', (_e, data) => cb(data))
});
