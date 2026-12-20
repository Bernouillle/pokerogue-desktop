// Kleine Einstellungsdatei in %APPDATA%/PokeRogue Desktop/settings.json

const { app } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const file = () => path.join(app.getPath("userData"), "settings.json");

function loadSettings() {
  try {
    return { mode: null, remember: false, ...JSON.parse(fs.readFileSync(file(), "utf8")) };
  } catch {
    return { mode: null, remember: false };
  }
}

function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(next, null, 2));
  return next;
}

module.exports = { loadSettings, saveSettings };
