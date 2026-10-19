const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('neonSoulDesktop', {
  isElectron: true,
  loadState: () => ipcRenderer.invoke('memory:load'),
  saveState: (state) => ipcRenderer.invoke('memory:save', state),
  exportState: (state) => ipcRenderer.invoke('memory:export', state),
  importState: () => ipcRenderer.invoke('memory:import'),
  chooseImage: () => ipcRenderer.invoke('file:choose-image'),
  chooseAudio: () => ipcRenderer.invoke('file:choose-audio'),
  chooseFolder: () => ipcRenderer.invoke('file:choose-folder'),
  getWorkspace: () => ipcRenderer.invoke('workspace:get'),
  selectWorkspace: () => ipcRenderer.invoke('workspace:select'),
  listWorkspaceFiles: (relativePath) => ipcRenderer.invoke('workspace:list-files', relativePath),
  readWorkspaceFile: (relativePath) => ipcRenderer.invoke('workspace:read-file', relativePath),
  writeWorkspaceFile: (relativePath, content, append = false) => ipcRenderer.invoke('workspace:write-file', { relativePath, content, append }),
  runWorkspaceCommand: (command) => ipcRenderer.invoke('workspace:run-command', command),
  notify: (title, body) => ipcRenderer.invoke('notification:show', { title, body }),
  onExportRequest: (callback) => ipcRenderer.on('memory:export-request', callback),
})
