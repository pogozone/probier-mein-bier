# Probier mein Bier 0.6.14 – technischer Zwischenstand

Basis: probier-mein-bier-review-20261227-230134.zip (0.6.13). Dieses Update enthält ausschließlich neue und geänderte Dateien, keine Dateilöschungen/Umbenennungen. Platform- und SeaSpider-Repositories, öffentliche Domain, SMTP-Relay und Upload-Bind-Mount bleiben unverändert. Zwei optionale Umgebungsvariablen sind im App-Manifest ergänzt.

## Installation

1. Im Repository den Stand prüfen, eigene Änderungen committen und **vor dem ersten Start** DB und Uploads konsistent sichern. Die neuen Aufbewahrungsregeln entfernen alte Kontaktdaten beim Start; das ist eine beabsichtigte irreversible Migration. Eine Sicherung nicht dauerhaft zweckwidrig aufbewahren. Anwendbarkeit der Aufbewahrungsfrist und Rechtstexte vorher freigeben. MongoDB 7 getestet; bei älterem MongoDB zuerst Staging-Test. An der Datenbankversion auf dem Host nichts automatisch ändern.
2. ZIP im Projektstamm von probier-mein-bier entpacken (nicht im Platform-Repo). Bestehende .env, Uploads und Assets bleiben erhalten. Optional PROBIER_MEIN_BIER_TRUSTED_PROXY_IPS (tatsächliche kontrollierte Proxy-IP, leer = keine XFF-Auswertung) und PROBIER_MEIN_BIER_REQUEST_CONTACT_RETENTION_DAYS (Standard 90, 1–365) in Platform setzen. PUBLIC_URL muss in Produktion die bestehende HTTPS-Adresse sein.
3. Im App-Repository `npm ci && npm run typecheck && npm run build` ausführen. In Platform `./platform update probier-mein-bier` im Staging ausführen. Bestehende Relay-/OIDC-/Volume-Settings nicht umstellen. SeaSpider-Sitzungen aus Versionen ohne issuedAt müssen sich erneut anmelden; das ist beabsichtigt.
4. Health, Login per Mail und Konto/Google, Anfrage, Testfoto, Bewertung und Admin-Meldungen in Staging prüfen. Test ausschließlich mit synthetischen Konten. Keine produktive 1.0-Freigabe. 
5. Rollback: vorigen Git-Stand/Image ausrollen; neue DB-Indizes stören die ältere Version voraussichtlich nicht, aber gelöschte Kontaktdaten kommen nicht zurück. Vollständigen alten Datenbestand nicht blind wiederherstellen (zwischenzeitliche Änderungen, gelöschte Adressen). Falls nötig, isolierte Sicherung prüfen und kontrolliert migrieren.

Commit: `feat: härte Authentifizierung, Datenschutz, Missbrauchsschutz und Betrieb von Probier mein Bier ab`

## Tatsächliche Prüfungen

| Prüfung | Resultat |
|---|---|
| TypeScript Build und Typecheck | bestanden; Node 24.24.0 |
| Unit-/Integrationstests | 22/22 bestanden; MongoDB 7.0.24, isolierte Testdatenbanken, simulierte SMTP-/OIDC-Dienste |
| Playwright Chromium E2E | 1/1 bestanden; zwei Brauer, Unterpfad, Suche, Fotos, Anfrage, Bewertung, Admin inkl. Meldungen |
| npm audit inkl. Dev-Dependencies | 0 gemeldete Schwachstellen |
| MongoDB- und JPEG-Restore | synthetischer Test: 1 Dokument und JPEG bytegenau; 1 s; MongoDB Tools 100.13.0 |
| Verschlüsseltes Backup komplett | nicht bestanden/ausführbar: GPG-Agent startet im isolierten Executor nicht |
| CI-CodeQL, Gitleaks, Trivy, ZAP | Workflow ergänzt, nicht ausgeführt/verifiziert; kein Docker-CLI im Executor |
| MongoDB 4.4, Node 22 | CI-Matrix vorhanden; hier nicht ausgeführt; MongoDB 7.0.24 und Node 24.24.0 benutzt |
| Reale Google/SeaSpider/SMTP-Produktion | nicht durchgeführt; bestehende Schnittstellen nur simuliert |
| ASVS 5.0.0 L1+L2 | 253 Anforderungen erfasst, Nachweise für 21 teilweise dokumentiert; keine vollständige Verifikation/Zertifizierung |

## Acht Bereiche: Abnahme gegen Masterprompt

Die Vorher-Werte wurden vom Auftraggeber vorgegeben. Nachher-Wert nur als konservative, vorläufige Einordnung, nicht als objektiver Messwert; fehlende Nachweise blockieren das 9/10-Ziel.

| Bereich | Vorher | Umsetzung und Nachweis | Offen / Zielhindernis | Vorläufig |
|---|---:|---|---|---:|
| Sicherheit | 6 | PIN-/Request-/Upload-Quoten, Sitzungen, Header, Eigentumsprüfungen, Retention, Export/Löschung, Moderation, Tests, Audit 0, ASVS-Inventar, CI-Definition | vollständige ASVS-/Penetrationsprüfung, zentrale Rollenrevokation in Echtzeit, Produktionsinfra, Recht/Altersprüfung, verschlüsselte Backup-Kette | 7 |
| Softwarearchitektur | 7 | Security-, Privacy-, Moderation-Module, begrenzte Abfragen, MongoDB-Treiber, Wiederanlauf, 22 Tests | vollständige API/OpenAPI, typisiertes Frontend, Lastmessung, Clusterübergreifende Locks, Waisenbereinigung und Fehlersimulationen vollständig | 8 |
| Benutzerfreundlichkeit | 7 | Suche, Filter, Werkbank-Pagination, Datenschutzfunktionen, Hilfe, Statusmeldungen, Browser-E2E | WCAG-2.2-AA-Audit sowie echte Nutzertests, mobile Detailprüfung | 8 |
| Design/Außendarstellung | 8 | bestehende Gestaltung, Fokus, Median/Verteilungen, druckbarer Bericht per Browser | visuelle Abnahme, eigenständige PDF-Berichte und neue Designsystem-Dokumentation | 8 |
| Geschäftsidee | 8 | sensorische Auswertung und bestehende Sudreihen, Zielgruppenhypothese | QR-Tokens, echte Blindproben, Marktvergleich und Pilotergebnisse | 8 |
| Marktreife | 5 | Hilfe, Moderation, Release-/Betriebsdoku, isolierter Restore | rechtsgeprüfte Texte, 18+-Konzept, Monitoring/Alarmierung real, Supportablauf, Staging/Pilot, vollständige Security-Freigabe | 6 |
| Portfolio | 9 | nachvollziehbare Sicherheitsentscheidungen, dokumentiertes Testresultat, Architektur, Modul-/Betriebsdoku | unabhängige Prüfung und neue freigegebene Screenshots | 9 (vorläufig) |
| Weiterentwicklung | 8 | modulare Erweiterung, Such- und Statistikverbesserungen, personenbezogener JSON-Export | Gruppen, Events, Wettbewerbe, vollständige DE/EN-Oberfläche, Rezept-Import/Export-Verträge | 8 |

**Go-live blockiert:** Die gesamte Masterprompt-Etappe ist nicht abgeschlossen. Die Version heißt deshalb weiterhin 0.6.14, nicht 1.0. Die offenen technischen Aufgaben müssen weiter implementiert werden. Zusätzlich benötigt der Betreiber: reale Betreiber-/Datenschutzinformationen, abgestimmte Altersprüfung/Rechtsfragen, produktive Infrastruktur- und unabhängige Sicherheitsprüfung, echte Pilotnutzer und gemessene Betriebsnachweise. Nicht behauptet wird, dass alle Bereiche 9/10 oder 10/10 erreicht hätten.
