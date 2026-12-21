# Anmeldung einrichten · 0.6.4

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

Die App in SeaSpider als vertraulichen OIDC-Client registrieren. Die folgenden Werte sind ein Beispiel für eine Installation im Unterverzeichnis.

| Feld | Beispiel |
| --- | --- |
| Name | Probier mein Bier |
| SEASPIDER_CLIENT_ID | probier-mein-bier |
| SEASPIDER_CLIENT_SECRET | Bei der Registrierung erzeugtes Geheimnis |
| SEASPIDER_ISSUER | Exakte öffentliche HTTPS-Issuer-URL der SeaSpider-Instanz |
| Redirect URI | https://example.org/apps/bier/api/auth/callback |
| Lokale Redirect URI | http://127.0.0.1:3411/api/auth/callback |

Die Rücksprungadresse ergibt sich aus PUBLIC_URL plus api/auth/callback. Den vollständigen Wert exakt registrieren. Der Proxy kann den Anwendungspfad entfernen oder unverändert weiterreichen. Die App muss den Issuer mit seinem öffentlichen Namen und gültigem TLS-Zertifikat erreichen können.

SeaSpider benötigt Authorization Code, PKCE S256, client_secret_basic und die Scopes openid profile email seaspider. Die App prüft die UserInfo-Felder sub, application, role, email und email_verified. Für die zweite Stufe die Rolle user oder admin für diesen Client zuweisen. Beide haben hier dieselben Rechte. Die E-Mail-Stufe benötigt keine SeaSpider-Freigabe.

Bei vorhandenem E-Mail-Konto erst per Code anmelden, dann „SeaSpider verknüpfen / anmelden“ auswählen. Die bestätigten Adressen müssen übereinstimmen. Ohne bestehendes Konto ist der direkte SeaSpider-Einstieg möglich. Eine erneute Anmeldung per Code gewährt immer nur die erste Stufe.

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
