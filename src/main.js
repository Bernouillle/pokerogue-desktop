const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const log = require("electron-log/main");
const { START_URL, SCHEME, HOST, registerSchemePrivileges, registerGameProtocol, readBuildInfo } = require("./protocol");
const { backupDir, createBackup, restoreBackup } = require("./backup");
const { initUpdater, checkForUpdates } = require("./updater");

const SMOKE_TEST = process.argv.includes("--smoke-test");
const BACKUP_INTERVAL_MS = 10 * 60 * 1000;

if (SMOKE_TEST) {
  // Eigener, leerer Profilordner, damit der Test nie echte Spielstaende anfasst.
  app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "pokerogue-smoke-")));
}

// PokeRogue braucht WebGL. Manche aeltere Grafiktreiber stehen auf Chromiums Sperrliste;
// das Spiel liefe dort gar nicht, also Sperrliste ignorieren.
app.commandLine.appendSwitch("ignore-gpu-blocklist");
if (SMOKE_TEST) {
  // CI-Rechner haben keine GPU: Software-WebGL (SwiftShader) erlauben.
  app.commandLine.appendSwitch("enable-unsafe-swiftshader");
  app.commandLine.appendSwitch("use-angle", "swiftshader");
  app.commandLine.appendSwitch("mute-audio");
}

log.initialize();
registerSchemePrivileges();

/** @type {BrowserWindow | null} */
let mainWindow = null;

if (!SMOKE_TEST && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(start);
}

function createWindow({ show = true } = {}) {
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 640,
    minHeight: 400,
    show: false,
    backgroundColor: "#000000",
    title: "PokeRogue",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Links nach aussen (Wiki, Discord ...) im Standardbrowser oeffnen, nie in der App.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${SCHEME}://${HOST}/`)) {
      event.preventDefault();
      if (url.startsWith("https://") || url.startsWith("http://")) {
        shell.openExternal(url);
      }
    }
  });
  win.webContents.on("render-process-gone", (_e, details) => log.error("Renderer beendet", details));

  if (show) {
    win.once("ready-to-show", () => win.show());
  }
  win.loadURL(START_URL);
  return win;
}

function buildMenu() {
  const info = readBuildInfo();
  const template = [
    {
      label: "Spiel",
      submenu: [
        { label: "Neu laden", accelerator: "CmdOrCtrl+R", click: () => mainWindow?.webContents.reload() },
        { label: "Vollbild", accelerator: "F11", click: () => mainWindow?.setFullScreen(!mainWindow.isFullScreen()) },
        { type: "separator" },
        { label: "Beenden", role: "quit" },
      ],
    },
    {
      label: "Spielstand",
      submenu: [
        {
          label: "Jetzt sichern",
          click: async () => {
            const file = await createBackup(mainWindow, "manual");
            dialog.showMessageBox(mainWindow, {
              type: "info",
              message: file ? "Spielstand gesichert." : "Noch kein Spielstand vorhanden.",
              detail: file ?? "",
            });
          },
        },
        { label: "Sicherung wiederherstellen ...", click: () => restoreBackup(mainWindow) },
        { label: "Sicherungsordner oeffnen", click: () => shell.openPath(backupDir()) },
      ],
    },
    {
      label: "Hilfe",
      submenu: [
        { label: "Nach Updates suchen", click: () => checkForUpdates(true) },
        { label: "Entwicklertools", accelerator: "F12", click: () => mainWindow?.webContents.toggleDevTools() },
        { label: "Protokolldatei oeffnen", click: () => shell.openPath(log.transports.file.getFile().path) },
        { type: "separator" },
        {
          label: "Version",
          click: () =>
            dialog.showMessageBox(mainWindow, {
              type: "info",
              message: `PokeRogue Desktop ${app.getVersion()}`,
              detail: `PokeRogue ${info.pokerogueVersion ?? "?"} (${(info.pokerogueCommit ?? "").slice(0, 7)})`,
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function start() {
  try {
    registerGameProtocol();
  } catch (err) {
    log.error(err);
    dialog.showErrorBox("PokeRogue Desktop", String(err.message ?? err));
    app.exit(1);
    return;
  }

  // Schmale Bruecke fuer spaetere Bot-Logs aus dem Spielfenster.
  ipcMain.on("desktop:log", (_e, level, message) => {
    const fn = log[level] ?? log.info;
    fn(`[game] ${message}`);
  });

  if (SMOKE_TEST) {
    runSmokeTest();
    return;
  }

  buildMenu();
  mainWindow = createWindow();
  // Beim Schliessen einmal den Spielstand sichern, dann wirklich schliessen.
  let closeBackupDone = false;
  mainWindow.on("close", event => {
    if (closeBackupDone) return;
    event.preventDefault();
    closeBackupDone = true;
    const win = mainWindow;
    createBackup(win, "quit").finally(() => win && !win.isDestroyed() && win.close());
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  mainWindow.webContents.once("did-finish-load", () => {
    setTimeout(() => createBackup(mainWindow, "start"), 30_000);
  });
  setInterval(() => createBackup(mainWindow, "auto"), BACKUP_INTERVAL_MS);

  initUpdater(() => mainWindow);
  log.info(`PokeRogue Desktop ${app.getVersion()} gestartet`, readBuildInfo());
}


app.on("window-all-closed", () => app.quit());

// Rauchtest fuer CI: Spiel laden und pruefen, ob Phaser startet und die Kampfszene laeuft.
// Exit-Code 0 = bestanden. Ergebnis zusaetzlich in smoke-result.json.
function runSmokeTest() {
  const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 180_000);
  const startedAt = Date.now();
  const errors = [];
  const win = createWindow({ show: false });
  win.webContents.on("console-message", event => {
    if (event.level === "error") errors.push(event.message);
  });

  const finish = (ok, details) => {
    const result = { ok, seconds: Math.round((Date.now() - startedAt) / 1000), ...details, consoleErrors: errors.slice(0, 20) };
    const out = process.env.SMOKE_RESULT || path.join(process.cwd(), "smoke-result.json");
    fs.writeFileSync(out, JSON.stringify(result, null, 2));
    console.log(`SMOKE ${ok ? "PASS" : "FAIL"} ${JSON.stringify(result)}`);
    app.exit(ok ? 0 : 1);
  };

  const probe = async () => {
    try {
      const state = await win.webContents.executeJavaScript(
        `(() => {
          const g = globalThis.__pokerogue?.game;
          if (!g) return { hook: false };
          return {
            hook: true,
            booted: !!g.isBooted,
            renderer: g.renderer?.type,
            scenes: g.scene.getScenes(true).map(s => s.sys.settings.key),
          };
        })()`,
        true,
      );
      if (state.hook && state.booted && state.scenes.includes("battle")) {
        if (process.env.SMOKE_SCREENSHOT) {
          // Kurz warten, bis der Titelbildschirm gezeichnet ist, dann Bild fuer das CI-Protokoll.
          await new Promise(r => setTimeout(r, 5000));
          const image = await win.webContents.capturePage();
          fs.writeFileSync(process.env.SMOKE_SCREENSHOT, image.toPNG());
        }
        return finish(true, state);
      }
      if (Date.now() - startedAt > TIMEOUT_MS) {
        return finish(false, { reason: "timeout", ...state });
      }
    } catch (err) {
      if (Date.now() - startedAt > TIMEOUT_MS) {
        return finish(false, { reason: String(err) });
      }
    }
    setTimeout(probe, 1000);
  };
  win.webContents.once("did-finish-load", probe);
  win.webContents.once("did-fail-load", (_e, code, desc) => finish(false, { reason: `load failed ${code} ${desc}` }));
}
