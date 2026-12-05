# SaAnMi APP

Eigenständige Familienplattform für **Web, iOS und Android**: Kalender, Einkaufslisten, Aufgaben, Nachrichten, Dokumente, Galerie, Pinnwand, Essensplan, Wunschlisten und Budget. (Die Familienkarte mit Standortfreigabe wurde in 0.12.0 entfernt.)

> **Stand:** Version 0.10.1, Phase 10a (Betrieb vorbereitet, Android-APK). Nächster Schritt: Start auf dem Oracle-Server (Anleitung in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)). Details stehen in [`docs/DEVELOPMENT_STATUS.md`](docs/DEVELOPMENT_STATUS.md).

## Überblick

| Bereich | Technik |
|---|---|
| App (Web, iOS, Android) | React Native, Expo, Expo Router, React Native Web, TypeScript, NativeWind |
| Backend | Python, FastAPI (REST + WebSockets), SQLAlchemy, Alembic |
| Datenbank | PostgreSQL 16 + PostGIS 3 |
| Betrieb | Docker Compose, Caddy (HTTPS), Oracle Cloud Always Free (Ubuntu 24.04 ARM64) |

```
SaAnMi-APP/
├── apps/
│   ├── api/                 FastAPI-Backend (app/, migrations/, tests/)
│   └── client/              Expo-App für Web, iOS und Android (src/app = Bildschirme)
├── packages/
│   ├── shared-types/        Gemeinsame Typen (Rollen, Rechte, Module, API-Antworten)
│   ├── validation/          Eingabeprüfung im Client (ersetzt NIE die Prüfung im Backend)
│   └── design-system/       Farben, Abstände, Radien (hell/dunkel)
├── infrastructure/
│   ├── docker/              Dockerfiles für Backend und Web/Caddy
│   ├── caddy/               Caddyfile (Reverse Proxy, HTTPS, Sicherheits-Header)
│   ├── database/            PostgreSQL+PostGIS-Image (ARM64) und Init-Skript
│   └── scripts/             Backup, Wiederherstellung, Wiederherstellungstest
├── docs/                    Gesamte Projektdokumentation (Deutsch)
├── .github/workflows/       Automatische Tests (GitHub Actions)
├── docker-compose.yml       Produktionsbetrieb
└── .env.example             Vorlage für die Konfiguration (ohne Geheimnisse)
```

## Schnellstart für die Entwicklung

Voraussetzungen: Python 3.12 oder neuer, Node.js 22, PostgreSQL 16 mit PostGIS.

```bash
# 1. Abhängigkeiten
npm install
cd apps/api && python -m venv .venv && source .venv/bin/activate && pip install -e ".[dev]"

# 2. Datenbank (einmalig, als PostgreSQL-Administrator)
#    Rolle "saanmi" ohne Superuser, Datenbank "saanmi", Erweiterungen postgis, pgcrypto, citext
#    → genaue Befehle: docs/DEPLOYMENT.md, Abschnitt "Lokale Entwicklung"

# 3. Backend starten
export DATABASE_URL=postgresql+psycopg://saanmi:saanmi@localhost:5432/saanmi
alembic upgrade head
python -m app.cli create-admin --family-name "Familie Test" --username admin \
  --email admin@example.de --first-name Admin --last-name Test   # nur beim ersten Mal
uvicorn app.main:app --reload            # http://localhost:8000/api/v1/docs

# 4. App starten (im Hauptverzeichnis)
npm run client:web                        # Browser
# iOS/Android: cd apps/client && npx expo start
```

## Tests

```bash
cd apps/api && TEST_DATABASE_URL=postgresql+psycopg://saanmi:saanmi@localhost:5432/saanmi_test pytest
npm run typecheck && npm run client:test && npm run build:web
TEST_PG_ADMIN_URL=postgresql://postgres:PASS@localhost:5432/postgres ./infrastructure/scripts/test-backup-restore.sh
```

Alle Tests laufen außerdem automatisch bei jedem Push in GitHub Actions. Dort werden auch die Docker-Images für **amd64 und arm64** gebaut und das Gesamtsystem gestartet.

## Dokumentation

| Dokument | Inhalt |
|---|---|
| [PROJECT_PLAN](docs/PROJECT_PLAN.md) | Phasen, Umfang, Entscheidungen, die noch offen sind |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Aufbau, Module, Family Locator, Benachrichtigungen |
| [DATABASE](docs/DATABASE.md) | Datenbankrollen, Migrationen, geplantes Datenmodell |
| [SECURITY](docs/SECURITY.md) | Sicherheits- und Datenschutzkonzept |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Installation, Updates, lokale Entwicklung |
| [BACKUP](docs/BACKUP.md) | Datensicherung und Wiederherstellung |
| [API](docs/API.md) | REST- und WebSocket-Schnittstellen |
| [DEVELOPMENT_STATUS](docs/DEVELOPMENT_STATUS.md) | Aktueller Stand, Testergebnisse, offene Punkte |
| [CHANGELOG](CHANGELOG.md) | Versionshistorie |

## Grundregeln

- Keine Passwörter, Schlüssel oder Zugangsdaten im Repository. Die Datei `.env` bleibt nur auf dem Server.
- Kostenpflichtige Dienste werden nur nach ausdrücklicher Zustimmung genutzt.
- Berechtigungen werden immer im Backend geprüft.
- Keine Standortdaten: Die Familienkarte ist seit 0.12.0 entfernt, die Android-App fragt keine Standortrechte mehr an.

Lizenz: privat, alle Rechte vorbehalten (siehe [LICENSE](LICENSE)).
