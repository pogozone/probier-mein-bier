# Probier mein Bier

Kleines MVP für Hobbybrauer: Bier einstellen, tauschen/abholen/verschicken, blind bewerten und aus strukturiertem Feedback lernen.

## Version 0.2

- MongoDB statt JSON-Datei
- Übersicht aller eingestellten Biere
- Abholort mit PLZ/Ort
- Abholung und/oder Versand pro Bier
- frei angebbare Versandkosten
- Angabe, was der Brauer im Austausch erwartet
- Anfrage „Will ich probieren“ mit gewünschter Übergabeart
- Interessent kann sein eigenes Tauschangebot mitsenden
- Anfrage annehmen oder ablehnen
- vereinfachtes BJCP-Review mit 50 Punkten
- Einzelreviews bleiben blind, bis der Interessent selbst bewertet hat
- eigene Biere können verfügbar/nicht verfügbar geschaltet werden

Bewertung: Aussehen 5, Aroma 10, Geschmack 20, Mundgefühl 5, Gesamteindruck 10 = 50 Punkte.

## Voraussetzungen

- Node.js 20 oder neuer
- laufende MongoDB

Standardmäßig erwartet die App MongoDB unter:

```text
mongodb://127.0.0.1:27017
```

Die Datenbank heißt:

```text
probier_mein_bier
```

Beides kann über Umgebungsvariablen geändert werden:

```bash
MONGODB_URI=mongodb://127.0.0.1:27017 \
MONGODB_DB=probier_mein_bier \
npm start
```

## Installation und Start

```bash
npm install
npm start
```

Dann öffnen:

```text
http://localhost:3411
```

Falls auch dieser Port belegt ist:

```bash
PORT=3412 npm start
```

## Demo-Daten

Beim ersten Start mit einer leeren Datenbank werden automatisch drei Demo-Brauer und drei Biere angelegt.

Der aktive Demo-Nutzer ist `Christian` (`u1`). Eine Anfrage für `Isar Lager` ist bereits angenommen. Unter **Meine Werkbank** kann deshalb sofort ein Blind-Review geschrieben werden.

Die Seed-Daten liegen in:

```text
data/seed.json
```

Bereits vorhandene MongoDB-Daten werden beim Start nicht überschrieben.

## Collections

```text
users
beers
requests
reviews
```

## Struktur

```text
probier-mein-bier/
├── data/
│   └── seed.json
├── public/
│   ├── app.js
│   ├── index.html
│   └── styles.css
├── database.js
├── package.json
├── README.md
└── server.js
```

## Konfiguration

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `3411` | HTTP-Port der App |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017` | MongoDB-Verbindung |
| `MONGODB_DB` | `probier_mein_bier` | Datenbankname |
| `CURRENT_USER_ID` | `u1` | aktiver Demo-Nutzer |

## Bewusst noch nicht enthalten

- Registrierung/Login
- vollständige Adresse öffentlich anzeigen
- Chat
- Zahlungsabwicklung
- Versandlabel/Tracking
- Bilderupload
- Entfernungssuche
- Review-Credits
- Bier-Versionierung

Der Schwerpunkt bleibt: **Bier einstellen → anfragen → übergeben → blind bewerten → Feedback sehen.**
