# Administration · 0.6.9

In der Werkbank erscheint Administration ausschließlich nach einer erfolgreichen SeaSpider-Anmeldung mit der für diese Anwendung bestätigten Rolle `admin`. Ältere Sitzungen müssen neu per SeaSpider angemeldet werden; E-Mail-Code-Anmeldungen erhalten niemals Admin-Rechte, auch nicht bei einem verknüpften Konto. Role-Claims gelten für die bestehende Sitzung; Rollenänderungen in SeaSpider werden bei erneuter Anmeldung übernommen. Alle Admin-Endpunkte prüfen die Sitzung serverseitig.

- Biere, User, Anfragen, Bewertungen und Audit-Log: Suche, Sortierung, Seiten zu 20 Einträgen, Statusfilter soweit sinnvoll.
- Statistik: registrierte und aktive User (30 Tage), Biere, Anfragen und Bewertungen, monatliche Registrierungen/Bewertungen der letzten 365 Tage und häufigste Bierstile.
- Moderation: Biere administrativ verbergen/freigeben (Eigentümer kann Sperre nicht umgehen; vorherige eigene Sichtbarkeit wird wiederhergestellt), Bewertungen endgültig entfernen (Anfrage wird wieder offen), Konten sperren/entsperren (bestehende Sitzungen werden entzogen; Sperre gilt für PIN und SeaSpider; eigene Sperre ausgeschlossen). Biere gesperrter Nutzer bleiben sichtbar, bis sie einzeln moderiert werden.
- Audit: Pflichtbegründungen, Zeitpunkt, Administrator, Aktion, Ziel und Ergebnis. Ein bei Prozessabbruch unvollständiger Vorgang ist als ausstehend erkennbar. Keine privaten Daten in Begründungen eingeben.
- Systemstatus: Datenbank-Ping, Bildspeicherrechte/Dateianzahl/Größe/freier Speicher und SMTP-Konfigurationsstatus. Die letzten 20 Mailfehler und Anzahl in 30 Tagen werden angezeigt; Ereignisse werden nach 30 Tagen automatisch entfernt. Es gibt keinen aktiven SMTP-Test. Bei vollständigem DB-Ausfall ist auch der authentifizierte Admin-Bereich nicht erreichbar; dafür weiterhin /health/ready verwenden.

Die Anfrageliste enthält keine Versandanschriften, Abholinformationen, Ablehnungstexte oder sonstige private Kontaktnachrichten. Nur die beiden Beteiligten können diese in ihrer Werkbank abrufen. Auch in Admin-Antworten werden keine Sitzungstoken, Identitäts-Claims, SMTP-Zugangsdaten oder Upload-Pfade ausgegeben.

Registrierungsdaten werden ab 0.6.9 bei der ersten Kontoanlage gespeichert. Bei Bestandskonten bleibt das Datum unbekannt; letzte Aktivität ist der letzte authentifizierte API-Zugriff (einschließlich Anmeldung), nicht etwa ein anonymes Laden der Startseite. Neue Collections/Indizes entstehen beim Start, keine manuelle Migration. Bestehende Uploads, Domain, SMTP-Relay und SeaSpider-Konfiguration unverändert lassen.

## Update

Datenbank und Upload-Verzeichnis sichern, App-ZIP im Stammverzeichnis von probier-mein-bier entpacken, dann im Platform-Repo `./platform update probier-mein-bier` ausführen. Abmelden und erneut mit SeaSpider anmelden. Für die kumulative Aktualisierung gelten zusätzlich die Hinweise in [WERKBANK-0.6.6.md](WERKBANK-0.6.6.md).

## Korrektur 0.6.10

Admin-Aggregationen verwenden die mit Platform (MongoDB 4.4) kompatible korrelierte Lookup-Syntax und verschachtelte Null-Fallbacks. Abgelehnte Datenbankabfragen führen zu HTTP 500, Zeitüberschreitungen zu HTTP 504, tatsächliche Verbindungsfehler zu HTTP 503. Das Backend protokolliert den betroffenen Admin-Endpunkt und Fehlercode ohne Zugangsdaten oder Inhalte von Anfragen. CI testet gegen MongoDB 4.4 und 7.0.
