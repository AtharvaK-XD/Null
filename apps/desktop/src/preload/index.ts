import { contextBridge, ipcRenderer } from 'electron';

/**
 * Minimal preload: forwards the core MessagePort into the page and exposes
 * a read-only platform flag. No Node APIs reach the renderer.
 */
ipcRenderer.on('null:port', (e) => {
  window.postMessage('null:port', '*', e.ports);
});

contextBridge.exposeInMainWorld('nullDesktop', {
  platform: process.platform,
  isElectron: true,
});
