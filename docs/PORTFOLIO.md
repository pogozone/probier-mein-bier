# Wie schmeckt der nächste Sud?

**Probier mein Bier** verbindet Biertausch und strukturierte Verkostung. Die fachliche Leitfrage lautet, wie sich aus vielen subjektiven Eindrücken eine nachvollziehbare Entscheidung für den nächsten Brautag ableiten lässt.

![Bierregal](bierregal.png)

## Vom Angebot zur Verkostung

Ein Brauer beschreibt sein Bier, legt die Übergabeart fest und kann einen Tausch vorschlagen. Nach Annahme der Anfrage erscheint das Bier auf der Werkbank des Verkosters. Dieser kennt das Bier und seinen Stil. Mit E-Mail bleibt ausschließlich die eigene Bewertung sichtbar. Für SeaSpider-Nutzer werden fremde Urteile bei einer offenen Anfrage bis zur eigenen Abgabe ausgeblendet. Der Eigentümer kann das Feedback direkt einsehen.

## Was verraten 40 von 50 Punkten?

Im Beispiel vergeben zwei Verkoster 36 und 44 Punkte. Beim Mundgefühl sind sie sich einig. Beim Aussehen liegen ihre Urteile mit drei und fünf Punkten weiter auseinander. Die beiden nennen Melone, einer ergänzt Zitrus. Honig war als Ziel angegeben und wurde von keinem genannt. Eine sinnvolle Rückfrage für die nächste Verkostung wäre, ob die Verkoster den Honig wahrnehmen, wenn sie gezielt darauf achten.

![Vergleich zweier Beispielbewertungen](sensorik.png)

Das Diagramm skaliert fünf unterschiedlich gewichtete Merkmale auf jeweils 100 Prozent. Die Tabelle zeigt Rohpunkte, den eigenen Wert und die Streuung. Die eigene Wertung fließt in den Mittelwert ein. Die Standardabweichung beschreibt alle vorliegenden Wertungen mit dem Divisor n. Bei nur einer Wertung entfällt sie. Die Gesamtpunktzahl bleibt die Summe der fünf Kategorien mit maximal 5, 10, 20, 5 und 10 Punkten.

Die Anwendung zählt Begriffe pro Bewertung einmal und ignoriert Großschreibung. Die Stilziele gibt der Brauer selbst vor. Das Verfahren erkennt weder Synonyme noch objektive Bierfehler. Eine Rezeptreihe vergleicht die Mittelwerte und Stichprobengrößen je Sud desselben Eigentümers. Unterschiede bei kleinen Gruppen sind Gesprächsanlässe und erlauben keine sicheren Rückschlüsse auf eine Rezeptänderung.

## Technische Entscheidungen

- **Blindbewertung im Backend.** Die Detailabfrage entscheidet vor dem Laden fremder Einzelurteile, ob eine Auswertung sichtbar ist. Integrationstest und Browser prüfen den Zustand vor und nach Abgabe.
- **Getrennte Lesewege.** Der Marktplatz zeigt zwölf Angebote pro Seite. Die Werkbank behält eigene Sude und relevante Anfragen über Seitenwechsel hinweg. MongoDB aggregiert Punktzahlen nur für die benötigten Bier-IDs.
- **Gleichzeitige Zugriffe.** Ein partieller eindeutiger Index verhindert doppelte aktive Neuanfragen. Nach Ablehnung kann wieder angefragt werden. Die Annahme prüft den bisherigen Status direkt beim Schreiben. Pro Anfrage erlaubt ein weiterer Index genau eine Bewertung.
- **Betrieb.** Ein laufender Prozess kann seine Datenbank verloren haben. Zwei getrennte HTTP-Prüfungen machen diesen Unterschied sichtbar.

## Kurzfassung für das eigene Portfolio

Ich habe meine Erfahrung als Hobbybrauer und Biersommelier in eine Webanwendung für Biertausch und sensorisches Feedback übersetzt. Das TypeScript-Backend verarbeitet Anfragen und Bewertungen mit MongoDB. Eine SVG-Auswertung zeigt, wo sich Verkoster einig sind und welche Eindrücke voneinander abweichen. Mit Playwright prüfe ich den Ablauf aus Sicht zweier Brauer.

**Projektstand** · Mehrbenutzerbetrieb mit passwortlosem E-Mail-Zugang und optionalem SeaSpider-Login über OpenID Connect. Die Testumgebung simuliert den OIDC-Anbieter und den Mailversand.

## Aktualisierung 0.6.14 – datensparsame Lebenszyklen

Anfragen behalten ihre Historie, verlieren aber Lieferanschriften und Abholinformationen nach Abschluss oder spätestens nach der Aufbewahrungsfrist. Kontolöschung sperrt zuerst das lokale Konto und bereinigt anschließend seine Daten. Persistente Markierungen unterstützen Wiederanlauf nach Fehlern. Mehrschichtige Quoten, serverseitige Objektberechtigungen, begrenzte Abfragen und normalisierte Uploads bilden ein Sicherheitsfundament. Die offene [ASVS-Matrix](security/ASVS.md) dokumentiert Nachweisgrenzen statt eine Zertifizierung zu suggerieren.

Architektur: Browser (HTML/CSS/JS) → HTTPS-Reverse-Proxy → Node/TypeScript (HTTP, Auth, Katalog, Fachlogik, Moderation, Privacy, Uploads, Sensorik) → MongoDB + Upload-Volume. OIDC und SMTP-Relay sind bestehende separate Vertrauensgrenzen. Zentrale Authentifizierung ersetzt nicht die lokale Objektberechtigungsprüfung.

Die Zielgruppenhypothese sind Hobbybrauer, Brauvereine und Biersommelier-Ausbildung. Gegenüber allgemeinen Bier-Ratings steht qualifiziertes Feedback zu einem konkreten Sud im Vordergrund. Ein Pilot mit 15–30 freiwilligen Brauern soll den vollständigen Tauschpfad, Zeitaufwand, abgeschlossene Bewertungen, wiederkehrende Nutzung und qualitative Rückmeldungen prüfen. Noch keine Pilotmessung oder belastbare Konkurrenzanalyse vorhanden.
