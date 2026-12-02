# Entwicklungsstand – SaAnMi APP

**Version:** 0.1.0 · **Phase:** 1 (Projektgrundlage) · **Stand:** 02.12.2026
**Status:** Phase 1 ist umgesetzt und getestet. Wir **warten auf deine Freigabe für Phase 2**.

## Umgesetzte Komponenten

| Komponente | Inhalt |
|---|---|
| Repository | Monorepo laut Masterauftrag, erweitert um `.github/workflows`, `CHANGELOG.md`, `.dockerignore`, `apps/api/migrations` und `apps/api/tests` |
| Backend | FastAPI 0.165, Konfiguration über Umgebungsvariablen (Startsperre bei unsicheren Werten), Sicherheits-Header, CORS, `GET /health`, `GET /health/ready`, WebSocket `/ws` (Ping/Pong), Argon2id-Hashing, SQLAlchemy 2.1, Basisklassen mit UUID und Zeitstempeln, Modulstruktur vorbereitet |
| Datenbank | Alembic-Basismigration (PostGIS, pgcrypto, citext, `app_meta`), getrennte Admin- und Anwendungsrolle, Init-Skript |
| Client | Expo SDK 58, Expo Router, React Native Web, TypeScript 6, NativeWind 4.2; Startseite mit echtem Serverstatus und Modulübersicht; hell/dunkel nach Systemeinstellung; deutsch |
| Gemeinsame Pakete | `shared-types` (Rollen, Rechte, Bereiche, API-Typen), `validation` (E-Mail, Benutzername, Passwort, Ortsradius), `design-system` (Farb-Tokens hell/dunkel, Mitgliedsfarben) |
| Infrastruktur | `docker-compose.yml` (Caddy, Backend, DB; Datenbank nur intern), Dockerfiles für amd64 und arm64, eigenes PostGIS-Image für ARM64, Caddyfile mit HTTPS und Sicherheits-Headern |
| Backup | `backup.sh` (DB + Dateien + Prüfsummen + Aufbewahrung), `restore.sh`, `test-backup-restore.sh` |
| CI | GitHub Actions: Backend, Client, Backup-Test, Image-Builds amd64+arm64, Start des Gesamtsystems |
| Dokumentation | README, CHANGELOG und alle 8 Dokumente in `docs/` |

## Tatsächlich ausgeführte Tests (02.12.2026, Cloud-Arbeitsumgebung, x86_64)

| Test | Ergebnis |
|---|---|
| Backend-Lint (`ruff check`, `ruff format --check`) | ✅ keine Befunde |
| Backend-Tests (`pytest`) gegen echtes PostgreSQL 16.15 + PostGIS 3.4.2, App-Rolle ohne Superuser | ✅ **23 von 23 bestanden** (6 API, 6 Konfiguration, 6 Passwort-Hashing, 5 Datenbank: Migration hoch/runter/hoch, PostGIS-Entfernung Brandenburger Tor → Fernsehturm ≈ 2,2 km, Geofence-Radius, Modelle = Migrationen, Readiness) |
| Client-Typecheck (`tsc --noEmit`, alle 4 Workspaces) | ✅ fehlerfrei |
| Client-Tests (`jest`) | ✅ **14 von 14 bestanden** (API-Client, Serverstatus inkl. Fehler und erneutem Versuch, Startseite, gemeinsame Pakete) |
| Web-Build (`expo export --platform web`) | ✅ erfolgreich |
| Ende-zu-Ende lokal: DB-Init-Skript → Migration als Nicht-Superuser → Backend im Produktionsmodus | ✅ `health` 200, `ready` 200 mit PostGIS 3.4.2, API-Doku in Produktion 404, fremder CORS-Ursprung abgewiesen, WebSocket welcome/pong |
| Web-App im Browser (Chromium, hell und dunkel) mit laufendem Backend | ✅ „Verbunden · Version 0.1.0“, keine Konsolenfehler |
| Backup → Daten zerstören → Wiederherstellung | ✅ Geodaten und Dateien identisch, beschädigtes Backup abgelehnt, Rechte 600, Tabellen gehören der App-Rolle |
| `shellcheck` aller Skripte | ✅ keine Warnungen |
| `docker compose config` | ✅ gültig |

### Nicht in meiner Arbeitsumgebung getestet, sondern in der CI

Docker Hub ist aus meiner Arbeitsumgebung gesperrt. Deshalb konnte ich die **Docker-Images dort nicht bauen** und Caddy nicht starten. Diese Prüfungen laufen in GitHub Actions:

- Caddyfile-Validierung
- Image-Builds für **amd64 und arm64**
- Start des kompletten Stacks mit Prüfung von Web-App, API, Datenbank und dem gesperrten Port 5432

**Das Ergebnis des ersten CI-Laufs steht unten.**

### Nicht testbar in Phase 1

- iOS- und Android-Apps auf echten Geräten. Native Builds folgen. Standortfunktionen müssen laut Masterauftrag auf echten Geräten getestet werden (Phase 6).
- HTTPS mit echtem Zertifikat (braucht Domain und Server, Phase 10)
- Betrieb auf Oracle-ARM64-Hardware (Phase 10)

## CI-Ergebnis auf GitHub

Pull Request #1, Workflow-Lauf [46848677334](https://github.com/DeepDance77/SaAnMi-APP/actions/runs/46848677334), 02.12.2026:

| Job | Ergebnis |
|---|---|
| Backend (Lint + Tests inkl. PostgreSQL/PostGIS) | ✅ bestanden |
| Client (Typecheck + Tests + Web-Build) | ✅ bestanden |
| Backup- und Wiederherstellungstest | ✅ bestanden |
| Docker-Images (amd64 + arm64) und Konfiguration | ✅ bestanden: Caddyfile gültig; DB-, Backend- und Web-Image für **amd64 und arm64** gebaut; Gesamtsystem gestartet (Web-App, API, Datenbank-Readiness, Datenbankport von außen gesperrt) |

Die ARM64-Images wurden per Emulation (QEMU) gebaut. Der Betrieb auf echter Oracle-ARM-Hardware wird in Phase 10 geprüft.

## Offene Punkte

1. Freigabe von Phase 1 durch dich
2. Entscheidungen für spätere Phasen, vor allem das Apple Developer Program für iOS-Push (siehe PROJECT_PLAN.md, „Offene Entscheidungen“)
3. `npm audit` meldet 3 Warnungen mittlerer Schwere in Entwicklungswerkzeugen von Expo/Jest. Sie betreffen nicht die ausgelieferte App. Ein `audit fix --force` würde inkompatible Versionen erzwingen. Ich beobachte das und aktualisiere mit dem nächsten Expo-Update.

## Nächste Schritte (Phase 2 – nach Freigabe)

- Tabellen `families`, `users`, `user_permissions`, `sessions`, `security_events` und die Migration
- Administrator-Ersteinrichtung (erster Benutzer über ein Kommandozeilen-Skript, nicht über eine offene Registrierung)
- Login/Logout, Access- und Refresh-Tokens, sichere Speicherung im Client
- Rollen mit Standardrechten, individuelle Rechte, zentrale Rechteprüfung und Test „jeder Endpunkt geprüft“
- Profile mit Profilbild-Upload
- Rate Limiting und Protokoll sicherheitsrelevanter Ereignisse
- Login- und Profilbildschirme im Client
