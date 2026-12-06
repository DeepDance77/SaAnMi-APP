# Changelog

Alle wesentlichen Änderungen an der SaAnMi APP. Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach [Semantic Versioning](https://semver.org/lang/de/).

Bis zur ersten produktiven Version gilt 0.x. Jede abgeschlossene Phase erhöht die zweite Stelle: Phase 1 ergibt 0.1.0, Phase 2 ergibt 0.2.0 und so weiter.

## [Unveröffentlicht]

## [0.17.0] – 2026-12-06 – Einkauf neu gestaltet

### Hinzugefügt
- **Eine Gesamtliste**: Oben im Einkauf steht alles, was gekauft werden muss – aus allen Listen, automatisch nach Geschäft sortiert (Reihenfolge wie unter „Geschäfte verwalten“), Artikel ohne Geschäft zuletzt. Erledigte sind eingeklappt
- **Neuer Eintrag** über den Knopf ganz unten: Artikel, Menge und Geschäft als **Auswahlliste** (Favoriten mit ★ zuerst) statt der vielen Geschäfts-Knöpfe
- **Vorschläge**: Früher eingetragene Artikel erscheinen als Vorschlag (häufige zuerst) – antippen setzt sie mit Menge und Geschäft wieder auf die Liste, ✕ löscht den Vorschlag. Vorhandene Artikel werden bei der Aktualisierung übernommen
- **Erinnerungen**: „Heute 18:00“, „Morgen 10:00“, „Samstag 10:00“ oder eigener Zeitpunkt, für einen selbst oder ausgewählte Familienmitglieder. Zur Zeit kommt eine Push-Meldung mit den offenen Artikeln (z. B. „Einkaufen: 7 Artikel offen“); antippen öffnet den Einkauf. Ist nichts offen, kommt keine Meldung
- **Dashboard-Kachel „Einkauf“** zeigt eine kurze Übersicht der ersten Artikel mit Menge und Geschäft, der Rest als „+ N weitere Artikel“

### Behoben
- Beim allerersten Öffnen des Einkaufs konnten die Standardgeschäfte doppelt angelegt werden (zwei gleichzeitige Abfragen) – jetzt gesperrt

## [0.16.0] – 2026-12-06 – Startseite mit Leben

### Hinzugefügt
- **Kachel antippen öffnet den Bereich** (z. B. „Einkaufslisten“ → Einkauf); einzelne Einträge in der Kachel öffnen wie bisher direkt den Eintrag
- **Neue Kacheln „Urlaub“** (laufende und kommende Reisen mit Zeitraum und offenen Packpunkten) **und „Wunschlisten“** (Listen mit Wünschen). Damit gibt es zu jedem Bereich aus dem Menü eine Kachel; ein-/ausschalten und Reihenfolge wie bisher unter „Startseite anpassen“
- Wer seine Startseite schon angepasst hatte, bekommt die beiden neuen Kacheln automatisch hinten angehängt (Datenbank-Migration 0012)

### Geändert
- **Kacheln erscheinen nur, wenn es etwas zu zeigen gibt**: keine Termine, keine offenen Aufgaben, keine ungelesenen Nachrichten oder Benachrichtigungen, Einkaufslisten ohne offene Artikel, kein kommender Urlaub, Wunschlisten ohne Wünsche → keine Kachel. Sobald etwas eingetragen wird, taucht sie auf (auch live). Ist alles leer, steht dort „Gerade gibt es nichts Neues“

### Behoben
- **Eingabefelder auf allen Seiten** (nicht nur im Chat) wurden auf Android von der Tastatur verdeckt bzw. saßen zu tief: Die Seite schiebt das aktive Feld jetzt deutlich über die Tastatur und hält unten Abstand zur Navigationsleiste (`react-native-keyboard-controller`, kostenlos, MIT). Auch die Anmeldeseite weicht der Tastatur aus

## [0.15.1] – 2026-12-05 – Chat-Eingabe auf Android

### Behoben
- **Eingabezeile lag unter der Android-Navigationsleiste** (edge-to-edge): Hochkant sitzt sie jetzt etwa 15 % über dem unteren Rand, quer direkt über der Leiste; seitliche Ränder (Navigationsleiste/Kamera-Aussparung im Querformat) werden freigehalten
- **Tastatur verdeckte die Eingabe**: Die Zeile wandert um genau die Tastaturhöhe nach oben (Android-Fenster werden seit Expo SDK 54 nicht mehr verkleinert)
- **Senden-Knopf**: großer runder Knopf, immer antippbar; nimmt zusätzlich den zuletzt vom Eingabefeld gemeldeten Text, falls eine Tastatur Änderungen verzögert meldet
- Alle Seiten halten im Querformat Abstand zur Navigationsleiste

## [0.15.0] – 2026-12-05 – Push in der Android-App

### Hinzugefügt
- **Push-Benachrichtigungen in der Android-App** über den Expo-Push-Dienst mit Firebase Cloud Messaging (beide kostenlos). Die Expo-Projekt-ID steht in `app.json` (nicht geheim), die `google-services.json` kommt beim Bau aus dem GitHub-Secret `GOOGLE_SERVICES_JSON` und liegt nicht im Repository. Ohne das Secret wird wie bisher ohne Push gebaut; der Workflow meldet das
- **Antippen einer Meldung öffnet die passende Seite** (z. B. den Chat), auch wenn die App dadurch erst startet; die Meldung gilt dann als gelesen
- Eigenes kleines Benachrichtigungssymbol (Familie) in der Statusleiste, Kanal „Nachrichten und Erinnerungen“ mit hoher Priorität
- Anleitung in `docs/DEPLOYMENT.md` (Abschnitt „Push für Android“)

## [0.14.0] – 2026-12-05 – Schlanker: Dokumente, Galerie, Budget entfernt; neues App-Icon

### Entfernt
- **Dokumente, Galerie und Haushaltsbudget** aus der App: Menüpunkte, Seiten, Startseiten-Kachel „Haushaltsbudget“, Abschnitte „Dokumente“/„Fotos“ beim Urlaub, Rechte in der Benutzerverwaltung
- Server: Die Endpunkte sind abgeschaltet (`DOCUMENTS_ENABLED`, `GALLERY_ENABLED`, `BUDGET_ENABLED`, Standard `false`); Daueraufträge werden nicht mehr gebucht. Code, Tests und Tabellen bleiben
- Neuer Befehl `python -m app.cli delete-module-data documents|gallery|budget` löscht die Daten eines Bereichs endgültig, bei Dokumenten und Fotos samt Dateien (mit Rückfrage, ohne Rückfrage mit `--yes`)

### Geändert
- **Neues App-Icon**: drei Figuren (Eltern und Kind) mit Herz auf Blau – gezeichnet, ohne Foto. Für Android als adaptives Icon (inkl. einfarbiger Variante für „Designsymbole“), dazu Web-/iPhone-Symbole und Favicon; Vorlagen als SVG in `apps/client/assets/source/`
- CI-Systemtest prüft, dass die entfernten Bereiche auf dem Server 404 liefern

## [0.13.0] – 2026-12-05 – Live-Chat wie bei WhatsApp

### Hinzugefügt
- **Online-Status**: grüner Punkt am Profilbild (Chatliste, Unterhaltung, Startseite „Familie“) und im Chat oben „online“ bzw. „zuletzt online heute um 14:03“. Online ist, wer die App gerade im Vordergrund hat (Handy: App offen; Browser: Tab sichtbar)
- **„schreibt …“** live in der Unterhaltung und in der Chatliste (nur für die anderen Mitglieder der Unterhaltung)
- **Senden ohne Warten**: Die Nachricht erscheint sofort mit „🕓 wird gesendet …“ und erst nach Bestätigung des Servers mit „✓ gesendet“, dann „✓✓ gelesen“. Scheitert der Versand: „⚠ nicht gesendet – antippen zum Wiederholen“
- **Emoji-Auswahl** (😊-Knopf) zusätzlich zur Handy-Tastatur; im Browser sendet Enter, Umschalt+Enter macht eine neue Zeile
- **Einstellung „Online-Status zeigen“** (Einstellungen → Chat): ausgeschaltet sieht niemand, ob und wann man online war
- WebSocket-Protokoll 3: `presence` und `typing` vom Client, Ereignisse `presence`/`typing`; `GET /presence`; Migration `0011_last_seen` (`users.last_seen_at`)

### Geändert
- **Nur noch Textnachrichten** (mit Emojis): Bilder und Dateien werden im Chat abgelehnt, damit der Server wenig Daten hält
- **Nachrichten verschwinden nach 72 Stunden – auch auf dem Server**: Ab dann werden sie nicht mehr ausgeliefert; der Worker löscht sie endgültig samt älteren Anhängen und den Nachrichten-Benachrichtigungen (die eine Textvorschau enthalten). Einstellbar über `MESSAGE_RETENTION_HOURS`
- **Backups enthalten keine Chat-Nachrichten und keine Benachrichtigungen mehr** (Tabellen ohne Inhalt, Upload-Ordner `messages/` ausgelassen) – sonst lägen Nachrichten bis zu 14 Tage in Backups
- Echtzeit-Ereignisse werden in der Ereignisschleife der jeweiligen Verbindung gesendet

### Behoben
- Änderungen am Familienlogo kamen nicht live bei den anderen an (Ereignis wurde im Client verworfen)

## [0.12.0] – 2026-12-05 – Familienkarte entfernt, Seitenmenü am Handy

### Entfernt
- **Familienkarte (Family Locator)** aus der App: Menüpunkt, Startseiten-Kachel, Karten- und Ortsseiten, Standortfreigabe, Hintergrund-Ortung. Die Android-App enthält keine Standort-Bibliotheken mehr (`expo-location`, `expo-task-manager`, MapLibre) und fragt **keine Standortrechte** mehr an (Standortrechte zusätzlich ausdrücklich gesperrt). Die App wird dadurch kleiner
- Server: Die Standort-Endpunkte (`/location/*`, auch der iPhone-Kurzbefehl) sind abgeschaltet (`LOCATOR_ENABLED=false`, Standard). Der Code bleibt im Repository und ist weiter getestet; Datenbanktabellen bleiben bestehen
- Neuer Befehl `python -m app.cli locator-delete-data` löscht alle gespeicherten Standorte, Verläufe, Favoritenorte und Freigaben endgültig (mit Rückfrage)
- In der Benutzerverwaltung wird das Recht „Familienkarte“ nicht mehr angeboten; gespeicherte Startseiten-Auswahl mit der Karte wird einfach übersprungen

### Hinzugefügt
- **☰ oben links am Handy** öffnet ein Seitenmenü mit allen Bereichen (nur die mit Berechtigung), die aktuelle Seite ist hervorgehoben; antippen außerhalb oder ✕ schließt es. Die Leiste unten bleibt. Am Tablet/Computer weiterhin die feste Seitenleiste
- Menüeinträge an einer Stelle (`src/navigation/menu.ts`), genutzt von Seitenmenü und „Mehr“

## [0.11.1] – 2026-12-05 – Darstellung auf Android-Handys

### Behoben
- **Startseite in der Android-App**: Die Kacheln nutzten eine Prozent-Höhe (`h-full`), die Android innerhalb einer scrollbaren Seite anders auflöst als der Browser – eine Kachel konnte dadurch riesig werden und die übrigen weit nach unten schieben. Jetzt füllen Kacheln nur ihre Zeile (`grow`); gleich hohe Kacheln nebeneinander bleiben am Tablet/Computer erhalten
- **Layout passt sich der Systemschrift an** (z. B. Samsung „Schriftgröße“/„Bildschirmzoom“): Spalten und Seitenleiste richten sich nach Breite ÷ Schriftfaktor. Die Seitenleiste erscheint nur, wenn auch die Höhe für alle Menüpunkte reicht – am Handy quer bleibt die Leiste unten
- **Familienlogo kleiner**: etwa zwei Drittel der Bildschirmbreite, höchstens 300 Punkte

## [0.11.0] – 2026-12-04 – Android-App direkt vom eigenen Server

### Hinzugefügt
- **Android-App zum Herunterladen in der App**: Einstellungen → „Android-App“ (im Browser und in der Android-App). Heruntergeladen wird über einen kurzlebigen, signierten Link (15 Minuten), ohne Zugangstoken in der Adresse
- **Update-Hinweis** auf der Startseite der Android-App, sobald auf dem Server eine neuere Version liegt (geprüft beim Öffnen und beim Zurückkehren in die App, höchstens alle 6 Stunden)
- **Upload für Administratoren** (Einstellungen → Android-App → „Neue Version hochladen“): Der Server prüft ohne Android-Werkzeuge Paketname, Version (nicht älter als die vorhandene) und Signaturschlüssel (muss zur ersten hochgeladenen APK passen, sonst würde Android das Update ablehnen)
- **Familienlogo auf der Startseite**: ein Familienfoto als ovales Logo, die Namen im Bogen darüber (Standard: Vornamen der Familie ohne Gäste, Text änderbar). Verwalten unter Einstellungen → „Familienlogo“ (nur mit Verwaltungsrecht); das Foto wird ohne Metadaten (EXIF/GPS) gespeichert, liegt nur auf dem eigenen Server und wird nur Angemeldeten gezeigt; Änderungen erscheinen sofort bei allen (Echtzeit). Neue Abhängigkeit `react-native-svg` (SDK-58-Version 15.16.0), Migration `0010_family_logo`
- Der Android-Workflow vergleicht die Server-Prüfung bei jedem Bau mit `apksigner`
- CI-Systemtest: 40-MB-APK über Caddy hochladen und per Link herunterladen

### Geändert
- Caddy erlaubt für den APK-Upload bis 150 MB; für alle anderen Uploads bleibt es bei 30 MB
- Backups lassen die Android-App (`uploads/app-releases`) aus – sie lässt sich jederzeit neu hochladen

### Behoben
- `opentelemetry-api` unter 1.46 festgehalten: Die neue Version 1.46 bricht mit der in FastAPI eingebauten Anbindung jede Anfrage ab (CI hat es gefunden, bevor es beim nächsten Neubau auf den Server kam)
- `check-production.sh`: Die Prüfung der offenen Ports lief mit Python 3.12 nicht und wurde still übersprungen; jetzt wird sie ausgeführt bzw. ein Fehler gemeldet

## [0.10.1] – 2026-12-02 – Android-App als APK

### Hinzugefügt
- **APK-Bau in GitHub Actions** (kostenlos, ohne Expo-, Google- oder Play-Store-Konto): von Hand mit der Server-Adresse starten, APK als Download
- Eigener Signaturschlüssel: `android-keystore.sh` erzeugt ihn nur mit openssl; das Expo-Plugin `withReleaseSigning` liest ihn aus GitHub-Secrets; `versionCode` steigt mit der Version, damit Updates sich installieren lassen
- Testbau bei Änderungen der nativen Konfiguration, inklusive Prüfung, dass die APK mit dem eigenen Schlüssel signiert ist
- Anleitung in DEPLOYMENT.md, Abschnitt 5

## [0.10.0] – 2026-12-02 – Phase 10a: Betrieb vorbereitet

### Hinzugefügt
- `server-setup.sh`: Ubuntu-Server in einem Schritt vorbereiten (Updates, Docker, Firewall – auch die iptables-Regeln der Oracle-Images –, fail2ban, SSH nur mit Schlüssel, Auslagerungsdatei); mit Probelauf `--dry-run`
- `init-env.sh`: `.env` mit sicheren Zufallswerten; erzeugt das Backup-Schlüsselpaar und zeigt den geheimen Teil nur einmal an
- `check-production.sh`: prüft die Konfiguration vor dem Start (Platzhalter, Schlüssellängen, Dateirechte, CORS, offene Ports …)
- **Verschlüsselte Backups** mit age; Wiederherstellung mit dem geheimen Schlüssel aus dem Passwortmanager
- `verify-backup.sh`: Probelauf – ist das Backup lesbar und passt der Schlüssel?
- `monitor.sh`: Überwachung (Erreichbarkeit, Container, Speicher, Backup-Alter, Zertifikat) mit Push aufs Handy über ntfy, nur bei Zustandswechsel
- `install-timers.sh`: systemd-Timer für tägliches Backup, Überwachung und optional DuckDNS
- Schritt-für-Schritt-Anleitung vom Oracle-Konto bis zur laufenden App (DEPLOYMENT.md)
- CI: Shellcheck, Betriebstests und verschlüsselter Wiederherstellungstest bei jedem Pull Request

## [0.9.0] – 2026-12-02 – Phase 9: Haushaltsbudget

### Hinzugefügt
- **Haushaltsbücher** (z. B. „Familienhaushalt“, „Mein Konto“) mit eigener Mitgliederliste und Rollen **Ansehen / Buchen / Verwalten**; Standardkategorien für Ausgaben und Einnahmen, eigene Kategorien mit Farbe
- **Einnahmen und Ausgaben erfassen**, ändern, löschen; Suche in Notizen
- **Monatsübersicht:** Einnahmen, Ausgaben, Saldo, Ausgaben je Kategorie; **Verlaufsdiagramm** über 6 Monate
- **Budgetgrenzen** je Kategorie und Monat mit Ampel (ab 80 % gelb, über 100 % rot) und Meldung bei 80 % und 100 % – **ohne Beträge**
- **Gemeinsame Kosten:** wer hat bezahlt, auf wen wird aufgeteilt (auf den Cent genau), „X schuldet Y …“ mit Ausgleich per Knopfdruck
- **Daueraufträge** (Miete, Gehalt, Kindergeld …), auch „am Monatsende“; fällige Monate werden sofort bzw. vom Worker gebucht
- **CSV-Export** je Monat oder Jahr für Excel/LibreOffice/Numbers
- Dashboard-Kachel „Haushaltsbudget“, Benachrichtigungseinstellung „Budgetgrenzen“
- Datenbankmigration `0009_budget`

### Sicherheit
- Finanzdaten nur für eingetragene Mitglieder – **auch Administratoren sehen fremde Bücher nicht**; zusätzlich gilt das individuelle Bereichsrecht „Budget“
- Sicherheitsprotokoll für Anlegen, Mitgliederänderungen, Löschen und jeden Export; CSV gegen Formel-Einschleusung geschützt

### Behoben
- Beträge mit Tausenderpunkt ohne Komma („3.200“) wurden als ungültig abgelehnt (betraf auch Wunschlisten-Preise; im Browser-Test entdeckt)
- Bedienungshilfen: gleichlautende Auswahlfelder (z. B. „Bezahlt von Andreas“ / „Aufteilen auf Andreas“) sind für Screenreader jetzt unterscheidbar

## [0.8.0] – 2026-12-02 – Phase 8: Wunschlisten, Essensplan, Pinnwand

### Hinzugefügt
- **Wunschlisten:** eigene Wunschlisten und gemeinsame Familienwünsche; Wünsche mit Link, Preis, Priorität und Bild (ohne Standortdaten); als erfüllt markieren; Sichtbarkeit Familie, ausgewählte Personen oder nur ich; **Reservieren mit Überraschungsschutz** – wer sich etwas wünscht, sieht nicht, ob schon reserviert wurde
- **Rezepte:** Familienrezepte mit Zutaten (Menge, Einheit, Hinweis), Zubereitung, Foto, Originallink; Suche auch nach Zutaten; persönliche Favoriten; Portionen anpassen rechnet die Mengen um
- **Essensplan:** Wochenansicht (Montag bis Sonntag) mit Frühstück, Mittag, Abend, Snack; Rezept oder freier Text („Pizza bestellen“)
- **Zutaten auf die Einkaufsliste:** für ein Rezept oder die ganze geplante Woche, umgerechnet auf die Portionen, gleiche Zutaten zusammengefasst, mit Hinweis „für …“
- **Familien-Pinnwand:** Info, Wichtig, Ankündigung; Bild; Ablaufzeit; Anheften (Verwaltung); Kommentare; Meldungen an die Familie („Wichtig: …“) und an den Autor bei Kommentaren; live
- Dashboard-Kacheln „Pinnwand“ und „Essensplan“; Benachrichtigungseinstellung „Pinnwand“
- Navigation: Pinnwand, Essensplan, Wunschlisten in der Seitenleiste und am Handy unter „Mehr“
- Datenbankmigration `0008_wishlists_meals_board`

### Behoben
- **Abmeldung bei zwei offenen Browser-Tabs:** Erneuerten zwei Tabs gleichzeitig ihre Sitzung, hielt der Server das für Token-Diebstahl und meldete überall ab (Fehler seit Phase 2, im Browser-Test entdeckt). Jetzt gibt es dafür 30 Sekunden Kulanz, nur im Browser und ohne neues Refresh-Token

## [0.7.0] – 2026-12-02 – Phase 7: Urlaub, Dokumente, Galerie

### Hinzugefügt
- **Urlaubsplaner:** Reiseziel, Zeitraum, Teilnehmer, Unterkunft, An- und Rückreise, Notizen, Erinnerung (Kalendertermin mit Erinnerung am Vorabend um 18 Uhr), gemeinsame Packliste (live), verknüpfte Dokumente und Alben, Änderungsmeldungen an Teilnehmer
- **Dokumentenverwaltung:** PDF und Bilder hochladen, Kategorien, Personen zuordnen, Suche und Filter, Vorschau, Anzeigen und Herunterladen; **standardmäßig privat**, Freigabe für einzelne Personen oder die Familie; Zugriffsprotokoll
- **Familiengalerie:** Alben (Familie oder ausgewählte Mitglieder), bis zu 20 Fotos pro Upload, Vorschaubilder, Fotos ohne Standortdaten mit Aufnahmedatum, Personen, Kommentare, persönliche Favoriten, Herunterladen, Löschen
- Benachrichtigungen „Neuer Urlaub / Urlaub geändert“, „Neues Dokument“, „Neue Fotos“, „Kommentar zu deinem Foto“ (auch per Push und Service Worker)
- Navigation: Urlaub, Dokumente, Galerie in der Seitenleiste und am Handy unter „Mehr“
- Datenbankmigration `0007_trips_docs_gallery`

### Behoben
- **Bedienungshilfen im Browser:** Kontrollkästchen (Einkauf, Aufgaben, Rechte, Packliste), Auswahl-Chips und Knöpfe meldeten „angehakt“, „ausgewählt“ und „deaktiviert“ nicht an Screenreader

## [0.6.1] – 2026-12-02 – Kostenlose iPhone-Lösung

### Hinzugefügt
- **Web-Push** für Browser und iPhones (Web-App auf dem Home-Bildschirm, iOS 16.4+), ohne Apple Developer Program: Service Worker, Manifest, Symbole, „Push aktivieren“ in den Einstellungen mit Anleitung für iPhones; Versand direkt aus dem Worker (VAPID, `pywebpush`); `python -m app.cli vapid-keys`
- **iPhone-Kurzbefehle** für Ankunft und Abfahrt: geheime Links je Person und Ort (erneuern, löschen), Schritt-für-Schritt-Anleitung im Orts-Editor, Kopieren per Knopf
- Datenbankmigration `0006_webpush_shortcuts`
- CI prüft Service Worker, Manifest und Sicherheitsrichtlinie über Caddy

### Behoben
- **Karte in Produktion:** Die Sicherheitsrichtlinie (CSP) blockierte die Web-Worker von MapLibre. Ergänzt um `worker-src 'self' blob:`; im Browser mit derselben Richtlinie nachgewiesen.
- Einstellungen behaupteten „Im Browser gibt es keine Push-Nachrichten“. Das stimmt nicht mehr.

### Entscheidung
- Das gesamte Projekt bleibt kostenlos: kein Apple Developer Program, kein Play Store (Android per APK). Life360 als Alternative geprüft und verworfen.

## [0.6.0] – 2026-12-02 – Phase 6: SaAnMi Family Locator

### Hinzugefügt
- **Standortfreigabe** je Person: bewusst einschalten, befristen (1/8/24 Std.), pausieren (1 Std., 8 Std., bis auf Weiteres), beenden; Status immer oben auf der Familienkarte
- **Sichtbarkeit:** ganze Familie oder nur ausgewählte Personen; Akkustand optional
- **Kinderkonten:** Freigabe erst nach Zustimmung eines Elternteils, einschalten nur durch das Kind selbst
- **Familienkarte** (MapLibre, OpenFreeMap): Profilbilder, Genauigkeitskreise, Favoritenorte; Liste mit Ort, Alter, Genauigkeit, „veraltet“ und „Simulation“; Live-Aktualisierung
- **Favoritenorte** mit Kategorie, Adresssuche (Nominatim) oder Antippen auf der Karte, Radius (100/200/500 m oder eigener), aktiv/deaktiviert
- **Ankunfts- und Abfahrtsmeldungen** mit zuverlässiger Erkennung (Genauigkeitsfilter, Pufferzone, zeitliche Stabilisierung, GPS-Sprungschutz, Nachreichen nach Verbindungsabbruch); je Person und Ort: Ankunft/Abfahrt getrennt, eigene Empfänger, Ruhezeit
- Hintergrundortung und Geofencing des Betriebssystems auf iOS/Android (expo-location, expo-task-manager); im Browser nur bei geöffneter App
- Optionaler Standortverlauf mit Löschfrist; „Alle meine Standortdaten löschen“
- Dashboard-Kachel „Familienkarte“ mit echten Daten
- Echtzeit-Ereignisse `location` und `notification`
- Datenbankmigration `0005_locator`
- ESLint (Expo-Konfiguration) im Client und in der CI

### Behoben
- Echtzeit-Client hat neue Ereignistypen verworfen (feste Liste)
- Testattrappe für `useFocusEffect` lief nur einmal; dadurch blieben Dashboard-Daten im Test ungeladen
- Doku Phase 5: Lese-Ereignis heißt `user_id` (nicht `by`); `notification`-Ereignis gab es vor Phase 6 nicht

## [0.5.0] – 2026-12-02 – Phase 5: Einkaufsmanager und Familiennachrichten

### Hinzugefügt
- **Einkaufsmanager:** mehrere Listen, Artikel mit Menge, Notiz und Kategorie, Geschäfte (Aldi, Lidl, REWE, EDEKA, dm, Baumarkt, Sonstige; frei änderbar und sortierbar), persönliche Lieblingsgeschäfte, Sortierung nach Geschäft, Abhaken mit Person und Zeitpunkt, erledigte Artikel entfernen
- **Echtzeit:** Änderungen an Einkaufslisten und neue Nachrichten erscheinen sofort auf allen Geräten (WebSocket, Anzeige „● Live“); automatischer Neuaufbau der Verbindung
- **Familiennachrichten:** Einzel- und Gruppenchats, Verlauf mit Nachladen, Bilder und PDF-Anhänge, Lesebestätigung („✓ gesendet“, „✓✓ gelesen“), Ungelesen-Zähler am Tab, Push-Benachrichtigung bei neuen Nachrichten
- Dashboard-Kacheln „Einkauf“ und „Nachrichten“ mit echten Daten
- Navigation am Smartphone: Start, Kalender, Einkauf, Nachrichten, Mehr
- Datenbankmigration `0004_shopping_messages`
- Gesundheitsprüfung für den Hintergrunddienst `worker` (`python -m app.worker --healthcheck`)

### Behoben
- Ausgeblendete Tabs waren am Smartphone gar nicht mehr erreichbar (z. B. `/settings`)
- CI: Worker-Image wurde aus dem Internet gesucht statt lokal gebaut; `docker compose up --wait` brach ab, weil der Worker keine Gesundheitsprüfung hatte

## [0.4.0] – 2026-12-02 – Phase 4: Kalender, Aufgaben, Benachrichtigungen

### Hinzugefügt
- **Familienkalender:** Termine mit Ort, Notizen, Teilnehmern, Kategorien (Termin, Geburtstag, Ferien, Urlaub, Sonstiges), ganztägig und mehrtägig, privat; Wiederholungen (täglich bis jährlich, RFC 5545, Berechnung in Europe/Berlin), einzelne Vorkommen auslassen; Erinnerungen; Tages-, Wochen- und Monatsansicht; Farbe je Familienmitglied; Filter „Nur meine“
- **Aufgaben:** Zuständige, Fälligkeit, Priorität, Wiederholung (Fälligkeit rückt beim Erledigen weiter, mit Verlauf), Erinnerungen, Erledigt/Wieder öffnen, Filter Meine/Alle offenen/Erledigt, überfällige Aufgaben hervorgehoben
- **Benachrichtigungssystem:** gemeinsamer Dienst für alle Module, Verlauf in der App mit Glocke und Zähler, Deduplizierung, Push nach persönlichen Einstellungen, ehrlicher Zustellstatus
- **Push-Grundsystem:** Geräte-Registrierung (Expo Push Token), Hintergrunddienst `worker` (Erinnerungen, Versand, Quittungen, Wiederholungen bei Fehlern, Deaktivierung ungültiger Geräte), Lebenszeichen in `/health/ready`
- Dashboard-Kacheln „Nächste Termine“, „Meine Aufgaben“, „Bald fällig“ und „Benachrichtigungen“ mit echten Daten
- Navigation: Tabs Start, Kalender, Aufgaben, Familie, Einstellungen; Benutzerverwaltung jetzt unter Einstellungen
- Datenbankmigration `0003_calendar_tasks`

### Behoben
- Schneller Filter- oder Ansichtswechsel konnte veraltete Ergebnisse anzeigen (ältere Antwort überschrieb neuere)
- Worker hätte Quittungen nach der Datenbankuhr statt nach eigener Zeit abgefragt
- Zwei Uhrzeitfelder im Terminformular hatten für Screenreader denselben Namen

## [0.3.0] – 2026-12-02 – Phase 3: Dashboard und Designsystem

### Hinzugefügt
- Hauptnavigation: Tab-Leiste am Smartphone, Seitenleiste ab Tablet-Breite; Tabs je Berechtigung (Start, Familie, Einstellungen, Verwaltung)
- Familien-Dashboard mit persönlicher Begrüßung (Tageszeit in deutscher Zeit), Datum und Kacheln für Familie, Termine, Aufgaben, Einkauf, Nachrichten, Erinnerungen, Benachrichtigungen und Familienkarte; nur Kacheln mit Berechtigung
- Dashboard anpassen: Kacheln ein-/ausblenden und sortieren, gespeichert im Profil (`settings.dashboard_widgets`, im Backend geprüft)
- Responsives Raster: 1/2/3 Spalten für Handy/Tablet/Desktop
- Manueller Hell/Dunkel-Schalter („Wie System“, „Hell“, „Dunkel“), wirkt sofort und auf allen Geräten
- Familienseite und Einstellungsseite (Darstellung, Benachrichtigungen, angemeldete Geräte, Serverstatus, Abmelden)
- Designsystem: Breakpoints und Layout-Hilfen in den Tokens; neue Komponenten (Icon, IconButton, ListItem, SectionTitle, EmptyState, Badge); Symbole über Ionicons

### Geändert
- Profilseite enthält nur noch persönliche Daten, Profilbild und Passwort; Darstellung, Benachrichtigungen und Geräte sind in die Einstellungen umgezogen

### Behoben
- Begrüßung zeigte wegen deutscher Zeitformatierung („07 Uhr“) immer „Guten Abend“
- „Wie System“ ignorierte im Web ein dunkel eingestelltes Gerät
- Aktiver Eintrag der Seitenleiste war schlecht lesbar (Blau auf Blau)

## [0.2.0] – 2026-12-02 – Phase 2: Benutzerverwaltung

### Hinzugefügt
- Datenmodell für Familien, Benutzer, individuelle Rechte, Sitzungen und Sicherheitsprotokoll (Migration `0002_users`)
- Anmeldung mit Benutzername oder E-Mail; Access-Token (15 Min.) und rotierendes Refresh-Token mit Diebstahlerkennung; Abmelden; Geräteübersicht mit Abmeldung einzelner Geräte
- Web: Refresh-Token als HttpOnly-Cookie mit CSRF-Schutz; iOS/Android: Ablage im Keychain/Keystore
- Rate Limiting und Kontosperre nach 5 Fehlversuchen; einheitliche Fehlermeldung gegen Konto-Ausspähung
- Rollen (Administrator, Erwachsener, Kind, Gast) mit Standardrechten und individuellen Abweichungen pro Person und Bereich; zentrale Rechteprüfung im Backend mit automatischem Test aller Endpunkte
- Benutzerverwaltung: anlegen, bearbeiten, Rolle, (de)aktivieren, löschen, Passwort setzen, entsperren; Schutz des letzten Administrators und gegen Rechteausweitung
- Profil: Name, Profilbild (Metadaten wie GPS werden entfernt), Passwort ändern, Design-Einstellung, Benachrichtigungseinstellungen
- Sicherheitsprotokoll mit Ansicht für Verwalter
- Kommandozeile: `create-admin` und `reset-password`
- WebSocket verlangt Anmeldung (Protokoll 2)
- App: Anmeldeseite, persönliche Startseite mit Familie und freigegebenen Modulen, Profil, Benutzerverwaltung mit Rechte-Matrix

### Geändert
- API-Client erneuert Sitzungen automatisch und wertet Antworten robuster aus
- CI-Systemtest legt einen Administrator an und prüft Anmeldung und Profilbild-Upload im laufenden Docker-System

## [0.1.0] – 2026-12-02 – Phase 1: Projektgrundlage

### Hinzugefügt
- Monorepo-Struktur (`apps/`, `packages/`, `infrastructure/`, `docs/`) mit npm-Workspaces
- Backend-Grundgerüst: FastAPI, Konfiguration über Umgebungsvariablen mit Sperre gegen unsichere Produktionswerte, Sicherheits-Header, CORS, Health- und Readiness-Endpunkte, WebSocket-Grundgerüst
- Argon2id-Passwort-Hashing (vorbereitet für Phase 2)
- SQLAlchemy 2 + Alembic, Basismigration mit PostGIS, pgcrypto, citext und der Tabelle `app_meta`
- Client-Grundgerüst: Expo SDK 58, Expo Router, React Native Web, TypeScript, NativeWind, Startseite mit Serverstatus, hellem und dunklem Modus
- Gemeinsame Pakete `shared-types`, `validation` und `design-system`
- Docker Compose mit Caddy (HTTPS), Backend und eigenem PostgreSQL+PostGIS-Image für ARM64, getrennten Datenbankrollen und internem Datenbanknetz
- Backup-, Wiederherstellungs- und automatisches Wiederherstellungstest-Skript
- GitHub Actions CI: Lint, Tests, Web-Build, Backup-Test, Multi-Arch-Image-Builds, Systemstart
- Vollständige Dokumentation in `docs/`
