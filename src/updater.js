// Automatische Updates ueber GitHub Releases (electron-updater).
// Geprueft wird nur einmal beim Oeffnen der App. Ein gefundenes Update wird im
// Hintergrund geladen und nach Rueckfrage sofort oder beim naechsten Beenden
// installiert. Vor der Installation wird der Spielstand gesichert.
// Ohne eingebauten Schluessel liest die App oeffentliche Releases (kein Token noetig).

const { app, dialog } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const log = require("electron-log/main");
const { autoUpdater } = require("electron-updater");
const { createBackup } = require("./backup");

const OWNER = "Bernouillle";
const REPO = "pokerogue-desktop";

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
  autoUpdater.setFeedURL(
    token
      ? { provider: "github", owner: OWNER, repo: REPO, private: true, token }
      : { provider: "github", owner: OWNER, repo: REPO },
  );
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

  // Nur beim Start pruefen, kein regelmaessiges Nachsehen waehrend des Spielens.
  setTimeout(() => checkForUpdates(false), 3_000);
}

function checkForUpdates(manual = true) {
  if (!enabled) {
    if (manual) {
      dialog.showMessageBox(getWindow(), {
        type: "info",
        message: "Automatische Updates sind in diesem Build nicht aktiv.",
        detail: "Entwicklungsmodus.",
      });
    }
    return;
  }
  manualCheck = manual;
  autoUpdater.checkForUpdates().catch(err => log.error("checkForUpdates", err));
}

module.exports = { initUpdater, checkForUpdates };
