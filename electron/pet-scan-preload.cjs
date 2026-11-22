const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('petScanOverlay', {
  frame: () => ipcRenderer.invoke('pet-scan:frame'),
  ready: () => ipcRenderer.invoke('pet-scan:ready'),
  finish: (selection) => ipcRenderer.invoke('pet-scan:finish', selection),
})
