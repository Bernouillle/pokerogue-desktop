// Laeuft isoliert vor dem Spiel. Gibt dem Spielfenster nur eine kleine, feste
// Schnittstelle (window.pokerogueDesktop); keine Node-Rechte im Spiel selbst.

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pokerogueDesktop", {
  isDesktop: true,
  log: (level, message) => ipcRenderer.send("desktop:log", String(level), String(message)),
  // Lerndaten des Autopiloten (Datei lerndaten.json im Autopilot-Ordner)
  autopilot: {
    loadMemory: () => ipcRenderer.invoke("autopilot:load-memory"),
    saveMemory: raw => ipcRenderer.invoke("autopilot:save-memory", String(raw)),
    // ab Autopilot 2.0: Netz und Zug-Speicher (nur feste Dateinamen im Autopilot-Ordner)
    loadFile: name => ipcRenderer.invoke("autopilot:load-file", String(name)),
    saveFile: (name, raw) => ipcRenderer.invoke("autopilot:save-file", String(name), String(raw)),
    syncNet: raw => ipcRenderer.invoke("autopilot:sync-net", String(raw)),
  },
});
