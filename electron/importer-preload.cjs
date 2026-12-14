const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('importerBarAPI', {
  navigate: (url) => ipcRenderer.invoke('importer:navigate', url),
  goBack: () => ipcRenderer.invoke('importer:back'),
  goForward: () => ipcRenderer.invoke('importer:forward'),
  reload: () => ipcRenderer.invoke('importer:reload'),
  goHome: () => ipcRenderer.invoke('importer:home'),
  extractSchedule: (options) => ipcRenderer.invoke('importer:extract', options),
  exportDiagnostic: () => ipcRenderer.invoke('importer:diagnostic'),
  exportHtml: () => ipcRenderer.invoke('importer:export-html'),
  togglePanel: (expanded) => ipcRenderer.invoke('importer:toggle-panel', expanded),
  getAccountState: () => ipcRenderer.invoke('importer:get-account-state'),
  setPrefs: (patch) => ipcRenderer.invoke('importer:set-prefs', patch),
  clearSession: () => ipcRenderer.invoke('importer:clear-session'),
  saveAccount: (payload) => ipcRenderer.invoke('importer:save-account', payload),
  capturePageAccount: () => ipcRenderer.invoke('importer:capture-page-account'),
  deleteAccount: (id) => ipcRenderer.invoke('importer:delete-account', id),
  fillAccount: (id) => ipcRenderer.invoke('importer:fill-account', id),
  exportCookies: (options) => ipcRenderer.invoke('importer:export-cookies', options),
  importCookies: (rawText) => ipcRenderer.invoke('importer:import-cookies', rawText),
  onUrlChanged: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('importer:url-changed', handler);
    return () => ipcRenderer.removeListener('importer:url-changed', handler);
  },
  onStatus: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('importer:status', handler);
    return () => ipcRenderer.removeListener('importer:status', handler);
  },
});
