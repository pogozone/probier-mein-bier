# Betrieb und API · 0.6.14

## Konfiguration

Für lokale Anpassungen .env.example als .env kopieren. Bereits gesetzte Prozessvariablen haben Vorrang. Im Container die Variablen zur Laufzeit über Platform übergeben. Die .env wird weder ins Image noch ins Review-Archiv übernommen.

| Variable | Lokal voreingestellt | Bedeutung |
| --- | --- | --- |
| PORT | 3411 | HTTP-Port von 1 bis 65535 |
| MONGODB_URI | mongodb://127.0.0.1:27017 | Im Container den erreichbaren MongoDB-Dienst verwenden. Das Manifest verwendet mongodb als Host. |
| MONGODB_DB | probier_mein_bier | Buchstaben, Ziffern, Unterstriche und Bindestriche, maximal 63 Zeichen |

[Anmeldung, Berechtigungsmatrix, Altprofil, SMTP und SeaSpider](ANMELDUNG.md)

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
| GET | /api/bootstrap?page=1 | marketIds in Seitenreihenfolge, hasNext, benötigte Biere und Profile, eigene und eingehende Anfragen sowie eigene sichtbare Bewertungen und eigene E-Mail-Adresse |
| POST | /api/beers | Neues Angebot mit name, style, postalCode, city und mindestens einer Übergabeart. recipeKey und styleTarget sind optional. |
| GET | /api/beers/{id} | Bier, sichtbare Bewertungen, sensory und für eigene Rezeptreihen history |
| PATCH | /api/beers/{id}/availability | Verfügbarkeit als boolesches Feld available |
| POST | /api/requests | beerId, handover mit pickup oder shipping, optional offer und message |
| PATCH | /api/requests/{id} | status mit declined, shipped, handed_over, cancelled, undo oder pickup_reply; Zeitstempel, Bestand und Benachrichtigung |
| POST | /api/reviews | requestId, appearance, aroma, flavor, mouthfeel, overall und optionale notes mit descriptors, faults und Freitexten |
| PATCH | /api/beers/{id} | Vollständiges eigenes Angebot bearbeiten |
| PATCH oder DELETE | /api/reviews/{id} | Eigene Bewertung ändern oder löschen |
| GET | /api/dashboard | Persönliche JSON-Auswertung mit SeaSpider |
| POST | /api/auth/pin und /api/auth/verify | E-Mail-Adresse als email, anschließend Code als pin |
| POST | /api/auth/sea und /api/auth/logout | SeaSpider starten oder lokal abmelden |
| GET | /api/auth/callback | OIDC-Rücksprung |

Schreibende Aufrufe erfordern den Header X-PMB mit Wert 1. Die Anwendung ermittelt alle Identitäten aus der Sitzung. Anmeldeaktionen liefern bei Erfolg 200. Ohne Anmeldung liefern geschützte Schreibzugriffe 401. Zu viele Anmeldeversuche führen zu 429.

Das Anlegen von Daten liefert bei Erfolg 201, Lesen und Aktualisieren 200. Fehler enthalten das JSON-Feld error. Ungültige Eingaben liefern 400, falscher Verkoster 403, fehlende Ressourcen meist 404, Konflikte 409 und zu große Anfragen 413 (Bier-Uploads: 15 MiB, andere Aufrufe: eine Million Byte).

## Aufbau und Grenzen

src/server.ts verwaltet HTTP und Lebenszyklus. src/config.ts wertet die Umgebung aus. src/http.ts übernimmt JSON und statische Dateien. src/routes.ts verteilt Anfragen, src/submissions.ts verarbeitet neue Einträge. src/database.ts verwaltet MongoDB und Indizes. src/catalog.ts erstellt die Ansichten. src/sensory.ts berechnet die Kennzahlen. Das Frontend bleibt in JavaScript und rendert die Sensorik in public/sensory.js.

Der Bootstrap-Vertrag hat sich geändert. Externe Clients müssen marketIds zur Auswahl der Regalkarten verwenden. reviews enthält die eigenen sichtbaren Bewertungen. Weitere Einzelbewertungen kommen aus der berechtigten Detailansicht. Die Werkbank, Rezeptreihen und Einzelbewertungen sind noch nicht paginiert. Vorhandene Anfragen ohne active bleiben über die fachliche Vorprüfung erfasst. Der partielle Index greift für neu angelegte aktive Anfragen. Es gibt keine automatische Zuordnung älterer Sude zu Rezeptreihen.

[Werkbank, Bildspeicherung und Update auf 0.6.8](WERKBANK-0.6.6.md)

## Ergänzungen 0.6.14

- GET /api/bootstrap unterstützt search (max. 80 Zeichen), available=1, page und workPage (1–500).
- GET /api/profile/export: eigener JSON-Datenexport (nur angemeldet).
- DELETE /api/profile: JSON confirmation="KONTO LÖSCHEN", frische Anmeldung (<10 min).
- GET/POST /api/blocks und DELETE /api/blocks/{userId}: personenbezogene Blockliste.
- POST /api/reports: targetType ("beer"/"user"), targetId, reason. GET/PATCH /api/admin/reports[/{id}]: offene Meldungen, Abschluss mit Begründung.
- API-Fehler enthalten error; 429 kann Retry-After liefern. Alle Schreibzugriffe benötigen X-PMB: 1 und JSON bei nichtleerem Body.
- TRUSTED_PROXY_IPS und REQUEST_CONTACT_RETENTION_DAYS: siehe [Sicherheit und Betrieb](security/BETRIEB.md).

## Ideen- und Wunschliste (0.6.20)

Die neue Collection `ideas` wird beim Start mitsamt dem Index
`{ownerId: 1, _id: -1}` automatisch eingerichtet. Keine Migration und keine
neue Umgebungsvariable notwendig.

| Route | Funktion / Berechtigung |
|---|---|
| `GET /api/ideas?after=<ObjectId>` | 25 Einträge pro Seite, Eigentümerfilter; bei bestehender SeaSpider-Admin-Sitzung alle Einträge mit Anzeigename und E-Mail |
| `POST /api/ideas` | Eigener Eintrag; Kategorie idea/wish, Titel bis 120, Beschreibung bis 3000 Zeichen, maximal 12 neue Einträge pro Stunde |
| `PATCH /api/ideas/:id` | Eigene Einträge bearbeiten; Admin darf fremde Einträge nicht ändern |
| `DELETE /api/ideas/:id` | Eigene Einträge löschen; Admin darf fremde Einträge nicht löschen |

Datenschutz: Texte bleiben privat (Eigentümer und Administratoren), keine
Veröffentlichung im Bierregal, kein Versand per E-Mail. Der Datenexport erfasst
eigene Einträge. Die Kontolöschung entfernt sie. Die Datenschutzerklärung
enthält den zusätzlichen Verarbeitungsvorgang weiterhin als Teil des
noch zu bestätigenden Rechtsentwurfs.
