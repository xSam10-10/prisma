// Ponte segura entre a tela do PRISMA e o programa (atualização e, desde a 1.0.14, a janela:
// tela cheia do Big Picture e fechar o app).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('prismaDesktop', {
  checkUpdate: () => ipcRenderer.invoke('upd:check'),
  downloadUpdate: () => ipcRenderer.invoke('upd:download'),
  installUpdate: () => ipcRenderer.invoke('upd:install'),
  setFullScreen: (on) => ipcRenderer.invoke('win:fullscreen', !!on),
  onFullScreen: (cb) => {
    const h = (_e, on) => cb(!!on);
    ipcRenderer.on('win:fullscreen', h);
    return () => ipcRenderer.removeListener('win:fullscreen', h);
  },
  quit: () => ipcRenderer.invoke('win:quit'),
  onUpdate: (cb) => {
    const h = (_e, data) => cb(data);
    ipcRenderer.on('upd:event', h);
    return () => ipcRenderer.removeListener('upd:event', h);
  },
});
