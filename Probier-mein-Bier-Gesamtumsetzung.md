# Masterprompt – Probier mein Bier, Zielversion 1.0

Du agierst als Senior Full Stack Engineer, Softwarearchitekt, Application Security Engineer, DevSecOps Engineer, UX-Designer und Product Engineer. Bearbeite das aktuelle bereitgestellte Repository und alle nachweislich erforderlichen Integrationen in einem zusammenhängenden Auftrag. Lies zuerst AGENTS.md und halte deren Vorgaben verbindlich ein.

## Auftrag und Erfolgsmaßstab

Setze alle acht Bereiche vollständig um. Ziel 10/10 pro Bereich, Mindestziel 9/10. Die bisherige Bewertung lautet: Sicherheit 6, Softwarearchitektur 7, Benutzerfreundlichkeit 7, Design 8, Geschäftsidee 8, Marktreife 5, Portfolio 9, Weiterentwicklungspotenzial 8.

Arbeite tatsächlich am Code, nicht nur an einer Analyse. Prüfe den Ist-Zustand gegen den Masterprompt, erstelle intern eine nach Abhängigkeiten geordnete Umsetzungsliste, implementiere die Maßnahmen in testbaren Teilabschnitten und liefere ein konsolidiertes Ergebnis. Bereits korrekt implementierte Funktionen nicht doppelt entwickeln oder durch unnötige Neuentwicklungen gefährden. Stelle die technische Freigabefähigkeit für 1.0 her; externe Nachweise oder Freigaben dürfen nicht erfunden werden.

## 1. Sicherheit, Datenschutz und Betriebssicherheit

- OWASP ASVS 5.0.0 Level 2 (alle anwendbaren L1/L2-Anforderungen), OWASP Top 10 und API Security Top 10 systematisch abgleichen. Bedrohungsmodell, Berechtigungsmatrix und vollständige ASVS-Prüfmatrix mit IDs und Belegen erstellen.
- Abhängigkeiten einschließlich Transitivabhängigkeiten und Container auf Sicherheitslücken prüfen, insbesondere die MongoDB-Treiberwarnungen beheben und Kompatibilität mit der vorhandenen Datenbank verifizieren. Lockfile, Build und tatsächliche Laufzeitabhängigkeiten gegenprüfen.
- Vollständigen Code-Review sämtlicher vorhandenen Quellcode-Dateien durchführen, insbesondere src/catalog.ts, alle Katalog-/Bootstrap-/Detail-APIs sowie public/app.js, public/account.js, public/admin.js, public/sensory.js und übriges Frontend. Auch bisher nicht geprüfte Pfade, Datenprojektionen, DOM-Ausgaben, externe URLs und API-Aufrufe prüfen. Eine Review-Matrix mit Datei, Prüfumfang, Befund, Behebung und Testnachweis erstellen; fehlende Dateien ausdrücklich ausweisen.
- Authentifizierung per E-Mail/PIN, SeaSpider/OIDC und Google, Kontoumwandlung, Session-Sicherheit, PKCE, State, Nonce, Einmalcodes, Kontoverknüpfung und Rollen überprüfen. Automatischen, zeitnahen Rechteentzug einschließlich Adminrechten umsetzen. Administrative Aktionen besonders absichern.
- Serverseitige Autorisierung, Eigentümerprüfung, Eingabevalidierung, Ausgabekodierung, CSRF, XSS, Injection, IDOR/BOLA, Privilege Escalation, SSRF, Path Traversal, Mass Assignment, CSP und sichere Fehlerbehandlung vollständig prüfen und härten. Session-Cookies in Produktion Secure, HttpOnly und angemessen SameSite/scoped setzen, Session-Fixation und Replay verhindern, Sessions nach Login erneuern und nach Logout/Sperre wirksam widerrufen. Sämtliche schreibenden Requests einschließlich Konto- und Login-Aktionen durch geeigneten CSRF-/Origin-Schutz und serverseitige Berechtigungsprüfung absichern; keine fachlichen Schreiboperationen per GET außer protokollbedingt abgesicherten Auth-Callbacks. Schutz vor Kontoübernahme sowie unberechtigten fremden Aktionen durch gezielte Negativtests nachweisen.
- Rate-Limiting nach Benutzer, vertrauenswürdig ermittelter Client-IP und Endpunkt, globale Mail-Kontingente, Schutz gegen Brute Force, Account Enumeration, Spam, Anfragenmissbrauch, Mehrfachbewertungen, Ressourcenüberlastung und automatisierte Kontoerstellung umsetzen. Anmeldecode-Anforderung und -Prüfung separat begrenzen (IP, Mail-Adresse/Konto, einzelne Challenge und global); kurze Gültigkeit, Einmalverwendung, begrenzte Fehlversuche, Cooldown sowie Schutz gegen parallele und verteilte Versuche. Mengen- und Zeitkontingente für Bier-Anfragen, Wiederholungen, Nachrichten, Einträge und Uploads definieren; Limits serverseitig atomar durchsetzen, 429 mit sinnvoller Wartezeit zurückgeben und normaler Nutzung nicht unnötig im Weg stehen. Keine störende CAPTCHA-Pflicht für normale Benutzung; risikobasierte Gegenmaßnahmen bevorzugen.
- Uploads auf Anzahl, Typ, Größe, Bildauflösung, Rechenzeit und Speicherverbrauch begrenzen; Metadaten entfernen, Zugriffe auf verborgene Bilder absichern. Keine fremden Dateien überschreiben.
- Melden, Blockieren, Moderation, Benutzer- und Inhaltssperren mit nachvollziehbarem Audit-Log und Missbrauchsschutz implementieren.
- Datenschutzkonzept, Dateninventar, zweckgebundene und begrenzte Speicherung, personenbezogenen Datenexport, Löschung/Anonymisierung und automatische Aufbewahrungsregeln implementieren. Versandadressen und Abholinformationen nur den Beteiligten bei erforderlichem Zugriff offenlegen. Anfragebezogene Versandadressen und private Abholinformationen nach Abschluss der Anfrage (auch Ablehnung, Stornierung und Archivierung) automatisch und dauerhaft aus den aktiven Daten löschen; bei Versand/Übergabe möglichst schon entfernen, sobald sie nicht mehr benötigt werden. Für abgebrochene oder nie bewertete Anfragen verbindliche, konfigurierbare Höchstaufbewahrungsfrist und automatisierten Bereinigungsjob vorsehen. Historie, Status und Bewertungen ohne Adressdaten erhalten; alte Bestandsdaten nach demselben Konzept bereinigen. Persönliche Profiladresse, die freiwillig in Meine Daten gepflegt wird, getrennt behandeln. Keine Wiederherstellung gelöschter Adressen aus Backups im laufenden Betrieb; Backup-Aufbewahrung und Wiederherstellung mit Löschkonzept absichern. App-Kontolöschung darf das zentrale SeaSpider-Konto und dessen andere App-Zugänge nicht löschen.
- Vollständige, öffentlich ohne Anmeldung erreichbare Seiten für Impressum und Datenschutzerklärung sowie Nutzungsbedingungen und Community-Regeln implementieren, von jeder Ansicht aus verlinken. Inhalte aus tatsächlichen Betreiberangaben und Datenverarbeitung ableiten; fehlende Angaben und rechtliche Prüfung als Go-live-Blocker kennzeichnen, keine Platzhalter als fertige rechtsgültige Texte veröffentlichen. Nutzungsbedingungen versionieren. Jugendschutz zunächst als freiwillige 18+-Produktregel vorsehen; Altersprüfung und rechtliche Behandlung von Abholung, Versand, Biertausch, Biersteuer und Haftung fachlich klären und offene Entscheidungen dokumentieren. Keine rechtliche Freigabe behaupten.
- Docker-Härtung, Least Privilege, Netzwerkisolation, konfigurierbare Secrets, Datenbankauthentifizierung, TLS und Dateirechte prüfen; bestehende Platform-Funktionen nutzen.
- In CI Build, Typecheck, Unit-, Integrations-, E2E-, Dependency-, SAST-, Secret- und Container-Scans sowie DAST gegen eine isolierte Anwendung einbinden. Schwachstellen nicht unterdrücken, nur um CI grün zu bekommen.
- Automatisierte konsistente MongoDB- und Upload-Backups, verschlüsselte externe Ablage, Aufbewahrung, Wiederherstellung und Löschkonzept umsetzen. RPO 24 h und RTO 4 h als anfängliche Zielwerte verwenden und in einem isolierten Restore-Test messen.
- Monitoring/Alarmierung für Erreichbarkeit, Latenz, Fehlerraten, MongoDB, SeaSpider, Mail-Relay, freien Speicher, Uploads, Missbrauch und Backup-Status. Keine sensiblen Inhalte in Logs oder Metriken. Runbooks für Ausfälle und Sicherheitsvorfälle.

Abnahme: alle anwendbaren ASVS-L2-Anforderungen mit Nachweis erfüllt, keine offenen hohen/kritischen Befunde, negative Berechtigungstests bestanden, Wiederherstellung nachgewiesen; unabhängigen Sicherheitsreview und produktive Infrastrukturprüfung als eigene Nachweise führen.

## 2. Softwarearchitektur

- Backend-Module und Verantwortlichkeiten für HTTP/API, Auth, Fachlogik, Persistenz, Mail, Uploads, Sensorik und Admin sauber trennen; zentrale Fehlerbehandlung, Validierung, Konfiguration und Logging.
- TypeScript in Backend und Frontend fachlich sinnvoll vervollständigen. Keine untypisierten API-Verträge, unnötigen Frameworkwechsel oder unnötige Microservices. Komponentengrenzen und Wiederverwendung verbessern.
- API-Verträge, Statuscodes, Fehlerformate und Berechtigungen standardisieren; OpenAPI-Dokumentation pflegen. Healthchecks und Fehlerursachen präzise unterscheiden.
- MongoDB-Indizes, Aggregationen, Pagination, Suchabfragen, Projektionen, Race Conditions und Ressourcenlimits prüfen. Insbesondere Admin-Suche und öffentliche Katalogabfragen: Suchbegriffe als Literal behandeln und Regex-Sonderzeichen korrekt maskieren, Eingabelänge, Seitengröße, Offset/Sortierfelder und Parallelität begrenzen, indexgestützte Abfragen und ein vom Treiber unterstütztes Datenbank-Zeitlimit einsetzen; keine unbeschränkten Regex-/Vollscans, unbeschränkten Aggregationen oder vom Benutzer gelieferten Operatoren. Zu lange/aufwendige Suchen kontrolliert ablehnen oder abbrechen; Timeout/Abfragefehler verständlich von echter Datenbank-Nichterreichbarkeit unterscheiden. ReDoS-/Last- und Timeout-Tests mit langen, speziellen und häufigen Suchbegriffen durchführen. Große Ergebnislisten begrenzen; Datenintegrität, Wiederholbarkeit und parallele Anfragen/Statuswechsel testen.
- Löschvorgänge für eigene Biere, Bewertungen und App-Konten auf Teilausfälle, parallele Änderungen, bereits gelöschte Datensätze sowie fehlende oder nicht löschbare Bilder prüfen. Autorisierung, sichere Reihenfolge, Wiederholbarkeit, konsistente DB-/Dateisystemzustände, Wiederanlauf und Bereinigung von verwaisten Dateien sicherstellen. Aussagekräftige Fehler und Wiederholungsmöglichkeiten statt fälschlicher Meldung 'MongoDB nicht verfügbar'; keine Anfragen entgegen dem vereinbarten Ablauf regulär löschen. Tests insbesondere für teilweise fehlgeschlagene Löschungen und erneute Ausführung ergänzen.
- Sichere, idempotente und rückrollbare Migrationen, nachvollziehbare Versionierung und reproduzierbare Builds. Kompatible Node.js-/MongoDB-Versionen dokumentieren.
- Tests für kritische Fachlogik, Auth, Rechte, Upload, Anfrage-Lebenszyklus, Bewertung und Admin vollständig ausbauen; Coverage der kritischen Pfade nachweisen.

Abnahme: Build und sämtliche relevanten Tests bestanden, keine unkontrollierten Datenänderungen, API-Dokumentation aktuell, Datenbank- und Lastmessungen mit reproduzierbaren Testdaten und begründeten Zielwerten.

## 3. Benutzerfreundlichkeit und Barrierefreiheit

- Niederschwelliger E-Mail-Login als Hauptzugang, SeaSpider/Google für erweiterte Funktionen; keine unnötigen Freigaben, Formulare oder technischen Begriffe. Registrierung und Kontoumwandlung verständlich, mit Hilfetexten und robustem Fehlerverhalten.
- Mobilfreundliches Bierregal, Suche/Filter nach Stil, Region und Verfügbarkeit, sinnvolle leere Zustände und Ladeanzeigen; vollständige Abläufe von Entdeckung über Anfrage, Übergabe bis Bewertung.
- Werkbank mit allen fünf vorhandenen Reitern, Statushistorie, nachvollziehbaren Aktionen, Bestätigung destruktiver Vorgänge und verständlichen Fehlern. Daten nur einmal erfassen; private Daten nicht versehentlich sichtbar machen.
- UX für Bilder-Uploads, Bewertung, Profil, Datenschutzfunktionen, Blindverkostung und Moderation verbessern.
- WCAG 2.2 AA anstreben: tastaturbedienbare Oberfläche, Fokusführung, Labels, Kontraste, Screenreader-Status, responsive Darstellung bei Zoom. Automatisierte und manuelle Prüfungen, Tablet/Smartphone/Desktop-Tests.

Abnahme: alle Kernabläufe ohne technische Vorkenntnisse ausführbar, keine blockierenden UX-/Accessibility-Fehler, echte beobachtete Nutzertests als separate Voraussetzung für die finale Bewertung.

## 4. Design und Außendarstellung

- Eigenständige Hopfenspieler-/Probier-mein-Bier-Gestaltung erhalten und zu einem konsistenten Designsystem ausbauen; Typografie, Farben, Abstände und Statussemantik zentral definieren.
- Einheitliche Buttons, Formulare, Tabellen, Dialoge, Karten, Bilddarstellung, Fehlermeldungen, Sensorik-Charts und Adminansichten. Keine redundanten Texte oder unnötigen UI-Elemente.
- Responsive, druckfreundliche und barrierearme Darstellung. Professionelle Sensorik-Visualisierungen: Einzelwerte, Verteilungen, Mittelwerte, Stichprobengröße und nachvollziehbare Vergleiche. Keine irreführenden Statistiken bei kleinen Stichproben.
- Aussagekräftige PDF-Verkostungsberichte mit konsistentem Layout und nur berechtigten Daten. Landingpage mit verständlichem Nutzen und klaren Handlungsoptionen.
- Bestehende Projektbilder erhalten. Fehlende public/assets im Review-Archiv nicht mit erfundenen Dateien oder Ersatzbildern überschreiben; falls für Tests erforderlich, Originale anfordern oder begrenzte Testfixtures isoliert verwenden.

Abnahme: visuelle Prüfung der wichtigsten Ansichten auf Desktop und Mobilgeräten, keine Überlagerungen, abgeschnittenen Inhalte oder inkonsistenten Bedienelemente; nachvollziehbare Designrichtlinien.

## 5. Geschäftsidee und Alleinstellungsmerkmale

- Positionierung als Plattform für Biertausch, qualifiziertes sensorisches Feedback und Qualitätsentwicklung von Hobbybrauern, nicht als allgemeines Bier-Rating-Portal.
- QR-Codes für Bierflaschen mit sicheren, nicht erratbaren bzw. widerrufbaren Freigaben, die keine privaten Daten enthalten.
- Echte optionale Blindverkostung: Identität, Rezeptdetails und vorhandene Bewertungen bis zum definierten Zeitpunkt verbergen; serverseitig durchsetzen, keine Offenlegung über API, QR-URL oder Bildmetadaten.
- Sude/Rezeptversionen nachvollziehbar vergleichen; strukturierte Verkostungsdaten, Stärken, Schwächen und Entwicklung über mehrere Sude. Keine unbelegten Qualitätsversprechen.
- Dokumentierte Konkurrenzanalyse, Zielgruppen (Hobbybrauer, Vereine, Biersommeliers, Ausbildung) und Nutzenhypothesen. Pilot-Feedback-Fragen und messbare Erfolgskriterien definieren. Keine fiktiven Marktdaten, Benutzerzahlen oder Testergebnisse.

Abnahme: QR-/Blindverkostungs- und Sudvergleichsabläufe technisch getestet; Mehrwert gegenüber Alternativen durch reale Pilotnutzer belegbar, nicht lediglich durch eine Feature-Liste.

## 6. Marktreife

- Kontrollierter Beta-Modus, verständliches Onboarding, Hilfebereich, Kontakt/Support, Meldung von Inhalten und dokumentierter Administrationsprozess. Rechts-, Jugendschutz- und Datenschutzfreigaben als verpflichtende, klar ausgewiesene Go-live-Voraussetzungen.
- Staging-Konfiguration, Testdaten ausschließlich für Entwicklungs-/Testumgebung, Upgrade-/Rollback-Anleitung, Backup-/Restore-Tests, Monitoring, Incident- und Supportabläufe.
- Pilot mit 15–30 echten Hobbybrauern vorbereiten, vorzugsweise in einer bestehenden Braugemeinschaft. Feedback erfassen auf freiwilliger und datensparsamer Grundlage. Erfolgskriterien definieren, z. B. abgeschlossene Tausche, Bewertungen, Zeitaufwand, wiederkehrende Nutzung und Fehlerraten; keine echten Nutzer ohne Beauftragung kontaktieren.
- Release-Checkliste und nachvollziehbare Versionierung. Keine produktive Freigabe, solange zentrale Sicherheitsbefunde, fehlende Rechtsfreigaben, ungetestete Migrationen oder blockierende Pilotbefunde offen sind.

Abnahme: technisch releasefähig, dokumentierte Betriebsnachweise, echtes Pilotfeedback und tatsächlich abgeschlossene rechtliche/organisatorische Freigaben. Fehlen diese, als offen ausweisen statt 1.0 als marktreif zu deklarieren.

## 7. Portfolio-Tauglichkeit

- Professionelle README mit verständlicher Problemstellung, Nutzen, Screenshots (ohne private Daten), Installation, Instanzkonfiguration, Testbefehlen und Betriebsabläufen.
- Architekturdiagramme, Datenmodell, API- und Berechtigungsdokumentation, ADRs für zentrale technische Entscheidungen und Sicherheitskonzept.
- Technische Case Study aus Sicht eines Senior Full Stack/Web Platform Engineers: Rollenmodell, SeaSpider-Integration, Mail-Relay, Anfrage-Zustandsmaschine, Sensorik, MongoDB, Uploads, CI/CD und Sicherheitsmaßnahmen.
- Nachweisbare Kennzahlen und Qualitätsberichte; klar zwischen Ergebnissen, Zielwerten und offenen Aufgaben unterscheiden. Beispiel-/Demo-Daten niemals mit Produktivdaten mischen.

Abnahme: ein fremder Entwickler kann das Projekt verstehen, starten, testen und betreiben; Portfolio-Dokumentation enthält konkrete nachvollziehbare Leistungen statt Marketingfloskeln.

## 8. Weiterentwicklungspotenzial

- Geschlossene Gruppen für Hobbybrauervereine mit Rollen und sauberer Daten-/Gruppentrennung. Einladungen und Gruppenzugehörigkeit sicher gestalten; öffentlicher Bereich bleibt verfügbar.
- Verkostungsveranstaltungen und Wettbewerbe mit eindeutigen Probenkennungen, kontrollierter Sichtbarkeit und echten anonymisierten Verkostungen; Teilnehmer-/Jurorenberechtigungen prüfen.
- Internationalisierungsstruktur und Übersetzung der wesentlichen User-Journeys auf Deutsch und Englisch mit konsistenten Datums-/Zahlenformaten.
- Versionierte, dokumentierte Schnittstellen und Export-/Import-Verträge für Brau- und Rezeptverwaltung; Integration vorbereiten, aber ohne verfügbares Repository keine angeblich fertige Verbindung zur Brauereiverwaltung behaupten.
- Erweiterte sensorische und statistische Auswertungen, Exportoptionen und modular erweiterbare Datenmodelle. Erweiterungen durch Sicherheits- und Regressionstests absichern.

Abnahme: Gruppen, Veranstaltungen, Sprachwechsel und dokumentierte Integrationsverträge funktionieren in lokalen Tests; kein unnötiger Architekturumbau oder Bruch bestehender Funktionen.

## Verbindliche Rahmenbedingungen

- Aktuelle Archive und vorhandene AGENTS.md sind die Grundlage. Fehlende Repositories oder produktive Konfigurationen anfordern bzw. abhängige Maßnahmen ausdrücklich als nicht überprüfbar kennzeichnen. Unabhängige Arbeiten trotzdem erledigen.
- E-Mail-Login, SeaSpider/Google, automatischer App-spezifischer Zugang, SMTP-Relay und bestehende Domains erhalten. Rechte nicht ausweiten; Mail-Benutzer sehen eigene Reviews fremder Biere und Bewertungen ihrer eigenen Biere. SeaSpider-Benutzer haben die vorgesehenen erweiterten Rechte unter Berücksichtigung der Blindverkostung.
- Werkbank, Anfragehistorie, keine reguläre Löschung von Anfragen, Bestandsführung, Kontaktdatenschutz, bestehende Adminfunktionen und maximal zwei Fotos pro Bier erhalten. DSGVO-Löschung separat und fachlich konsistent umsetzen.
- Bestehenden persistenten Upload-Bind-Mount über PROBIER_MEIN_BIER_UPLOADS_DIR und Platform-Routinen verwenden. Keine unnötigen Container, externen Dienste, neuen Mail-Gateways oder installationsintensiven Sonderlösungen.
- Änderungen an Platform und SeaSpider nur soweit erforderlich, getrennt liefern, vorhandene Schnittstellen berücksichtigen. Keine produktiven Daten anfassen und nichts ohne Freigabe deployen.
- Versionsnummern, Lockfile, Migrationen, Konfigurationsbeispiele und Dokumentation konsistent halten. Technisch 1.0 vorbereiten; bei offenen Freigabekriterien als Release Candidate kennzeichnen.
- Keine Fülltexte, erfundenen Betreiberangaben, fiktiven Testergebnisse, fehlenden Originalassets oder Demo-Nutzer im Produktionssystem.

## Abschluss und Lieferung

1. Tatsächlich implementierten Code liefern, Build, Typecheck, Unit-, Integrations- und E2E-Tests, Sicherheitsprüfungen, Regressionstests, Kompatibilitäts- und Restore-Tests ausführen.
2. Alle acht Bereiche in einer Abnahmematrix bewerten: Vorher-Wert, überprüfbare Kriterien, Implementierung, Test-/Prüfbeleg, offener Punkt, belastbarer Nachher-Wert. Ziel jeweils 10/10, Mindestziel 9/10. Fehlende Nachweise verhindern die Zielerreichung; keine künstlich erhöhten Bewertungen.
3. ASVS-Matrix und Sicherheitsbericht mit konkreten IDs, Befunden, Belegen und Restrisiken. Offene hohe/kritische Befunde oder anwendbare nicht erfüllte L2-Anforderungen blockieren die technische Freigabe.
4. Rechtsfreigaben, unabhängigen Sicherheitsreview, produktive Infrastrukturprüfungen, Pilotdaten und externe Integrationen separat ausweisen. Für nicht ausführbare Arbeiten die genaue Ursache, benötigte Ressource und nächste Aktion nennen.
5. ZIP je tatsächlich geändertem Repository, ausschließlich neue/geänderte Dateien, mit expliziter Liste notwendiger Dateilöschungen/Umbenennungen. Keine node_modules, Caches, temporären Dateien, Uploads, DB-Dumps, Secrets oder unveränderten public/assets mitpacken. Neu benötigte produktive Assets hingegen gezielt liefern.
6. Kurze Installations-, Update-, Migrations-, Test- und Rollback-Anleitung; neue Umgebungsvariablen dokumentieren; eine einzeilige Commit-Message pro Repository.
7. Keine bloße Planung abliefern. Erledige den gesamten technisch möglichen Umfang und kennzeichne nur echte, nicht selbständig lösbare Blocker. Beurteile am Ende ehrlich, ob und warum jeder Bereich 9/10 oder 10/10 erreicht – beziehungsweise was noch fehlt.

