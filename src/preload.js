const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  state: () => ipcRenderer.invoke('state'),
  dashboard: (month) => ipcRenderer.invoke('dashboard', month),
  plan: () => ipcRenderer.invoke('plan'),
  sync: (opts) => ipcRenderer.invoke('sync', opts),
  saveSettings: (s) => ipcRenderer.invoke('save-settings', s),
  disconnect: () => ipcRenderer.invoke('disconnect'),
  setCategory: (p) => ipcRenderer.invoke('set-category', p),
  updateTx: (p) => ipcRenderer.invoke('update-tx', p),
  addManual: (p) => ipcRenderer.invoke('add-manual', p),
  deleteManual: (id) => ipcRenderer.invoke('delete-manual', id),
  saveBudgets: (b) => ipcRenderer.invoke('save-budgets', b),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onSyncStatus: (fn) => ipcRenderer.on('sync-status', (_e, s) => fn(s)),
  onDataChanged: (fn) => ipcRenderer.on('data-changed', () => fn()),
  places: () => ipcRenderer.invoke('places'),
  saveBalance: (b) => ipcRenderer.invoke('save-balance', b),
  saveCycle: (d) => ipcRenderer.invoke('save-cycle', d),
  saveBalanceMode: (v) => ipcRenderer.invoke('save-balance-mode', v),
  onUpdateStatus: (fn) => ipcRenderer.on('update-status', (_e, s) => fn(s)),
});
