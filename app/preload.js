'use strict';

/* preload.js — 通过 contextBridge 暴露有限、只读的 API 给渲染进程。 */

const { contextBridge, ipcRenderer, clipboard } = require('electron');

contextBridge.exposeInMainWorld('api', {
  writeClipboard: (text) => clipboard.writeText(text),
  getState: () => ipcRenderer.invoke('app:getState'),
  getProjectDetail: (projectPath) => ipcRenderer.invoke('app:getProjectDetail', projectPath),
  openFile: (filePath) => ipcRenderer.invoke('app:openFile', filePath),
  openFolder: (folderPath) => ipcRenderer.invoke('app:openFolder', folderPath),
  showInFolder: (filePath) => ipcRenderer.invoke('app:showInFolder', filePath),
  revealConfig: () => ipcRenderer.invoke('app:revealConfig'),
  windowControl: (action) => ipcRenderer.send('win:control', action),
  onMaximized: (cb) => {
    ipcRenderer.on('win:maximized', (_e, val) => cb(val));
  }
});
