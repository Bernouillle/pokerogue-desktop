// Trainingsmodus: mehrere unsichtbare Spielfenster spielen gleichzeitig mit dem Autopiloten.
// Jedes Fenster hat einen eigenen Speicherbereich (persist:training-N) mit einer Kopie des
// eigenen Offline-Spielstands. Der echte Spielstand wird nie veraendert.
// Alle Fenster lernen in dasselbe Netz (netz.json), die App fuehrt die Gewichte zusammen.

const { BrowserWindow, dialog, session } = require("electron");
const os = require("node:os");
const path = require("node:path");
const log = require("electron-log/main");
const { START_URL, registerGameProtocolFor } = require("./protocol");
const autopilot = require("./autopilot");

const TIME_SCALE = 10;
/** @type {Map<number, BrowserWindow>} */
const workers = new Map();
let shown = null;

function suggestedCount() {
  const cores = os.cpus()?.length || 4;
  return Math.max(1, Math.min(8, cores - 1));
}

function isRunning() {
  return workers.size > 0;
}

/** Spielstand (localStorage) aus dem normalen Offline-Fenster lesen. */
async function readSave(sourceWin) {
  if (!sourceWin || sourceWin.isDestroyed()) return null;
  return sourceWin.webContents.executeJavaScript(
    `(() => {
      const out = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && !k.startsWith("pokerogueDesktopAutopilot")) out[k] = localStorage.getItem(k);
      }
      return JSON.stringify(out);
    })()`,
    true,
  );
}

function createWorker(id, saveJson) {
  const partition = `persist:training-${id}`;
  registerGameProtocolFor(session.fromPartition(partition));
  const win = new BrowserWindow({
    width: 640,
    height: 380,
    show: false,
    title: `PokeRogue Training ${id}`,
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      partition,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.on("page-title-updated", e => e.preventDefault());
  win.webContents.setAudioMuted(true);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(START_URL.replace("index.html", ""))) event.preventDefault();
  });
  win.webContents.on("render-process-gone", (_e, details) => {
    log.error(`Trainingsfenster ${id} abgestuerzt`, details);
    if (!win.isDestroyed() && workers.get(id) === win) setTimeout(() => !win.isDestroyed() && win.webContents.reload(), 5000);
  });
  autopilot.registerWorker(win.webContents, id);

  let seeded = false;
  win.webContents.on("did-finish-load", async () => {
    try {
      if (!seeded) {
        // Erst den Spielstand hineinkopieren, dann neu laden, damit das Spiel ihn beim Start liest.
        seeded = true;
        await win.webContents.executeJavaScript(
          `(() => { const d = ${JSON.stringify(saveJson)}; localStorage.clear(); for (const [k, v] of Object.entries(d)) localStorage.setItem(k, v); })()`,
          true,
        );
        win.webContents.reload();
        return;
      }
      const ok = await autopilot.inject(win, { start: false });
      if (!ok || win.isDestroyed()) return;
      await win.webContents.executeJavaScript(
        `window.__autopilot.setTraining(${id}, { timeScale: ${TIME_SCALE} }); window.__autopilot.start();`,
        true,
      );
    } catch (err) {
      log.warn(`Trainingsfenster ${id}: Start fehlgeschlagen`, err);
    }
  });
  win.on("closed", () => {
    if (workers.get(id) === win) workers.delete(id);
    if (shown === win) shown = null;
  });
  win.loadURL(START_URL);
  workers.set(id, win);
  return win;
}

async function start(sourceWin, count = suggestedCount()) {
  if (isRunning()) return;
  if (!(count > 0)) count = suggestedCount();
  let saveJson;
  try {
    saveJson = await readSave(sourceWin);
  } catch (err) {
    log.warn("Spielstand fuer das Training nicht lesbar", err);
  }
  if (!saveJson || saveJson === "{}") {
    dialog.showMessageBox(sourceWin, {
      type: "warning",
      message: "Kein Offline-Spielstand gefunden.",
      detail: "Das Training braucht einen Offline-Spielstand mit freigeschalteten Startern. Bitte zuerst im Offline-Modus spielen.",
    });
    return;
  }
  log.info(`Training startet mit ${count} Fenstern`);
  for (let i = 1; i <= count; i++) {
    createWorker(i, saveJson);
    await new Promise(r => setTimeout(r, 1500)); // Fenster nacheinander starten (Ladezeit)
  }
}

async function stop() {
  const list = [...workers.values()];
  await Promise.all(
    list.map(w =>
      w.isDestroyed()
        ? null
        : Promise.race([
            w.webContents.executeJavaScript("window.__autopilot?.stop('Training beendet')", true).catch(() => {}),
            new Promise(r => setTimeout(r, 3000)),
          ]),
    ),
  );
  for (const w of list) if (!w.isDestroyed()) w.destroy();
  workers.clear();
  shown = null;
  log.info("Training beendet");
}

async function status() {
  const rows = [];
  let net = null;
  for (const [id, w] of workers) {
    let st = null;
    try {
      st = await w.webContents.executeJavaScript("window.__autopilot?.status?.()", true);
    } catch {}
    if (st?.net) net = st.net;
    rows.push(
      st
        ? `Fenster ${id}: ${st.running ? "laeuft" : "steht"}, Welle ${st.wave || "-"}, ${st.runs} Runs, beste Welle ${st.bestWave}`
        : `Fenster ${id}: laedt ...`,
    );
  }
  return { rows, net };
}

async function showStatus(parent) {
  if (!isRunning()) {
    dialog.showMessageBox(parent, { type: "info", message: "Das Training laeuft nicht." });
    return;
  }
  const { rows, net } = await status();
  const median = a => (a?.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : "-");
  const netLines = net
    ? [
        "",
        `Netz: ${net.mode === "selbst" ? "spielt selbst" : "schaut beim Regel-Bot ab"}`,
        `Gesehene Zuege: ${net.samples}, Uebereinstimmung mit Regel-Bot: ${net.agree} %`,
        `Median Welle Regel-Bot: ${median(net.ruleWaves)}, Netz: ${median(net.netWaves)}`,
      ]
    : [];
  dialog.showMessageBox(parent, {
    type: "info",
    message: `Training mit ${workers.size} Fenstern`,
    detail: [...rows, ...netLines].join("\n"),
  });
}

/** Ein Trainingsfenster sichtbar machen (zum Zuschauen) bzw. wieder verstecken. */
function toggleShow() {
  if (shown && !shown.isDestroyed()) {
    shown.hide();
    shown = null;
    return;
  }
  const first = workers.values().next().value;
  if (first && !first.isDestroyed()) {
    first.show();
    shown = first;
  }
}

function menuItems(getWin) {
  const counts = [...new Set([2, 4, suggestedCount(), 6, 8])].sort((a, b) => a - b);
  return [
    {
      label: "Training (mehrere Runs gleichzeitig)",
      submenu: [
        ...counts.map(n => ({
          label: `Starten mit ${n} Fenstern${n === suggestedCount() ? " (empfohlen)" : ""}`,
          click: () => start(getWin(), n),
        })),
        { type: "separator" },
        { label: "Trainingsstatus ...", click: () => showStatus(getWin()) },
        { label: "Ein Trainingsfenster zeigen / verstecken", click: toggleShow },
        { label: "Training beenden", click: () => stop() },
      ],
    },
  ];
}

module.exports = { start, stop, status, isRunning, menuItems, suggestedCount };
