# PokeRogue Desktop

[PokeRogue](https://github.com/pagefaultgames/pokerogue) als Windows-App (Electron), offline spielbar,
mit automatischen Updates fuer App und Spiel. Nur fuer den privaten Gebrauch.

## Installieren

1. Unter **Releases** die neueste `PokeRogue-Desktop-Setup-<version>.exe` herunterladen.
2. Ausfuehren. Windows zeigt beim ersten Mal eine SmartScreen-Warnung, weil der Installer nicht signiert ist:
   **Weitere Informationen > Trotzdem ausfuehren**.
3. Danach aktualisiert sich die App selbst.

## Wie Updates funktionieren

- Die GitHub Action [`release.yml`](.github/workflows/release.yml) prueft taeglich um 05:00 Uhr, ob PokeRogue
  (Branch `main`) eine neue Version hat. Wenn ja: Submodul aktualisieren, Spiel und App bauen, Rauchtest,
  Release veroeffentlichen.
- Jeder Push auf `main` erzeugt ebenfalls einen Release. Manuell: Actions > Release > *Run workflow*.
- Der Rauchtest startet die App ohne Fenster und prueft, dass Phaser startet und die Kampfszene laeuft.
  Schlaegt er fehl, wird nichts veroeffentlicht. Ergebnis und Screenshot liegen als Artefakt `smoke-test` am Lauf.
- Die App prueft beim Start und danach stuendlich auf neue Releases, laedt im Hintergrund und fragt dann nach
  einem Neustart. Vor jedem Update wird der Spielstand gesichert.

### Einmalig einrichten: Zugangsschluessel fuer Updates

Weil das Repo privat ist, braucht die App einen Nur-Lese-Schluessel, um Releases zu sehen.

1. GitHub > Settings > Developer settings > **Fine-grained personal access tokens** > *Generate new token*.
2. Repository access: *Only select repositories* > `pokerogue-desktop`.
3. Permissions: **Contents: Read-only** (sonst nichts). Ablaufdatum nach Wunsch.
4. Im Repo: Settings > Secrets and variables > Actions > *New repository secret*,
   Name `UPDATE_READ_TOKEN`, Wert = der Schluessel.
5. Actions > Release > *Run workflow*. Ab diesem Release funktionieren automatische Updates.

Ohne den Schluessel laeuft die App normal, sucht aber nicht nach Updates. Laeuft der Schluessel ab, einen neuen
anlegen, Secret ersetzen und die neue Version einmal von Hand installieren.

## Spielstaende

PokeRogue laeuft im offiziellen App-Modus (`.env.app`): kein Login, alles lokal im Browser-Speicher der App.

- Automatische Sicherungen beim Start, alle 10 Minuten, beim Beenden und vor Updates (die letzten 30 bleiben).
- Menue **Spielstand**: jetzt sichern, Sicherung wiederherstellen, Sicherungsordner oeffnen
  (`%APPDATA%\PokeRogue Desktop\backups`).
- Einen Spielstand von pokerogue.net uebernehmen: dort *Manage Data > Export Data*, hier *Manage Data > Import Data*.

## Entwickeln

Voraussetzungen: Node 24, Git. pnpm kommt ueber `corepack enable`.

```sh
git clone --recurse-submodules https://github.com/Bernouillle/pokerogue-desktop
cd pokerogue-desktop
npm install
npm run build:game   # baut PokeRogue nach pokerogue/dist (dauert beim ersten Mal)
npm start            # App starten
npm run smoke-test   # Rauchtest wie in CI
npm run dist         # Installer lokal nach release/ (nur unter Windows)
```

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `scripts/build-game.mjs` | Baut PokeRogue mit `vite build --mode app`, setzt den Haken `window.__pokerogue = { game }` |
| `src/main.js` | Fenster, Menue, Sicherungen, Rauchtest |
| `src/protocol.js` | Liefert das Spiel ueber `app://pokerogue/` aus |
| `src/updater.js` | Automatische Updates (electron-updater, GitHub Releases) |
| `src/backup.js` | Sicherung und Wiederherstellung der Spielstaende |
| `src/preload.js` | Schmale Schnittstelle `window.pokerogueDesktop` fuer einen spaeteren Bot |
| `pokerogue/` | Submodul: PokeRogue, Branch `main` |

Der Haken `window.__pokerogue.game` ist die laufende Phaser-Instanz. Darueber kann spaeter ein Bot die aktive
Szene lesen (`game.scene.getScene("battle")`).

## Lizenz

PokeRogue-Code steht unter AGPL-3.0, die Grafiken groesstenteils unter CC-BY-NC-SA-4.0; Pokemon ist eine Marke
von Nintendo, Game Freak und The Pokemon Company. Dieses Repo und seine Releases sind nur fuer den privaten
Gebrauch und werden nicht oeffentlich verteilt.
