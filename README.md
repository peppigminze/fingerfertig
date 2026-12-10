# fingerfertig

Ein lokales Party-Game für 2 bis 4 Personen an **einem** Gerät: Jede Person hat einen einzigen Knopf (eine eigene Taste oder ein Feld auf dem Touchscreen) und spielt damit acht blitzschnelle Mini-Duelle.

**Spielen:** https://peppigminze.github.io/fingerfertig/ (sobald GitHub Pages aktiviert ist, siehe unten)

Kein Konto, kein Server, keine externen Dateien. Läuft am Handy, Tablet, Laptop oder am Fernseher mit Tastatur.

## Spielen

```bash
python3 -m http.server 8080   # dann http://localhost:8080
```

1. **Spiel starten** → in der Lobby drückt jede Person eine eigene Taste (z. B. A, L, Leertaste, ↑) oder tippt unten auf ein Feld.
2. Runden (5 / 8 / 12) und Mini-Duelle auswählen, **Los geht's** (oder Enter).
3. Vor jedem Duell steht die Regel auf dem Bildschirm. Drücken alle ihren Knopf, startet der Countdown sofort.
4. Punkte: Der erste Platz bekommt so viele Punkte, wie es Gegner gibt, danach absteigend. Wer ausscheidet, bekommt nichts.

Ideal sind zwei Personen am Handy oder bis zu vier an Tablet oder Laptop.

## Die acht Mini-Duelle

| Duell | Worum es geht | Rekord |
|---|---|---|
| **Grün!** | Drücken, sobald der Kreis grün wird. Täuschungsfarben inklusive, Fehlstart = raus | schnellste Reaktion |
| **Zeitgefühl** | Die Uhr verschwindet nach 1,5 s. Genau nach 3–7 Sekunden drücken | kleinste Abweichung |
| **Raketenstart** | 30-mal so schnell wie möglich drücken | schnellster Start |
| **Ballon** | Aufpumpen, bis er gross ist, aber jeder Ballon platzt bei einer geheimen Grenze | grösster Ballon |
| **Zielscheibe** | Der Zeiger pendelt immer schneller, ein Versuch pro Person | genauester Treffer |
| **Schnapp!** | Drücken, wenn ein Symbol genau gleich ist wie das vorherige. Falsch kostet einen Punkt | schnellster Schnapp |
| **Zählen** | Nur die gesuchten Dinge zählen (ein Druck pro Ding), stumm und ohne Anzeige | Volltreffer gesamt |
| **Bombe** | Wer die Bombe hält, gibt sie weiter. Wann sie hochgeht, weiss niemand | längste Zündschnur |

## Fairness

- Gemessen wird mit dem Zeitstempel des Eingabe-Events (`event.timeStamp`), nicht mit dem nächsten Frame.
- Gedrückt gehaltene Tasten zählen nur einmal (`event.repeat` wird ignoriert).
- Bei „Grün!“ zählt der erste Frame, in dem Grün wirklich zu sehen ist. Es gibt bewusst keinen Startton, damit niemand auf den Countdown reagiert.
- Pause (Esc, Pause-Knopf, Tab-Wechsel oder Zurück-Geste) startet die laufende Runde danach neu.

## Steuerung

| | |
|---|---|
| Eigene Taste / eigenes Feld | dein Knopf für alle Duelle |
| Esc | Pause |
| Enter | in der Lobby: Spiel starten |

## Technik

- Vanilla JavaScript (ES-Module), Canvas 2D für die Bühne, DOM für Karten und Spielerfelder
- Jedes Duell (`js/games.js`) hat dieselbe Schnittstelle: `setup`, `press`, `update`, `draw`, `result`. Ein neues Duell ist ein neues Objekt in der Liste.
- Zufall mit Seed: Die Regel im Intro (z. B. „nach 6 Sekunden“) und das echte Spiel verwenden dieselben Zufallswerte.
- Ton per WebAudio-Synthese, jede Person hat eine eigene Tonhöhe
- Rekorde, Namen und Einstellungen in `localStorage` (Präfix `fingerfertig:`)
- Eigene Optik „Arcade-Party“: Nachtviolett mit Partylichtern, Sonnengelb und Pink, runde Schrift Fredoka für Logo, Überschriften und grosse Zahlen; Spielerfarben Wassermelone, Himmel, Mango und Limette
- `prefers-reduced-motion`: kein Wackeln, kein Konfetti

## Struktur

```
index.html        Bildschirme, Dialoge, Icons
css/base.css      Farbpalette (CSS-Variablen), Schriften, Bausteine
css/style.css     Layout, Spielerfelder, Karten
js/main.js        Lobby, Rundenablauf, Finale, Rekorde, Pause
js/games.js       die acht Mini-Duelle + Zeichenhilfen + Punktelogik
js/sfx.js         Klangdesign
js/audio.js       WebAudio-Synth
js/ui.js          DOM-Helfer, Dialoge, Toasts
js/store.js       Speicher
tests/            Logik-Tests: jedes Duell wird mit Bots für 2–4 Spieler durchgespielt
```

## Tests

```bash
npm test
```

Browser-Smoke-Test (spielt die wichtigsten Abläufe auf Desktop und Handy durch und schlägt bei Konsolenfehlern fehl):

```bash
npm i --no-save playwright && npx playwright install chromium
python3 -m http.server 8080 &
node tools/smoke.mjs http://localhost:8080/
```

Mit `?debug` in der URL stellt die Seite einen kleinen Test-Hook bereit (`window.__ff`), sonst ändert sich nichts.

## GitHub Pages

Einmalig unter **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`** aktivieren. Die Hub-Seite [peppigminze.com](https://peppigminze.com) findet das Projekt danach automatisch (Vorschaubild: `preview.png`).
