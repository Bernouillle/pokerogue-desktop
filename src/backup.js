// Sicherungen der Spielstaende. PokeRogue speichert im App-Modus alles in localStorage;
// wir schreiben davon regelmaessig eine Kopie als JSON-Datei nach %APPDATA%/PokeRogue Desktop/backups.

const { app, dialog } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const log = require("electron-log/main");

const KEEP = 30;

function backupDir() {
  const dir = path.join(app.getPath("userData"), "backups");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function createBackup(win, reason = "auto") {
  if (!win || win.isDestroyed()) {
    return null;
  }
  try {
    const json = await win.webContents.executeJavaScript(
      "JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))",
      true,
    );
    const data = JSON.parse(json);
    if (Object.keys(data).length === 0) {
      return null;
    }
    const file = path.join(backupDir(), `save-${stamp()}-${reason}.json`);
    fs.writeFileSync(file, JSON.stringify({ createdAt: new Date().toISOString(), reason, localStorage: data }));
    prune();
    log.info(`Sicherung erstellt: ${file}`);
    return file;
  } catch (err) {
    log.warn("Sicherung fehlgeschlagen", err);
    return null;
  }
}

function prune() {
  const dir = backupDir();
  const files = fs
    .readdirSync(dir)
    .filter(f => f.startsWith("save-") && f.endsWith(".json"))
    .sort()
    .reverse();
  for (const old of files.slice(KEEP)) {
    fs.rmSync(path.join(dir, old), { force: true });
  }
}

/** Aktuellen Spielstand als Datei an einem frei gewaehlten Ort speichern. */
async function exportBackup(win) {
  if (!win || win.isDestroyed()) return;
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "Spielstand exportieren",
    defaultPath: path.join(app.getPath("documents"), `pokerogue-spielstand-${stamp()}.json`),
    filters: [{ name: "Spielstand", extensions: ["json"] }],
  });
  if (canceled || !filePath) return;
  const json = await win.webContents.executeJavaScript(
    "JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))",
    true,
  );
  fs.writeFileSync(filePath, JSON.stringify({ createdAt: new Date().toISOString(), reason: "export", localStorage: JSON.parse(json) }));
  log.info(`Spielstand exportiert: ${filePath}`);
}

async function restoreBackup(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: "Sicherung wiederherstellen",
    defaultPath: backupDir(),
    filters: [{ name: "Sicherung", extensions: ["json"] }],
    properties: ["openFile"],
  });
  if (canceled || filePaths.length === 0) {
    return;
  }
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    buttons: ["Wiederherstellen", "Abbrechen"],
    defaultId: 1,
    cancelId: 1,
    message: "Aktuellen Spielstand ersetzen?",
    detail: "Vorher wird automatisch eine Sicherung des jetzigen Stands angelegt.",
  });
  if (response !== 0) {
    return;
  }
  await createBackup(win, "before-restore");
  const content = JSON.parse(fs.readFileSync(filePaths[0], "utf8"));
  const data = content.localStorage ?? content;
  await win.webContents.executeJavaScript(
    `(() => { const d = ${JSON.stringify(JSON.stringify(data))}; localStorage.clear(); for (const [k, v] of Object.entries(JSON.parse(d))) localStorage.setItem(k, v); })()`,
    true,
  );
  log.info(`Sicherung wiederhergestellt: ${filePaths[0]}`);
  win.webContents.reloadIgnoringCache();
}

module.exports = { backupDir, createBackup, exportBackup, restoreBackup };
