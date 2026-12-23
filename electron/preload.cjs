'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hplabelDesktop', {
  isElectron: true,
  platform: process.platform,
  version: '3.3.0',
  // Thư mục ảnh trên ổ đĩa (giống bản HPLabel gốc)
  selectDirectory: (opts) => ipcRenderer.invoke('hplabel:select-directory', opts),
  openDir: (opts) => ipcRenderer.invoke('hplabel:open-dir', opts),
  readImage: (filePath) => ipcRenderer.invoke('hplabel:read-image', filePath),
  saveLabel: (opts) => ipcRenderer.invoke('hplabel:save-label', opts),
  backupLabels: (files) => ipcRenderer.invoke('hplabel:backup-labels', files),
  showInFolder: (targetPath) => ipcRenderer.invoke('hplabel:show-in-folder', targetPath),
  openPath: (targetPath) => ipcRenderer.invoke('hplabel:open-path', targetPath),
  setDirtyCount: (count) => ipcRenderer.send('hplabel:dirty-count', count),
  setAutoSave: (on) => ipcRenderer.send('hplabel:auto-save', on),
  onSaveBeforeClose: (handler) => {
    const listener = async () => {
      let ok = false;
      try {
        ok = await handler();
      } catch {
        ok = false;
      }
      ipcRenderer.send('hplabel:close-ready', ok);
    };
    ipcRenderer.on('hplabel:save-before-close', listener);
    return () => ipcRenderer.removeListener('hplabel:save-before-close', listener);
  },
});
