# Probier mein Bier · 0.6.21

Biere entdecken, tauschen und strukturiert verkosten. Das Regal ist öffentlich. Für eine Anfrage reicht ein sechsstelliger E-Mail-Code. SeaSpider ergänzt Vergleich, Langzeitauswertung und Export.

**Neu in 0.6.21:** Live-Suche im gesamten Bierregal mit Verfügbarkeitsschalter, Druck/PDF nur bei Anmeldung und sichtbaren Bewertungen sowie einheitliche Login-Links.

[Einrichtung und Aktualisierung](docs/ANMELDUNG.md) · [API und Betrieb](docs/BETRIEB.md) · [Portfolio](docs/PORTFOLIO.md) · [Administration](docs/ADMINISTRATION.md) · [Sicherheit und Betrieb](docs/security/BETRIEB.md) · [ASVS-Matrix](docs/security/ASVS.md) · [Release-Abnahme](docs/RELEASE-0.6.14.md)

![Bierregal](docs/bierregal.png)

## Lokal starten

Node.js 22 oder neuer und MongoDB verwenden. Die Datei .env.example nach .env kopieren und mindestens die öffentliche URL sowie den zentralen Maildienst oder einen lokalen SMTP-Testzugang eintragen. Das Regal bleibt ohne Anmeldedienste lesbar.

```sh
npm ci
npm run build
npm start
```

[Lokale App](http://127.0.0.1:3411/) · [Bereitschaft](http://127.0.0.1:3411/health/ready)

## Tests

npm run test:unit prüft Konfiguration und Sensorik. npm test ergänzt Routing und Integration. Für npm run test:e2e einmal npx playwright install chromium ausführen. Alternativ CHROMIUM_PATH setzen. Die Tests starten eigene App-Prozesse, einen lokalen SMTP-Empfänger und einen OIDC-Testanbieter. Sie versenden keine externen E-Mails. MongoDB muss erreichbar sein. TEST_MONGODB_URI als Prozessvariable verwenden oder eine separate lokale Testinstanz auf Port 27017 starten. Die Tests legen zufällige Datenbanken mit dem Präfix pmb_test_ an und entfernen diese wieder.

Mit PORTFOLIO=1 im Prozess erneuert der Browsertest die Screenshots. npm run typecheck prüft Typen ohne Ausgabe. Für die Entwicklung npm run dev und parallel npx tsc --watch verwenden.

### Lokales Platform-Profil (ab 0.6.15)

Im Platform-Repository in `.env.local` die tatsächlich im Browser verwendete App-URL setzen, z. B. `PROBIER_MEIN_BIER_PUBLIC_URL=http://127.0.0.1:3411/`. Lokales HTTP auf Loopback ist auch bei `NODE_ENV=production` zulässig. Der öffentliche Betrieb erfordert weiterhin HTTPS; die produktive URL bleibt unverändert. Danach in Platform `./platform rebuild probier-mein-bier` ausführen.

### Statische Bilder (ab 0.6.16)

Der Docker-Build setzt Verzeichnisrechte der statischen Dateien auf 0755 und Dateirechte auf 0644. Die Dateien bleiben im Image root-eigen; der Laufzeitbenutzer `node` braucht nur Lesezugriff. Der Build prüft das Titelbild ausdrücklich. Originaldateien unter `public/assets/` müssen im Repository vorhanden sein; sie werden nicht durch Update-ZIPs ersetzt.

Bei einem Bildfehler zur Diagnose:
```bash
docker logs --since 5m platform-probier-mein-bier 2>&1 | grep -E 'static_read_failed|request_failed'
docker exec platform-probier-mein-bier sh -c 'id; ls -ld /app/public /app/public/assets; ls -l /app/public/assets/kupferkessel.png; test -r /app/public/assets/kupferkessel.png && echo lesbar'
```
Ein fehlendes Bild liefert HTTP 404; fehlende Leserechte liefern HTTP 503 und ein strukturiertes Ereignis mit Dateiname und Fehlercode. Der Dateipfad auf dem Host ist nicht Bestandteil der öffentlichen Fehlermeldung. Upload-Datenträger unverändert lassen.
