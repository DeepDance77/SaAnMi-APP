# Entwicklungsstand – SaAnMi APP

**Version:** 0.3.0 · **Phase:** 3 (Dashboard und Designsystem) · **Stand:** 02.12.2026

| Phase | Status |
|---|---|
| 1 – Projektgrundlage | ✅ freigegeben (PR #1) |
| 2 – Benutzerverwaltung | ✅ freigegeben (PR #2) |
| 3 – Dashboard und Designsystem | ✅ umgesetzt und lokal getestet, Merge ausstehend |
| 4 – Kalender und Aufgaben | ▶ als Nächstes (laut Arbeitsweise automatisch) |
| 5–10 | offen |

## Phase 3: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Navigation | Tab-Leiste (Handy), Seitenleiste links (ab 640 px), Tabs je Berechtigung |
| Dashboard | Begrüßung nach deutscher Tageszeit, Datum, 8 Kacheln je Berechtigung, Raster 1/2/3 Spalten |
| Anpassung | Kacheln ein-/ausblenden und sortieren; gespeichert im Profil, vom Backend geprüft |
| Hell/Dunkel | „Wie System“, „Hell“, „Dunkel“; sofort wirksam und auf allen Geräten |
| Seiten | Familie, Einstellungen (Darstellung, Benachrichtigungen, Geräte, System), Profil verschlankt |
| Designsystem | Breakpoints und Layout-Hilfen in den Tokens, neue Komponenten, Ionicons |

## Tatsächlich ausgeführte Tests (02.12.2026)

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` (PostgreSQL 16 + PostGIS) | ✅ **54 von 54** (neu: Prüfung der Dashboard-Einstellungen) |
| Client `tsc` (alle Workspaces) | ✅ fehlerfrei |
| Client `jest` | ✅ **32 von 32** (neu: Kachel-Auswahl/-Reihenfolge, Breakpoints, Begrüßung inkl. Sommerzeit, deutsche Datumsangaben, Theme-Auflösung, Dashboard nach Berechtigung) |
| **Browser-E2E Phase 3** (Chromium, echtes Backend + PostgreSQL) | ✅ **8 von 8**: Handy mit Tab-Leiste unten, manueller Dunkelmodus übersteht Neuladen, Dashboard angepasst, zurück auf hell, Desktop mit Seitenleiste und 3 Spalten, Standard wiederhergestellt, Tablet (Kind) mit 2 Spalten ohne Verwaltung und mit übernommenem dunklem System, Familienseite. Keine Konsolenfehler. |
| **Browser-E2E Phase 2 (Regression)** auf frischer Datenbank | ✅ **11 von 11** |
| Backup/Wiederherstellung, `docker compose config` | ✅ |

### Fehler, die die Tests gefunden haben (behoben)

1. Die Begrüßung zeigte immer „Guten Abend“: Die deutsche Zeitformatierung liefert „07 Uhr“ statt einer Zahl. *(Unit-Test)*
2. „Wie System“ ignorierte im Web ein dunkles Gerät. Das liegt an NativeWind, jetzt löst die App das selbst auf. *(Browser-Test)*
3. Der aktive Eintrag der Seitenleiste war Blau auf Blau. *(Screenshot-Prüfung)*

**Bestätigt:** Das Rate Limiting greift wie vorgesehen. Nach vielen Testanmeldungen von derselben Adresse kam 429.

### CI-Ergebnis auf GitHub

_wird nach dem Öffnen des Pull Requests eingetragen_

### Nicht testbar in Phase 3

- Darstellung in den nativen iOS-/Android-Apps auf echten Geräten. Das Layout ist dasselbe wie im Web, aber es ist noch kein Development Build vorhanden.

## Offene Punkte

1. Merge von Phase 3
2. **Apple Developer Program (99 USD/Jahr)** für Push auf iPhones: Entscheidung bald nötig, weil Phase 4 das Push-Grundsystem enthält. Ohne das Programm baue ich Push für Android und den In-App-Verlauf; iOS-Push wird dann vorbereitet, aber nicht aktiviert.
3. Für Android-Push braucht es ein **kostenloses Firebase-Projekt** (Google-Konto). Das kannst nur du anlegen; die Anleitung folgt mit Phase 4.
4. `npm audit`: 3 Warnungen mittlerer Schwere in Entwicklungswerkzeugen (unverändert)

## Nächste Schritte (Phase 4)

Familienkalender (Termine, Zuweisung, Wiederholungen, Geburtstage, Ferien, Urlaub, Farben, Tages-/Wochen-/Monatsansicht), Aufgaben (Zuweisung, Fälligkeit, Priorität, Wiederholung), Erinnerungen, gemeinsames Benachrichtigungssystem mit In-App-Verlauf und Push-Grundsystem
