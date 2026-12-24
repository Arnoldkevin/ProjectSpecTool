'use strict';

/* quicknote-preload.js — 悬浮速记球窗口专用 preload：
 * 只暴露速记球需要的有限 API（窗口布局 / 拖拽 / 表单提交 / 导航），不暴露 Node 或主窗口 setState 等能力。 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qnApi', {
  getState: () => ipcRenderer.invoke('quicknote:getState'),
  onState: (cb) => { ipcRenderer.on('quicknote:state', (_e, val) => { if (typeof cb === 'function') cb(val); }); },
  onAllEngineeringUpdated: (cb) => { ipcRenderer.on('quicknote:allEngineeringUpdated', (_e, val) => { if (typeof cb === 'function') cb(val); }); },
  togglePanel: () => ipcRenderer.invoke('quicknote:togglePanel'),
  openPanel: () => ipcRenderer.invoke('quicknote:openPanel'),
  closePanel: () => ipcRenderer.invoke('quicknote:closePanel'),
  dragStart: (payload) => ipcRenderer.send('quicknote:dragStart', payload || {}),
  dragMove: (payload) => ipcRenderer.send('quicknote:dragMove', payload || {}),
  dragEnd: (payload) => ipcRenderer.invoke('quicknote:dragEnd', payload || {}),
  saveNote: (payload) => ipcRenderer.invoke('quicknote:saveNote', payload || {}),
  savePendingNote: (payload) => ipcRenderer.invoke('quicknote:savePendingNote', payload || {}),
  setActiveProject: (projectPath) => ipcRenderer.invoke('quicknote:setActiveProject', projectPath),
  openProjectFolder: (projectPath) => ipcRenderer.invoke('quicknote:openProjectFolder', projectPath),
  copyProjectPath: (projectPath) => ipcRenderer.invoke('quicknote:copyProjectPath', projectPath),
  openEngineering: (payload) => ipcRenderer.invoke('quicknote:openEngineering', payload || {}),
  getAllEngineering: (payload) => ipcRenderer.invoke('quicknote:getAllEngineering', payload || {}),
  openEngineeringFolder: (payload) => ipcRenderer.invoke('quicknote:openEngineeringFolder', payload || {}),
  copyEngineeringPath: (payload) => ipcRenderer.invoke('quicknote:copyEngineeringPath', payload || {}),
  getSoftwareIcons: () => ipcRenderer.invoke('quicknote:getSoftwareIcons'),
  focusDoc: (payload) => ipcRenderer.invoke('quicknote:focusDoc', payload || {}),
  followFocus: () => ipcRenderer.invoke('quicknote:followFocus'),
  openOutput: (payload) => ipcRenderer.invoke('quicknote:openOutput', payload || {}),
  openOutputFolder: (payload) => ipcRenderer.invoke('quicknote:openOutputFolder', payload || {}),
  getOutputThumbnail: (payload) => ipcRenderer.invoke('quicknote:getOutputThumbnail', payload || {}),
  openOutsideFolder: (payload) => ipcRenderer.invoke('quicknote:openOutsideFolder', payload || {}),
  openRecent: (payload) => ipcRenderer.invoke('quicknote:openRecent', payload || {}),
  openHome: () => ipcRenderer.invoke('quicknote:openHome'),
  openAll: () => ipcRenderer.invoke('quicknote:openAll'),
  markOutputsRead: (payload) => ipcRenderer.invoke('quicknote:markOutputsRead', payload || {})
});
