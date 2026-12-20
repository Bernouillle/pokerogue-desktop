// Automatische Updates ueber GitHub Releases (electron-updater).
// Geprueft wird nur einmal beim Oeffnen der App. Ein gefundenes Update wird im
// Hintergrund geladen und nach Rueckfrage sofort oder beim naechsten Beenden
// installiert. Vor der Installation wird der Spielstand gesichert.
// Waehrend des Downloads zeigen Taskleiste und Fenstertitel den Fortschritt;
// Fehler werden immer gemeldet, damit ein Update nie unbemerkt haengen bleibt.
// Die Releases sind oeffentlich, daher braucht die App keinen Token.

const { app, dialog } = require("electron");
const log = require("electron-log/main");
const { autoUpdater } = require("electron-updater");
const { createBackup } = require("./backup");

const OWNER = "Bernouillle";
const REPO = "pokerogue-desktop";

let getWindow = () => null;
let manualCheck = false;
let enabled = false;
let downloading = null; // Version, die gerade geladen wird

function setProgress(fraction, label) {
  const win = getWindow();
  if (!win || win.isDestroyed()) return;
  win.setProgressBar(fraction);
  const base = win.pokerogueMode === "online" ? "PokeRogue (Online)" : win.pokerogueMode === "offline" ? "PokeRogue (Offline)" : "PokeRogue Desktop";
  win.setTitle(label ? `${base} - ${label}` : base);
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
  autoUpdater.setFeedURL({ provider: "github", owner: OWNER, repo: REPO });
  enabled = true;

  autoUpdater.on("update-available", info => {
    log.info(`Update verfuegbar: ${info.version}`);
    downloading = info.version;
    setProgress(0.01, `Update ${info.version} wird geladen ...`);
  });
  autoUpdater.on("download-progress", p => {
    const pct = Math.floor(p.percent);
    setProgress(p.percent / 100, `Update ${downloading ?? ""} wird geladen: ${pct} %`);
  });
  autoUpdater.on("update-not-available", () => {
    if (manualCheck) {
      manualCheck = false;
      dialog.showMessageBox(getWindow(), { type: "info", message: `Du hast die neueste Version (${app.getVersion()}).` });
    }
  });
  autoUpdater.on("error", err => {
    log.error("Updater-Fehler", err);
    const wasDownloading = downloading;
    downloading = null;
    setProgress(-1, null);
    if (manualCheck || wasDownloading) {
      manualCheck = false;
      dialog.showMessageBox(getWindow(), {
        type: "error",
        message: wasDownloading ? `Update ${wasDownloading} konnte nicht geladen werden.` : "Update-Pruefung fehlgeschlagen.",
        detail: `${String(err)}\n\nDu kannst die neue Version auch von der Releases-Seite auf GitHub installieren.`,
      });
    }
  });
  autoUpdater.on("update-downloaded", async info => {
    manualCheck = false;
    downloading = null;
    setProgress(-1, null);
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
      log.info(`Installiere ${info.version} jetzt`);
      // isSilent=false (Installer sichtbar), isForceRunAfter=true (App danach wieder starten)
      autoUpdater.quitAndInstall(false, true);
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
