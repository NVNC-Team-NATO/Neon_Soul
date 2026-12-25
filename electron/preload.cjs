const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, callback) {
  const listener = (_event, ...values) => callback(...values)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('neonSoulDesktop', {
  isElectron: true,
  openNoriFolder: () => ipcRenderer.invoke('nori:open-folder'),
  noriPage: (action, args) => ipcRenderer.invoke('nori:page', action, args),
  loadState: () => ipcRenderer.invoke('memory:load'),
  saveState: (state) => ipcRenderer.invoke('memory:save', state),
  exportState: (state) => ipcRenderer.invoke('memory:export', state),
  importState: () => ipcRenderer.invoke('memory:import'),
  chooseImage: () => ipcRenderer.invoke('file:choose-image'),
  chooseAudio: () => ipcRenderer.invoke('file:choose-audio'),
  chooseFolder: () => ipcRenderer.invoke('file:choose-folder'),
  getWorkspace: () => ipcRenderer.invoke('workspace:get'),
  setWorkspacePermissionMode: (mode) => ipcRenderer.invoke('workspace:set-permission-mode', mode),
  selectWorkspace: () => ipcRenderer.invoke('workspace:select'),
  listWorkspaceFiles: (relativePath) => ipcRenderer.invoke('workspace:list-files', relativePath),
  readWorkspaceFile: (relativePath) => ipcRenderer.invoke('workspace:read-file', relativePath),
  writeWorkspaceFile: (relativePath, content, append = false) => ipcRenderer.invoke('workspace:write-file', { relativePath, content, append }),
  runWorkspaceCommand: (command) => ipcRenderer.invoke('workspace:run-command', command),
  notify: (title, body) => ipcRenderer.invoke('notification:show', { title, body }),
  enterPetMode: () => ipcRenderer.invoke('pet:enter'),
  exitPetMode: () => ipcRenderer.invoke('pet:exit'),
  getPetState: () => ipcRenderer.invoke('pet:get-state'),
  setPetMousePassthrough: (ignore) => ipcRenderer.invoke('pet:set-mouse-passthrough', ignore),
  ...(process.platform === 'win32' ? { scanPetScreen: (locale) => ipcRenderer.invoke('pet:scan-screen', locale) } : {}),
  onPetStateChanged: (callback) => subscribe('pet:state', callback),
  onMemoryUpdated: (callback) => subscribe('memory:updated', callback),
  onExportRequest: (callback) => subscribe('memory:export-request', callback),
})
