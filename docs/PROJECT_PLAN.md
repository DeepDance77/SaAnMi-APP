# Projektplan – SaAnMi APP

Grundlage ist der Masterauftrag vom 02.12.2026. Gearbeitet wird in zehn Phasen. Jede Phase endet mit dokumentiertem Abschluss.

**Arbeitsweise seit 02.12.2026 (deine Anweisung „mach immer automatisch weiter“):**
- Jede Phase kommt als eigener Pull Request. Der Merge durch dich ist die Freigabe.
- Ich warte nicht auf den Merge, sondern beginne direkt mit der nächsten Phase auf Basis der vorherigen.
- Ausnahmen, bei denen ich weiterhin anhalte und frage: Kosten (Apple, Google Play, Oracle, kostenpflichtige Dienste), Zugangsdaten und Konten, die nur du anlegen kannst, sowie grundlegende Architekturänderungen.

## Phasen

| Phase | Inhalt | Version | Status |
|---|---|---|---|
| 1 | Projektgrundlage: Struktur, Backend- und Frontend-Grundgerüst, PostgreSQL/PostGIS, Alembic, Docker, Tests, Doku | 0.1.0 | ✅ abgeschlossen, freigegeben am 02.12.2026 (PR #1) |
| 2 | Benutzerverwaltung: Konten, Login/Logout, Profile, Profilbilder, Rollen, Rechte, Sitzungen, Rate Limiting | 0.2.0 | ✅ abgeschlossen, freigegeben am 02.12.2026 (PR #2) |
| 3 | Dashboard und Designsystem: Navigation, Dashboard, responsives Layout, Einstellungen, hell/dunkel umschaltbar | 0.3.0 | ✅ abgeschlossen, freigegeben (PR #3) |
| 4 | Kalender und Aufgaben, Erinnerungen, Benachrichtigungs- und Push-Grundsystem | 0.4.0 | ✅ abgeschlossen (PR #4) |
| 5 | Einkaufsmanager (Echtzeit), Familiennachrichten, Gruppen, Anhänge | 0.5.0 | ✅ abgeschlossen (PR #5) |
| 6 | SaAnMi Family Locator: Standortfreigabe, Live-Karte, Favoritenorte, Geofencing, Ankunfts- und Abfahrtsmeldungen | 0.6.0 / 0.6.1 | ✅ abgeschlossen (PR #6) |
| 7 | Urlaubsplaner, Dokumentenverwaltung, Familiengalerie | 0.7.0 | ✅ abgeschlossen (PR #7) |
| 8 | Wunschlisten, Essensplan und Rezepte, Familien-Pinnwand | 0.8.0 | ✅ abgeschlossen (PR #8) |
| 9 | Haushaltsbudget, Diagramme, Auswertungen | 0.9.0 | ✅ abgeschlossen (PR #9) |
| 10a | Betrieb vorbereitet: Server-Einrichtung, verschlüsselte Backups, Überwachung, Konfigurationsprüfung, Anleitung | 0.10.0 | ✅ abgeschlossen (PR #10) |
| – | Android-App als APK (GitHub Actions, eigener Schlüssel) | 0.10.1 | **abgeschlossen, Merge ausstehend** |
| 10b | Produktivbetrieb auf dem Oracle-Server (mit dir: Instanz, Domain), erste echte APK | 1.0.0 | offen – wartet auf dich am Rechner |

## In Phase 1 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Repository unter **DeepDance77/SaAnMi-APP**, privat | Der Masterauftrag nennt DeepDance1977. Verbunden ist aber das Konto DeepDance77. Abweichung am 02.12.2026 von dir freigegeben. |
| Eigenes PostgreSQL+PostGIS-Image (`infrastructure/database`) | Das verbreitete Image `postgis/postgis` gibt es nicht offiziell für ARM64. Das eigene Image basiert auf dem offiziellen multi-arch `postgres:16` plus Debian-Paket. |
| Zwei Datenbankrollen (Admin und Anwendung) | Das Backend arbeitet ohne Superuser-Rechte. Das begrenzt den Schaden bei einer Sicherheitslücke. |
| UUID-Primärschlüssel, Zeitstempel in UTC | Nicht erratbare IDs; die Anzeige in Europe/Berlin erfolgt in der App. |
| Expo SDK 58, NativeWind 4.2 (stabile Version) | Aktuelle Versionen zum Projektstart. NativeWind 5 ist noch Release Candidate. |
| npm-Workspaces als Monorepo-Werkzeug | Bei Node.js enthalten, keine Zusatzwerkzeuge nötig. |
| Backend mit **einem** Uvicorn-Prozess | WebSocket-Verbindungen liegen im Speicher eines Prozesses. Für eine Familie reicht ein Prozess. Für mehrere Prozesse ist später PostgreSQL LISTEN/NOTIFY vorgesehen. |
| App-Kennung `de.saanmi.app` (iOS und Android) | Platzhalter. Vor der ersten Store-Veröffentlichung änderbar, danach nicht mehr. |
| Lizenz: privat, alle Rechte vorbehalten | Familienprojekt ohne Veröffentlichung. Jederzeit änderbar. |
| GitHub Actions für automatische Tests | Für private Repositories im kostenlosen Kontingent (Standard-Runner). Es werden keine kostenpflichtigen Runner genutzt. |

## In Phase 2 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Keine offene Registrierung; erster Administrator per Kommandozeile | Eine Familien-App braucht keine Selbstregistrierung aus dem Internet. So kann sich niemand Fremdes ein Konto anlegen. |
| Kurzlebiges JWT + rotierendes Refresh-Token mit Diebstahlerkennung | Bewährtes Verfahren. Abmelden, Deaktivieren und Rechteänderungen wirken trotzdem sofort, weil jede Anfrage die Sitzung prüft. |
| Web: Refresh-Token als HttpOnly-Cookie | Ein Token in `localStorage` könnte per Cross-Site-Scripting gestohlen werden, das Cookie nicht |
| Rollen mit Standardrechten + Abweichungen je Person | Erfüllt „individuell pro Benutzer und Bereich“, ohne für jede Person alle 84 Einzelrechte pflegen zu müssen |
| Profilbilder als WebP 512×512, Metadaten entfernt | Klein und schnell; entfernt versehentlich mitgeschickte GPS-Positionen aus Fotos |
| Passwort mindestens 10 Zeichen, keine Zwangs-Sonderzeichen | Länge schützt mehr als Komplexitätsregeln (NIST SP 800-63B) |
| Rate Limiting im Arbeitsspeicher | Reicht bei einem Backend-Prozess; die Kontosperre liegt dauerhaft in der Datenbank |
| Login-Seite ohne „Passwort vergessen“ per E-Mail | Ein E-Mail-Versand würde einen Maildienst erfordern (eventuell kostenpflichtig). Stattdessen setzt der Administrator das Passwort neu. Eine Erweiterung ist möglich. |

## In Phase 3 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Navigation: Tab-Leiste unten am Handy, Seitenleiste links ab 640 px Breite | Gewohnte Bedienung je Gerät, eine gemeinsame Navigationsdefinition für alle Plattformen |
| Dashboard-Raster: 1 / 2 / 3 Spalten (Handy / Tablet ab 640 px / Desktop ab 1024 px) | Übersichtlich auf allen Größen, nicht überladen |
| Dashboard-Auswahl und Reihenfolge im Benutzerprofil gespeichert | Gilt auf allen Geräten eines Benutzers gleich |
| Kacheln noch nicht gebauter Module zeigen ehrlich „Wird in Phase N freigeschaltet“ | Keine Platzhalter-Daten, die echt aussehen |
| Symbole: Ionicons (in Expo enthalten) | Kostenlos, einheitlich auf Web, iOS und Android, keine zusätzliche Abhängigkeit |
| Hell/Dunkel: eigene Auflösung von „Wie System“ | NativeWind ignoriert im Web bei „system“ ein dunkles Gerät; im Browser-Test entdeckt und behoben |

## In Phase 4 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Wiederholungen als RFC-5545-Regel (wie Google/Apple-Kalender), berechnet in Europe/Berlin | Standardformat, später Import/Export (iCal) möglich; Termine bleiben über die Zeitumstellung hinweg auf derselben Uhrzeit |
| Einzelne Vorkommen löschbar (`exdates`); „nur dieses Vorkommen ändern“ noch nicht | Deckt den häufigsten Fall ab; Ausnahmen mit geänderten Daten können später ergänzt werden |
| Private Termine auch für Administratoren unsichtbar | Datenschutz innerhalb der Familie |
| Gemeinsame Termine benachrichtigen die ganze Familie; Erinnerungen nur Teilnehmer bzw. Ersteller | Neuigkeiten für alle, aber keine Erinnerungsflut |
| Abgeschaltete Benachrichtigungsarten bleiben im Verlauf, nur ohne Push | Nichts geht verloren, aber das Handy bleibt ruhig |
| Hintergrunddienst als eigener Docker-Dienst `worker` | Unabhängig vom Web-Backend neu startbar; Erinnerungen laufen auch ohne geöffnete App |
| Expo Push Service (kostenlos) statt eigener APNs/FCM-Anbindung | Weniger eigener Code, eine Schnittstelle für beide Plattformen; Zustellquittungen verfügbar |
| Push im Browser: nicht vorgesehen | Die Glocke mit Verlauf deckt das Web ab; Web-Push wäre ein zusätzlicher Dienst |
| Datum/Uhrzeit als Texteingabe (TT.MM.JJJJ, HH:MM) | Funktioniert gleich auf Web, iOS und Android ohne zusätzliche Bibliothek; ein grafischer Datumswähler ist später möglich |
| Ferien manuell als Kategorie „Ferien“ | Ein automatischer Import (z. B. Schulferien je Bundesland) wäre ein externer Dienst; als spätere Erweiterung möglich |

## In Phase 5 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Echtzeit über den vorhandenen WebSocket, Ereignisse ohne Inhalt | Der Client lädt über die REST-Schnittstelle nach; dort werden die Rechte geprüft. So kann über den WebSocket nichts durchrutschen |
| Echtzeit-Verteiler im Arbeitsspeicher eines Backend-Prozesses | Reicht für eine Familie auf einer VM. Bei mehreren Prozessen wäre PostgreSQL LISTEN/NOTIFY der nächste Schritt |
| Admins sehen fremde Chats nicht | Familiennachrichten sind privat; Verwaltungsrechte geben keinen Lesezugriff |
| Lesebestätigung über `last_read_at` je Mitglied | Einfach und genau genug: „✓ gesendet“ heißt gespeichert, „✓✓ gelesen“ erst, wenn das Gegenüber das Gespräch geöffnet hat |
| Anhänge: Bilder und PDF, max. 10 MB, 5 je Nachricht | Deckt den Familienalltag ab; Bilder ohne Standortdaten |
| Standardgeschäfte werden bei Bedarf angelegt, Reihenfolge familienweit, Favoriten persönlich | Sofort nutzbar; die Sortierung entspricht dem gemeinsamen Einkaufsweg |
| Navigation am Smartphone: Start, Kalender, Einkauf, Nachrichten, Mehr | Fünf Tabs sind das Maximum für eine gut bedienbare Leiste; Aufgaben, Familie und Einstellungen liegen unter „Mehr“ |

## In Phase 6 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Der **Server** erkennt Ankunft und Abfahrt (Geofencing des Betriebssystems liefert nur Hinweise) | Einheitlich für iOS, Android und Web, nachvollziehbar (Begründung je Ereignis) und testbar |
| Lieber keine als eine falsche Meldung: Genauigkeitsfilter, Pufferzone, zwei bis drei Messungen, Sprungschutz | Vorgabe des Masterauftrags; der Preis ist eine Verzögerung von ca. 30 s bis wenigen Minuten |
| Nur der letzte Standort wird gespeichert, Verlauf ist optional (Standard aus, Frist 7 Tage) | Datensparsamkeit |
| Den Verlauf sieht nur die Person selbst | Kein Bewegungsprofil anderer Familienmitglieder |
| Kinder: Zustimmung der Eltern + Einschalten durch das Kind; Eltern sehen aktive Freigaben immer | Schutz ohne heimliche Ortung; rechtliche Prüfung bleibt nötig |
| Meldeeinstellungen legt die überwachte Person selbst fest (bei Kindern auch die Eltern) | Selbstbestimmung, wie im Masterauftrag gefordert |
| Familienkarte am Smartphone unter „Mehr“ und als Dashboard-Kachel, nicht als 6. Tab | Fünf Tabs bleiben gut bedienbar |
| Karte: MapLibre + OpenFreeMap; Adresssuche: Nominatim über den Server | Kostenlos, ohne Schlüssel. Nominatim-Richtlinie wird eingehalten (Kennung, Zwischenspeicher, max. 1/s, keine Autovervollständigung) |
| ESLint (Expo-Konfiguration) eingeführt und in die CI aufgenommen | Vorgabe der Projektregeln; Effekt-Datenladen in älteren Bildschirmen vorerst als Warnung |

## In Version 0.6.1 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Alles bleibt kostenlos (Vorgabe vom 02.12.2026): kein Apple Developer Program, kein Play Store | Ausdrücklicher Wunsch; iPhones über Web-App + Web-Push + Kurzbefehle, Android per APK |
| Web-Push mit eigenem VAPID-Schlüsselpaar, Versand direkt aus dem Worker (`pywebpush`) | Kein Drittanbieterkonto nötig; Status „vom Push-Dienst angenommen“ (HTTP 201) wird ehrlich als solcher geführt |
| Kurzbefehl-Endpunkt öffentlich, aber nur mit geheimem Link (nur Hash gespeichert), ratenbegrenzt, nur bei aktiver Freigabe | Die Kurzbefehle-App kann sich nicht anmelden; ein widerrufbarer Einzweck-Schlüssel je Person und Ort ist das kleinste Risiko |
| Kurzbefehl-Ereignisse ohne Koordinaten verändern die Karte nicht | Es wird nichts behauptet, was nicht gemessen wurde |
| Sicherheitsrichtlinie (CSP) um `worker-src 'self' blob:` ergänzt | Ohne diese Angabe blockiert der Browser die Karten-Worker von MapLibre (im Test nachgewiesen) |

## In Phase 7 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Dokumente standardmäßig privat; Admins sehen fremde private Dokumente nicht | Vorgabe des Masterauftrags; Verwaltungsrechte geben keinen Lesezugriff (wie bei Chats) |
| Zugriffe auf fremde Dokumente werden protokolliert | „Private Dokumente besonders schützen“; nachvollziehbar, wer was geöffnet hat |
| Erlaubte Formate: PDF, JPEG, PNG, WebP | Inhaltlich prüfbar; Office-Dateien und HEIC würden zusätzliche Bibliotheken bzw. Risiken bringen. iPhones liefern beim Hochladen JPEG |
| Fotos immer ohne Standortdaten (nicht abschaltbar) | Datenschutz; das Aufnahmedatum bleibt erhalten |
| Urlaub erzeugt einen Kalendertermin, Erinnerung um 18 Uhr am Vorabend | Erinnerungen nutzen den vorhandenen Worker; der Urlaub erscheint ohne Doppelpflege im Kalender |
| Packliste dürfen alle Teilnehmer bearbeiten, auch Kinder | „Gemeinsame Planung“; die Urlaubsdaten selbst ändern nur Berechtigte |
| Galerie: eine Meldung pro Upload (nicht pro Foto) | Keine Benachrichtigungsflut |
| Bedienungshilfen: Kontrollkästchen und Auswahl-Chips melden ihren Zustand per `aria-*` | Im Browser-Test entdeckt: `accessibilityState` kam im Web nicht an |

## In Phase 8 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Bei eigenen Wunschlisten verrät die API nicht einmal, *ob* reserviert wurde | Sonst ließe sich die Überraschung aus „reserviert ja/nein“ ableiten. Die Regel gilt im Backend, nicht nur in der Anzeige |
| Zwei Listenarten: persönliche Wünsche und gemeinsame Familienwünsche | Bei gemeinsamen Wünschen (z. B. neues Sofa) ist Überraschung kein Thema, dort dürfen alle eintragen und sehen Reservierungen |
| Kinder: Wunschlisten voll, Rezepte und Essensplan nur lesen, Pinnwand lesen und schreiben | Entspricht den Standardrechten aus Phase 2; Erwachsene planen das Essen |
| Rezept → Einkaufsliste rechnet Portionen um und fasst gleiche Zutaten zusammen | „Woche auf Einkaufsliste“ soll nicht „500 g Spaghetti“ zweimal eintragen |
| Gelöschte Rezepte bleiben im Essensplan als Text stehen | Der Plan der Woche soll nicht plötzlich Lücken haben |
| Pinnwand-Ankündigungen mit Ablaufzeit | Hinweise wie „Schornsteinfeger am Dienstag“ verschwinden von selbst |
| Gleichzeitiges Erneuern aus zwei Browser-Tabs meldet nicht mehr überall ab (30 Sekunden Kulanz, nur Web, ohne neues Refresh-Token) | Im Browser-Test entdeckter Fehler aus Phase 2; die Diebstahlerkennung bleibt sonst unverändert |

## In Phase 9 getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Haushaltsbücher mit eigener Mitgliederliste; Administratoren sehen fremde Bücher nicht | „Finanzdaten besonders schützen, individuelle Berechtigungen“: Familie kann gemeinsame und private Bücher führen, wie bei Dokumenten |
| Zwei Prüfungen: Bereichsrecht **und** Buchrolle | Die bestehende Rechteverwaltung (z. B. Kind „nur lesen“) bleibt wirksam, auch wenn die Buchrolle mehr erlauben würde |
| Beträge als ganze Cent | Keine Rundungsfehler; Aufteilung auf den Cent genau |
| Grenzwarnungen ohne Beträge, nur 80 % und 100 %, nur laufender Monat | Sperrbildschirm und Push-Dienste sehen keine Finanzdaten; keine Meldungsflut bei Nachträgen |
| Gemeinsame Kosten mit Salden und Ausgleichsbuchung | Typischer Familienfall („wer hat wie viel ausgelegt“), ohne echte Überweisung auszulösen |
| Daueraufträge bucht der Server, fällige Monate sofort | Miete/Gehalt müssen nicht jeden Monat eingetippt werden; nach einem Ausfall wird nachgeholt |
| Diagramme ohne zusätzliche Bibliothek | Einfache Säulen und Balken genügen; weniger Abhängigkeiten auf Web, iOS und Android |
| CSV statt Excel-Datei | Öffnet in Excel, LibreOffice und Numbers; kostenlos und ohne weitere Bibliothek |
| Kontoanbindung (Online-Banking) bewusst nicht | Bräuchte kostenpflichtige Dienste oder Bankzugänge auf dem Server – widerspricht „kostenlos“ und dem Schutzbedarf |

## In Phase 10a getroffene Entscheidungen

| Entscheidung | Begründung |
|---|---|
| Phase 10 in zwei Schritte geteilt | Alles, was ohne deine Konten geht, ist fertig und getestet; der Start auf dem Server braucht dich (Oracle, DuckDNS) |
| Backups mit age verschlüsselt, geheimer Schlüssel nur im Passwortmanager | Backups enthalten Finanz-, Dokument- und Standortdaten; Kopien außerhalb des Servers werden dadurch unbedenklich |
| Firewall bei Oracle über `/etc/iptables/rules.v4` statt UFW | Oracle-Ubuntu-Images blockieren alles außer SSH per iptables; UFW wirkt dort laut Oracle nicht |
| Überwachung mit ntfy statt E-Mail | Kostenlos, ohne Konto, Push aufs Handy (Android und iPhone); kein Mailserver nötig |
| Meldung nur bei Zustandswechsel | Keine Dauermeldungen bei einem länger bestehenden Problem; Entwarnung, wenn es wieder läuft |
| systemd-Timer statt cron | Verpasste Läufe (Server war aus) werden nachgeholt; Protokolle im Journal |
| Keine „Beschäftigungsprogramme“ gegen Oracles Leerlauf-Regel | Künstliche Last wäre ein Umgehen der Regeln; stattdessen Überwachung, Neustart in der Konsole und verschlüsselte Backups für den Notfall |

## Entscheidungen zur Android-App (0.10.1)

| Entscheidung | Begründung |
|---|---|
| Bau in GitHub Actions statt EAS Build | Kein Expo-Konto nötig, im kostenlosen Kontingent; volle Kontrolle über Schlüssel und Ablauf |
| Nur arm64 | Alle aktuellen Android-Handys; halbiert Bauzeit und Größe |
| Schlüssel mit openssl (PKCS12) | Kein Java auf deinem Rechner oder dem Server nötig; von Android/Gradle nachweislich akzeptiert |
| Push in der APK vorerst nicht | Bräuchte Firebase- und Expo-Konto (kostenlos, aber Konten); Hauptgrund für die APK ist die Hintergrundortung, die ohne Konten funktioniert |

## Offene Entscheidungen (betreffen spätere Phasen)

Diese Punkte brauchen deine Zustimmung, weil sie Kosten oder grundlegende Weichen betreffen. Zur Freigabe von Phase 1 musst du sie noch nicht entscheiden.

1. **iOS ohne Apple Developer Program – entschieden am 02.12.2026: Das ganze Projekt bleibt kostenlos.**
   Auf iPhones läuft SaAnMi als **Web-App auf dem Home-Bildschirm** (iOS 16.4+): kostenloser Web-Push über Apples Push-Dienst ohne Entwicklerkonto. Ankunft und Abfahrt meldet die **Kurzbefehle-App** (Automation „Ankommen“/„Verlassen“) über einen geheimen Link. Eine dauerhafte Live-Position im Hintergrund gibt es auf iPhones damit nicht (nur bei geöffneter App). Das wird in der App offen gesagt.
   **Android:** Die native App wird kostenlos direkt als APK installiert, ohne Play Store (keine Gebühr), mit Hintergrundortung und Push.
   Alternative Life360 geprüft und verworfen: im Gratis-Tarif 2 Orte, 2 Tage Verlauf, Berichte über den Verkauf von Standortdaten, keine Verbindung zu SaAnMi.
2. **Push-Dienst:** Expo Push Service (kostenlos) für die Android-App; für FCM ist ein kostenloses Firebase-Projekt nötig. Browser und iPhones bekommen Web-Push (VAPID, kostenlos, ohne Konto).
3. **Kartenkacheln (umgesetzt in Phase 6):** MapLibre mit **OpenFreeMap**: kostenlos, ohne API-Schlüssel, ohne Registrierung, auf OpenStreetMap-Basis. Die Kacheln von tile.openstreetmap.org scheiden für App-Nutzung wegen deren Nutzungsrichtlinie aus. Später ist Self-Hosting als Ausweichlösung möglich.
4. **Kostenlose Subdomain (Phase 10):** zum Beispiel DuckDNS, mit Let's-Encrypt-Zertifikat über Caddy.
5. **Oracle Cloud:** Das Always-Free-Kontingent für Ampere A1 liegt seit Mitte 2026 bei **2 OCPU und 12 GB RAM** insgesamt, zuvor waren es 4 OCPU und 24 GB. Die Zielkonfiguration im Masterauftrag passt genau dazu. Größer darf die VM nicht werden, sonst entstehen Kosten oder Oracle deaktiviert die Instanz.
6. **Rechtliches bei Kinderkonten (Phase 6):** Die Standortfreigabe für Minderjährige braucht Zustimmungs- und Schutzfunktionen. Die rechtliche Prüfung kann ich nicht ersetzen.
