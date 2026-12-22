# Probier mein Bier · 0.6.12

Biere entdecken, tauschen und strukturiert verkosten. Das Regal ist öffentlich. Für eine Anfrage reicht ein sechsstelliger E-Mail-Code. SeaSpider ergänzt Vergleich, Langzeitauswertung und Export.

[Einrichtung und Aktualisierung](docs/ANMELDUNG.md) · [API und Betrieb](docs/BETRIEB.md) · [Portfolio](docs/PORTFOLIO.md) · [Administration](docs/ADMINISTRATION.md)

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
