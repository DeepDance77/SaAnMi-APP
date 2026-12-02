# Entwicklungsstand – SaAnMi APP

**Version:** 0.6.1 · **Phase:** 6 (SaAnMi Family Locator) + kostenlose iPhone-Lösung · **Stand:** 02.12.2026

> **Vorgabe seit 02.12.2026:** Das ganze Projekt bleibt kostenlos – kein Apple Developer Program, kein Play Store.

| Phase | Status |
|---|---|
| 1 – Projektgrundlage | ✅ freigegeben (PR #1) |
| 2 – Benutzerverwaltung | ✅ freigegeben (PR #2) |
| 3 – Dashboard und Designsystem | ✅ freigegeben (PR #3) |
| 4 – Kalender, Aufgaben, Benachrichtigungen | ✅ freigegeben (PR #4) |
| 5 – Einkaufsmanager und Nachrichten | ✅ freigegeben (PR #5) |
| 6 – Family Locator | ✅ umgesetzt und lokal getestet, Branch `phase-6/family-locator`, Merge ausstehend |
| 6.1 – kostenlose iPhone-Lösung | ✅ umgesetzt und lokal getestet, Branch `phase-6.1/iphone-kostenlos` (baut auf Phase 6 auf), Merge ausstehend |
| 7 – Urlaub, Dokumente, Galerie | ▶ als Nächstes |
| 8–10 | offen |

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

## Version 0.6.1: kostenlose iPhone-Lösung

| Bereich | Inhalt |
|---|---|
| Web-Push | Service Worker, Manifest, Symbole, eigene HTML-Vorlage; „Push aktivieren“ mit Anleitung für iPhones (Home-Bildschirm); Versand aus dem Worker per VAPID; ehrlicher Status; Abo wird beim Abmelden gelöscht |
| iPhone-Kurzbefehle | geheime Links je Person und Ort für „Ankommen“/„Verlassen“, erneuern/löschen, Anleitung und Kopieren im Orts-Editor |
| Sicherheit | CSP-Fehler behoben, der die Karte in Produktion blockiert hätte |

## Tatsächlich ausgeführte Tests (02.12.2026)

**Stand 0.6.1** (komplett neu ausgeführt):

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

## Nächste Schritte (Phase 7: Urlaub, Dokumente, Galerie)

- Urlaubsplanung mit Teilnehmern, Packlisten und Zeitraum
- Dokumentenablage: standardmäßig privat, Freigabe je Dokument, Zugriffe protokolliert
- Familiengalerie mit Alben, Kommentaren; Entfernen der Standortdaten aus Fotos (abschaltbar)
