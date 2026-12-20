const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("launcher", {
  choose: (mode, remember) => ipcRenderer.send("launcher:choose", mode === "online" ? "online" : "offline", !!remember),
  settings: () => ipcRenderer.invoke("launcher:settings"),
});
