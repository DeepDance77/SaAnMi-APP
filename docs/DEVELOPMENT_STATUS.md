# Entwicklungsstand – SaAnMi APP

**Version:** 0.2.0 · **Phase:** 2 (Benutzerverwaltung) · **Stand:** 02.12.2026
**Status:** Phase 2 ist umgesetzt, lokal und in der CI getestet. Wir **warten auf deine Freigabe** (Merge des Pull Requests).

| Phase | Status |
|---|---|
| 1 – Projektgrundlage | ✅ freigegeben (PR #1), CI grün |
| 2 – Benutzerverwaltung | ✅ umgesetzt, Freigabe ausstehend |
| 3–10 | offen |

## Phase 2: umgesetzte Komponenten

| Bereich | Inhalt |
|---|---|
| Datenbank | Migration `0002_users`: `families`, `users`, `user_permissions`, `auth_sessions`, `security_events` |
| Anmeldung | Login per Benutzername oder E-Mail, Access- und Refresh-Token mit Rotation und Diebstahlerkennung, Logout, Geräteübersicht, Web-Cookie (HttpOnly, CSRF-geschützt) bzw. Keychain/Keystore |
| Schutz | Rate Limiting (429), Kontosperre nach 5 Fehlversuchen (423), einheitliche Fehlermeldung, Sicherheitsprotokoll |
| Rollen und Rechte | 4 Rollen mit Standardrechten, Abweichungen je Person, Bereich und Aktion, zentrale Rechteprüfung `require()`, automatischer Test aller Endpunkte |
| Verwaltung | Anlegen, Bearbeiten, Rolle, (De-)Aktivieren, Löschen, Passwort setzen, Entsperren, Profilbild, Rechte-Matrix, Sicherheitsprotokoll |
| Profil | Name, Profilbild (EXIF/GPS wird entfernt), Passwort ändern, Design-Einstellung, Benachrichtigungseinstellungen |
| Ersteinrichtung | `python -m app.cli create-admin` und `reset-password` |
| App | Anmeldeseite, Startseite mit Begrüßung, Familie und freigegebenen Modulen, Profil, Benutzerverwaltung |

## Tatsächlich ausgeführte Tests (02.12.2026)

| Test | Ergebnis |
|---|---|
| Backend-Lint (`ruff`) | ✅ keine Befunde |
| Backend `pytest` gegen PostgreSQL 16.15 + PostGIS 3.4.2 | ✅ **53 von 53 bestanden**: Anmeldung 13, Benutzerverwaltung 13, Rechtemodell 4 (inkl. „jeder Endpunkt geschützt“), API 6, Konfiguration 6, Passwort-Hashing 6, Datenbank/Migrationen 5 |
| Client `tsc --noEmit` (4 Workspaces) | ✅ fehlerfrei |
| Client `jest` | ✅ **24 von 24 bestanden**: API-Client inkl. automatischer Erneuerung (nur eine Erneuerung bei parallelen Anfragen), Login-Seite, Startseite mit Rechtefilter, Rechte-Matrix-Logik, Eingabeprüfung, gemeinsame Pakete |
| Web-Build (`expo export`) | ✅ erfolgreich |
| **Browser-Ende-zu-Ende-Test** (Chromium, echtes Backend + PostgreSQL, Admin per Kommandozeile angelegt) | ✅ **11 von 11 Schritten**: Login-Pflicht, falsches Passwort abgelehnt, Admin-Login, Sitzung übersteht Neuladen (Cookie HttpOnly, für JavaScript unsichtbar), Kind über die Oberfläche angelegt, individuelles Recht vergeben, Abmelden, Kind sieht nur freigegebene Module, Verwaltungs-API ohne Token 401, Profilbild-Upload per Dateidialog, Dunkelmodus. Keine Konsolenfehler. |
| Backup/Wiederherstellung, `shellcheck`, `docker compose config` | ✅ bestanden |

### Fehler, die die Tests gefunden haben (behoben)

1. Ungültige Client-Adressen (kein IP-Format) ließen das Speichern von Sitzungen fehlschlagen. Jetzt werden sie geprüft und notfalls leer gespeichert.
2. Der API-Client ignorierte JSON-Antworten ohne `content-type`-Header. Jetzt ist er robust.

### In der CI (GitHub Actions) zusätzlich

Pull Request #2, Workflow-Lauf [46855388952](https://github.com/DeepDance77/SaAnMi-APP/actions/runs/46855388952), 02.12.2026:

| Job | Ergebnis |
|---|---|
| Backend (Lint + Tests inkl. PostgreSQL/PostGIS) | ✅ bestanden |
| Client (Typecheck + Tests + Web-Build) | ✅ bestanden |
| Backup- und Wiederherstellungstest | ✅ bestanden |
| Docker-Images (amd64 + arm64) und Konfiguration | ✅ bestanden: Images für amd64 und arm64 gebaut (inkl. Pillow), Gesamtsystem gestartet, Administrator per Kommandozeile im Container angelegt, Anmeldung über Caddy, Verwaltungs-API ohne Token 401, Profilbild-Upload ins Docker-Volume |

### Nicht testbar in Phase 2

- **iOS und Android auf echten Geräten:** Sichere Token-Ablage (Keychain/Keystore) und Bildauswahl sind implementiert. Getestet sind sie bisher nur mit Attrappen in den Unit-Tests. Ein echter Test braucht einen Development Build (siehe offene Punkte).
- **HTTPS-Cookie mit `Secure`-Flag hinter echtem Zertifikat:** kommt in Phase 10. In der CI ist es im Produktionsmodus aktiv, dort aber über http.

## Offene Punkte

1. Freigabe von Phase 2
2. Entscheidung zum Apple Developer Program (iOS-Push, vor Phase 4), siehe PROJECT_PLAN.md
3. Für erste Tests der nativen Apps auf euren Handys: Android geht kostenlos mit einem Development Build (APK). iOS braucht dafür einen Mac mit Xcode oder das kostenpflichtige Programm. Das lässt sich in Phase 3 vorbereiten.
4. `npm audit`: 3 Warnungen mittlerer Schwere in Expo/Jest-Entwicklungswerkzeugen, unverändert seit Phase 1, nicht in der ausgelieferten App
5. Kein „Passwort vergessen“ per E-Mail. Bewusst so, weil sonst ein Maildienst nötig wäre. Der Administrator setzt Passwörter neu.

## Nächste Schritte (Phase 3 – nach Freigabe)

- Navigation (Tab-Leiste mobil, Seitenleiste am Desktop)
- Anpassbares Dashboard mit Kacheln je Modul und Berechtigung
- Designsystem ausbauen (Komponentenbibliothek, Symbole)
- Manueller Hell/Dunkel-Schalter (Einstellung ist bereits gespeichert)
- Einstellungsseite, responsive Layouts für Tablet und Desktop
