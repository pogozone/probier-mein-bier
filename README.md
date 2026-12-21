# Probier mein Bier · 0.5.0

Hobbybrauer bieten ihre Sude zur Verkostung an. Andere vereinbaren Abholung oder Versand und schildern ihre Eindrücke, bevor sie die Urteile der übrigen Verkoster sehen. Der Brauer kann mehrere Sude derselben Rezeptreihe vergleichen.

[Projektvorstellung mit Screenshots](docs/PORTFOLIO.md) · [Betrieb und API](docs/BETRIEB.md)

![Startseite der Demo](docs/bierregal.png)

## Schnellstart

Node.js 22 oder neuer und eine laufende MongoDB werden benötigt. Die Demo erwartet lokal Port 27017. Eine leere Datenbank erhält beim ersten Start drei Nutzer, drei Biere und eine angenommene Anfrage.

```sh
npm ci
npm run build
npm start
```

[Anwendung öffnen](http://127.0.0.1:3411/) · [Bereitschaft prüfen](http://127.0.0.1:3411/health/ready)

Für die erste Verkostung unter „Meine Werkbank“ die offene Bewertung ausfüllen. Die Auswertung erscheint direkt nach dem Speichern. Zum Vergleich mehrerer Sude beim Einstellen denselben Wert in „Rezeptreihe“ verwenden.

**Demobetrieb** · Eine Instanz verwendet ein festes Profil. Ohne Anmeldung und serverseitige Berechtigungsprüfung nur mit Testdaten in einem geschützten Umfeld einsetzen. Der Client übermittelt Benutzer-IDs. Die Blindbewertung gilt im normalen Bedienablauf, sie ist keine Zugriffskontrolle.

## Aktualisierung von 0.4

Das vollständige Archiv in ein neues Projektverzeichnis entpacken oder den Änderungssatz im vorhandenen Projektverzeichnis entpacken. Lokale Umgebungsdateien und den bisherigen MongoDB-Datenbanknamen beibehalten. Die Dateien server.js und database.js im Projektstamm sind jetzt Übergangsdateien. Der Anwendungscode liegt in src. Bei bereits versionierten IDE-Dateien die Einträge mit git rm -r --cached --ignore-unmatch .idea aus dem Git-Index nehmen. Die lokale IDE-Konfiguration bleibt erhalten.

Beim lokalen Start die drei Befehle oben ausführen. In Platform das Image neu bauen, die Instanz mit dem neuen Image neu erstellen und den Prüfpfad auf /health/ready kontrollieren. Ein Neustart des alten Images übernimmt den Code nicht. Vorhandene Dokumente bleiben verwendbar. Die Anwendung legt zusätzliche Indizes beim Start an und benötigt dafür entsprechende MongoDB-Rechte. Es gibt kein separates Migrationsskript.

## Entwicklung und Qualität

| Befehl | Zweck |
| --- | --- |
| npm run typecheck | Typprüfung ohne Ausgabe |
| npm run test:unit | Konfiguration und Sensorik ohne Datenbank |
| npm test | Unit-, Routing- und Integrationstests mit MongoDB |
| npx playwright install chromium | Browser einmalig installieren |
| npm run test:e2e | Zwei Demo-Instanzen mit gemeinsamem Testbestand in Chromium |
| npm run dev | Einmal kompilieren und kompilierten Server beobachten |

Bei laufender Entwicklung in einem zweiten Terminal npx tsc --watch ausführen. Die Tests verwenden TEST_MONGODB_URI aus der Prozessumgebung oder localhost auf Port 27017. Sie erzeugen und entfernen eigene Datenbanken mit zufälligen Namen und dem Präfix pmb_test_. Eine separate lokale Testinstanz verwenden. CHROMIUM_PATH kann auf ein vorhandenes Browserprogramm zeigen. Mit PORTFOLIO=1 im Prozess aktualisiert der Browsertest die beiden Screenshots.

Der GitHub-Actions-Workflow führt Tests und Image-Build bei Push und Pull Request aus. Die Tests benötigen keine laufende Anwendungsinstanz.
