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

// Trainingsfenster (mehrere Runs gleichzeitig): webContents.id -> Fensternummer.
// Jedes Trainingsfenster hat eigene Lerndaten und einen eigenen Zug-Speicher; das Netz teilen sich alle.
const trainingWorkers = new Map();

function registerWorker(webContents, id) {
  trainingWorkers.set(webContents.id, id);
  webContents.once("destroyed", () => trainingWorkers.delete(webContents.id));
}

function workerOf(sender) {
  return sender ? trainingWorkers.get(sender.id) : undefined;
}

function memoryPath(sender) {
  const id = workerOf(sender);
  return path.join(userDir(), id ? `lerndaten-training-${id}.json` : MEMORY_NAME);
}

const NET_NAME = "netz.json";
const BUFFER_NAME = "netz-puffer.json";

/** Erlaubte Dateien fuer loadFile/saveFile (keine beliebigen Pfade aus dem Spielfenster). */
function netFilePath(name, sender) {
  if (name === NET_NAME) return path.join(userDir(), NET_NAME);
  if (name === BUFFER_NAME) {
    const id = workerOf(sender);
    return path.join(userDir(), id ? `netz-puffer-training-${id}.json` : BUFFER_NAME);
  }
  return null;
}

function writeAtomic(file, raw) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, raw);
  fs.renameSync(tmp, file);
}

/**
 * Netz aus einem Spiel- oder Trainingsfenster mit dem gespeicherten zusammenfuehren.
 * Hat seit dem letzten Abgleich niemand anders gespeichert, gilt das eingehende Netz.
 * Sonst werden die Gewichte gemittelt. Zaehler und Run-Ergebnisse werden addiert.
 */
function syncNet(raw) {
  const incoming = JSON.parse(raw);
  const file = path.join(userDir(), NET_NAME);
  let stored = null;
  try {
    stored = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {}
  const compatible =
    stored && stored.format === incoming.format && JSON.stringify(stored.sizes) === JSON.stringify(incoming.sizes);
  let merged;
  if (!compatible) {
    merged = { ...incoming, samples: incoming.samples ?? 0 };
  } else {
    merged = { ...stored };
    if (incoming.syncVersion === stored.syncVersion) {
      merged.layers = incoming.layers;
    } else {
      merged.layers = stored.layers.map((L, l) => ({
        W: L.W.map((w, i) => (w + incoming.layers[l].W[i]) / 2),
        b: L.b.map((w, i) => (w + incoming.layers[l].b[i]) / 2),
      }));
    }
    merged.samples = (stored.samples ?? 0) + (incoming.deltaSamples ?? 0);
    merged.agree = ((stored.agree ?? 0) + (incoming.agree ?? 0)) / 2;
    merged.trainedSince = Math.max(stored.trainedSince ?? 0, incoming.trainedSince ?? 0);
    // Phasenwechsel: wer mehr Wechsel kennt, ist neuer
    if ((incoming.switches?.length ?? 0) > (stored.switches?.length ?? 0)) {
      merged.mode = incoming.mode;
      merged.switches = incoming.switches;
      if (incoming.mode === "abschauen") merged.netWaves = [];
    }
    merged.ruleWaves = [...(merged.ruleWaves ?? [])];
    merged.netWaves = [...(merged.netWaves ?? [])];
    for (const r of incoming.newRuns ?? []) (r.net ? merged.netWaves : merged.ruleWaves).push(r.wave);
    merged.ruleWaves = merged.ruleWaves.slice(-60);
    merged.netWaves = merged.netWaves.slice(-60);
  }
  merged.syncVersion = (compatible ? stored.syncVersion ?? 0 : 0) + 1;
  merged.deltaSamples = 0;
  merged.newRuns = [];
  const out = JSON.stringify(merged);
  writeAtomic(file, out);
  return out;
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
/** Letzte Fehlermeldungen der Spielseite (fuer das Protokoll, wenn das Spiel nicht startet). */
const recentErrors = [];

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
      log.warn(`Autopilot: Spiel nicht bereit (${await gameState(win)})`);
      const errors = recentErrors.splice(0);
      if (errors.length) log.warn(`Autopilot: letzte Fehler der Spielseite: ${errors.join(" | ")}`);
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

/** Kurzer Zustand der Spielseite fuer das Protokoll, wenn das Spiel nicht bereit wird. */
async function gameState(win) {
  if (!win || win.isDestroyed()) return "Fenster weg";
  try {
    return await win.webContents.executeJavaScript(
      `(() => {
        const g = globalThis.__pokerogue?.game;
        const scenes = g?.scene?.getScenes?.(true)?.map(s => s.sys.settings.key).join(",") ?? "-";
        return "Seite " + document.readyState + ", Haken " + !!g + ", gestartet " + !!g?.isBooted + ", Szenen " + scenes;
      })()`,
      true,
    );
  } catch (err) {
    return `Seite antwortet nicht (${err?.message ?? err})`;
  }
}

/** Hat der Autopilot vor dem Neuladen gespielt? (Sein Merker bleibt liegen, solange er nicht neu geladen ist.) */
async function hadResumeFlag(win) {
  try {
    return !!(await win.webContents.executeJavaScript('!!sessionStorage.getItem("pokerogueAutopilotResume")', true));
  } catch {
    return false;
  }
}

/**
 * Letzter Ausweg, wenn das Spiel nach dem Neuladen der Seite nicht mehr startet: die ganze App neu
 * starten. Ein Neustart von Hand hat das bisher jedes Mal geloest, Neuladen der Seite nie (24.12.2026).
 * Hoechstens einmal in 20 Minuten, damit kein Endlos-Kreislauf entsteht.
 */
function relaunchApp(startBot) {
  const marker = path.join(app.getPath("userData"), "autopilot-neustart.json");
  let last = 0;
  try {
    last = JSON.parse(fs.readFileSync(marker, "utf8")).at ?? 0;
  } catch {}
  if (Date.now() - last < 20 * 60_000) {
    log.error("Autopilot: Spiel wurde nach einem App-Neustart erneut nicht bereit, bitte die App von Hand neu starten");
    return false;
  }
  try {
    fs.writeFileSync(marker, JSON.stringify({ at: Date.now() }));
  } catch {}
  const args = process.argv.slice(1).filter(a => a !== "--autopilot-start" && a !== "--autopilot-stop");
  if (startBot) args.push("--autopilot-start");
  log.warn(`Autopilot: Spiel startet nicht mehr, starte die App neu${startBot ? " und den Bot danach" : ""}`);
  app.relaunch({ args });
  app.exit(0);
  return true;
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

/**
 * Autopilot per Befehl starten oder stoppen (Befehlszeile "--autopilot-start" / "--autopilot-stop",
 * siehe main.js). Wie F8, aber ohne Umschalten: start startet nur, stop stoppt nur.
 */
async function setRunning(win, on) {
  wantRunning = on;
  if (!win || win.isDestroyed()) return;
  log.info(`Autopilot per Befehl ${on ? "starten" : "stoppen"}`);
  const loaded = await win.webContents.executeJavaScript("!!window.__autopilot", true).catch(() => false);
  if (!loaded) {
    if (on) await inject(win, { start: true });
    return;
  }
  await win.webContents
    .executeJavaScript(on ? "window.__autopilot.start()" : "window.__autopilot.stop('per Befehl')", true)
    .catch(err => log.warn("Autopilot-Befehl fehlgeschlagen", err?.message ?? err));
}

/** Beim App-Start mit "--autopilot-start": Autopilot starten, sobald das Spiel geladen ist. */
function wantStart() {
  wantRunning = true;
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

let loadToken = 0;
let pageReloads = 0;

/**
 * Autopilot einsetzen und, wenn das Spiel noch nicht bereit ist, weiter versuchen: alle 30 s erneut,
 * nach 3 Fehlversuchen die Seite neu laden (hoechstens 5-mal hintereinander). Bis 1.x gab die App nach
 * einem Versuch auf, dann stand der Autopilot bis zum naechsten Start still.
 */
async function injectWithRetry(win, startFn) {
  const token = ++loadToken;
  for (let attempt = 1; attempt <= 6; attempt++) {
    if (token !== loadToken || !win || win.isDestroyed()) return;
    const ok = await inject(win, { start: startFn() });
    if (ok) {
      pageReloads = 0;
      return;
    }
    if (token !== loadToken || win.isDestroyed()) return;
    if (attempt === 2 && pageReloads > 0) {
      // Die Seite wurde schon neu geladen (vom Autopilot oder hier) und das Spiel startet trotzdem nicht.
      if (relaunchApp(wantRunning || (await hadResumeFlag(win)))) return;
    }
    if (attempt === 2 && pageReloads === 0 && (await hadResumeFlag(win))) {
      // Der Autopilot hat die Seite selbst neu geladen, weil das Spiel hing: nicht noch einmal neu laden.
      if (relaunchApp(true)) return;
    }
    if (attempt === 3 && pageReloads < 5) {
      pageReloads++;
      log.warn(`Autopilot: Spiel nach ${attempt} Versuchen nicht bereit, lade die Seite neu (${pageReloads}/5)`);
      win.webContents.reload();
      return; // did-finish-load startet den naechsten Durchgang
    }
    log.warn(`Autopilot: neuer Ladeversuch in 30 s (Versuch ${attempt + 1})`);
    await new Promise(r => setTimeout(r, 30_000));
  }
  log.error("Autopilot: Spiel wurde nicht bereit, bitte die App neu starten");
}

/** Fuer jedes (Neu-)Laden der Spielseite: Autopilot einsetzen und ggf. starten. */
function attach(win, { autostart }) {
  // Fehler der Spielseite merken (nur die letzten), um sie zu melden, falls das Spiel nicht startet.
  win.webContents.on("console-message", event => {
    if (event.level !== "error") return;
    recentErrors.push(String(event.message).slice(0, 200));
    if (recentErrors.length > 5) recentErrors.shift();
  });
  win.webContents.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) log.warn(`Spielseite konnte nicht laden: ${code} ${desc} ${url}`);
  });
  win.webContents.on("did-finish-load", () => {
    injectWithRetry(win, () => autostart() || wantRunning);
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

function readMemory(sender) {
  try {
    return fs.readFileSync(memoryPath(sender), "utf8");
  } catch {
    return null;
  }
}

function writeMemory(raw, sender) {
  JSON.parse(raw); // nur gueltiges JSON speichern
  const file = memoryPath(sender);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, raw);
  if (fs.existsSync(file) && !workerOf(sender)) fs.copyFileSync(file, path.join(userDir(), "lerndaten.bak.json"));
  fs.renameSync(tmp, file);
}

function registerIpc() {
  ipcMain.handle("autopilot:load-memory", e => {
    const own = readMemory(e.sender);
    // Ein neues Trainingsfenster startet mit einer Kopie der normalen Lerndaten
    return own ?? (workerOf(e.sender) ? readMemory() : null);
  });
  ipcMain.handle("autopilot:load-file", (e, name) => {
    const file = netFilePath(name, e.sender);
    if (!file) return null;
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      // Trainingsfenster ohne eigenen Zug-Speicher: mit dem normalen anfangen
      if (name === BUFFER_NAME && workerOf(e.sender)) {
        try {
          return fs.readFileSync(path.join(userDir(), BUFFER_NAME), "utf8");
        } catch {}
      }
      return null;
    }
  });
  ipcMain.handle("autopilot:save-file", (e, name, raw) => {
    const file = netFilePath(name, e.sender);
    if (!file || typeof raw !== "string" || raw.length > 60_000_000) return false;
    try {
      JSON.parse(raw);
      writeAtomic(file, raw);
      return true;
    } catch (err) {
      log.warn(`${name} nicht gespeichert`, err);
      return false;
    }
  });
  ipcMain.handle("autopilot:sync-net", (_e, raw) => {
    if (typeof raw !== "string" || raw.length > 5_000_000) return null;
    try {
      return syncNet(raw);
    } catch (err) {
      log.warn("Netz nicht gespeichert", err);
      return null;
    }
  });
  ipcMain.handle("autopilot:save-memory", (e, raw) => {
    if (typeof raw !== "string" || raw.length > 20_000_000) return false;
    try {
      writeMemory(raw, e.sender);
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

function menu(getWin, { autostart, setAutostart, extra = [] }) {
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
      ...(extra.length ? [{ type: "separator" }, ...extra] : []),
    ],
  };
}

module.exports = { setRunning, wantStart, registerWorker, inject, waitForGame, attach, registerIpc, menu, toggle, userDir, resolveScript, info, updateFromRemote };
