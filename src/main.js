const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const log = require("electron-log/main");
const { START_URL, SCHEME, HOST, registerSchemePrivileges, registerGameProtocol, readBuildInfo } = require("./protocol");
const { backupDir, createBackup, exportBackup, restoreBackup } = require("./backup");
const { loadSettings, saveSettings } = require("./settings");
const { initUpdater, checkForUpdates } = require("./updater");
const autopilot = require("./autopilot");
const training = require("./training");

const SMOKE_TEST = process.argv.includes("--smoke-test");
const BACKUP_INTERVAL_MS = 10 * 60 * 1000;
// Optional: "PokeRogue Desktop.exe --training=4" startet direkt das Training mit 4 Fenstern
const TRAINING_ARG = (() => {
  const arg = process.argv.find(a => a.startsWith("--training"));
  if (!arg) return 0;
  const n = Number.parseInt(arg.split("=")[1] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 16) : -1;
})();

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
  app.on("second-instance", (_event, argv) => {
    // Steuerbefehl an die laufende App (z. B. "PokeRogue Desktop.exe --autopilot-start"): nicht nach vorn holen
    const cmd = autopilotCommand(argv);
    if (cmd) {
      if (mainWindow) autopilot.setRunning(mainWindow, cmd === "start");
      return;
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(start);
}

/** --autopilot-start / --autopilot-stop aus der Befehlszeile (Fernsteuerung, z. B. durch Claude). */
function autopilotCommand(argv) {
  if (argv.includes("--autopilot-start")) return "start";
  if (argv.includes("--autopilot-stop")) return "stop";
  return null;
}
if (autopilotCommand(process.argv) === "start") autopilot.wantStart();

const ONLINE_URL = "https://pokerogue.net/";
// Seiten, die im Online-Fenster selbst laufen duerfen (Spiel + Anmeldung). Alles andere oeffnet der Standardbrowser.
const ONLINE_HOSTS = ["pokerogue.net", "discord.com", "accounts.google.com", "google.com"];

function isOnlineHost(url) {
  try {
    const { protocol: proto, hostname } = new URL(url);
    return proto === "https:" && ONLINE_HOSTS.some(h => hostname === h || hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function isOfflineUrl(url) {
  return url.startsWith(`${SCHEME}://${HOST}/`);
}

function openExternal(url) {
  if (url.startsWith("https://") || url.startsWith("http://")) {
    shell.openExternal(url);
  }
}

/** @param {"offline" | "online"} mode */
function createWindow(mode = "offline", { show = true } = {}) {
  const online = mode === "online";
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 640,
    minHeight: 400,
    show: false,
    backgroundColor: "#000000",
    title: online ? "PokeRogue (Online)" : "PokeRogue (Offline)",
    autoHideMenuBar: true,
    webPreferences: {
      // Online: eigener Speicherbereich, kein Bot-Zugang. Offline: Bruecke fuer spaeteren Bot.
      preload: online ? undefined : path.join(__dirname, "preload.js"),
      partition: online ? "persist:online" : undefined,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.pokerogueMode = mode;
  const allowed = online ? isOnlineHost : isOfflineUrl;

  if (online) {
    // Manche Anmeldeseiten lehnen eingebettete Browser ab; daher ohne "Electron" im User-Agent.
    win.webContents.setUserAgent(win.webContents.getUserAgent().replace(/\s(Electron|pokerogue-desktop)\/\S+/g, ""));
  }
  win.on("page-title-updated", e => e.preventDefault());

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (online && isOnlineHost(url)) {
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    }
    openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!allowed(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });
  win.webContents.on("render-process-gone", (_e, details) => log.error("Renderer beendet", details));

  if (show) {
    win.once("ready-to-show", () => win.show());
  }
  win.loadURL(online ? ONLINE_URL : START_URL);
  return win;
}

/** @type {BrowserWindow | null} */
let launcherWindow = null;

function showLauncher() {
  if (launcherWindow && !launcherWindow.isDestroyed()) {
    launcherWindow.focus();
    return;
  }
  launcherWindow = new BrowserWindow({
    width: 560,
    height: 340,
    resizable: false,
    maximizable: false,
    title: "PokeRogue Desktop",
    backgroundColor: "#1f1b2e",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload-launcher.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  launcherWindow.setMenu(null);
  launcherWindow.once("ready-to-show", () => launcherWindow?.show());
  launcherWindow.on("closed", () => {
    launcherWindow = null;
  });
  launcherWindow.loadFile(path.join(__dirname, "launcher.html"));
}

function openGame(mode) {
  const previous = mainWindow;
  buildMenu(mode);
  mainWindow = createWindow(mode);
  const win = mainWindow;

  if (mode === "offline" && TRAINING_ARG && !training.isRunning()) {
    // Start mit --training=N: Trainingsfenster starten, sobald das Spiel geladen ist
    win.webContents.once("did-finish-load", () => {
      setTimeout(() => !win.isDestroyed() && training.start(win, TRAINING_ARG), 20_000);
    });
  }
  if (mode === "offline") {
    // Autopilot nach jedem Laden der Spielseite einsetzen (startet nur, wenn gewuenscht).
    autopilot.attach(win, { autostart: () => !!loadSettings().autopilotAutostart });
    // Beim Schliessen einmal den Spielstand sichern, dann wirklich schliessen.
    let closeBackupDone = false;
    win.on("close", event => {
      if (closeBackupDone) return;
      event.preventDefault();
      closeBackupDone = true;
      createBackup(win, "quit").finally(() => !win.isDestroyed() && win.close());
    });
    win.webContents.once("did-finish-load", () => {
      setTimeout(() => createBackup(win, "start"), 30_000);
    });
  }
  if (mode === "online") {
    win.webContents.on("did-fail-load", async (_e, code, desc, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3 = abgebrochen (z. B. Weiterleitung)
      log.warn(`Online-Laden fehlgeschlagen: ${code} ${desc} ${url}`);
      const { response } = await dialog.showMessageBox(win, {
        type: "warning",
        buttons: ["Erneut versuchen", "Offline spielen"],
        defaultId: 0,
        message: "pokerogue.net ist gerade nicht erreichbar.",
        detail: `${desc} (${code})`,
      });
      if (win.isDestroyed()) return;
      if (response === 0) win.loadURL(ONLINE_URL);
      else openGame("offline");
    });
  }
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
    // Trainingsfenster sind unsichtbar: ohne Spielfenster wuerden sie die App am Leben halten.
    if (!mainWindow && training.isRunning()) training.stop();
  });

  if (launcherWindow && !launcherWindow.isDestroyed()) launcherWindow.close();
  if (previous && !previous.isDestroyed()) previous.close();
  log.info(`Modus: ${mode}`);
}

function switchMode() {
  saveSettings({ remember: false });
  showLauncher();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
}

function buildMenu(mode) {
  const info = readBuildInfo();
  const offline = mode === "offline";
  const template = [
    {
      label: "Spiel",
      submenu: [
        { label: offline ? "Modus: Offline" : "Modus: Online", enabled: false },
        { label: "Modus wechseln ...", click: switchMode },
        { type: "separator" },
        { label: "Neu laden", accelerator: "CmdOrCtrl+R", click: () => mainWindow?.webContents.reload() },
        { label: "Vollbild", accelerator: "F11", click: () => mainWindow?.setFullScreen(!mainWindow.isFullScreen()) },
        { type: "separator" },
        { label: "Beenden", role: "quit" },
      ],
    },
    {
      label: "Spielstand",
      submenu: offline
        ? [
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
            { label: "Spielstand exportieren ...", click: () => exportBackup(mainWindow) },
            { label: "Sicherung / Spielstand laden ...", click: () => restoreBackup(mainWindow) },
            { label: "Sicherungsordner oeffnen", click: () => shell.openPath(backupDir()) },
          ]
        : [{ label: "Online liegt der Spielstand auf pokerogue.net", enabled: false }],
    },
    ...(offline
      ? [
          autopilot.menu(() => mainWindow, {
            autostart: () => !!loadSettings().autopilotAutostart,
            setAutostart: on => saveSettings({ autopilotAutostart: on }),
            extra: training.menuItems(() => mainWindow),
          }),
        ]
      : []),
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
              detail: `Offline-Spiel: PokeRogue ${info.pokerogueVersion ?? "?"} (${(info.pokerogueCommit ?? "").slice(0, 7)})\nOnline: immer die aktuelle Version von pokerogue.net`,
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

  autopilot.registerIpc();

  if (SMOKE_TEST) {
    runSmokeTest();
    return;
  }

  ipcMain.handle("launcher:settings", () => loadSettings());
  ipcMain.on("launcher:choose", (event, mode, remember) => {
    if (!launcherWindow || event.sender !== launcherWindow.webContents) return;
    saveSettings({ mode, remember });
    openGame(mode);
  });

  const settings = loadSettings();
  if (settings.remember && (settings.mode === "offline" || settings.mode === "online")) {
    openGame(settings.mode);
  } else {
    showLauncher();
  }

  setInterval(() => {
    if (mainWindow?.pokerogueMode === "offline") createBackup(mainWindow, "auto");
  }, BACKUP_INTERVAL_MS);

  initUpdater(() => mainWindow ?? launcherWindow);
  // Autopilot-Datei unabhaengig vom App-Update aktuell halten (klein, schnell)
  if (app.isPackaged) autopilot.updateFromRemote(() => mainWindow);
  log.info(`PokeRogue Desktop ${app.getVersion()} gestartet`, readBuildInfo());
}


app.on("window-all-closed", () => app.quit());

// Rauchtest fuer CI: Spiel laden und pruefen, ob Phaser startet und die Kampfszene laeuft.
// Exit-Code 0 = bestanden. Ergebnis zusaetzlich in smoke-result.json.
function runSmokeTest() {
  const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 180_000);
  const startedAt = Date.now();
  const errors = [];
  const win = createWindow("offline", { show: false });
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
        // Autopilot-Datei muss sich laden lassen (ohne ihn zu starten).
        const script = autopilot.resolveScript();
        await win.webContents.executeJavaScript(`${script.code}\n;void 0;`, true);
        state.autopilot = await win.webContents.executeJavaScript("window.__autopilot?.version ?? null", true);
        if (!state.autopilot) return finish(false, { reason: "autopilot not loaded", ...state });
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
