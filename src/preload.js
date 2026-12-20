// Laeuft isoliert vor dem Spiel. Gibt dem Spielfenster nur eine kleine, feste
// Schnittstelle (window.pokerogueDesktop); keine Node-Rechte im Spiel selbst.

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pokerogueDesktop", {
  isDesktop: true,
  log: (level, message) => ipcRenderer.send("desktop:log", String(level), String(message)),
});
