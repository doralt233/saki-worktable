const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('campusAPI', {
  loadState: () => ipcRenderer.invoke('storage:load'),
  saveState: (state) => ipcRenderer.invoke('storage:save', state),
  openJwxsImporter: (url, exam) => ipcRenderer.invoke('jwxs:open', url, exam),
  onJwxsExtracted: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('jwxs:extracted', handler);
    return () => ipcRenderer.removeListener('jwxs:extracted', handler);
  },
  onJwxsDiagnostic: (cb) => {
    const handler = (_e, snapshot) => cb(snapshot);
    ipcRenderer.on('jwxs:diagnostic', handler);
    return () => ipcRenderer.removeListener('jwxs:diagnostic', handler);
  },
  sendNotification: (payload) => ipcRenderer.invoke('notify:send', payload),
  exportTextFile: (options) => ipcRenderer.invoke('file:export-text', options),
  setMinimizeToTray: (enabled) =>
    ipcRenderer.invoke('settings:minimize-to-tray', enabled),
  getAutoLaunch: () => ipcRenderer.invoke('settings:auto-launch-get'),
  setAutoLaunch: (payload) =>
    ipcRenderer.invoke('settings:auto-launch-set', payload),
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:open-external', url),
  downloadAndInstallUpdate: (options) =>
    ipcRenderer.invoke('updater:download-and-install', options),
  installDownloadedUpdate: (options) =>
    ipcRenderer.invoke('updater:install-downloaded', options),
  cancelUpdateDownload: () => ipcRenderer.invoke('updater:cancel'),
  onUpdateDownloadProgress: (cb) => {
    const handler = (_e, progress) => cb(progress);
    ipcRenderer.on('updater:download-progress', handler);
    return () => ipcRenderer.removeListener('updater:download-progress', handler);
  },
  recognizeImageOcr: (pngBase64) =>
    ipcRenderer.invoke('ocr:recognize-image', pngBase64),
  aiChatCompletions: (payload) =>
    ipcRenderer.invoke('ai:chat-completions', payload),
});

contextBridge.exposeInMainWorld('lanBridge', {
  addresses: () => ipcRenderer.invoke('lan:addresses'),
  start: ip => ipcRenderer.invoke('lan:start', ip),
  stop: () => ipcRenderer.invoke('lan:stop'),
  receive: callback => {
    const handler = (_event,id,packet) => {
      Promise.resolve(callback(packet)).then(
        reply => ipcRenderer.send('lan:reply', id, reply),
        () => ipcRenderer.send('lan:reply', id, null)
      );
    };
    ipcRenderer.on('lan:request', handler);
    return () => ipcRenderer.removeListener('lan:request',handler);
  },
});
