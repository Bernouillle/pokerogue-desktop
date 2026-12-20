# PokeRogue Desktop

[PokeRogue](https://github.com/pagefaultgames/pokerogue) als Windows-App (Electron), offline spielbar,
mit automatischen Updates fuer App und Spiel. Inoffizielles Fanprojekt.

## Installieren

1. Unter **Releases** die neueste `PokeRogue-Desktop-Setup-<version>.exe` herunterladen.
2. Ausfuehren. Windows zeigt beim ersten Mal eine SmartScreen-Warnung, weil der Installer nicht signiert ist:
   **Weitere Informationen > Trotzdem ausfuehren**.
3. Danach aktualisiert sich die App selbst.

## Offline und Online

Beim Start fragt die App, wie du spielen willst. Mit "Auswahl merken" startet sie danach direkt; wechseln geht
jederzeit ueber **Spiel > Modus wechseln**.

| Modus | Spiel | Spielstand | Bot-Zugang |
| --- | --- | --- | --- |
| Offline | eingebauter Build, auch ohne Internet | lokal, mit automatischen Sicherungen | ja (`window.__pokerogue`) |
| Online | live von pokerogue.net, Anmeldung mit deinem Konto | auf dem pokerogue.net-Server | nein |

Online laeuft in einem eigenen Speicherbereich, Offline-Spielstaende werden davon nicht beruehrt.

## Wie Updates funktionieren

- Die GitHub Action [`release.yml`](.github/workflows/release.yml) prueft taeglich um 05:00 Uhr, ob PokeRogue
  (Branch `main`) eine neue Version hat. Wenn ja: Submodul aktualisieren, Spiel und App bauen, Rauchtest,
  Release veroeffentlichen.
- Jeder Push auf `main` erzeugt ebenfalls einen Release. Manuell: Actions > Release > *Run workflow*.
- Der Rauchtest startet die App ohne Fenster und prueft, dass Phaser startet und die Kampfszene laeuft.
  Schlaegt er fehl, wird nichts veroeffentlicht. Ergebnis und Screenshot liegen als Artefakt `smoke-test` am Lauf.
- Die App prueft **nur beim Oeffnen** auf ein neues Release, laedt es im Hintergrund und fragt dann nach einem
  Neustart (sonst wird beim Beenden installiert). Vor jedem Update wird der Spielstand gesichert.
- Die Releases sind oeffentlich, die App braucht dafuer keinen Token.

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

Der Code dieses Repos steht unter der [AGPL-3.0](LICENSE), wie PokeRogue selbst. Die Spielgrafiken stehen
groesstenteils unter CC-BY-NC-SA-4.0 (siehe PokeRogue-Repo); Pokemon ist eine Marke von Nintendo, Game Freak und
The Pokemon Company. Dies ist ein inoffizielles, nicht kommerzielles Projekt ohne Verbindung zu Pagefault Games.
