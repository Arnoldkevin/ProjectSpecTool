'use strict';

/* quicknote-strip-preload.js — RC44 产出条独立窗口 preload：
 * 只暴露产出条需要的有限 API（状态订阅 / 打开产出 / 收起 / 悬停 / 缩略图），不暴露 Node 或任意 IPC。 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qnStripApi', {
  getState: () => ipcRenderer.invoke('quicknote:stripGetState'),
  onState: (cb) => { ipcRenderer.on('quicknote:stripState', (_e, val) => { if (typeof cb === 'function') cb(val); }); },
  open: (action) => ipcRenderer.invoke('quicknote:stripOpen', { action: action === 'folder' ? 'folder' : 'file' }),
  dismiss: () => ipcRenderer.invoke('quicknote:stripDismiss'),
  hover: (hovering) => ipcRenderer.invoke('quicknote:stripHover', { hovering: !!hovering }),
  getOutputThumbnail: (payload) => ipcRenderer.invoke('quicknote:getOutputThumbnail', payload || {})
});
