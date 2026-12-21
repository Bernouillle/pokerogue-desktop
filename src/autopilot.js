// Autopilot: laedt die austauschbare Datei autopilot.js in das Offline-Spielfenster und
// verwaltet die Lerndaten. Am Spiel selbst wird nichts veraendert.
//
// Dateien in %APPDATA%\PokeRogue Desktop\autopilot\:
//   autopilot.js    (optional) eigene/neuere Version des Autopiloten. Wird verwendet, wenn ihre
//                   @version mindestens so neu ist wie die mitgelieferte.
//   lerndaten.json  Lerngedaechtnis (bleibt bei Updates und beim Austausch der Datei erhalten)
//   lerndaten.bak.json  vorherige Fassung als Sicherheitskopie

const { app, dialog, ipcMain, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const log = require("electron-log/main");

const SCRIPT_NAME = "autopilot.js";
const MEMORY_NAME = "lerndaten.json";

function userDir() {
  const dir = path.join(app.getPath("userData"), "autopilot");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function bundledScriptPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "autopilot", SCRIPT_NAME)
    : path.join(app.getAppPath(), "autopilot", SCRIPT_NAME);
}

function userScriptPath() {
  return path.join(userDir(), SCRIPT_NAME);
}

/** Vom Start-Update heruntergeladene Fassung (getrennt von der eigenen Datei). */
function onlineScriptPath() {
  const dir = path.join(userDir(), "aktualisiert");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, SCRIPT_NAME);
}

function memoryPath() {
  return path.join(userDir(), MEMORY_NAME);
}

function readVersion(code) {
  const m = /@version\s+([0-9][0-9A-Za-z.+-]*)/.exec(code ?? "");
  return m ? m[1] : "0";
}

function compareVersions(a, b) {
  const pa = String(a).split(/[.+-]/).map(n => Number.parseInt(n, 10) || 0);
  const pb = String(b).split(/[.+-]/).map(n => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

function readScript(file, source) {
  if (!fs.existsSync(file)) return null;
  try {
    const code = fs.readFileSync(file, "utf8");
    return { code, version: readVersion(code), source, file };
  } catch (err) {
    log.warn(`Autopilot-Datei nicht lesbar: ${file}`, err);
    return null;
  }
}

/**
 * Welche Autopilot-Datei wird geladen? Die mit der hoechsten @version aus:
 * eigener Datei, automatisch heruntergeladener Datei und mitgelieferter Datei.
 * Bei gleicher Version gewinnt die eigene Datei, dann die heruntergeladene.
 */
function resolveScript() {
  const candidates = [
    readScript(userScriptPath(), "eigene Datei"),
    readScript(onlineScriptPath(), "aus dem Internet aktualisiert"),
    readScript(bundledScriptPath(), "mitgeliefert"),
  ].filter(Boolean);
  if (!candidates.length) log.warn("Keine Autopilot-Datei gefunden");
  let best = null;
  for (const c of candidates) if (!best || compareVersions(c.version, best.version) > 0) best = c;
  return best;
}

let current = null; // zuletzt geladene Datei
let wantRunning = false;

function info() {
  return current ? `${current.version} (${current.source})` : "nicht geladen";
}

async function inject(win, { start = false } = {}) {
  if (!win || win.isDestroyed()) return false;
  const script = resolveScript();
  if (!script) {
    dialog.showErrorBox("Autopilot", "Keine Autopilot-Datei gefunden.");
    return false;
  }
  try {
    // Erst laden, wenn das Spiel seinen Haken bereitgestellt hat.
    const ready = await waitForGame(win);
    if (!ready) {
      log.warn("Autopilot: Spiel nicht bereit");
      return false;
    }
    await win.webContents.executeJavaScript(`${script.code}\n;void 0;`, true);
    current = script;
    log.info(`Autopilot ${script.version} geladen (${script.source}: ${script.file})`);
    if (start) await win.webContents.executeJavaScript("window.__autopilot?.start()", true);
    return true;
  } catch (err) {
    log.error("Autopilot konnte nicht geladen werden", err);
    dialog.showMessageBox(win, {
      type: "error",
      message: "Autopilot konnte nicht geladen werden.",
      detail: `${script.file}\n\n${err.message ?? err}`,
    });
    return false;
  }
}

async function waitForGame(win, timeoutMs = 120_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (win.isDestroyed()) return false;
    try {
      const ok = await win.webContents.executeJavaScript(
        "!!globalThis.__pokerogue?.game?.scene?.getScene?.('battle')?.ui",
        true,
      );
      if (ok) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

async function isRunning(win) {
  if (!win || win.isDestroyed()) return false;
  try {
    return !!(await win.webContents.executeJavaScript("!!window.__autopilot?.running", true));
  } catch {
    return false;
  }
}

async function toggle(win) {
  if (!win || win.isDestroyed()) return;
  const loaded = await win.webContents.executeJavaScript("!!window.__autopilot", true).catch(() => false);
  if (!loaded) {
    wantRunning = true;
    await inject(win, { start: true });
    return;
  }
  const running = await isRunning(win);
  wantRunning = !running;
  await win.webContents.executeJavaScript(running ? "window.__autopilot.stop('von Hand')" : "window.__autopilot.start()", true);
}

/** Datei neu einlesen (z. B. nach Austausch) und, falls er lief, weiterlaufen lassen. */
async function reload(win) {
  const running = await isRunning(win);
  const ok = await inject(win, { start: running || wantRunning });
  if (ok && win && !win.isDestroyed()) {
    dialog.showMessageBox(win, { type: "info", message: `Autopilot ${info()} geladen.` });
  }
}

// Die Autopilot-Datei wird beim Start der App direkt von GitHub aktualisiert. Sie ist klein und
// braucht dafuer kein App-Update. Quelle ist der Hauptzweig des oeffentlichen Repos, aus dem auch
// die Releases gebaut werden.
const REMOTE_SCRIPT_URL = "https://raw.githubusercontent.com/Bernouillle/pokerogue-desktop/main/autopilot/autopilot.js";

/**
 * Neueste Autopilot-Datei holen. Ist sie neuer als die geladene, wird sie gespeichert und, wenn
 * ein Spielfenster offen ist, sofort eingesetzt (ein laufender Autopilot laeuft weiter).
 */
async function updateFromRemote(getWin) {
  try {
    const { net } = require("electron");
    const res = await net.fetch(`${REMOTE_SCRIPT_URL}?t=${Date.now()}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const code = await res.text();
    const version = readVersion(code);
    if (version === "0" || code.length > 5_000_000 || !code.includes("window.__autopilot")) {
      throw new Error("Datei sieht nicht wie der Autopilot aus");
    }
    const active = resolveScript();
    if (active && compareVersions(version, active.version) <= 0) {
      log.info(`Autopilot aktuell (${active.version}, online ${version})`);
      return false;
    }
    const file = onlineScriptPath();
    fs.writeFileSync(`${file}.tmp`, code);
    fs.renameSync(`${file}.tmp`, file);
    log.info(`Autopilot aktualisiert: ${active?.version ?? "-"} -> ${version}`);
    const win = getWin();
    if (win && !win.isDestroyed() && win.pokerogueMode === "offline") {
      const loaded = await win.webContents.executeJavaScript("!!window.__autopilot", true).catch(() => false);
      if (loaded) {
        const running = await isRunning(win);
        await inject(win, { start: running || wantRunning });
      }
    }
    return true;
  } catch (err) {
    log.warn("Autopilot-Update nicht moeglich", err?.message ?? err);
    return false;
  }
}

/** Fuer jedes (Neu-)Laden der Spielseite: Autopilot einsetzen und ggf. starten. */
function attach(win, { autostart }) {
  win.webContents.on("did-finish-load", () => {
    inject(win, { start: autostart() || wantRunning });
  });
  // F8 direkt an der Tastatur abfangen. Ein reines Menue-Kuerzel reicht nicht: Unter Windows
  // gehen Tasten zuerst an die Spielseite, und das Spiel verschluckt sie (preventDefault),
  // dann loest das Menue-Kuerzel nie aus.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.key !== "F8" || input.isAutoRepeat) return;
    if (input.control || input.alt || input.shift || input.meta) return;
    event.preventDefault();
    toggle(win);
  });
}

function readMemory() {
  try {
    return fs.readFileSync(memoryPath(), "utf8");
  } catch {
    return null;
  }
}

function writeMemory(raw) {
  JSON.parse(raw); // nur gueltiges JSON speichern
  const file = memoryPath();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, raw);
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(userDir(), "lerndaten.bak.json"));
  fs.renameSync(tmp, file);
}

function registerIpc() {
  ipcMain.handle("autopilot:load-memory", () => readMemory());
  ipcMain.handle("autopilot:save-memory", (_e, raw) => {
    if (typeof raw !== "string" || raw.length > 20_000_000) return false;
    try {
      writeMemory(raw);
      return true;
    } catch (err) {
      log.warn("Lerndaten nicht gespeichert", err);
      return false;
    }
  });
}

async function installOwnScript(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: "Autopilot-Datei auswaehlen",
    filters: [{ name: "Autopilot", extensions: ["js"] }],
    properties: ["openFile"],
  });
  if (canceled || !filePaths.length) return;
  const code = fs.readFileSync(filePaths[0], "utf8");
  if (!code.includes("__autopilot")) {
    dialog.showMessageBox(win, { type: "warning", message: "Das sieht nicht nach einer Autopilot-Datei aus." });
    return;
  }
  fs.copyFileSync(filePaths[0], userScriptPath());
  log.info(`Eigene Autopilot-Datei installiert: ${filePaths[0]} (${readVersion(code)})`);
  await reload(win);
}

async function restoreBundled(win) {
  if (fs.existsSync(userScriptPath())) {
    fs.renameSync(userScriptPath(), path.join(userDir(), `autopilot-alt-${Date.now()}.js`));
  }
  // Auch die heruntergeladene Fassung entfernen (beim naechsten Start wird erneut nach Updates gesucht)
  fs.rmSync(onlineScriptPath(), { force: true });
  await reload(win);
}

async function exportMemory(win) {
  const raw = readMemory();
  if (!raw) {
    dialog.showMessageBox(win, { type: "info", message: "Noch keine Lerndaten vorhanden." });
    return;
  }
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "Lerndaten exportieren",
    defaultPath: path.join(app.getPath("documents"), `autopilot-lerndaten-${new Date().toISOString().slice(0, 10)}.json`),
    filters: [{ name: "Lerndaten", extensions: ["json"] }],
  });
  if (!canceled && filePath) fs.writeFileSync(filePath, raw);
}

async function importMemory(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: "Lerndaten importieren",
    filters: [{ name: "Lerndaten", extensions: ["json"] }],
    properties: ["openFile"],
  });
  if (canceled || !filePaths.length) return;
  const raw = fs.readFileSync(filePaths[0], "utf8");
  try {
    writeMemory(raw);
  } catch {
    dialog.showMessageBox(win, { type: "error", message: "Die Datei enthaelt keine gueltigen Lerndaten." });
    return;
  }
  await win.webContents.executeJavaScript("window.__autopilot?.reloadMemory?.()", true).catch(() => {});
  dialog.showMessageBox(win, { type: "info", message: "Lerndaten importiert." });
}

async function resetMemory(win) {
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    buttons: ["Zuruecksetzen", "Abbrechen"],
    defaultId: 1,
    cancelId: 1,
    message: "Alles Gelernte loeschen?",
    detail: "Eine Kopie wird als lerndaten-alt-<Zeit>.json im Autopilot-Ordner behalten.",
  });
  if (response !== 0) return;
  if (fs.existsSync(memoryPath())) fs.renameSync(memoryPath(), path.join(userDir(), `lerndaten-alt-${Date.now()}.json`));
  await win.webContents.executeJavaScript("window.__autopilot?.reloadMemory?.()", true).catch(() => {});
}

async function showStatus(win) {
  let status = null;
  try {
    status = await win.webContents.executeJavaScript("window.__autopilot?.status?.()", true);
  } catch {}
  const detail = status
    ? [
        `Laeuft: ${status.running ? "ja" : "nein"}`,
        `Aktuelle Welle: ${status.wave || "-"}`,
        `Gespielte Runs: ${status.runs}`,
        `Beste Welle: ${status.bestWave}`,
        `Siege (Welle 200): ${status.wins}`,
        "",
        `Aktuelle Strategiewerte: ${JSON.stringify(status.params)}`,
        "",
        ...status.log.slice(-8),
      ].join("\n")
    : "Autopilot ist nicht geladen.";
  dialog.showMessageBox(win, { type: "info", message: `Autopilot ${info()}`, detail });
}

function menu(getWin, { autostart, setAutostart }) {
  const w = () => getWin();
  return {
    label: "Autopilot",
    submenu: [
      // F8 wird in attach() abgefangen; hier nur angezeigt, damit es nicht doppelt schaltet.
      { label: "Starten / Stoppen", accelerator: "F8", registerAccelerator: false, click: () => toggle(w()) },
      { label: "Status ...", click: () => showStatus(w()) },
      {
        label: "Beim Oeffnen automatisch starten",
        type: "checkbox",
        checked: autostart(),
        click: item => setAutostart(item.checked),
      },
      { type: "separator" },
      { label: "Autopilot-Datei neu laden", click: () => reload(w()) },
      { label: "Eigene Autopilot-Datei einsetzen ...", click: () => installOwnScript(w()) },
      { label: "Mitgelieferte Version verwenden", click: () => restoreBundled(w()) },
      { label: "Autopilot-Ordner oeffnen", click: () => shell.openPath(userDir()) },
      { type: "separator" },
      { label: "Lerndaten exportieren ...", click: () => exportMemory(w()) },
      { label: "Lerndaten importieren ...", click: () => importMemory(w()) },
      { label: "Lerndaten zuruecksetzen ...", click: () => resetMemory(w()) },
    ],
  };
}

module.exports = { attach, registerIpc, menu, toggle, userDir, resolveScript, info, updateFromRemote };
