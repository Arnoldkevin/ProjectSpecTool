'use strict';

/* preload.js — 通过 contextBridge 暴露有限 API 给渲染进程。
   读操作 + 备注/标记写入 + 工程改名；写路径由主进程再次校验。 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  writeClipboard: (text) => ipcRenderer.invoke('app:writeClipboard', String(text == null ? '' : text)),
  getState: (opts) => ipcRenderer.invoke('app:getState', opts || {}),
  setProjectPrimary: (p) => ipcRenderer.invoke('app:setProjectPrimary', p),
  onCoreChanged: (cb) => { ipcRenderer.on('core:changed', (_e, val) => cb(val)); },
  getRecentOutputs: (opts) => ipcRenderer.invoke('app:getRecentOutputs', opts || {}),
  setRecentOutputsActive: (active) => ipcRenderer.send('recentOutputs:setActive', !!active),
  onRecentOutputsUpdated: (cb) => {
    ipcRenderer.on('recentOutputs:updated', (_e, val) => cb(val));
  },
  watchNotesProjects: (paths) => ipcRenderer.invoke('app:watchNotesProjects', paths),
  onNotesChanged: (cb) => {
    ipcRenderer.on('notes:changed', (_e, val) => cb(val));
  },
  onDetailStructure: (cb) => {
    ipcRenderer.on('detail:structure', (_e, val) => cb(val));
  },
  getProjectDetail: (projectPath, opts) => ipcRenderer.invoke('app:getProjectDetail', projectPath, opts || {}),
  openFile: (filePath) => ipcRenderer.invoke('app:openFile', filePath),
  openFolder: (folderPath) => ipcRenderer.invoke('app:openFolder', folderPath),
  openRecentOutput: (payload) => ipcRenderer.invoke('app:openRecentOutput', payload || {}),
  openRecentOutputFolder: (payload) => ipcRenderer.invoke('app:openRecentOutputFolder', payload || {}),
  openOutputFolder: (payload) => ipcRenderer.invoke('app:openOutputFolder', payload || {}),
  getOutputThumbnail: (payload) => ipcRenderer.invoke('app:getOutputThumbnail', payload || {}),
  getFocusProject: () => ipcRenderer.invoke('app:getFocusProject'),
  showInFolder: (filePath) => ipcRenderer.invoke('app:showInFolder', filePath),
  revealConfig: () => ipcRenderer.invoke('app:revealConfig'),
  resolveNotesGuard: (projectPath, action) => ipcRenderer.invoke('app:resolveNotesGuard', projectPath, action),
  restoreConfigBackup: (backupId) => ipcRenderer.invoke('app:restoreConfigBackup', backupId),
  chooseProjectsRoot: () => ipcRenderer.invoke('app:chooseProjectsRoot'),
  completeOnboarding: (payload) => ipcRenderer.invoke('app:completeOnboarding', payload),
  getDemoInfo: () => ipcRenderer.invoke('app:getDemoInfo'),
  loadSampleProjects: (payload) => ipcRenderer.invoke('app:loadSampleProjects', payload),
  saveDefaults: (payload) => ipcRenderer.invoke('app:saveDefaults', payload),
  clearActiveProject: () => ipcRenderer.invoke('app:clearActiveProject'),
  setActiveProject: (projectPath) => ipcRenderer.invoke('app:setActiveProject', projectPath),
  getCreateProjectInfo: () => ipcRenderer.invoke('app:getCreateProjectInfo'),
  previewProjectCreate: (payload) => ipcRenderer.invoke('app:previewProjectCreate', payload || {}),
  createProject: (payload) => ipcRenderer.invoke('app:createProject', payload || {}),
  setInspectorWidth: (width) => ipcRenderer.invoke('app:setInspectorWidth', width),
  setWallGroupMode: (mode) => ipcRenderer.invoke('app:setWallGroupMode', mode),
  setWallMode: (mode) => ipcRenderer.invoke('app:setWallMode', mode),
  setRecentView: (view) => ipcRenderer.invoke('app:setRecentView', view),
  setWallCollapsedMonths: (months) => ipcRenderer.invoke('app:setWallCollapsedMonths', months),
  setSettingsSection: (section) => ipcRenderer.invoke('app:setSettingsSection', section),
  setAppearance: (payload) => ipcRenderer.invoke('app:setAppearance', payload),
  setUiSettings: (payload) => ipcRenderer.invoke('app:setUiSettings', payload),
  setNamingMode: (kind, mode) => ipcRenderer.invoke('app:setNamingMode', kind, mode),
  saveOutputNote: (payload) => ipcRenderer.invoke('app:saveOutputNote', payload),
  linkOutput: (payload) => ipcRenderer.invoke('app:linkOutput', payload),
  setOutputStatus: (payload) => ipcRenderer.invoke('app:setOutputStatus', payload),
  setMark: (payload) => ipcRenderer.invoke('app:setMark', payload),
  listDrafts: () => ipcRenderer.invoke('app:listDrafts'),
  setDraft: (d) => ipcRenderer.invoke('app:setDraft', d),
  deleteDraft: (k) => ipcRenderer.invoke('app:deleteDraft', k),
  saveNote: (payload) => ipcRenderer.invoke('app:saveNote', payload),
  previewRename: (payload) => ipcRenderer.invoke('app:previewRename', payload),
  renameProjectFile: (payload) => ipcRenderer.invoke('app:renameProjectFile', payload),
  windowControl: (action) => ipcRenderer.send('win:control', action),
  getDesktopState: () => ipcRenderer.invoke('app:getDesktopState'),
  setDesktopSettings: (payload) => ipcRenderer.invoke('app:setDesktopSettings', payload || {}),
  beginShortcutCapture: () => ipcRenderer.invoke('app:beginShortcutCapture'),
  endShortcutCapture: () => ipcRenderer.invoke('app:endShortcutCapture'),
  getPluginStatus: (force) => ipcRenderer.invoke('app:getPluginStatus', force),
  getPluginAutoSync: () => ipcRenderer.invoke('app:getPluginAutoSync'),
  getSoftwareIcons: (opts) => ipcRenderer.invoke('app:getSoftwareIcons', opts || {}),
  deployPlugins: (payload) => ipcRenderer.invoke('app:deployPlugins', payload),
  pluginSelfTest: (payload) => ipcRenderer.invoke('app:pluginSelfTest', payload),
  getUpdateState: () => ipcRenderer.invoke('app:getUpdateState'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),
  downloadUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  setUpdateSource: (payload) => ipcRenderer.invoke('app:setUpdateSource', payload || {}),
  onUpdateState: (cb) => {
    ipcRenderer.on('update:state', (_e, val) => cb(val));
  },
  onPluginProgress: (cb) => {
    ipcRenderer.on('plugin:progress', (_e, val) => cb(val));
  },
  onPluginAutoSync: (cb) => {
    ipcRenderer.on('plugin:autosync', (_e, val) => cb(val));
  },
  onMaximized: (cb) => {
    ipcRenderer.on('win:maximized', (_e, val) => cb(val));
  },
  onQuicknoteNavigate: (cb) => {
    ipcRenderer.on('app:quicknoteNavigate', (_e, val) => cb(val));
  },
  onActiveChanged: (cb) => {
    ipcRenderer.on('app:activeChanged', (_e, val) => cb(val));
  }
});
