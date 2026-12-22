# Kamerakarte fürs Wall Panel

Eine Kameraseite für Home Assistant, gebaut für ein Wall Panel (1280 × 1024, quer). Eine einzige Karte füllt die ganze Ansicht und beantwortet im Vorbeigehen: Ist alles ruhig, wer hat geklingelt, wo hat sich zuletzt etwas bewegt, sind die Türen zu.

![Vorschau mit Beispieldaten, hell](docs/vorschau.png)

![Vorschau mit Beispieldaten, dunkel, Tür offen](docs/vorschau-dunkel.png)

*Vorschau mit ausgedachten Beispieldaten; die Kamerabilder sind gezeichnete Platzhalter.*

Die Karte hat dasselbe Aussehen wie die anderen Wall-Panel-Karten (`ha-start2-card`, `ha-weather-card`, `ha-traffic-card` …): gleiche Farben, Schrift, Kartenecken und Überschriften, hell und dunkel, siehe [docs/design-system.md](docs/design-system.md). Sie ist fest auf 1280 × 1024 entworfen und skaliert sich als Ganzes auf die Fläche, die sie bekommt, ohne Rollbalken.

## Was die Karte zeigt

- **Kopfzeile:** „Alles ruhig“, „Bewegung Terrasse links“ oder „Terrassentür offen“, darunter die letzte Bewegung und das letzte Klingeln. Rechts ein Zeitstrahl für heute mit allen Bewegungen (orange) und Klingeln (violett) aus dem Verlauf von Home Assistant.
- **Hauptkamera groß und live**, z. B. die Haustür, mit eigenen Knöpfen (Nachtsicht, Tür öffnen …). Ein Knopf mit `hold: true` löst erst nach 1 Sekunde Gedrückthalten aus, damit nichts aus Versehen passiert.
- **Klingel und letzte Bewegung** in einer Karte mit zwei Reitern. Sie zeigt von selbst das jüngere Ereignis. Neben dem Schnappschuss stehen die zwei Klingelbilder davor; die merkt sich das Panel selbst, weil Home Assistant nur das neueste Bild behält.
- **Zwei weitere Kameras** live, mit Bewegungsmelder (der Rahmen leuchtet orange bei Bewegung) und Licht mit Schalter und Helligkeit.
- **Türen und Bewegung:** alle Melder mit Zustand und Uhrzeit, oder mit `house` eine **Hausansicht**: ein Bild vom eigenen Haus (z. B. aus einem 3D-Modell), darauf jeder Melder als Punkt an seiner Stelle. Bewegung pulsiert orange, Türen sind grün oder rot.
- **Vollbild:** Jede Kamera und jeder Kamerapunkt im Haus öffnet sich beim Antippen groß mit Ton. „Gegensprechen“ öffnet die Hauptkamera mit Mikrofon (braucht HTTPS). Das Vollbild schließt sich nach 1 Minute von selbst (`fullscreen_seconds`).

## Voraussetzung

Für Livebilder die Integration und Karte **[WebRTC Camera](https://github.com/AlexxIT/WebRTC)** (HACS). Ohne sie zeigt die Karte das MJPEG-Bild, das Home Assistant für Kamera-Entitäten liefert.

## Zugangsdaten gehören nicht in die Karte

Kameras mit RTSP-Adresse nicht mit Benutzer und Passwort in die Karte schreiben. Die Adresse gehört in die go2rtc-Konfiguration auf dem eigenen Home Assistant, in die Karte kommt nur der Name:

```yaml
# /config/go2rtc.yaml – bleibt auf deinem Home Assistant
streams:
  terrasse_links: rtsp://BENUTZER:PASSWORT@KAMERA-IP:554/Streaming/Channels/102
  terrasse_rechts: rtsp://BENUTZER:PASSWORT@KAMERA-IP:554/Streaming/Channels/102
```

Alternativ eine Kamera-Entität anlegen (z. B. über die Integration „Generic Camera“ oder die des Herstellers) und `camera:` eintragen.

## Einbau über HACS

1. HACS → Menü oben rechts → **Benutzerdefinierte Repositories**.
2. `https://github.com/renespeaker/ha-cam-card` eintragen, Typ **Dashboard**.
3. „ha-cam-card“ herunterladen und den Browser neu laden.

Ohne HACS: `dist/ha-cam-card.js` nach `/config/www/` kopieren und unter Einstellungen → Dashboards → Ressourcen als `/local/ha-cam-card.js` (JavaScript-Modul) eintragen.

## Ansicht anlegen

Die Karte braucht eine Ansicht vom Typ **Panel (eine Karte)**:

```yaml
type: panel
title: Kamera
path: cam
icon: mdi:video
cards:
  - type: custom:ha-cam-card
    theme: light            # light | dark | auto
    main:
      name: Haustür
      camera: camera.haustuer
      talk: true            # Knopf „Gegensprechen“
      buttons:
        - entity: button.tuerstation_nachtsicht
          name: Nachtsicht
          icon: mdi:weather-night
        - entity: button.tuerstation_oeffner
          name: Tür öffnen
          icon: mdi:lock-open-variant
          hold: true        # nur mit 1 s Halten
    doorbell:
      name: Klingel
      image: image.tuerstation_letztes_klingeln
      popup: true           # bei Klingeln die Haustür im Vollbild öffnen, auch aus jeder anderen Ansicht
      # navigate: false     # nur in der Kamera-Ansicht aufpoppen, nicht aus anderen Ansichten hinspringen
    fullscreen_seconds: 60  # Vollbild schließt nach 60 s von selbst (Standard)
    motion:
      name: Bewegung
      camera: camera.tuerstation_letzte_bewegung
      image: image.tuerstation_letzte_bewegung   # optional: Uhrzeit im Reiter aus dem Bild (genauer als die Kamera)
    cameras:
      - name: Terrasse links
        stream: terrasse_links             # Name aus go2rtc.yaml
        motion: binary_sensor.terrasse_links_bewegung
        light: light.terrasse_links
      - name: Terrasse rechts
        stream: terrasse_rechts
        motion: binary_sensor.terrasse_rechts_bewegung
        light: light.terrasse_rechts
    sensors:
      - entity: binary_sensor.terrasse_links_bewegung
        name: Terrasse links
      - entity: binary_sensor.terrasse_rechts_bewegung
        name: Terrasse rechts
      - entity: image.tuerstation_letzte_bewegung   # Bild-Entität: jedes neue Bild = Bewegung
        name: Haustür
      - entity: binary_sensor.terrassentuer
        name: Terrassentür
      - entity: binary_sensor.garagentor
        name: Garagentor
      - entity: binary_sensor.garage_bewegung
        name: Garage
```

Ohne `sensors` nimmt die Karte die Melder aus `cameras` und `motion`. Ob ein Melder Bewegung oder Tür ist, liest sie aus der Geräteklasse; mit `kind: motion | opening | event` lässt sich das festlegen.

## Hausansicht

Mit `house` ersetzt ein Bild vom eigenen Haus die Liste. Das Bild legst du nach `/config/www/` (es gehört nicht ins Repo). Am besten passt ein Bild im Format 1,15 : 1, z. B. 856 × 744 Pixel. Die Punkte stehen in Prozent der Bildbreite (`x`) und -höhe (`y`):

```yaml
    house:
      title: Haus · wo ist was los
      image: /local/haus-eg.png
      markers:
        - entity: binary_sensor.terrasse_links_bewegung
          pos: [20, 19]       # x, y in % des Bildes
          camera: 0          # antippen öffnet cameras[0] live
        - entity: binary_sensor.terrassentuer
          name: Terrassentür
          pos: [37, 23]       # x, y in % des Bildes
          label: right       # Beschriftung rechts statt unten (above, left, right)
        - entity: camera.haustuer
          pos: [55, 82]       # x, y in % des Bildes
          camera: main
```

Mehrere Ebenen gehen mit `floors`, die Karte zeigt dann Reiter:

```yaml
    house:
      floors:
        - name: EG
          image: /local/haus-eg.png
          markers: [...]
        - name: Außen
          image: /local/haus-aussen.png
          markers: [...]
```

Die Lage steht in `pos: [x, y]`, jeweils in Prozent von Breite und Höhe des Bildes. Schreib nicht `y:` als eigenen Schlüssel: Home Assistant liest `y` in YAML als „true“. Die Karte versteht das zwar trotzdem, `pos` ist aber eindeutig.

Ein Punkt auf einer Kamera- oder Bild-Entität (z. B. „letzte Bewegung“ einer Türstation) pulsiert zwei Minuten lang orange, nachdem sie ein neues Ereignis gemeldet hat (`recent_s` ändert die Dauer). So zählt auch eine Türstation, die vorne Bewegung erkennt, als Bewegungsmelder.

### Sichtkegel

Ein Punkt kann einen Sichtkegel bekommen. Er erscheint nur, solange der Melder Bewegung meldet, und verblasst vom Melder nach außen:

```yaml
        - entity: binary_sensor.terrasse_links_bewegung
          pos: [20, 19]       # x, y in % des Bildes
          cone:
            direction: -75   # Blickrichtung in Grad: 0 = rechts, 90 = unten, -90 = oben
            spread: 100      # Öffnungswinkel in Grad
            length: 13       # Reichweite in % der Bildbreite
```

`camera` kann `main`, `motion`, `ring` oder die Nummer einer Kamera aus `cameras` sein. Punkte ohne `camera` öffnen beim Antippen das Info-Fenster der Entität.

Eine komplette Ansicht fürs Wall Panel steht in [examples/wandpanel.yaml](examples/wandpanel.yaml).

## Weitere Einstellungen

| Schlüssel | Standard | Zweck |
|---|---|---|
| `theme` | `light` | `light`, `dark` oder `auto` (wie Home Assistant) |
| `timeline` | `true` | Zeitstrahl „Heute“ in der Kopfzeile |
| `hold_ms` | `1000` | Haltezeit für Knöpfe mit `hold: true` |
| `fullscreen_seconds` | `60` | Nach so vielen Sekunden schließt das Vollbild von selbst |
| `height` | Bildschirmhöhe | Höhe der Karte, z. B. `1024px` |
| `cameras[].camera` | – | Kamera-Entität statt oder zusätzlich zu `stream` (dient dann als Vorschaubild) |
| `cameras[].mode` / `media` | – | an die WebRTC-Karte durchgereicht, z. B. `mode: mse` |
| `main.buttons[].service` / `data` | passend zur Domain | eigener Dienst, z. B. `lock.unlock` |

## Entwicklung

```sh
npm test        # Logik prüfen
npm run build   # dist/ha-cam-card.js aus src/ erzeugen
node test/preview.mjs   # Vorschaubilder in docs/ (braucht Playwright, nach dem Build)
```

## Klingel in jeder Ansicht

Mit `doorbell.popup: true` springt das Gerät beim Klingeln aus jeder anderen Ansicht desselben Dashboards zur Kamera-Ansicht und öffnet dort die Haustür im Vollbild. Schließt das Vollbild (Knopf oder nach `fullscreen_seconds`), geht es zurück zur Ansicht von vorher.

- Das Gerät muss die Kamera-Ansicht einmal geöffnet haben, damit es sich die Ansicht und die Klingel-Entität merkt (im Browser-Speicher).
- Geräte, die gerade ein anderes Dashboard zeigen, springen nicht.
- Nach einem Neustart von Home Assistant zählt die neue Bildzeit nicht als Klingeln.
- Abschalten mit `doorbell.navigate: false`.

