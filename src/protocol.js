// Liefert den Offline-Build des Spiels ueber app://pokerogue/ aus.
// Ein eigenes Protokoll statt file:// sorgt fuer einen festen Ursprung (Origin),
// damit localStorage (Spielstaende) stabil bleibt und fetch() auf Spieldateien funktioniert.

const { app, net, protocol } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const SCHEME = "app";
const HOST = "pokerogue";
const START_URL = `${SCHEME}://${HOST}/index.html`;

function registerSchemePrivileges() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
    },
  ]);
}

function gameDir() {
  return app.isPackaged ? path.join(process.resourcesPath, "game") : path.join(app.getAppPath(), "pokerogue", "dist");
}

function registerGameProtocol() {
  const base = path.resolve(gameDir());
  if (!fs.existsSync(path.join(base, "index.html"))) {
    throw new Error(`Spieldateien fehlen in ${base}. Zuerst "npm run build:game" ausfuehren.`);
  }

  gameHandler = request => {
    const url = new URL(request.url);
    if (url.host !== HOST) {
      return new Response("Not found", { status: 404 });
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/" || rel === "") {
      rel = "/index.html";
    }
    const file = path.resolve(base, `.${rel}`);
    if (file !== base && !file.startsWith(base + path.sep)) {
      return new Response("Forbidden", { status: 403 });
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      return new Response("Not found", { status: 404 });
    }
    return net.fetch(pathToFileURL(file).toString());
  };
  protocol.handle(SCHEME, gameHandler);

  return base;
}

let gameHandler = null;

/** Spiel-Protokoll auch in einem eigenen Speicherbereich (z. B. Trainingsfenster) bereitstellen. */
function registerGameProtocolFor(ses) {
  if (!gameHandler) throw new Error("registerGameProtocol zuerst aufrufen");
  if (!ses.protocol.isProtocolHandled(SCHEME)) ses.protocol.handle(SCHEME, gameHandler);
}

function readBuildInfo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(gameDir(), "desktop-build.json"), "utf8"));
  } catch {
    return {};
  }
}

module.exports = {
  START_URL,
  SCHEME,
  HOST,
  registerSchemePrivileges,
  registerGameProtocol,
  registerGameProtocolFor,
  readBuildInfo,
};
