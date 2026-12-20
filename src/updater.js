// Automatische Updates ueber GitHub Releases des privaten Repos (electron-updater).
// Prueft beim Start und danach stuendlich, laedt im Hintergrund und installiert
// beim naechsten Beenden oder nach Rueckfrage sofort. Vor der Installation wird
// der Spielstand gesichert.

const { app, dialog } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const log = require("electron-log/main");
const { autoUpdater } = require("electron-updater");
const { createBackup } = require("./backup");

const OWNER = "Bernouillle";
const REPO = "pokerogue-desktop";
const CHECK_INTERVAL_MS = 60 * 60 * 1000;

let getWindow = () => null;
let manualCheck = false;
let enabled = false;

function readToken() {
  try {
    const file = path.join(process.resourcesPath, "update-config.json");
    return JSON.parse(fs.readFileSync(file, "utf8")).token || "";
  } catch {
    return "";
  }
}

function initUpdater(windowGetter) {
  getWindow = windowGetter;
  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  if (!app.isPackaged) {
    log.info("Updater: Entwicklungsmodus, keine Updates.");
    return;
  }
  const token = readToken();
  if (!token) {
    log.warn("Updater: kein Zugangsschluessel (UPDATE_READ_TOKEN) eingebaut, Updates deaktiviert.");
    return;
  }
  autoUpdater.setFeedURL({ provider: "github", owner: OWNER, repo: REPO, private: true, token });
  enabled = true;

  autoUpdater.on("update-available", info => log.info(`Update verfuegbar: ${info.version}`));
  autoUpdater.on("update-not-available", () => {
    if (manualCheck) {
      manualCheck = false;
      dialog.showMessageBox(getWindow(), { type: "info", message: `Du hast die neueste Version (${app.getVersion()}).` });
    }
  });
  autoUpdater.on("error", err => {
    log.error("Updater-Fehler", err);
    if (manualCheck) {
      manualCheck = false;
      dialog.showMessageBox(getWindow(), { type: "error", message: "Update-Pruefung fehlgeschlagen.", detail: String(err) });
    }
  });
  autoUpdater.on("update-downloaded", async info => {
    manualCheck = false;
    const win = getWindow();
    await createBackup(win, "before-update");
    const { response } = await dialog.showMessageBox(win, {
      type: "info",
      buttons: ["Jetzt neu starten", "Spaeter"],
      defaultId: 0,
      cancelId: 1,
      message: `Version ${info.version} ist bereit.`,
      detail: "Dein Spielstand wurde gesichert. Ohne Neustart wird das Update beim naechsten Beenden installiert.",
    });
    if (response === 0) {
      autoUpdater.quitAndInstall();
    }
  });

  setTimeout(() => checkForUpdates(false), 10_000);
  setInterval(() => checkForUpdates(false), CHECK_INTERVAL_MS);
}

function checkForUpdates(manual = true) {
  if (!enabled) {
    if (manual) {
      dialog.showMessageBox(getWindow(), {
        type: "info",
        message: "Automatische Updates sind in diesem Build nicht aktiv.",
        detail: app.isPackaged ? "Es wurde kein Zugangsschluessel eingebaut." : "Entwicklungsmodus.",
      });
    }
    return;
  }
  manualCheck = manual;
  autoUpdater.checkForUpdates().catch(err => log.error("checkForUpdates", err));
}

module.exports = { initUpdater, checkForUpdates };
