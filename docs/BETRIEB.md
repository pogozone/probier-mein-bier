# Betrieb und API · 0.5.0

## Konfiguration

Für lokale Anpassungen .env.example als .env kopieren. Bereits gesetzte Prozessvariablen haben Vorrang. Im Container die Variablen zur Laufzeit über Platform übergeben. Die .env wird weder ins Image noch ins Review-Archiv übernommen.

| Variable | Lokal voreingestellt | Bedeutung |
| --- | --- | --- |
| PORT | 3411 | HTTP-Port von 1 bis 65535 |
| MONGODB_URI | mongodb://127.0.0.1:27017 | Im Container den erreichbaren MongoDB-Dienst verwenden. Das Manifest verwendet mongodb als Host. |
| MONGODB_DB | probier_mein_bier | Buchstaben, Ziffern, Unterstriche und Bindestriche, maximal 63 Zeichen |
| CURRENT_USER_ID | u1 | Festes Profil, bei Demodaten auch u2 und u3 |
| SEED_DEMO | true | Nur bei vier leeren Sammlungen Demodaten anlegen. Mit false müssen Profile separat vorhanden sein. |

Für eine zweite lokale Instanz in PowerShell im selben Projekt ein weiteres Terminal öffnen und nach dem Build ausführen.

```powershell
$env:CURRENT_USER_ID = "u2"
$env:PORT = "3412"
npm start
```

Beide Instanzen müssen dieselbe MongoDB verwenden. Nach Aktionen der anderen Person die Seite neu laden.

## Fehler eingrenzen

| Beobachtung | Prüfung |
| --- | --- |
| Keine HTTP-Verbindung | Prozess und Portfreigabe prüfen. Bei listen_failed mit EADDRINUSE ist der Port belegt. |
| GET /health/live liefert 200 | Der HTTP-Prozess antwortet. |
| GET /health/ready liefert 503 | MongoDB noch nicht initialisiert oder Ping fehlgeschlagen. Host, Netzwerk, Zugangsdaten und Indexrechte prüfen. Bei database_init_failed wiederholt der Server die Initialisierung nach fünf Sekunden. Code 18 steht für Anmeldefehler, 13 für fehlende Rechte und 11000 für doppelte Schlüssel. |
| GET /health/ready liefert 200 | Initialisierung abgeschlossen und Ping erfolgreich. |
| GET /api/bootstrap liefert 404 | Ausgerollte Version, Proxy-Pfad und Port prüfen. Platform muss das App-Präfix vor der Weiterleitung entfernen. Die externe Start-URL im Unterverzeichnis braucht einen abschließenden Schrägstrich. |
| Oberfläche lädt nach 503 nicht | Nach erfolgreicher Bereitschaftsprüfung Browser neu laden. |

Der Docker-Healthcheck verwendet /health/ready. Das Manifest setzt denselben Pfad. Die Laufzeitprotokolle geben Ereignis, Zeit, Port und gegebenenfalls Fehlerklasse und Code aus. Verbindungszeichenfolgen gehören nicht in Logs.

## HTTP-Schnittstelle

| Methode | Pfad | Ergebnis |
| --- | --- | --- |
| GET | /api/bootstrap?page=1 | marketIds in Seitenreihenfolge, hasNext, benötigte Biere und Profile, eigene und eingehende Anfragen sowie Referenzen eigener Bewertungen |
| POST | /api/beers | Neues Angebot mit ownerId, name, style, postalCode, city und mindestens einer Übergabeart. recipeKey und styleTarget sind optional. |
| GET | /api/beers/{id} | Bier, sichtbare Bewertungen, sensory und für eigene Rezeptreihen history |
| PATCH | /api/beers/{id}/availability | Verfügbarkeit als boolesches Feld available |
| POST | /api/requests | beerId, requesterId, handover mit pickup oder shipping, optional offer und message |
| PATCH | /api/requests/{id} | status mit accepted oder declined für eine offene Anfrage |
| POST | /api/reviews | requestId, reviewerId, appearance, aroma, flavor, mouthfeel, overall und optionale notes mit descriptors, faults und Freitexten |

POST liefert bei Erfolg 201, Lesen und Aktualisieren 200. Fehler enthalten das JSON-Feld error. Ungültige Eingaben liefern 400, falscher Verkoster 403, fehlende Ressourcen meist 404, Konflikte 409 und Anfragen über einer Million Byte 413.

## Aufbau und Grenzen

src/server.ts verwaltet HTTP und Lebenszyklus. src/config.ts wertet die Umgebung aus. src/http.ts übernimmt JSON und statische Dateien. src/routes.ts verteilt Anfragen, src/submissions.ts verarbeitet neue Einträge. src/database.ts verwaltet MongoDB und Indizes. src/catalog.ts erstellt die Ansichten. src/sensory.ts berechnet die Kennzahlen. Das Frontend bleibt in JavaScript und rendert die Sensorik in public/sensory.js.

Der Bootstrap-Vertrag hat sich geändert. Externe Clients müssen marketIds zur Auswahl der Regalkarten verwenden. reviews enthält dort nur Anfragereferenzen. Einzelbewertungen kommen aus der Detailansicht. Die Werkbank, Rezeptreihen und Einzelbewertungen sind noch nicht paginiert. Vorhandene Anfragen ohne active bleiben über die fachliche Vorprüfung erfasst. Der partielle Index greift für neu angelegte aktive Anfragen. Es gibt keine automatische Zuordnung älterer Sude zu Rezeptreihen.
