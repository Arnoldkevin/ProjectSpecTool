'use strict';

/* quicknote-preload.js — 悬浮速记球窗口专用 preload：
 * 只暴露速记球需要的有限 API（窗口布局 / 拖拽 / 表单提交 / 导航），不暴露 Node 或主窗口 setState 等能力。 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qnApi', {
  getState: () => ipcRenderer.invoke('quicknote:getState'),
  onState: (cb) => { ipcRenderer.on('quicknote:state', (_e, val) => { if (typeof cb === 'function') cb(val); }); },
  onPanelDraftLayout: (cb) => { ipcRenderer.on('quicknote:panelDraftLayout', (_e, val) => { if (typeof cb === 'function') cb(val); }); },
  onAllEngineeringUpdated: (cb) => { ipcRenderer.on('quicknote:allEngineeringUpdated', (_e, val) => { if (typeof cb === 'function') cb(val); }); },
  togglePanel: () => ipcRenderer.invoke('quicknote:togglePanel'),
  openPanel: () => ipcRenderer.invoke('quicknote:openPanel'),
  closePanel: () => ipcRenderer.invoke('quicknote:closePanel'),
  dragStart: (payload) => ipcRenderer.send('quicknote:dragStart', payload || {}),
  dragMove: (payload) => ipcRenderer.send('quicknote:dragMove', payload || {}),
  dragEnd: (payload) => ipcRenderer.invoke('quicknote:dragEnd', payload || {}),
  listDrafts: () => ipcRenderer.invoke('quicknote:listDrafts'),
  setDraft: (d) => ipcRenderer.invoke('quicknote:setDraft', d),
  deleteDraft: (k) => ipcRenderer.invoke('quicknote:deleteDraft', k),
  saveNote: (payload) => ipcRenderer.invoke('quicknote:saveNote', payload || {}),
  savePendingNote: (payload) => ipcRenderer.invoke('quicknote:savePendingNote', payload || {}),
  chooseAeDoc: (payload) => ipcRenderer.invoke('quicknote:chooseAeDoc', payload || {}),
  movePendingNote: (payload) => ipcRenderer.invoke('quicknote:movePendingNote', payload || {}),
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

/* RC46 复核 N-2：面板窗口任意 mousedown 通知主进程把球窗口抬回最上层（主进程按 sender === 面板 webContents 过滤，球窗口的 mousedown 被忽略）。 */
try {
  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('mousedown', function () {
      try { ipcRenderer.send('quicknote:panelPointerDown'); } catch (e) {}
    }, true);
  }
} catch (e) {}
