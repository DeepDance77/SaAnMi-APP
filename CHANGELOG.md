# Changelog

Alle wesentlichen Änderungen an der SaAnMi APP. Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach [Semantic Versioning](https://semver.org/lang/de/).

Bis zur ersten produktiven Version gilt 0.x. Jede abgeschlossene Phase erhöht die zweite Stelle: Phase 1 ergibt 0.1.0, Phase 2 ergibt 0.2.0 und so weiter.

## [Unveröffentlicht]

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
