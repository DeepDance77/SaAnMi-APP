# Entwicklungsstand – SaAnMi APP

**Version:** 0.5.0 · **Phase:** 5 (Einkaufsmanager und Familiennachrichten) · **Stand:** 02.12.2026

| Phase | Status |
|---|---|
| 1 – Projektgrundlage | ✅ freigegeben (PR #1) |
| 2 – Benutzerverwaltung | ✅ freigegeben (PR #2) |
| 3 – Dashboard und Designsystem | ✅ freigegeben (PR #3) |
| 4 – Kalender, Aufgaben, Benachrichtigungen | ✅ umgesetzt, PR #4 (Docker-CI-Fehler behoben, siehe unten) |
| 5 – Einkaufsmanager und Nachrichten | ✅ umgesetzt und lokal getestet, Branch `phase-5/einkauf-nachrichten` (baut auf Phase 4 auf), Merge ausstehend |
| 6 – Family Locator | ▶ als Nächstes |
| 7–10 | offen |

## Phase 5: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Einkauf | Mehrere Listen; Artikel mit Menge, Notiz, Kategorie und Geschäft; Standardgeschäfte (änderbar, sortierbar), persönliche Favoriten; Sortierung nach Geschäft; Abhaken mit Person und Zeit; erledigte entfernen |
| Echtzeit | WebSocket-Verteiler mit Rechteprüfung, Ereignisse ohne Inhalte; Client mit automatischem Neuaufbau, Anzeige „● Live“ |
| Nachrichten | Einzel- und Gruppenchats, Verlauf seitenweise, Bilder (ohne EXIF/GPS) und PDF, Lesebestätigung, Ungelesen-Zähler am Tab, Benachrichtigung und Push |
| Navigation | Smartphone: Start, Kalender, Einkauf, Nachrichten, Mehr; Seitenleiste ab Tablet-Breite mit allen Bereichen |
| Dashboard | Kacheln „Einkauf“ und „Nachrichten“ mit echten Daten, aktualisieren sich live |
| Datenbank | Migration `0004_shopping_messages` (8 Tabellen), hin und zurück getestet |

## Tatsächlich ausgeführte Tests (02.12.2026)

| Test | Ergebnis |
|---|---|
| Backend `ruff` + `pytest` (PostgreSQL 16 + PostGIS) | ✅ **96 von 96**. Neu: 5 Einkauf (Standardgeschäfte, Sortierung, Abhaken, Gäste nur lesend, Familiengrenzen, Echtzeit-Ereignis), 5 Nachrichten (Einzelchat wird wiederverwendet, Gruppen, Admin sieht fremde Chats nicht, Anhänge ohne GPS, PDF-Prüfung, Lesebestätigung, Benachrichtigung), 1 Worker-Gesundheitsprüfung |
| Client `tsc` + `jest` | ✅ **47 von 47**. Neu: Gruppierung nach Geschäft, Dateigrößen, Benachrichtigung → Chat |
| **Browser-E2E Phase 5** | ✅ **10 von 10**: zwei Browser gleichzeitig (Erwachsener und Kind): Artikel erscheint live beim anderen, Abhaken live in beide Richtungen, Sortierung nach Geschäft, Geschäft als Favorit, Einzelchat, Nachricht kommt live an, Ungelesen-Zähler am Tab, „✓✓ gelesen“ live, Bild- und PDF-Anhang, „Mehr“-Tab |
| **Browser-E2E Phase 2, 3 und 4 (Regression)** auf frischer Datenbank | ✅ **11 von 11**, **8 von 8**, **11 von 11** (an die neue Navigation angepasst) |
| `docker compose config` | ✅ |

### Fehler, die die Tests gefunden haben (behoben)

1. **Unerreichbare Seiten am Handy:** Tabs, die mit `href: null` ausgeblendet waren, existierten als Route gar nicht mehr, z. B. `/settings`. Jetzt werden nur die Tab-Knöpfe ausgeblendet. *(Browser-Test)*
2. **CI, Docker-Job von PR #4:** Erst suchte Docker das Worker-Image im Internet („pull access denied“), dann brach `docker compose up --wait` ab, weil der Worker keine Gesundheitsprüfung hatte. Beides ist behoben. Neu: `python -m app.worker --healthcheck` prüft, ob das Lebenszeichen höchstens 2 Minuten alt ist. *(GitHub-CI)*

### CI auf GitHub

- PR #4: Backend, Client sowie Backup und Wiederherstellung sind grün. Der Docker-Job läuft mit der zweiten Korrektur erneut.
- Phase 5: Der CI-Systemtest prüft jetzt zusätzlich die Einkaufsschnittstelle und den WebSocket über Caddy. Das Ergebnis steht nach dem Push im Pull Request.

### Nicht getestet

- **Echter Push auf Handys:** Unverändert fehlen Expo-Konto, Firebase-Projekt und für iPhones das Apple Developer Program. Getestet ist gegen eine simulierte Expo-Schnittstelle.
- Kamera- und Dateiauswahl in den nativen Apps auf echten Geräten (im Browser getestet)
- Echtzeit mit mehreren Backend-Prozessen. Vorgesehen ist genau ein Prozess, siehe ARCHITECTURE.md.

## Offene Punkte

1. Merge von PR #4, danach Phase 5
2. Für echten Push: wie in Phase 4 beschrieben
3. `npm audit`: 3 Warnungen mittlerer Schwere in Entwicklungswerkzeugen (unverändert)

## Nächste Schritte (Phase 6: SaAnMi Family Locator)

- Standortfreigabe pro Person (an, aus, pausieren), sichtbar und jederzeit beendbar
- Live-Karte mit MapLibre und OpenFreeMap (kostenlos, ohne Schlüssel)
- Favoritenorte mit Radius, Ankunfts- und Abfahrtsmeldungen (Geofencing mit Stabilisierung gegen GPS-Sprünge)
- Verlauf abschaltbar und mit Löschfrist; simulierte Standorte immer als solche gekennzeichnet
