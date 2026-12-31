# Anmeldung einrichten · 0.6.5

## Zentraler Maildienst für Platform

Platform setzt SMTP_URL und MAIL_FROM. Lokal am Host SMTP_URL=smtp://127.0.0.1:2525/?ignoreTLS=true und MAIL_FROM auf die freigegebene Adresse setzen. Nur für den internen Relay-Hop ist TLS deaktiviert.

## Update von 0.5.0

1. Datenbank sichern und die Update-Dateien im Projektstamm entpacken. Lokale .env beibehalten. In Platform die Laufzeitvariablen der Instanz setzen. Die .env wird vom Docker-Build ausgeschlossen.
2. Vor dem ersten Login entscheiden, ob das frühere Sammelprofil u1 übernommen werden soll. CURRENT_USER_ID entfällt. Wenn ausschließlich deine Daten unter u1 liegen, setze LEGACY_U1_EMAIL einmalig auf deine eigene, sorgfältig geprüfte Adresse. Der Inhaber dieses Postfachs erhält Zugriff auf alle zugehörigen Daten. Bei geteilten oder reinen Demodaten leer lassen.
3. Das Image neu bauen und die Instanz mit den neuen Variablen neu erstellen. Lokal npm ci, npm run build und npm start ausführen. Der Server legt Indizes für E-Mail, SeaSpider-Kennung, Sitzungen, Anmeldecodes und Limits an. Dafür braucht die Anwendung Indexrechte.
4. Über /health/ready die Datenbankverbindung prüfen, dann per E-Mail anmelden und die Werkbank kontrollieren. Nach erfolgreicher Übernahme LEGACY_U1_EMAIL wieder entfernen. Existiert schon ein eigenes Konto mit dieser Adresse, wird nichts zusammengeführt. Das Protokoll meldet legacy_u1_email_invalid_or_in_use. Eine nachträgliche Zusammenführung ist separat zu planen.

Vorhandene Biere bleiben sichtbar. Ein altes Demo-Angebot ohne zugeordnetes Postfach kann keine Benachrichtigungen empfangen. Für neue Installationen ist SEED_DEMO standardmäßig false.

## Weitere Variablen

| Variable | Wert |
| --- | --- |
| PUBLIC_URL | Vollständige Browseradresse inklusive Unterverzeichnis und abschließendem Schrägstrich, z. B. https://example.org/apps/bier/ |
| SMTP_URL | Zugang im Format smtps://benutzer:passwort@mail.example.org:465 oder smtp://benutzer:passwort@mail.example.org:587/?requireTLS=true |
| MAIL_FROM | Beim Anbieter freigegebene Absenderadresse |
| SEED_DEMO | Optional true für Beispieldaten bei leeren Sammlungen |

Nur in SMTP_URL Benutzernamen und Passwort URL-kodieren. Geheimnisse außerhalb von Git hinterlegen. Die Adresse im Browser muss zur PUBLIC_URL passen, einschließlich Host und Port. Für den externen Betrieb HTTPS verwenden.

Der Code gilt zehn Minuten im anfordernden Browser, einmalig und für höchstens fünf Versuche. Ein neues Konto entsteht bei erfolgreicher Bestätigung. E-Mail-Adressen erscheinen nicht im Bierregal. Anfragen, Entscheidungen und neue Bewertungen lösen Benachrichtigungen aus. Der Versand erfolgt direkt ohne dauerhafte Warteschlange. Bei notification_failed bleibt der Vorgang gespeichert.

Vier Codes pro Adresse in 15 Minuten und 40 pro Netzwerkgegenstelle in zehn Minuten sind die Limits je festem Zeitfenster. Hinter einem Reverse Proxy können Nutzer diese zweite Grenze teilen. Die App wertet keine ungeprüften Forwarded-Header aus.

## SeaSpider

### Produktion mit Platform

In SeaSpider als Administrator unter Anwendungen einen Client anlegen bzw. den vorhandenen bearbeiten.

| Feld | Wert für die Standardinstanz |
| --- | --- |
| Name | Probier mein Bier |
| Client-ID | probier-mein-bier |
| Redirect URI | https://www.christian-woldt.de/probier-mein-bier/api/auth/callback |

Das erzeugte Client-Secret sicher speichern. Bestehende Secrets müssen nicht rotiert werden. In `~/src/docker/platform/.env.production` die folgenden Variablen einmal eintragen bzw. vorhandene Werte übernehmen. Die Client-ID wird von Platform für die Standardinstanz automatisch vorbelegt.

```dotenv
SEASPIDER_ISSUER=https://www.christian-woldt.de/seaspider
PROBIER_MEIN_BIER_SEASPIDER_CLIENT_ID=probier-mein-bier
PROBIER_MEIN_BIER_SEASPIDER_CLIENT_SECRET='DAS_TATSÄCHLICHE_CLIENT_SECRET'
```

Danach im Platform-Repo `./platform update probier-mein-bier` ausführen. Die bestehende SMTP-Konfiguration bleibt unverändert. Zugangsdaten gehören nicht ins App-Repository.

Die Rücksprungadresse ergibt sich aus PUBLIC_URL plus api/auth/callback. Andere Instanzen müssen die jeweiligen Werte registrieren. Die App muss den Issuer mit seinem konfigurierten Namen erreichen können. Öffentlich ist ein gültiges HTTPS-Zertifikat erforderlich. Lokal (PUBLIC_URL mit localhost, 127.0.0.1 oder [::1]) ist auch HTTP für lokale SeaSpider-Adressen zulässig, selbst wenn Platform NODE_ENV=production setzt. HTTP-Endpunkte müssen dabei zur Origin des konfigurierten Issuers gehören. Die exakte lokale Callback-URL (PUBLIC_URL + api/auth/callback) muss beim SeaSpider-Client registriert und die lokale Issuer-Adresse vom Browser und aus dem App-Container erreichbar sein. Keine zusätzliche Umgebungsvariable nötig.

### Anmeldung und Registrierung

- „Mit SeaSpider anmelden“ startet den OIDC-Flow mit PKCE S256, client_secret_basic, ES256-Signaturprüfung und den Scopes openid profile email seaspider.
- „Bei SeaSpider registrieren“ öffnet die Registrierungsseite des zentralen Portals. Neue Accounts benötigen die Freigabe durch den SeaSpider-Administrator. Danach den Zugang für Probier mein Bier beantragen. Erst die Rolle user oder admin ermöglicht Stufe 2.
- Bei vorhandenem E-Mail-Konto in Probier mein Bier zuerst per Code anmelden und anschließend unter „Meine Daten“ „Mit bestehendem Konto anmelden“ wählen. Die Adressen müssen übereinstimmen. Ohne bestehendes Konto wird beim ersten erfolgreichen SeaSpider-Login ein App-Profil angelegt.
- Eine erneute Anmeldung per E-Mail-Code gewährt immer nur die erste Stufe.

Eine fehlende oder ungültige SeaSpider-Konfiguration lässt den E-Mail-Login weiter funktionieren. Die Containerlogs zeigen unter seaspider_disabled die fehlenden Variablennamen ohne Geheimnisse.

### Integrationstest

Neben `npm test` gibt es einen optionalen Test gegen einen lokalen SeaSpider-Checkout (dessen npm-Abhängigkeiten müssen installiert sein).

```bash
SEASPIDER_REPO=/pfad/zu/seaspider TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:seaspider
```

Er verwendet zwei zufällige Testdatenbanken, prüft die zentrale Registrierung, Freigabe, OIDC-Anmeldung hinter einem Proxy mit /seaspider-Prefix sowie den Dashboard-Zugriff. Es werden keine echten E-Mails verschickt.

## Rechte

| Funktion | Gast | E-Mail | SeaSpider |
| --- | --- | --- | --- |
| Bierregal und Beschreibung | Ja | Ja | Ja |
| Eigene Angebote verwalten, fremde anfragen | – | Ja | Ja |
| Eigene Bewertung nach Annahme erstellen, ändern, löschen | – | Ja | Ja |
| Alle Bewertungen für eigene Biere | – | Ja | Ja |
| Fremde Biere | Keine Bewertungen | Nur eigene Bewertung | Alle außerhalb offener Verkostungen |
| Dashboard, Rezeptreihen und JSON-Export | – | – | Ja |

Der Blindschutz startet bei einer offenen oder angenommenen eigenen Anfrage und endet mit Abgabe der eigenen Bewertung oder Ablehnung der Anfrage. Nach Löschen der Bewertung greift er wieder. Bereits vor einer Anfrage gelesene Bewertungen lassen sich nicht rückwirkend verbergen. Der Export enthält eigene Verkostungen und Feedback zu eigenen Bieren. Der Vergleich nutzt die Rezeptreihe und den Brautag.

Die Sitzung läuft nach 30 Tagen ab. Abmelden beendet die lokale Sitzung. Die zentrale SeaSpider-Sitzung bleibt bestehen. Rollen werden beim OIDC-Login geprüft. Bei Entzug einer Rolle bestehende lokale Sitzungen des betroffenen Kontos zusätzlich in MongoDB widerrufen. Änderungen der bestätigten E-Mail-Adresse werden nicht automatisch übernommen.

## Kontoumwandlung ab 0.6.11

In der Werkbank unter „Meine Daten“ kann ein per E-Mail angemeldeter Nutzer den Zugang mit „In Konto umwandeln“ in ein Konto mit Benutzername und Kennwort umwandeln. SeaSpider 0.2.5 muss vorher installiert sein; die bestehende Standard-Client-ID `probier-mein-bier`, das vorhandene Client-Secret und die registrierte Redirect-URI bleiben unverändert. Kein zusätzlicher Platform-Eintrag, keine neue Freigabe und keine Änderung der Domain oder des SMTP-Relays.

Der App-Server übermittelt die bestätigte E-Mail und die Zugangsdaten ausschließlich an den konfigurierten Issuer (extern HTTPS, lokal auch HTTP). SeaSpider legt ein aktives, nicht administratives Konto mit genau einer App-Freigabe `user` an. Ein einmaliges, kurzlebiges Ticket wird über Pushed Authorization Requests (PAR) in den vorhandenen OIDC-Ablauf mit PKCE/State/Nonce eingebunden. Die App speichert das Kennwort nicht. Die bestehende App-ID und alle zugeordneten Daten bleiben erhalten. Die Anmeldung per E-Mail ist weiterhin als niedrige Berechtigungsstufe möglich. Vorhandene zentrale Konten werden nicht überschrieben; alternativ „Mit bestehendem Konto anmelden“ wählen.

15–128 Zeichen, lange Passphrasen, keine erzwungenen Zeichengruppen; Serverprüfung mit lokaler Schwachpasswortliste und scrypt-Hash für neue umgewandelte Konten. Keine externe Leak-Datenbank-Abfrage. Bestehende SeaSpider-Passwort-Hashes bleiben kompatibel.

Anzeigename und freiwillige Anschrift sind in der Werkbank bearbeitbar. Die Adresse wird ausschließlich im eigenen Profil ausgegeben, auch nicht im Adminbereich oder in öffentlichen Listen. Sie wird nicht automatisch in Anfragen übertragen. Die bestätigte E-Mail bleibt unverändert.

### Sicherheit und Betrieb

Der MongoDB-Treiber 6.21 hat eine bekannte CSOT-Schwachstelle (GHSA-77w5-j825-v4qm). Das experimentelle timeoutMS wurde aus App-Client und Ping entfernt; Socket-/Verbindungs-/Wartezeitlimits bleiben bestehen. Die Platform nutzt mongodb:// und keine MongoDB-OIDC-Authentifizierung; die Treiberwarnungen zu SRV/OIDC betreffen diese Konfiguration daher nicht. Kein Treiber-Major-Upgrade ohne separate Prüfung der MongoDB-4.4-Kompatibilität. Verwende mongodb:// ohne timeoutMS-URI-Parameter.

## Registrierung mit Google (ab 0.6.12)

Über „Mit Google registrieren“ können Gäste ein Konto erstellen und per Mail eingeloggte Nutzer ihren Zugang unter „Meine Daten“ umwandeln. SeaSpider muss bereits für Google konfiguriert sein (siehe dessen GOOGLE-INTEGRATION.md). Es werden keine neuen Platform-Variablen benötigt.

Es gilt die von Google verifizierte E-Mail-Adresse. Bei einer Umwandlung bleiben Nutzer-ID, Biere, Bewertungen, Anfragen und Profil erhalten; eine abweichende alte Mailadresse wird ersetzt und alte Sitzungen sowie offene Mail-Codes werden entwertet. Existierende Fremdkonten werden nicht zusammengeführt. Bei einem Konflikt bleibt das vorhandene App-Profil unverändert.

Neue Konten erhalten ausschließlich die Rolle `user` für Probier mein Bier. Bei erfolgreicher Registrierung bzw. Umwandlung wird über das bestehende SMTP-Relay eine deutsch-englische Willkommensmail an die bestätigte Adresse verschickt. Bei einem Versandfehler bleibt die Registrierung gültig und die Mail wird bei einem späteren Konto-Login erneut versucht. Ein erfolgreicher Versand wird gespeichert; ein erneuter Login löst normalerweise keine weitere Mail aus. (Bei einem Prozessabbruch unmittelbar nach SMTP-Annahme kann ein erneuter Versand nicht ausgeschlossen werden.)

Prüfung: 20 Unit-/Integrationstests (MongoDB 7, SMTP-Testserver, simulierte Google-Claims), ein Chromium-E2E-Test sowie ein gemeinsamer Test mit echtem SeaSpider bis zur Weiterleitung an Google erfolgreich. Keine Live-Google-Anmeldung mit realen Zugangsdaten. Die bestehende MongoDB-Auditwarnung bleibt offen; keine neue Abhängigkeit.

## Profilbearbeitung (ab 0.6.13)

Bei Anmeldung per E-Mail-Code zeigt „Meine Daten“ nur die unveränderliche E-Mail-Adresse und (sofern verfügbar) die Kontoumwandlung bzw. Kontoanmeldung an. Anzeigename und Anschrift können ausschließlich in einer aktiven SeaSpider-Sitzung bearbeitet werden. Die Profil-API verweigert Mail-Sitzungen auch bei bereits verknüpften Konten den Schreibzugriff (HTTP 403) und liefert ihnen keine privaten Adressdaten. Bereits gespeicherte Profildaten bleiben erhalten.

## Direkter Einstieg zur Registrierung (ab 0.6.19)

„Anmelden“ bietet den E-Mail-Code-Zugang, „Mit SeaSpider anmelden (auch Google)“,
„Mit E-Mail bei SeaSpider registrieren“ und „Mit Google registrieren“.
Die direkte E-Mail-Registrierung verwendet die vorhandenen, serverseitig
geschützten Endpunkte: PIN anfordern und verifizieren, erst danach
Kontoumwandlung mit Benutzername und Kennwort. Bereits verknüpfte Konten
werden auf die Anmeldung mit ihrem bestehenden Konto verwiesen. Es gibt
keinen neuen Authentifizierungsendpunkt und keine Rechteausweitung.
