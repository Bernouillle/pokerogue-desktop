// Baut PokeRogue (Submodul ./pokerogue) im offiziellen App-Modus (.env.app):
// kein Login, Spielstaende lokal. Ergebnis landet in pokerogue/dist und wird von
// electron-builder als resources/game in die App gepackt.
//
// Zusaetzlich wird fuer den Build ein kleiner Haken eingesetzt, der die laufende
// Phaser-Instanz als window.__pokerogue bereitstellt (fuer Rauchtest und spaeter den Bot).
// Die Aenderung am Submodul wird nach dem Build wieder zurueckgenommen.

import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const game = join(root, "pokerogue");
const dist = join(game, "dist");
const mainTs = join(game, "src", "main.ts");

const HOOK_ANCHOR = "  game.sound.pauseOnBlur = isMobile();";
const HOOK_LINE = "  (globalThis as any).__pokerogue = { game }; // pokerogue-desktop hook";

function run(cmd, cwd = root) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, stdio: "inherit", shell: true });
}

function removeSourceMaps(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      removeSourceMaps(full);
    } else if (entry.endsWith(".map")) {
      rmSync(full);
    }
  }
}

if (!existsSync(join(game, "package.json"))) {
  run("git submodule update --init --depth 1 pokerogue");
}
run("git submodule update --init --depth 1 --recursive", game);

run("pnpm install --frozen-lockfile --ignore-scripts", game);

const original = readFileSync(mainTs, "utf8");
if (!original.includes(HOOK_ANCHOR)) {
  throw new Error(
    `Haken-Stelle nicht gefunden in pokerogue/src/main.ts ("${HOOK_ANCHOR.trim()}"). ` +
      "PokeRogue hat den Spielstart geaendert, scripts/build-game.mjs muss angepasst werden.",
  );
}

try {
  if (!original.includes(HOOK_LINE)) {
    writeFileSync(mainTs, original.replace(HOOK_ANCHOR, `${HOOK_LINE}\n${HOOK_ANCHOR}`));
  }
  rmSync(dist, { recursive: true, force: true });
  run("pnpm exec vite build --mode app", game);
} finally {
  writeFileSync(mainTs, original);
}

removeSourceMaps(dist);

const pkg = JSON.parse(readFileSync(join(game, "package.json"), "utf8"));
const commit = execSync("git rev-parse HEAD", { cwd: game }).toString().trim();
writeFileSync(
  join(dist, "desktop-build.json"),
  JSON.stringify({ pokerogueVersion: pkg.version, pokerogueCommit: commit, builtAt: new Date().toISOString() }, null, 2),
);

mkdirSync(join(root, "build"), { recursive: true });
const logo = join(dist, "logo512.png");
if (existsSync(logo)) {
  copyFileSync(logo, join(root, "build", "icon.png"));
}

// Nur-Lese-Schluessel fuer Updates aus dem privaten Repo. Wird in CI aus dem
// Secret UPDATE_READ_TOKEN gesetzt; lokal bleibt er leer (dann keine Updates).
writeFileSync(
  join(root, "build", "update-config.json"),
  JSON.stringify({ token: process.env.UPDATE_READ_TOKEN || "" }),
);

console.log(`\nPokeRogue ${pkg.version} (${commit.slice(0, 7)}) gebaut nach pokerogue/dist`);
