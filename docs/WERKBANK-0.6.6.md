# Werkbank und Bilder · aktualisiert für 0.6.7

- **Meine Biere:** Angebot bearbeiten, Verfügbarkeit unabhängig von Sichtbarkeit ändern, verbergen/einblenden, erhaltene Bewertungen lesen, endgültig löschen. Beim Löschen entfallen auch Bilder, Bewertungen und Anfragen.
- **Meine Bewertungen:** eigene sichtbare Bewertungen lesen, bearbeiten, löschen. E-Mail-Konten sehen weiterhin keine fremden Bewertungen für fremde Biere.
- **Meine Anfragen:** Status sowie Bewertungen versandter oder übergebener Biere.
- **Anfragen an mich:** Anfragen bleiben sichtbar. Offene Anfragen können abgelehnt (mit optionaler Nachricht), als verschickt oder als übergeben markiert werden. Der SMTP-Relay versendet die Benachrichtigung; Versand/Übergabe erhält einen Zeitstempel. Nach Bewertung wird die Anfrage als erledigt markiert und verlinkt. Keine separate Löschfunktion. Bei Mailfehlern bleibt der Status gespeichert und die Oberfläche meldet den Fehler.
- **Meine Daten:** eigene E-Mail-Adresse (nur lesbar).

Verborgene Biere, ihre Bilder und Bewertungen sind für andere Nutzer auch über direkte API-Aufrufe und SeaSpider nicht sichtbar. Nach dem Einblenden sind vorhandene Bewertungen wieder sichtbar. Alte Dokumente ohne hidden oder images funktionieren ohne Migration.

## Bilder

Zwei optionale JPEG-/PNG-/WebP-Dateien à 5 MiB. Der Server prüft tatsächliche Dateityp und Dekodierbarkeit, entfernt Metadaten und speichert JPEGs (max. 1800 Pixel Kantenlänge) mit zufälligen Namen; MongoDB enthält nur Dateireferenzen. Ein neues Bild ersetzt das alte; das Entfernen eines Bildes löscht die Datei. Die Dateien werden nicht als statische öffentliche Dateien bereitgestellt. Gültige Bilder sind über die Bier-API erreichbar, solange der Betrachter das Bier sehen darf.

Der Container läuft als node (UID/GID 1000). Platform mountet das vorhandene Host-Verzeichnis aus PROBIER_MEIN_BIER_UPLOADS_DIR nach /app/uploads. Lokal ohne Docker kann UPLOADS_DIR auf ein beschreibbares Verzeichnis gesetzt werden (Standard: uploads/ im App-Repository, nicht in Git einchecken). Backups müssen sowohl MongoDB als auch dieses Verzeichnis umfassen. Readiness bleibt bei fehlenden Schreibrechten auf 503; das Log enthält uploads_init_failed. Das alte Verzeichnis muss bei einem Umzug mit übernommen werden.

## Installation

1. DB und ggf. vorhandenen Upload-Ordner sichern. ZIP der App in den Stamm des Repos probier-mein-bier entpacken.
2. Keinen neuen Platform-Patch einspielen. Das Manifest verwendet die vorhandene Funktion runtime.volumes mit hostPathEnv (wie Charakter-Kopf). Prüfen, ob diese Funktion im Platform-Checkout vorhanden ist. In der bereits vorhandenen .env.production PROBIER_MEIN_BIER_UPLOADS_DIR auf das bestehende absolute Upload-Verzeichnis setzen; falls noch nicht angelegt, z. B. sudo install -d -o 1000 -g 1000 -m 0750 /data01/probier-mein-bier/uploads.
3. Im Platform-Repo ./platform update probier-mein-bier ausführen. Die bestehende PUBLIC_URL, SMTP-Relay- und SeaSpider-Konfiguration nicht ändern.
4. Rechte im Container prüfen: docker exec platform-probier-mein-bier sh -c 'id; test -r /app/uploads && test -w /app/uploads && test -x /app/uploads && echo OK'. Anschließend ein Testbild laden.

## API-Ergänzungen

GET /api/bootstrap liefert myEmail nur für die eigene Sitzung und vollständige eigene sichtbare Bewertungen.
POST /api/beers und PATCH /api/beers/{id} akzeptieren image1 und image2 als Data-URLs oder null zum Entfernen; fehlende Slots bleiben beim Bearbeiten unverändert. Die Gesamtgröße der Bier-Anfrage ist auf 15 MiB begrenzt, übrige Felder auf 1 MB.
PATCH /api/beers/{id}/visibility akzeptiert {hidden: true|false}.
DELETE /api/beers/{id} löscht das eigene Bier samt abhängigen Einträgen.
GET /api/beers/{id}/images/{dateiname} liefert ein geschütztes JPEG.
PATCH /api/requests/{id} akzeptiert status declined, shipped oder handed_over, bei Ablehnung optional message; der Anbieter darf nur offene oder bereits früher angenommene, unbewertete Anfragen bearbeiten. DELETE ist nicht erlaubt (405). GET /api/bootstrap liefert completed und reviewId, abgeleitet vom Vorhandensein der zugehörigen Bewertung. Beim Löschen einer Bewertung wird die Anfrage wieder als unbewertet angezeigt. Bestehende accepted-Anfragen bleiben bewertbar.

## Tests

npm ci; npm run typecheck; TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test.
Browser: npx playwright install chromium; TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:e2e.
Die Testdatenbanken und die Bildordner werden separat erstellt und wieder gelöscht. SMTP und SeaSpider werden im Test simuliert. Die Löschkoordination setzt eine App-Instanz pro Datenbank voraus, wie von Platform vorgesehen; sie ist keine verteilte Transaktion.
