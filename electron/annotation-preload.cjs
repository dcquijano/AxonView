const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('axonAnnotations', {
  onShape: (callback) => ipcRenderer.on('annotation:shape', (_event, shape) => callback(shape)),
  onClear: (callback) => ipcRenderer.on('annotation:clear', () => callback()),
});
