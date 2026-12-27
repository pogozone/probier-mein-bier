# AGENTS.md – Probier mein Bier

Diese Vorgaben gelten für sämtliche zukünftigen Änderungen an diesem Repository, einschließlich Fehlerbehebungen, Erweiterungen, Refactoring, Abhängigkeiten, Tests und Deployment-Konfiguration. Enger gefasste projektspezifische Vorgaben ergänzen diese Regeln; sie dürfen das Sicherheitsniveau nicht absenken.

## 1. Verbindlicher Sicherheitsstandard

- **OWASP Application Security Verification Standard (ASVS), Level 2**, ist der verbindliche Entwicklungs- und Abnahmestandard. Ausgangsversion: **ASVS 5.0.0**. Offizielle Quelle: https://asvs.owasp.org/
- Alle anwendbaren Anforderungen der Level 1 und 2 sind umzusetzen und zu verifizieren. Höhere Anforderungen sind zusätzlich umzusetzen, wenn die Risikoanalyse sie erfordert.
- Ergänzend OWASP Top 10 und OWASP API Security Top 10 berücksichtigen.
- Vor sicherheitsrelevanten Änderungen Bedrohungsmodell, Datenflüsse, Vertrauensgrenzen, Rollen und betroffene Anforderungen identifizieren.
- Security by Design, Privacy by Design, Least Privilege, Deny by Default und Defense in Depth anwenden.
- Kein Sicherheitsmechanismus darf zur Fehlerbehebung abgeschaltet, umgangen oder ohne gleichwertigen Ersatz abgeschwächt werden.

## 2. Umsetzung

- Autorisierung und Objektberechtigungen ausschließlich serverseitig verbindlich prüfen. Clientseitige Prüfungen sind nur Bedienungshilfen.
- Eingaben zentral validieren, Ausgaben kontextgerecht kodieren. Datenbankzugriffe sicher parametrisieren bzw. typisieren; keine ungeprüften Benutzerwerte als Abfrageoperatoren übernehmen.
- Authentifizierungs-, Session-, OIDC-/PKCE-, Cookie-, CSRF- und CSP-Schutz erhalten und nachweisbar absichern. Bei Änderungen zentraler Rollen oder Sperren muss der Rechteentzug wirksam werden.
- Rate-Limits, Kontingente und Missbrauchsschutz auf allen relevanten Endpunkten prüfen. Vertrauenswürdige Proxy-Konfiguration beachten.
- Uploads, Dateizugriffe, Datenquellen, externe Aufrufe, Ressourcenverbrauch und Fehlerbehandlung absichern.
- Geheimnisse, Tokens, Passwörter, PINs und private Kontaktdaten niemals ins Repository, Review-Archiv oder in Logs übernehmen. Keine realen Geheimnisse in Tests.
- Datenminimierung, Zweckbindung, Aufbewahrung, Export, Löschung sowie verschlüsselte Übertragung und angemessenen Schutz bei Speicherung und Backups berücksichtigen.
- Container ohne Root betreiben, Datenbankrechte beschränken und bestehende Infrastruktur sicher wiederverwenden.
- Vor Einführung oder Aktualisierung von Abhängigkeiten Kompatibilität, Wartungsstatus und bekannte Sicherheitsbefunde prüfen.
- Bestehendes zweistufiges Berechtigungsmodell (E-Mail und SeaSpider), Google-Anmeldung, SMTP-Relay, Platform-Integration, Domain und fachliche Abläufe erhalten, sofern die Aufgabe keine ausdrücklich erforderliche Änderung vorsieht.

## 3. Nachweis und Definition of Done

- Sicherheitsanforderungen als nachvollziehbare Prüfmatrix in docs/security/ASVS.md führen. Für jede anwendbare Anforderung: versionsgebundene ASVS-ID (Format v5.0.0-<ID>), Status, Implementierungsstelle, Test-/Prüfnachweis und Restrisiko. Nicht anwendbare Anforderungen begründen. Nicht geprüfte oder nicht erfüllte Anforderungen ausdrücklich kennzeichnen.
- Jede Änderung muss relevante positive und negative Tests umfassen. Bei Authentifizierung, Rollen, Eigentum, privaten Daten und Uploads auch Gegenproben mit anderen Rollen bzw. Benutzern durchführen.
- Build, Typecheck, Unit-, Integrations- und E2E-Tests sowie relevante Sicherheits- und Abhängigkeitsscans tatsächlich ausführen. Fehler beheben; nicht ausgeführte Prüfungen niemals als bestanden ausgeben.
- Code-, Dependency-, Secret-, Container- und – für isolierte Testumgebungen – dynamische Sicherheitsscans in CI integrieren bzw. erhalten.
- Ungeklärte kritische oder hohe Sicherheitsbefunde und nicht erfüllte anwendbare ASVS-Level-2-Anforderungen blockieren die Freigabe. Risikoausnahmen erfordern eine ausdrücklich dokumentierte Entscheidung des Betreibers; sie gelten nicht als erfüllte ASVS-Anforderung.
- Keine destruktiven Tests gegen die produktive Webseite oder Tests mit produktiven Benutzerdaten. Keine ungefragten Deployments. Backups und Migrationen in einer isolierten Umgebung prüfen.
- Bei jeder Lieferung geänderte Dateien, Migrationen, Konfigurationen, tatsächliche Testergebnisse, offene Punkte und eine einzeilige Commit-Message je Repository ausweisen. Keine Infrastrukturänderungen ohne nachvollziehbaren Grund.

## 4. Qualitätsziel

In allen acht Projektbereichen gilt: Ziel 10/10, verbindliches Mindestziel 9/10. Bewertungen anhand überprüfbarer Abnahmekriterien, Tests und gegebenenfalls echter Nutzer- und Betriebsdaten begründen. Keine fiktiven Nachweise oder künstlich erhöhten Bewertungen. ASVS Level 2 ist eine eigene verbindliche Freigabeanforderung; eine numerische Bewertung ersetzt keine Verifikation. Rechtsberatung, Nutzervalidierung und unabhängige Sicherheitsprüfung nicht durch eine Selbstbewertung ersetzen.

