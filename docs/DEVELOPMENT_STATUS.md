# Entwicklungsstand – SaAnMi APP

**Version:** 0.17.0 · **Phase:** 10b (in Betrieb) · **Stand:** 06.12.2026

> **Vorgabe seit 02.12.2026:** Das ganze Projekt bleibt kostenlos – kein Apple Developer Program, kein Play Store.

| Phase | Status |
|---|---|
| 1 – Projektgrundlage | ✅ freigegeben (PR #1) |
| 2 – Benutzerverwaltung | ✅ freigegeben (PR #2) |
| 3 – Dashboard und Designsystem | ✅ freigegeben (PR #3) |
| 4 – Kalender, Aufgaben, Benachrichtigungen | ✅ freigegeben (PR #4) |
| 5 – Einkaufsmanager und Nachrichten | ✅ freigegeben (PR #5) |
| 6 – Family Locator | ✅ freigegeben (PR #6, zusammen mit 0.6.1) |
| 6.1 – kostenlose iPhone-Lösung | ✅ freigegeben (PR #6) |
| 7 – Urlaub, Dokumente, Galerie | ✅ freigegeben (PR #7) |
| 8 – Wunschlisten, Rezepte, Essensplan, Pinnwand | ✅ freigegeben (PR #8) |
| 9 – Haushaltsbudget | ✅ freigegeben (PR #9) |
| 10a – Betrieb vorbereitet | ✅ freigegeben (PR #10) |
| 0.10.1 – Android-APK | ✅ freigegeben; erste signierte APK am 04.12.2026 gebaut (Lauf 47398160156) |
| 10b – Start auf dem Server | ✅ seit 04.12.2026 in Betrieb: https://familie-muntz.duckdns.org (Oracle Always Free, HTTPS, verschlüsselte Backups, Überwachung per ntfy) |
| 0.11.0 – Android-App vom eigenen Server mit Update-Hinweis, Familienlogo | ✅ freigegeben und auf dem Server (04.12.2026) |
| 0.11.1 – Darstellung auf Android-Handys | ✅ umgesetzt, Branch `0.11.1/android-layout`, freigegeben; am Samsung Galaxy S26 bestätigt: alle Kacheln sichtbar |
| 0.17.0 – Einkauf neu: Gesamtliste nach Geschäft, Geschäft per Auswahlliste, Vorschläge, Erinnerungen, Kachel mit Artikelübersicht | ✅ umgesetzt, Branch `0.17/einkauf`. Backend 193 Tests grün (neu: Gesamtliste, Vorschläge inkl. Familientrennung und Rechte, Erinnerungen inkl. Worker-Versand, Migration 0013 mit Vorbefüllung, gleichzeitiger Erstaufruf legt Geschäfte nur einmal an); Client 67 Tests; im Browser (390 px) durchgeklickt: Eintrag mit Geschäft per Auswahlliste, Sortierung nach Geschäft, Vorschlag zurück auf die Liste und löschen, Erinnerung per Schnellwahl und eigener Zeit, Dashboard-Kachel. Push der Erinnerung am Handy noch nicht bestätigt |
| 0.16.0 – Startseite: Kacheln antippbar, nur mit Inhalt, Urlaub und Wunschlisten; Tastatur auf allen Seiten | ✅ freigegeben, Branch `0.16/dashboard`. Backend 185 Tests grün (neu: Migration hängt neue Kacheln an gespeicherte Auswahl, auch zurück); Client 65 Tests; im Browser (390 px): leere Bereiche ohne Kachel, Urlaub/Wunschliste erscheinen mit Inhalt, Kachel öffnet Bereich, Eintrag öffnet Eintrag, Wunschlisten ausschaltbar; Live-Chat und Seitenmenü unverändert. Tastaturverhalten am Handy noch nicht bestätigt |
| 0.15.1 – Chat-Eingabe auf Android | ✅ freigegeben; am Galaxy S26 bestätigt: Chat-Eingabe sitzt höher, Senden geht |
| 0.15.0 – Push in der Android-App (Expo + Firebase) | ✅ freigegeben, Expo/Firebase eingerichtet, APK mit Push gebaut |
| 0.14.0 – Dokumente, Galerie, Budget entfernt; neues App-Icon | ✅ umgesetzt, Branch `0.14/remove-modules`. Backend: Endpunkte abgeschaltet, Löschbefehl getestet (Datenbank und Dateien); Client: Menü ohne die Bereiche (Test mit allen Rechten) |
| 0.13.0 – Live-Chat (online, „schreibt …“, nur Text mit Emojis, 72 h) | ✅ umgesetzt, Branch `0.13/live-chat` (enthält 0.12.0). Backend 182 Tests grün (neu: Online-Status live inkl. zweitem Gerät und Hintergrund, ausblenden, „schreibt …“ nur für Mitglieder und gedrosselt, Ablauf nach 72 h inkl. Dateien und Benachrichtigungen, nur Text); Backup-Test: keine Chat-Inhalte im Backup; Client 70 Tests; im Browser mit zwei Personen: online, „schreibt …“, Nachricht mit Emoji live, ✓✓ gelesen, „zuletzt online“. Auf echten Handys noch nicht bestätigt |
| 0.12.0 – Familienkarte entfernt, Seitenmenü am Handy (☰) | ✅ umgesetzt, Branch `0.11.2/side-menu`; Backend 178 von 178 Tests (neu: Standort-Endpunkte abgeschaltet, Löschbefehl mit Rückfrage), Client 69 von 69. Seitenmenü im Browser (390 px) getestet: Menü öffnet, zeigt alle erlaubten Bereiche, navigiert und schließt; am Computer weiter feste Seitenleiste. Am echten Handy noch nicht bestätigt |

## Phase 6: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Freigabe | an/pausiert/aus, befristet, Pause mit automatischem Ende; ganze Familie oder ausgewählte Personen (auch befristet); Akku optional; Status immer sichtbar |
| Kinderschutz | Zustimmung der Eltern nötig, Einschalten nur durch das Kind; Eltern sehen Status und aktive Freigaben; Widerruf beendet sofort |
| Karte und Liste | MapLibre (Web und nativ), OpenFreeMap, Profilbilder/Initialen, Genauigkeitskreise, Favoritenorte mit Namen; Liste mit Ort, Alter, Genauigkeit, „veraltet“, „Simulation“, Akku; live |
| Favoritenorte | Kategorien, Adresssuche (Nominatim über den Server) oder Antippen auf der Karte (zeigt den eigenen Standort), Radius 50–5000 m, aktiv/deaktiviert |
| Erkennung | Server-seitige Zustandsmaschine: Genauigkeitsfilter, Pufferzone, Stabilisierung (2–3 Messungen), GPS-Sprungschutz, Nachreichen mit richtigem Zeitpunkt, keine Doppelmeldungen |
| Meldungen | je Person und Ort: Ankunft/Abfahrt getrennt, eigene Empfänger, Ruhezeit; über Push, Verlauf und Echtzeit |
| Geräte | iOS/Android: Hintergrundortung + Geofencing des Betriebssystems, Offline-Warteschlange in einer Datei; Browser: nur bei geöffneter App |
| Daten | nur letzter Standort; Verlauf optional mit Frist; alles löschbar inkl. abgeleiteter Meldungen; Worker zieht Fristen nach |
| Qualität | ESLint eingeführt (0 Fehler) und in die CI aufgenommen |

## Phase 10a: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Server | `server-setup.sh` (Updates, Docker, Firewall inkl. Oracle-iptables, fail2ban, SSH-Schlüssel, Swap), Probelauf |
| Konfiguration | `init-env.sh` (Zufallswerte, Backup-Schlüsselpaar), `check-production.sh` |
| Backups | Verschlüsselung mit age, `verify-backup.sh` (Probelauf), Kopie nach Hause ohne offene Ports |
| Überwachung | `monitor.sh` mit ntfy-Push bei Zustandswechsel; systemd-Timer für Backup/Überwachung/DuckDNS |
| Doku | Anleitung vom Oracle-Konto bis zur laufenden App |

## Phase 9: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Haushaltsbücher | mehrere Bücher, eigene Mitglieder mit Rollen Ansehen/Buchen/Verwalten, Standard- und eigene Kategorien |
| Buchungen | Einnahmen, Ausgaben, Ausgleich; Kategorie, Datum, Notiz, Zahler, Aufteilung |
| Auswertungen | Monatsübersicht, Kategorien mit Grenzen (Ampel), Verlauf 6 Monate, Salden und Ausgleichsvorschläge, CSV-Export |
| Automatik | Daueraufträge (Worker, mit Nachholen), Grenzwarnungen 80/100 % ohne Beträge |
| Schutz | Mitgliedschaft + Bereichsrecht, Admins ohne Sonderzugriff, Protokoll für Mitglieder/Löschen/Export |

## Phase 8: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Wunschlisten | eigene und gemeinsame Listen; Link, Preis, Priorität, Bild; erfüllt; Sichtbarkeit Familie/ausgewählte/nur ich; Reservieren mit Überraschungsschutz im Backend |
| Rezepte | Zutaten mit Menge/Einheit, Zubereitung, Foto, Link; Suche (auch Zutaten); Favoriten; Portionen umrechnen |
| Essensplan | Woche Mo–So, vier Mahlzeiten, Rezept oder Text; Woche oder Rezept auf die Einkaufsliste (umgerechnet, zusammengefasst) |
| Pinnwand | Info/Wichtig/Ankündigung, Bild, Ablaufzeit, Anheften, Kommentare, Meldungen, live |
| Dashboard | Kacheln „Pinnwand“ und „Essensplan“ |
| Sitzung | Zwei Browser-Tabs melden sich beim gleichzeitigen Erneuern nicht mehr gegenseitig ab |

## Phase 7: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Urlaubsplaner | Urlaube mit Ziel, Zeitraum, Teilnehmern, Unterkunft, An-/Rückreise, Notizen; Kalendertermin mit Erinnerung; gemeinsame Packliste (live); verknüpfte Dokumente und Alben |
| Dokumente | Hochladen (PDF/Bild), Kategorien, Personen, Suche/Filter, Vorschau, Anzeigen/Herunterladen, Löschen; standardmäßig privat, Freigaben; Zugriffsprotokoll |
| Galerie | Alben (Familie/ausgewählte), Mehrfach-Upload, Vorschaubilder, ohne GPS, Aufnahmedatum, Personen, Kommentare, Favoriten, Herunterladen, Löschen |
| Bedienungshilfen | `aria-checked`/`aria-disabled` für Kontrollkästchen, Chips und Knöpfe (betraf auch frühere Phasen) |

## Version 0.6.1: kostenlose iPhone-Lösung

| Bereich | Inhalt |
|---|---|
| Web-Push | Service Worker, Manifest, Symbole, eigene HTML-Vorlage; „Push aktivieren“ mit Anleitung für iPhones (Home-Bildschirm); Versand aus dem Worker per VAPID; ehrlicher Status; Abo wird beim Abmelden gelöscht |
| iPhone-Kurzbefehle | geheime Links je Person und Ort für „Ankommen“/„Verlassen“, erneuern/löschen, Anleitung und Kopieren im Orts-Editor |
| Sicherheit | CSP-Fehler behoben, der die Karte in Produktion blockiert hätte |

## Tatsächlich ausgeführte Tests (02.–04.12.2026)

**Stand 0.11.0 (04.12.2026):**

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` | ✅ **176 von 176**, davon 15 neu (13 in `test_appupdate.py`, 2 in `test_family_logo.py`). APK-Prüfung: Manifest (UTF-16/UTF-8, Attributnamen über Ressourcen-IDs), Signaturfingerabdruck, kaputte/unsignierte Dateien, Upload nur für Admins, fremdes Paket (422), anderer Schlüssel (409), ältere Version (409), alte Datei wird ersetzt, Download nur mit gültigem Link (verfälscht, verlängert, andere Version, abgelaufen → 404), alter Link nach Update ungültig, Ratenbegrenzung |
| Prüfung „jeder Endpunkt verlangt Anmeldung“ | ✅ einzige Ausnahme `/app/android/download/{token}`, begründet in SECURITY.md |
| Backup/Restore (`test-backup-restore.sh`) | ✅ Android-App landet nicht im Backup, alle anderen Dateien identisch wiederhergestellt |
| Client `tsc` + `eslint` + `jest` | ✅ 0 Fehler, **77 von 77** (neu: Familienlogo-Text und -Bogen, Versionsnummer wie im Android-Bau, Update-Hinweis nur in der Android-App, app.json und package.json gleich) |
| Familienlogo | ✅ `test_family_logo.py` (Namen ohne Gäste in richtiger Reihenfolge, nur Verwaltung ändert, Querformat bleibt, GPS/EXIF entfernt, Ersetzen/Entfernen ohne Dateireste, nur Bilder); im Browser mit dem echten Familienfoto: Upload in den Einstellungen, Logo auf der Startseite am Desktop und am Handy (Mia als Kind). Das Foto liegt nur auf dem Server, nicht im Repository |
| Ende-zu-Ende im Browser (Chromium) | ✅ Admin lädt eine 3-MB-APK hoch, fremd signierte APK wird mit verständlicher Meldung abgelehnt, Einstellungen zeigen die Version, Download über den Link liefert die identische Datei, im Browser kein Update-Hinweis |
| CI (neu) | APK mit 40 MB über Caddy hochladen und herunterladen; Android-Workflow vergleicht die Server-Prüfung mit `apksigner` an der echten APK |
| **Nicht** getestet | Der Update-Hinweis in der echten Android-App und die Installation per Browser-Download auf einem Handy (kein Gerät hier). Die Version 0.10.1 auf den Handys kennt den Hinweis noch nicht: 0.11.0 muss einmal von Hand installiert werden |


**Stand 0.10.1:**

| Test | Ergebnis |
|---|---|
| Expo-Plugin `withReleaseSigning` | ✅ Unit-Test gegen die unveränderte SDK-58-Vorlage (eigener Schlüssel, Debug bleibt, versionCode, wiederholbar, lauter Abbruch bei fremder Vorlage); `expo prebuild` lokal erzeugt die erwartete build.gradle |
| `android-keystore.sh` | ✅ `keytool` liest den openssl-Schlüssel (RSA 4096, PrivateKeyEntry), `jarsigner` signiert und verifiziert damit |
| **APK-Bau in GitHub Actions** | ✅ Lauf 46973239894: APK gebaut (arm64), signiert mit eigenem Schlüssel (`CN=SaAnMi APP`, APK Signature Scheme v2, von `apksigner` bestätigt), als Artefakt hochgeladen. Der erste Lauf scheiterte nur an meinem Prüfschritt (falsches Suchmuster), der Bau selbst war erfolgreich |
| Client `tsc` + `eslint` + `jest` | ✅ 0 Fehler, **73 von 73** |
| **Nicht** getestet | Installation auf einem echten Android-Handy (kein Gerät hier) und Push in der APK (braucht Firebase/Expo-Konto, bewusst nicht eingerichtet) |

**Stand 0.10.0:**

| Test | Ergebnis |
|---|---|
| `shellcheck -x` aller Betriebsskripte | ✅ ohne Befund |
| `test-backup-restore.sh` | ✅ unverschlüsselt wie bisher; **neu verschlüsselt**: kein Klartext im Backup, ohne/mit falschem Schlüssel abgelehnt, byte-identisch wiederhergestellt; Probelauf erkennt gute Backups und falsche Schlüssel; keine entschlüsselten Reste im Temp-Verzeichnis |
| `test-ops.sh` | ✅ Oracle-iptables: 80/443 vor der REJECT-Regel, SSH unverändert, zweiter Lauf ändert nichts, `iptables-restore --test` akzeptiert die Datei; Probelauf auf Ubuntu 24.04 verändert nichts; Überwachung: alles ok → keine Meldung, Datenbankfehler einmal gemeldet, veraltetes Backup, Entwarnung, Ausfall; Produktions-Check lehnt unsichere Werte ab; `init-env` erzeugt passende Schlüssel und eine Konfiguration, die den Check besteht |
| Überwachung gegen die echte API | ✅ gestoppte API → Meldung, laufende API → in Ordnung |
| systemd-Timer | ✅ mit `systemd-analyze` geprüft (Units und Zeitpläne) |
| **Nicht** getestet | Der echte Lauf auf einem Oracle-Server: Den gibt es noch nicht. Docker-Images ließen sich hier nicht laden (Registry gesperrt); der komplette Compose-Stack läuft wie bisher in der GitHub-CI |

**Fehler, die die Tests in Phase 10a gefunden haben (behoben):** Testskript brach durch `pipefail` still ab (eigener Fehler im Test); mehrere Shellcheck-Hinweise.

**Stand 0.9.0** (komplett neu ausgeführt):

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` | ✅ **161 von 161**. Neu: 9 Phase-9-Tests (Aufteilung auf den Cent, Salden, Ausgleichsvorschläge; Monate und Stichtage inkl. Schaltjahr; Admin ohne Mitgliedschaft bekommt überall 404, Rollen Ansehen/Buchen/Verwalten, Entzug wirkt sofort, Protokoll; Kind braucht Bereichsrecht UND Mitgliedschaft; Monatsübersicht, Kategorien, Verlauf, ungültige Beträge; gemeinsame Kosten und Ausgleich; Grenzwarnung je Schwelle einmal, ohne Beträge, nicht für Vormonate; Daueraufträge mit Nachholen, keine Doppelbuchung, Monatsende im Februar; CSV-Export mit BOM, deutschem Format, Formelschutz und Protokoll) |
| Migration `0009_budget` | ✅ hoch, runter, hoch; `alembic check` ohne Abweichungen |
| Client `tsc` + `eslint` + `jest` | ✅ 0 Fehler (4 Warnungen wie bisher), **71 von 71** (neu: Euro-Format mit Minuszeichen, Monate über Jahresgrenzen, Ampel und Balken, Aufteilung wie im Backend, Kachel-Rechte; Tausenderpunkt „3.200“) |
| **Browser-E2E Phase 9** (Andreas Desktop, Sabrina und Mia Handy) | ✅ **10 von 10**: privates Buch für Admin unsichtbar (404); Buch mit Rollen und Grenze; Einnahme 3.200 € und geteilte Ausgabe mit Anteilsvorschau; Sabrinas Buchung erscheint live bei Andreas (Saldo, 90 %); Warnung ohne Beträge, Mia nur lesend; Ausgleich; Dauerauftrag sofort gebucht; CSV-Download geprüft; Dashboard-Kachel; Zugriff entziehen wirkt sofort |
| **Browser-E2E Regression** | ✅ Phase 2: 11/11, 3: 8/8, 4: 11/11, 5: 10/10, 6: 12/12, 0.6.1: 8/8, 7: 11/11, 8: 12/12 |
| CI-Systemtest | Ergänzt um Haushaltsbuch, Buchung, Monatsübersicht und CSV-Export über Caddy (Befehle lokal gegen die API geprüft); läuft in GitHub Actions mit dem Pull Request |

**Fehler, die die Tests in Phase 9 gefunden haben (behoben):** „3.200“ wurde als ungültiger Betrag abgelehnt (Browser-Test; betraf auch Wunschlisten aus Phase 8). Die neue Migration hätte die CI-Stilprüfung nicht bestanden (lokal mit denselben Befehlen wie die CI entdeckt).

**Stand 0.8.0:**

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` | ✅ **152 von 152**. Neu: 7 Phase-8-Tests (Überraschungsschutz inkl. „nicht einmal ob“, Doppelreservierung 409, nur Reservierende hebt auf, ungültiger Link; Sichtbarkeit privat/ausgewählt/Familie und gemeinsame Liste; Wunschbild ohne GPS; Rezept mit Portionen → Einkaufsliste, Kinder nur lesen, Suche nach Zutat, persönliche Favoriten; Wochenplan mit zusammengefassten Zutaten, gelöschtes Rezept bleibt als Text, Verschieben; Pinnwand mit Meldungen nur an Leseberechtigte, Kommentar-Meldung, Anheften/Bearbeiten/Löschen nach Rechten, Gäste lesen nur; Ablauf von Ankündigungen) und 1 Sitzungstest (zwei Tabs, Gegenprobe: schlägt ohne Korrektur fehl) |
| Migration `0008_wishlists_meals_board` | ✅ hoch, runter, hoch; `alembic check` ohne Abweichungen |
| Client `tsc` + `eslint` + `jest` | ✅ 0 Fehler (4 Warnungen wie bisher), **66 von 66** (neu: Preise und Mengen deutsch, Portionen umrechnen, Wochen über Monats-, Jahres- und Zeitumstellung, Kachel-Rechte) |
| **Browser-E2E Phase 8** (Andreas Desktop, Mia und Sabrina Handy) | ✅ **12 von 12**: Mia legt Wunsch mit Preis, Priorität, Bild an (ungültiger Preis verständlich abgelehnt); Andreas reserviert, Sabrina sieht „Reserviert von Andreas“; Mia sieht keinerlei Hinweis; Rezept mit 6 statt 4 Portionen (750 g, 1,5 Dose), Favorit, Einkaufsliste per API nachgeprüft; Essensplan und „Woche auf Einkaufsliste“; Mia ohne Planungsrechte; Sabrinas wichtiger Beitrag, Mia über die Meldung zum Beitrag und Kommentar; Kommentar-Meldung; Anheften sortiert nach oben; Echtzeit ohne Neuladen; Dashboard-Kacheln |
| **Browser-E2E Regression** | ✅ Phase 2: 11/11 (nach der Sitzungskorrektur 5 Läufe hintereinander), 3: 8/8, 4: 11/11, 5: 10/10, 6: 12/12, 0.6.1: 8/8, 7: 11/11 |
| CI-Systemtest | Ergänzt um Wunschliste, Rezept → Einkaufsliste und Pinnwand über Caddy; die Befehle habe ich lokal gegen die API geprüft, der Lauf in GitHub Actions folgt mit dem Push |

**Fehler, die die Tests in Phase 8 gefunden haben (behoben):** Gleichzeitiges Erneuern der Sitzung aus zwei Browser-Tabs meldete überall ab (Phase-2-Browser-Test schlug in 1 von 3 Läufen fehl; Ursache im Backend, nicht im Test).

**Stand 0.7.0:**

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` | ✅ **144 von 144**. Neu: 10 Tests (Urlaub mit Kalendertermin und Erinnerungszeit, Termin im Kalender gesperrt, Meldungen an Teilnehmer, Prüfungen, Packliste für Teilnehmer inkl. Kinder; Dokumente privat auch für Admins, gezielte Freigabe, Familienfreigabe, Zugriffsprotokoll, Bild ohne GPS mit Vorschau, Filter, Kinder ohne Zugriff, ungültige Dateien; Urlaubsseite nur mit sichtbaren Dokumenten/Alben; Galerie mit Aufnahmedatum (Zeitzone), Download-Name, eine Meldung pro Upload, Personen, Favoriten, Kommentare, Löschrechte; Album nur für ausgewählte; Upload alles oder nichts) |
| Migration `0007_trips_docs_gallery` | ✅ hoch, runter, hoch; `alembic check` ohne Abweichungen |
| Client `tsc` + `eslint` + `jest` | ✅ 0 Fehler, **62 von 62** (neu: Urlaubsformular inkl. Sommer-/Winterzeit, Urlaubsstatus nach deutschem Kalendertag, Foto-Raster) |
| **Browser-E2E Phase 7** (Andreas Desktop, Sabrina Handy) | ✅ **11 von 11**: Urlaub anlegen und Kalendertermin; Meldung und Navigation über „Mehr“; Packliste live in beide Richtungen; Dokument aus dem Urlaub (Titel aus Dateiname, Kategorie vorausgewählt); neues Dokument privat; gezielte Freigabe mit Meldung und Download (unverändert); Album zum Urlaub mit 2 Fotos; gespeicherte Fotos ohne GPS mit Aufnahmedatum; Favorit und Kommentar; Kommentar-Meldung und „Meine Favoriten“; Urlaubsseite bündelt alles |
| **Browser-E2E Regression** | ✅ Phase 2: 11/11, 3: 8/8, 4: 11/11, 5: 10/10, 6: 12/12, 0.6.1: 8/8 |

**Fehler, die die Tests in Phase 7 gefunden haben (behoben):** Kontrollkästchen meldeten ihren Zustand im Browser nicht (Browser-Test → betraf auch Einkauf, Aufgaben, Rechteverwaltung, Chips und Knöpfe).

**Stand 0.6.1:**

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` | ✅ **134 von 134**. Neu: 5 Web-Push-Tests (Anmeldung und Prüfung, Schlüssel nur wenn eingerichtet, Status „vom Push-Dienst angenommen“, 410 deaktiviert das Abo, nicht eingerichtet oder offline: ehrlicher Status bzw. Wiederholung, echte Verschlüsselung + VAPID-Signatur mit pywebpush) und 2 Kurzbefehl-Tests (nur Hash gespeichert, ohne Freigabe 409, keine Doppelmeldung, Empfänger, Erneuern/Löschen, Ratenbegrenzung) |
| Migration `0006_webpush_shortcuts` | ✅ hoch, runter, hoch; `alembic check` ohne Abweichungen |
| Client `tsc` + `eslint` + `jest` | ✅ 0 Fehler, **57 von 57** |
| **Browser-E2E 0.6.1** | ✅ **8 von 8**: Hinweis ohne Server-Schlüssel; iPhone im Safari-Tab bekommt die Anleitung statt eines Knopfs; Aktivieren mit Schlüsseln, wobei der im Testnetz unerreichbare Push-Dienst ehrlich als Fehler angezeigt wird (kein falsches „Aktiv“); Service Worker registriert; Kurzbefehl-Links erzeugt und kopiert; ohne Freigabe 409, dann Ankunft, keine Doppelmeldung; Mia erhält Ankunft und Abfahrt; neue Links machen alte ungültig |
| **CSP-Nachweis** | ✅ Mit der alten Richtlinie meldet Chromium „Creating a worker from 'blob:…' violates the Content Security Policy“, mit der neuen keine Verstöße |
| **Browser-E2E Phase 2–6 (Regression)** | ✅ 11/11, 8/8, 11/11 (Text an Web-Push angepasst), 10/10, 12/12 |

**Stand 0.6.0:**

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` (PostgreSQL 16 + PostGIS) | ✅ **127 von 127**. Neu: 12 Tests der Erkennungslogik (Genauigkeit, Pufferzone, Stabilisierung, Ausreißer, Betriebssystem-Ereignis, Verbindungslücke, Sprung) und 19 Integrationstests (Freigabe/Pause/Ende, veraltet/simuliert, ausgewählte und befristete Betrachter, befristete Freigabe, Kinderzustimmung, Ankunft/Abfahrt mit getrennten Empfängern, ungenaue Messungen, GPS-Sprung, Ruhezeit, Simulation, Rechte, Familientrennung, Verlauf, Löschen, Push vorgemerkt, Echtzeit nur an Berechtigte, Pause meldet bisherigen Betrachtern, Messungen vor der Freigabe, Adresssuche mit Zwischenspeicher und Fehlerfall) |
| Migration `0005_locator` | ✅ hoch, runter, hoch; `alembic check` ohne Abweichungen |
| Client `tsc` + `eslint` + `jest` | ✅ tsc ohne Fehler, eslint 0 Fehler (4 Warnungen in älterem Code), **55 von 55** Tests. Neu: Warteschlange (Reihenfolge, offline, 409, 422, Obergrenze, gleichzeitiges Einreihen), Sendelogik, Kreise, Anzeigen |
| **Browser-E2E Phase 6** (zwei Browser, Ortung per Playwright vorgegeben) | ✅ **12 von 12**: Kind ohne Zustimmung gesperrt; Eltern stimmen zu; Freigabe mit Hinweis „nur bei geöffneter App“; Mia sieht Andreas live in Liste und Karte; Adresssuche offline mit ehrlicher Fehlermeldung; Ort per Karte; einzelner Ausreißer ohne Meldung; Abfahrt und Ankunft erkannt; Mia erhält die Meldung; Pause entfernt den Standort bei Mia sofort; verweigerter Browserzugriff wird angezeigt; Löschen entfernt auch Mias Meldung |
| **Browser-E2E Phase 2–5 (Regression)** | ✅ **11/11**, **8/8**, **11/11**, **10/10** |
| `docker compose config`, `expo config` (Plugins) | ✅ |

### Fehler, die die Tests gefunden haben (behoben)

1. **Verbindungslücke falsch gemessen:** Die Lücke wurde bei der bestätigenden statt bei der ersten Messung berechnet. Jetzt wird sie beim Beginn des Wechsels gespeichert. *(Unit-Test)*
2. **Punkte gingen verloren:** Kam während einer Übertragung ein Punkt hinzu, überschrieb das Speichern danach die Warteschlange. *(Browser-Test, danach Unit-Test)*
3. **Erste Position verworfen:** Zwischengespeicherte Messungen von kurz vor dem Einschalten wurden abgelehnt. Jetzt gilt eine Toleranz von 2 Minuten. *(Browser-Test)*
4. **„Jetzt aktualisieren“ hing:** Bei laufender Beobachtung beantwortete der Browser keine Einzelabfrage. Jetzt wird die frischeste beobachtete Messung genommen, sonst eine Einzelabfrage mit Zeitlimit. *(Browser-Test)*
5. **Echtzeit-Ereignisse verworfen:** Der Client ließ nur die Phase-5-Typen durch. *(Browser-Test)*
6. **Pause kam beim Betrachter nicht an:** Das Ereignis ging nur an die, die nach der Änderung noch sehen durften. *(Browser-Test, danach Integrationstest)*
7. Ortsname verdeckte die Personenmarkierung und steht jetzt am Kreisrand. Außerdem 7 Lint-Fehler (u. a. Ref-Zugriffe beim Rendern) behoben.

Hinweis: Dass der Server einen „Teleport“ über 300 km als GPS-Sprung verwirft und ein einzelner Ausreißer keine Abfahrt auslöst, hat der Browser-Test ebenfalls bestätigt. Das ist gewolltes Verhalten.

### Nicht getestet

- **Native Apps auf echten Geräten:** Hintergrundortung, Geofencing des Betriebssystems, Android-Vordergrunddienst, Karte mit MapLibre Native. Das braucht einen Development Build (EAS) und Geräte. Getestet sind Typen und Konfiguration.
- **Echte Kartenkacheln und echte Adresssuche:** Das Testnetz blockiert OpenFreeMap und Nominatim. Getestet wurde mit einem lokalen Kartenstil bzw. einer simulierten Adresssuche.
- **Echter Push auf Handys:** Web-Push auf einem echten iPhone (Home-Bildschirm) und Expo-Push auf Android sind nicht getestet. Das Testnetz erreicht die Push-Dienste von Apple und Google nicht.
- **Kurzbefehle auf einem echten iPhone:** Die Automation „Ankommen/Verlassen“ selbst ist nicht getestet, nur der Aufruf des Links.
- Genauigkeit der Ortung unter realen Bedingungen (Gebäude, Akkusparmodi der Hersteller)

## Offene Punkte

1. Merge von Phase 6
2. Rechtliche Prüfung der Standortfreigabe für Minderjährige (DSGVO Art. 8): kann ich nicht ersetzen
3. Für den Android-Test: Development Build über EAS (kostenloses Expo-Konto und kostenloses Firebase-Projekt). iPhones nutzen die Web-App (kostenlos).
4. `npm audit`: Warnungen mittlerer Schwere in Entwicklungswerkzeugen (unverändert)

## Nächste Schritte (Phase 8: Wunschlisten, Rezepte, Essensplan, Pinnwand)

- Wunschlisten je Person, mit „wird verschenkt“-Markierung, die die beschenkte Person nicht sieht
- Rezepte mit Zutaten; Essensplan pro Woche; Zutaten auf die Einkaufsliste übernehmen
- Familien-Pinnwand mit Beiträgen und Kommentaren
