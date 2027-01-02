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
| Offline | eingebauter Build, auch ohne Internet | lokal, mit automatischen Sicherungen | ja (Autopilot) |
| Online | live von pokerogue.net, Anmeldung mit deinem Konto | auf dem pokerogue.net-Server | nein |

Online laeuft in einem eigenen Speicherbereich, Offline-Spielstaende werden davon nicht beruehrt.

## Autopilot

Im **Offline-Modus** kann ein Autopilot den normalen Classic-Run selbststaendig spielen, mit dem Ziel Welle 200.
Am Spiel selbst wird dafuer nichts veraendert: Der Autopilot ist eine eigene Datei, die den Spielzustand liest und
dieselben Auswahlen trifft wie ein Mensch (Attacke, Wechsel, Belohnung, Starter, Speicherplatz ...).

- Menue **Autopilot > Starten / Stoppen** oder **F8**. Optional: *Beim Oeffnen automatisch starten*.
- Per Befehlszeile (auch wenn die App schon laeuft): `"PokeRogue Desktop.exe" --autopilot-start` bzw.
  `--autopilot-stop`. Laeuft die App schon, geht der Befehl an sie, ohne ein zweites Fenster zu oeffnen.
- Oben links zeigt eine kleine Anzeige Welle, Anzahl Runs, beste Welle und die letzten Entscheidungen.
- Ohne laufenden Run startet er selbst einen neuen Classic-Run, waehlt Starter und einen **freien** Speicherplatz.
  Sind alle 5 Plaetze belegt, haelt er an. Nach einer Niederlage beginnt er den naechsten Run, nach einem Sieg haelt er an.
- **Status ...** zeigt gespielte Runs, beste Welle und die aktuellen Strategiewerte.
- **Schnelldurchlauf**: Waehrend der Autopilot laeuft, spielt das Spiel etwa 4x schneller (Animationen aus, Ton aus,
  Ei-Schluepfen uebersprungen, Schadenszahlen und Einblendungen aus). Diese Einstellungen gelten nur zur Laufzeit und
  werden beim Stoppen zurueckgesetzt.

### Taktik

- **Hauptträger (Carry)**: Ein starker Starter fuehrt den Run, bekommt Sonderbonbons und Items und kaempft bevorzugt.
  Versagt er in dieser Rolle (faellt oft um, macht wenig Schaden), uebernimmt ein staerkeres Teammitglied; der alte
  bleibt im Team.
- **Typentabelle**: Schaden wird mit der Typwirkung des Spiels berechnet (sehr effektiv, nicht sehr effektiv, keine
  Wirkung). Das Starterteam wird so gewaehlt, dass es viele Typen sehr effektiv trifft, keine gemeinsame Schwaeche hat
  und Typen nicht doppelt vorkommen.
- **Items** werden nach ihrer Wirkung bewertet (Heilung nach fehlender KP, Typ-Verstaerker passend zur besten
  Attacke, Bonbons an den Hauptträger usw.).

### Gegner vorhersagen (ab 2.4)

Die Gegner-KI von PokeRogue folgt festen Regeln. Der Autopilot rechnet sie mit den Funktionen des Spiels nach:

- **Attackenwahl**: Kann eine Attacke unser Pokemon besiegen, nimmt die KI eine solche. Sonst bewertet sie jede
  Attacke (Nutzen, Typ-Effektivitaet, gleicher Typ) und nimmt meist die beste: Trainer und Bosse weichen nur zur
  naechsten aus, wenn die fast gleich gut ist, wilde Pokemon mit 3/8. Die **Gefahr** fuer unser Pokemon ist der
  daraus erwartete Schaden, mindestens aber der Schaden jeder Attacke, die mit 20 % oder mehr kommt (bis 2.3: immer
  die staerkste Attacke). Beim eigenen Wechsel trifft die gegen das aktive Pokemon gewaehlte Attacke den Einwechsler.
- **Gegnerwechsel**: Ein Trainer wechselt, wenn ein Reservist gegen unser aktives Pokemon mindestens 3-mal so gut
  dasteht (Boss-Trainer 2-mal, nach jedem Wechsel schwerer). Sagt die Rechnung einen Wechsel voraus, spielt der
  Autopilot gegen den Einwechsler: gratis wechseln, wenn wir gegen ihn schlecht stehen, sonst sicher boosten oder
  die beste Attacke gegen ihn.
- **Freier Wechsel**: Der Autopilot stellt den Kampfstil auf *Wechsel*. Zu Beginn wilder Kaempfe fragt das Spiel dann,
  ob gewechselt werden soll (der Gegner trifft dabei nicht). Gewechselt wird gegen Bosse, bei grosser Gefahr oder wenn
  unsere Attacken kaum wirken, und nur zu einem deutlich besseren Pokemon. Nach einem K.O. bei Trainern bietet diese
  Spielversion keinen freien Wechsel an; der Trainer schickt das Pokemon mit der besten Wertung gegen unser aktives.

### Rivalenkampf gegen Rayquaza (ab 2.5)

In Welle 145 und 195 hat die Rivalin als letztes Pokemon immer Rayquaza (Boss, Drache/Flug, 4-fach schwach gegen Eis,
2-fach gegen Gestein, Fee und Drache). Der Autopilot:

- schickt gegen Rayquaza das Pokemon mit dem meisten Schaden, das den ersten Treffer uebersteht, und nimmt den
  Haupttraeger heraus, wenn er gefaehrdet ist (hoechstens 2 solche Wechsel je Kampf, auch bei Rayquazas Einwechseln);
- wertet ab Welle 125 Eis- (x1,6), Gestein- und Feen-Attacken (x1,35) fuer andere Teammitglieder als den Haupttraeger
  hoeher, beim Lernen und bei TMs;
- nutzt gegen Trainer und Bosse keine Attacken, die 2-3 Runden festlegen (Wutanfall, Fuchtler, Blaettertanz), solange
  eine andere brauchbar trifft;
- laesst einen Notwechsel vor sicherem K.O. (Gefahr ab 1) nicht mehr vom Netz ueberstimmen (gilt in allen Kaempfen);
- protokolliert jeden Rivalenkampf mit beiden Teams ("Rivalenkampf W145: ...").

### Neues ausprobieren: versteckte Faehigkeit und Ei-Attacken (ab 2.6)

Hat ein Starter eine freigeschaltete versteckte Faehigkeit oder Ei-Attacken, probiert der Autopilot sie aus und
bewertet sie in den Lerndaten (`trials`): Jeder Run zaehlt mit den Wellen ueber oder unter dem Median der letzten
30 Runs, getrennt nach mit und ohne. Eine Neuerung laeuft mindestens 8 Runs, bevor sie verworfen werden kann. Danach
bleibt sie an, wenn sie nicht klar schlechter ist; verworfene Neuerungen werden in 15 % der Runs erneut probiert, und
bewaehrte bekommen gelegentlich einen Vergleichsrun ohne. Die Ei-Attacken baut er in das beste Moveset aus allen
Attacken ein, die die Starterauswahl anbietet (Staerke, gleicher Typ, Typvielfalt). Ab 2.8.1
gilt das auch fuer einen Run, der direkt nach dem App-Start beginnt.

### Starter-Lerndaten und Stabilitaet (ab 2.7)

- Starter und Anfuehrer werden aus den gespeicherten Runs berechnet, juengere Runs zaehlen mehr: Jeder Run davor
  zaehlt 0,95-mal so viel, nach 14 Runs also noch die Haelfte. Alte Runs schwaecherer Versionen verdraengen so nicht
  die aktuellen Ergebnisse.
- In der Ei-Maschine drueckt die Wachfunktion kein zusaetzliches "Zurueck" mehr (das liess das Spiel am Titel haengen).
- Die App versucht das Laden des Autopiloten nach einem Neuladen alle 30 s erneut und laedt nach 3 Fehlversuchen die
  Seite neu (hoechstens 5-mal), statt nach einem Versuch aufzugeben.
- Rivalenplan wechselt nie in einen sicheren K.O.; das Protokoll zeigt Namen statt Nummern.
- Startet das Spiel nach einem Neuladen der Seite nicht mehr, startet die App sich selbst neu (hoechstens einmal in
  20 Minuten) und danach den Bot, wenn er vorher lief. Neuladen der Seite hat das Spiel in solchen Faellen nie wieder
  in Gang gebracht, ein App-Neustart jedes Mal. Das Protokoll nennt dabei den Zustand der Seite und ihre letzten Fehler.

### Team verbessern (ab 2.8)

Auch mit sechs Pokemon faengt der Autopilot bis Welle 184 wilde Pokemon, wenn sie ein Teammitglied klar verbessern,
und laesst dafuer das Mitglied frei, dessen Austausch dem Team am meisten bringt:

- **Staerke**: Basiswerte im Verhaeltnis zum Level, bald anstehende Entwicklung, beste Attacke.
- **Typ-Abdeckung des ganzen Teams**: gegen jeden Typ eine sehr effektive Attacke, gegen jeden Angriffstyp jemand, der
  resistent ist. Mehrere Anfaellige ohne einen Resistenten gelten als offene Schwachstelle. Haeufige Boss-Typen zaehlen
  mehr, ab Welle 60 auch Drache und Gift (Rayquaza, Endynalos). Eine neue offene Schwachstelle ist nur erlaubt, wenn
  das neue Pokemon viel staerker ist.
- **Behalten**: Der Hauptträger und wer gerade kaempft werden nie getauscht. Getragene Items (gehen beim Freilassen
  verloren), Shinies und eigene Starter zaehlen zugunsten des bisherigen Mitglieds.

Beim Auffuellen freier Plaetze darf ein Pokemon etwas schwaecher sein, wenn es die Typ-Abdeckung verbessert. Auch neue
Arten und Shinies, die bei vollem Team gefangen werden, kommen ins Team, wenn sich der Tausch lohnt. Das Protokoll
meldet jeden Tausch ("Team-Tausch: ...").

### Karte und Biomwahl (ab 2.9)

Mit der Karte darf der Autopilot an Verzweigungen das naechste Biom waehlen, ohne sie lost das Spiel. Ihr Wert als
Belohnung haengt vom Team ab (2 bis 28 statt fest 2):

- **Luecken**: Wie gut schlaegt das Team Rayquaza (Welle 145), Mega-Rayquaza (195), Endynalos (200) und den Boss der
  Schurken-Organisation (115 und 165)? Es zaehlt, ob jemand sehr effektiv trifft und den Attacken standhaelt. Welche
  Organisation es ist, erkennt der Autopilot am ersten ihrer Trainer (Welle 35).
- **Biome**: Wie wahrscheinlich liefert ein Biom eine Art, die eine Luecke schliesst? Nahe Bosse zaehlen mehr. Die Tabelle
  `BIOMES` stammt aus den Spieldaten und muss angepasst werden, wenn PokeRogue seine Biome aendert.
- **Wert der Karte**: Vorteil des Waehlens gegenueber dem Losen ueber die naechsten Biome. Klein bei gut abgedecktem Team
  und kurz vor Welle 185, denn danach wird nicht mehr fuers Team gefangen.

Dazu kommt die Erfahrung, wie weit Runs nach einem Biom kamen (hoechstens 6 Punkte). Bis 2.8 war sie unter der Nummer
des Bioms gespeichert, wurde aber unter dem Namen gesucht, die Wahl war deshalb zufaellig. Die alten Zaehler werden nicht
uebernommen. Das Protokoll meldet "Biomwahl: ..." und "Karte angeboten: ...".

### Neuronales Netz fuer Kampfzuege (ab 2.0)

Ein kleines neuronales Netz (40 Eingaben, zwei versteckte Schichten mit 64 und 32 Neuronen, eine Ausgabe) bewertet
jeden moeglichen Kampfzug: jede Attacke auf jedes Ziel und jeden Wechsel. Der bestbewertete Zug wird gespielt.

- **Phase 1, abschauen**: Der Regel-Bot spielt, das Netz rechnet mit und lernt seine Wahl vorherzusagen und zugleich,
  was die Zuege eingebracht haben (Schaden, K.O., geschaffte Welle, verlorener Run).
- **Phase 2, selbst spielen**: Nach mindestens 3.000 gesehenen Zuegen und 80 % Uebereinstimmung uebernimmt das Netz
  ab dem naechsten Run. Etwa 5 % der Zuege probiert es bewusst anders aus. Faellt es ueber 30 Runs deutlich hinter
  den Regel-Bot zurueck (Median unter 70 %), geht es zurueck in Phase 1.
- Fangen, Training, Items, Laden, Starter, Ei-Maschine und Menues bleiben beim Regel-Bot.
- Gewichte: `netz.json`, letzte Zuege zum Weiterlernen: `netz-puffer.json` (beide im Autopilot-Ordner).
- Uebersicht mit Grafik: siehe Projekt-Dokumentation "Autopilot 2.0: Aufbau des Netzes".

### Training: mehrere Runs gleichzeitig

Menue **Autopilot > Training (mehrere Runs gleichzeitig)** startet 2 bis 8 unsichtbare Spielfenster (empfohlen: Anzahl
CPU-Kerne minus 1). Jedes Fenster spielt mit einer **Kopie** des Offline-Spielstands, der eigene Spielstand bleibt
unveraendert. Die Fenster laufen mit Zeitraffer x10, eigenen Lerndaten (`lerndaten-training-N.json`) und eigenem
Zug-Speicher, lernen aber alle in **dasselbe Netz** (`netz.json`; die App mittelt die Gewichte).

- *Trainingsstatus ...* zeigt Welle und Runs je Fenster sowie den Stand des Netzes.
- *Ein Trainingsfenster zeigen / verstecken* zum Zuschauen.
- *Training beenden*, oder einfach das Spielfenster schliessen.
- Start direkt per Verknuepfung: `"PokeRogue Desktop.exe" --training=4`.
- Fortschritt in den Trainingsfenstern (Shinies, Eier, Freischaltungen) bleibt in den Kopien und zaehlt nicht fuer den
  eigenen Spielstand.

### Bonbons ausgeben (ab 2.1)

Vor jeder Starterwahl gibt der Autopilot die Bonbons aller Starter aus, genau wie das Spielmenue *Bonbons verwenden*:

1. **Passiv** (zweite Faehigkeit) freischalten,
2. **Startkosten** zweimal senken,
3. danach nur noch **Eier derselben Art** kaufen, solange dieser Art noch Shiny-Formen fehlen (Shiny, bei Arten mit
   Varianten auch Variante 2 und 3). Diese Eier sind haeufiger Shiny (1/12, steigt mit jedem Ei; nach 11 Shiny-Eiern
   ist eine fehlende Variante garantiert) und schalten nebenbei Ei-Attacken und die versteckte Faehigkeit frei.

Hoechstens 99 Eier gleichzeitig (Grenze des Spiels). Gibt es noch kein Ei im Spielstand, kauft er das erste ueber das
Spielmenue selbst. *Status ...* zeigt, wie viel bisher gekauft wurde.

### Shinies sammeln

- **Ei-Maschine**: Vor jedem neuen Run loest der Autopilot alle Ei-Gutscheine in der **Shiny-Maschine** ein
  (Gold, Premium, Plus, dann normale; hoechstens 99 Eier). Die Eier schluepfen waehrend der Runs.
- **Shinies fangen**: Ein wildes Shiny (oder eine neue Shiny-Variante), das noch fehlt, wird mit dem besten Ball
  gefangen, auch bei vollem Team (es landet trotzdem im Pokedex).
- **Neue Arten fangen** (ab 2.3): Ein wildes Pokemon einer Art, die noch nie gefangen wurde, wird ebenfalls
  gefangen, auch bei vollem Team (dann nicht behalten, es landet trotzdem im Pokedex und in der Starterauswahl).
  Feste Regel: nur vor Welle 185, nicht bei Bossen, ohne Meisterball, hoechstens 3 Baelle je Welle und nur, solange
  das eigene Pokemon mindestens halbe KP hat und der naechste gegnerische Treffer hoechstens 60 % davon kostet.
- **Shiny-Starter**: Besessene Shinies werden als Starter eingesetzt (hoechste Variante). Shinies im Team erhoehen
  das Glueck und damit die Chance auf bessere Items.

### Dazulernen

Nach jedem Run wird ausgewertet, was funktioniert hat, und in `lerndaten.json` gespeichert:

- **Starter**: welche Starter in langen Runs dabei waren (bevorzugt diese, probiert aber auch Neues).
- **Belohnungen** (ab 2.2): wie viel weiter ein Run nach der Wahl eines Items kam als die letzten Runs, die dieselbe
  Welle erreicht hatten. Das verschiebt die festen Item-Regeln hoechstens um 10 Punkte. Bis 2.1 zaehlte die Endwelle
  des Runs; das liess Items der ersten Wellen (Traenke, Baelle, Beeren, EP-Teiler) schlecht aussehen, und der
  Autopilot liess die meisten Belohnungen liegen. Diese alten Item-Zaehler verwirft 2.2 beim ersten Laden.
- **Mystery Encounter** und **Biome**: welche Wahl sich bewaehrt hat.
- **Hauptträger** und **Boss-Typen**: welche Anfuehrer weit kamen und welche Typen Bosse und Trainer oft haben
  (haeufige Boss-Typen zaehlen bei der Teamwahl staerker).
- **Gefaehrliche Gegner**: Pokemon, die Runs beendet haben; gegen sie wird frueher gewechselt.
- **Strategiewerte** (wann wechseln, wann fangen, wann heilen, wann neu wuerfeln ...): jeder Run probiert leicht
  veraenderte Werte; was besser abschneidet, wird uebernommen.

Ausserdem waechst mit jedem gefangenen Pokemon die Auswahl an Startern.

### Austauschen und sichern

Alles liegt in `%APPDATA%\PokeRogue Desktop\autopilot\` (Menue *Autopilot-Ordner oeffnen*):

| Datei | Inhalt |
| --- | --- |
| `autopilot.js` | optional: eigene/neuere Version des Autopiloten |
| `lerndaten.json` | das Gelernte (plus `lerndaten.bak.json` als vorige Fassung) |
| `netz.json`, `netz-puffer.json` | Gewichte des Netzes und die letzten Kampfzuege (ab 2.0) |
| `lerndaten-training-N.json`, `netz-puffer-training-N.json` | Daten der Trainingsfenster |
| `aktualisiert\autopilot.js` | automatisch heruntergeladene neueste Version |

- **Neue Version einsetzen**: `autopilot.js` in den Ordner legen (oder *Eigene Autopilot-Datei einsetzen ...*), dann
  *Autopilot-Datei neu laden*. Geladen wird immer die Datei mit der hoechsten `@version` (Kopfzeile); bei
  Gleichstand die eigene. *Mitgelieferte Version verwenden* schaltet zurueck.
- **Automatisch aktuell**: Beim Start holt die App die neueste [`autopilot/autopilot.js`](autopilot/autopilot.js)
  aus diesem Repo (Branch `main`, wenige hundert KB), auch ohne App-Update. Ist sie neuer, wird sie sofort
  eingesetzt; ein laufender Autopilot laeuft weiter. Ohne Internet bleibt die vorhandene Version.
- **Lerndaten** exportieren, importieren oder zuruecksetzen ueber das Menue *Autopilot*.
- **Spielstaende** exportieren oder laden ueber das Menue *Spielstand* (siehe unten).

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
- Menue **Spielstand**: jetzt sichern, Spielstand als Datei exportieren, Sicherung oder exportierten Spielstand laden,
  Sicherungsordner oeffnen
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
| `src/preload.js` | Schmale Schnittstelle `window.pokerogueDesktop` (Log, Lerndaten) |
| `src/autopilot.js` | Laedt die Autopilot-Datei ins Spielfenster, Menue, Lerndaten, Netz zusammenfuehren |
| `src/training.js` | Trainingsmodus: mehrere unsichtbare Spielfenster mit kopiertem Spielstand |
| `autopilot/autopilot.js` | Der Autopilot selbst (eine austauschbare Datei) |
| `pokerogue/` | Submodul: PokeRogue, Branch `main` |

Der Haken `window.__pokerogue.game` ist die laufende Phaser-Instanz (eine Zeile, nur fuer den Zugriff, ohne
Spielaenderung). Darueber liest der Autopilot die aktive Szene (`game.scene.getScene("battle")`).

## Lizenz

Der Code dieses Repos steht unter der [AGPL-3.0](LICENSE), wie PokeRogue selbst. Die Spielgrafiken stehen
groesstenteils unter CC-BY-NC-SA-4.0 (siehe PokeRogue-Repo); Pokemon ist eine Marke von Nintendo, Game Freak und
The Pokemon Company. Dies ist ein inoffizielles, nicht kommerzielles Projekt ohne Verbindung zu Pagefault Games.
