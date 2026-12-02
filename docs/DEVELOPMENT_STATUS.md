# Entwicklungsstand – SaAnMi APP

**Version:** 0.4.0 · **Phase:** 4 (Kalender, Aufgaben, Benachrichtigungen) · **Stand:** 02.12.2026

| Phase | Status |
|---|---|
| 1 – Projektgrundlage | ✅ freigegeben (PR #1) |
| 2 – Benutzerverwaltung | ✅ freigegeben (PR #2) |
| 3 – Dashboard und Designsystem | ✅ umgesetzt, Branch `phase-3/dashboard-design`, Merge ausstehend |
| 4 – Kalender, Aufgaben, Benachrichtigungen | ✅ umgesetzt und lokal getestet, Branch `phase-4/kalender-aufgaben` (baut auf Phase 3 auf), Merge ausstehend |
| 5 – Einkaufsmanager und Nachrichten | ▶ als Nächstes |
| 6–10 | offen |

## Phase 4: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Kalender | Termine mit Teilnehmern, Kategorien (Geburtstag, Ferien, Urlaub …), ganz- und mehrtägig, privat, Wiederholungen in Berliner Zeit, einzelne Vorkommen auslassen, Erinnerungen; Tag/Woche/Monat, Farben je Person, „Nur meine“ |
| Aufgaben | Zuständige, Fälligkeit, Priorität, Wiederholung mit Verlauf, Erinnerungen, Erledigt/Wieder öffnen, überfällig markiert |
| Benachrichtigungen | Gemeinsamer Dienst, Verlauf mit Glocke und Zähler, Deduplizierung, Einstellungen je Art, ehrlicher Push-Status |
| Push-Grundsystem | Geräte-Registrierung, Hintergrunddienst `worker` (Erinnerungen, Versand über Expo, Quittungen, Wiederholung bei Fehlern, ungültige Geräte deaktivieren), Lebenszeichen |
| Dashboard | Kacheln Termine, Aufgaben, Bald fällig und Benachrichtigungen mit echten Daten |
| Datenbank | Migration `0003_calendar_tasks` (8 Tabellen) |

## Tatsächlich ausgeführte Tests (02.12.2026)

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` (PostgreSQL 16 + PostGIS) | ✅ **85 von 85**. Neu: 13 Zeit/Wiederholung (u. a. Zeitumstellung, Ausnahmen, mehrtägig, Geburtstag), 6 Kalender, 5 Aufgaben, 7 Benachrichtigungen/Worker gegen simulierte Expo-Schnittstelle (Erinnerung genau einmal, Versand, Quittung nach 15 Min., Ausfall des Push-Dienstes mit Wiederholung, ungültiges Gerät deaktiviert, Fälligkeit und Erinnerung von Aufgaben) |
| Client `tsc` + `jest` | ✅ **44 von 44**. Neu: Berliner Zeit inkl. Zeitumstellung, Monats-/Wochenraster, Kalenderwoche, mehrtägige Termine, Terminformular, Push im Browser, Schutz vor veralteten Antworten |
| **Browser-E2E Phase 4** | ✅ **11 von 11**: Termin mit Teilnehmerin und Erinnerung, Fehlermeldung bei ungültiger Zeit, wöchentliche Serie im Monat, ein Vorkommen entfernt, Aufgabe mit Priorität, ehrlicher Push-Hinweis im Browser, Kind sieht 3 ungelesene Meldungen und die Daten auf dem Dashboard, Verlauf mit Sprung zum Termin, Kind hakt Aufgabe ab, Desktop-Monatsansicht dunkel |
| **Browser-E2E Phase 2 und 3 (Regression)** auf frischer Datenbank | ✅ **11 von 11** und **8 von 8** |
| Backup/Wiederherstellung, `docker compose config`, `shellcheck` | ✅ |

### Fehler, die die Tests gefunden haben (behoben)

1. **Veraltete Ergebnisse:** Bei schnellem Filterwechsel konnte eine langsamere ältere Antwort die neuere überschreiben, etwa „Erledigt“ mit dem Inhalt von „Meine“. *(Browser-Test)*
2. **Worker-Uhr:** Der Zeitpunkt der Übergabe wurde mit der Datenbankuhr statt mit der Worker-Zeit gespeichert. *(Backend-Test)*
3. **Barrierefreiheit:** Zwei Uhrzeitfelder hatten für Screenreader denselben Namen. *(Browser-Test)*
4. Familientermine hatten dieselbe Farbe wie das erste Familienmitglied und haben jetzt eine eigene, neutrale Farbe. *(Screenshot-Prüfung)*

### CI-Ergebnis auf GitHub

_wird nach dem Öffnen der Pull Requests eingetragen_

### Nicht getestet

- **Echter Push auf Handys:** Dafür fehlen noch das Expo-Konto, die EAS-Projekt-ID, das Firebase-Projekt (Android) und für iOS das Apple Developer Program. Der Versand ist gegen eine **simulierte** Expo-Schnittstelle getestet. Die Anleitung steht in DEPLOYMENT.md, Abschnitt 3.
- Kalender und Aufgaben in den nativen Apps auf echten Geräten (gleiches Layout wie Web)

## Offene Punkte

1. Merge von Phase 3 und Phase 4 (in dieser Reihenfolge)
2. **Für echten Push (wenn gewünscht):** Expo-Konto und Firebase-Projekt anlegen. Beides ist kostenlos, braucht aber dein Konto. Für iPhones zusätzlich das Apple Developer Program für 99 USD/Jahr, nur mit deiner Zustimmung.
3. `npm audit`: 3 Warnungen mittlerer Schwere in Entwicklungswerkzeugen (unverändert)

## Nächste Schritte (Phase 5)

- Einkaufsmanager: Listen, Produkte mit Menge, Notiz und Kategorie, frei konfigurierbare Geschäfte und Favoriten, sortiert nach Geschäft, gemeinsame Bearbeitung in Echtzeit, erledigte Einkäufe
- Familiennachrichten: Einzel- und Gruppenchats, Verlauf, Bilder und Anhänge, Lesebestätigung, ungelesene Nachrichten, Push
- Echtzeit über den bestehenden WebSocket (Kanäle pro Familie)
