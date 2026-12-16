# Shift Perfect – Drag Race (Fast-Shift_J Studios)

Viertelmeilen-Drag-Race im Browser: perfekter Start am Christmas Tree, Launch-Drehzahl halten, perfekt schalten.
Reines HTML/CSS/JavaScript (ES-Module) mit Three.js vom CDN. Kein Build, kein Server-Backend, kein Konto.
Alles wird lokal im Browser gespeichert (`localStorage`, Schlüssel `fsj_shiftperfect_v1`).

## Dateien

```
shift-perfect/
├── index.html          Einstieg, Importmap (Three.js), HUD-Grundgerüst
├── css/style.css       Dark Mode, Liquid Glass, Bento-Grid, HUD, Timeslip
├── js/game.js          Spielschleife (fester Zeitschritt), Rennablauf, Eingabe, Auswertung
├── js/physics.js       Fahrphysik, Launch/Schalten, KI-Fahrer (ohne Abhängigkeiten)
├── js/cars.js          4 Autos, Tuning, 10 Gegner + Bonus, Daily-Seed
├── js/scene.js         Three.js-Szene, Automodelle, Partikel, Kamera
├── js/audio.js         Synthetischer WebAudio-Sound
├── js/ui.js            Menüs, Garage, Tuning-Diagramm, HUD, Timeslip
├── js/tutorial.js      Mehrseitiges Tutorial mit animierten Grafiken
├── js/storage.js       Versionierter Speicherstand, Ghost-Kompression, Daily-Serie
└── assets/             Icon, Thumbnail für die Spielkarte
```

## Lokal testen

ES-Module werden von Browsern bei `file://` blockiert. Deshalb einen einfachen statischen Server starten:

```bash
cd shift-perfect
python3 -m http.server 8000
```

Dann `http://localhost:8000` öffnen. (Beim Öffnen per Doppelklick erscheint ein Hinweis mit genau diesem Befehl.)

## Steuerung

| Eingabe | Aktion |
|---|---|
| Shift halten | Gas: Drehzahl vor dem Start ins grüne Launch-Fenster bringen |
| Leertaste oder ↑ | Bei Grün: Launch · im Rennen: hochschalten (LEDs blau = Perfect) |
| Esc / P | Pause |
| Enter / R / Leertaste | Nochmal (Ergebnis-Screen) |
| M | Ton an/aus |
| H | Tutorial (im Menü; auch über die Kachel „Tutorial“ oder das ? oben rechts) |
| Touch links | GAS halten |
| Touch rechts | LAUNCH / SCHALTEN |

## In Fast-Shift_J Studios einbinden (Cloudflare Pages)

Alle Pfade im Spiel sind relativ. Der Ordner funktioniert daher in jedem Unterverzeichnis.

**1. Dateien ablegen.** Den kompletten Ordner `shift-perfect/` in dein Pages-Projekt kopieren, z. B. nach
`/games/shift-perfect/`. Nach dem Deploy ist das Spiel erreichbar unter
`https://fast-shift-j.pages.dev/games/shift-perfect/`.

**2. Spielkarte auf der Plattform** (Bento-Kachel, passt zum Dark-/Glass-Design):

```html
<a class="game-card" href="/games/shift-perfect/" aria-label="Shift Perfect spielen">
  <img src="/games/shift-perfect/assets/thumbnail.jpg" alt="Shift Perfect – Drag Race bei Nacht"
       width="1200" height="630" loading="lazy">
  <div class="game-card__body">
    <span class="game-card__tag">Drag Race · 3D</span>
    <h3>Shift Perfect</h3>
    <p>Reaktionszeit, Launch, Shift-Lights – wer schaltet perfekt?</p>
  </div>
</a>
```

```css
.game-card { display:block; border-radius:22px; overflow:hidden; text-decoration:none; color:#f5f5f7;
  background:rgba(28,28,32,.55); backdrop-filter:blur(24px) saturate(170%);
  border:1px solid rgba(255,255,255,.09); transition:transform .25s, border-color .25s; }
.game-card:hover { transform:translateY(-3px); border-color:rgba(255,122,0,.55); }
.game-card img { display:block; width:100%; height:auto; aspect-ratio:1200/630; object-fit:cover; }
.game-card__body { padding:16px 18px 18px; }
.game-card__tag { font-size:.72rem; text-transform:uppercase; letter-spacing:.14em; color:#ffb066; font-weight:700; }
.game-card h3 { margin:6px 0 4px; font-size:1.3rem; }
.game-card p { margin:0; color:rgba(235,235,245,.6); font-size:.9rem; }
```

**3. Direkter Link / Thumbnail**
- Link: `/games/shift-perfect/` (bei Bedarf mit `target="_blank"` als Vollbild-Tab)
- Thumbnail (1200×630, auch als Social-Preview gesetzt): `/games/shift-perfect/assets/thumbnail.jpg`
- App-Icon: `/games/shift-perfect/assets/icon.svg` bzw. `icon-180.png`

**4. Optional: als iframe in eine Seite einbetten**

```html
<iframe src="/games/shift-perfect/" title="Shift Perfect"
        style="width:100%;aspect-ratio:16/9;border:0;border-radius:22px"
        allow="autoplay; fullscreen; gamepad" allowfullscreen></iframe>
```

Hinweis: Auf dem iPhone ist die eigene Seite (Link) besser als ein iframe, weil das Spiel dann den ganzen Bildschirm im Querformat nutzt.

**5. Optional: Caching für Cloudflare Pages.** Eine Datei `_headers` im Projekt-Root:

```
/games/shift-perfect/*
  Cache-Control: public, max-age=3600
/games/shift-perfect/assets/*
  Cache-Control: public, max-age=604800
```

## Speicherstand

- Schlüssel `fsj_shiftperfect_v1` mit Feld `version`. Ältere Stände werden beim Laden automatisch mit neuen Feldern ergänzt (Migration in `storage.js`).
- Ghosts werden als Delta-Array (Position in Dezimetern, alle 50 ms) gespeichert: ca. 1–2 KB pro Auto.
- „Fortschritt zurücksetzen“ in den Einstellungen löscht alles außer den Einstellungen.
