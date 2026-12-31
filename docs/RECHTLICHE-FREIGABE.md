# Rechtliche Freigabe und Betriebsaufbewahrung – 0.6.19

Die öffentlichen Seiten unter `public/` enthalten das vom Betreiber
bestätigte Impressum, die Hilfe und **ausdrücklich noch nicht freigegebene**
Datenschutz- und Disclaimer-Entwürfe. Der Betreiber hat bestätigt, dass er
Hosting, SMTP und SeaSpider selbst betreibt. Weitere Infrastrukturpartner,
SMTP-Upstream, Serverstandort, Google-Datenflüsse/Rechtsgrundlagen, zentrale
Kontolöschung und Fristen müssen anhand der tatsächlichen Systeme geprüft werden.

## Beschlossene Vorbereitung / vorgeschlagene Betriebsfristen

* Webserver-/SMTP-Betriebslogs: 14 Tage; keine zusätzlichen Kopien von zugestellten
  automatisierten App-Mails. Fehlgeschlagene Zustellungen nur so lange wie
  betrieblich erforderlich in der Versandwarteschlange.
* Technische App-Mailereignisse: bestehender MongoDB-TTL von 30 Tagen.
* Backups: verschlüsselt, rollierend 30 Tage; separate dokumentierte Ausnahme
  für konkrete Sicherheitsvorfälle, gesetzliche Pflichten oder Ausfall der
  Backup-Erstellung (letzte verifizierte Sicherung nicht automatisch vernichten).
  Nach Restore Löschungen und Anfrage-Kontaktbereinigung erneut berücksichtigen.
* Anfrage-Kontakte: bestehende Frist standardmäßig 90 Tage, bei Abschluss
  vorher entfernen. Die Historie, Audit- und Meldedaten sind gesondert
  datenschutzrechtlich zu bewerten und mit festen Fristen zu versehen.

Diese Zielwerte sind keine gesetzlichen Pauschalfristen und **nicht** als
bereits produktiv eingerichtet zu verstehen. Sie werden erst nach erfolgreicher
Konfiguration und einer kontrollierten Stichprobe als tatsächliche Fristen
in der Datenschutzerklärung übernommen. Das separate Serverpaket liefert
Vorlagen für Logrotation und Backup-Aufbewahrung.

## Vor öffentlicher Freigabe noch zu prüfen

- Rechtsform, ggf. weitere Pflichtangaben (Register, Steuer-ID falls einschlägig,
  MStV, VSBG), DSA-Einordnung, Meldeweg auch ohne Nutzerkonto und Beschwerdeverfahren.
- Konkrete Datenempfänger, Serverstandort, Verträge, Google-Verarbeitung und
  Drittlandgarantien, Rechtsgrundlagen und Löschfristen im SeaSpider-System.
- Notwendige Altersprüfung für Alkoholabgabe; vorgeschlagene 18+-Plattformregel
  ist bisher keine technische Altersverifikation. Lebensmittel-/Kennzeichnung,
  Steuerrecht (Eigenverbrauchsbefreiung deckt nicht automatisch einen Tausch),
  Versand und Haftung fachlich/rechtlich prüfen.
- Löschfristen für Anfragenhistorie, Moderations- und Auditdaten; Nachweis der
  Rotation von Logs und Backups; Mailwarteschlange und vorhandene Archive prüfen.

Rechtsquellen: [§ 5 DDG](https://www.gesetze-im-internet.de/ddg/__5.html),
[DSGVO](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32016R0679),
[§ 25 TDDDG](https://www.gesetze-im-internet.de/ttdsg/__25.html),
[§ 9 JuSchG](https://www.gesetze-im-internet.de/juschg/__9.html),
[§ 41 BierStV](https://www.gesetze-im-internet.de/bierstv_2010/__41.html),
[DSA](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32022R2065).
Keine Rechtsberatung oder Zusicherung rechtlicher Vollständigkeit.
