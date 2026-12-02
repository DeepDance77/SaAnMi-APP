# Installation, Betrieb und Updates – SaAnMi APP

> Der Produktivbetrieb ist **Phase 10**. Diese Anleitung beschreibt das vorbereitete Verfahren. Oracle-Cloud-Ressourcen werden erst nach deiner Freigabe angelegt.

## 1. Lokale Entwicklung

### Datenbank

PostgreSQL 16 mit PostGIS installieren (Ubuntu: `sudo apt install postgresql-16 postgresql-16-postgis-3`). Dann als Administrator:

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE saanmi LOGIN NOSUPERUSER PASSWORD 'saanmi';
CREATE DATABASE saanmi OWNER saanmi;
CREATE DATABASE saanmi_test OWNER saanmi;
\c saanmi
CREATE EXTENSION postgis; CREATE EXTENSION pgcrypto; CREATE EXTENSION citext;
\c saanmi_test
CREATE EXTENSION postgis; CREATE EXTENSION pgcrypto; CREATE EXTENSION citext;
SQL
```

Das Passwort `saanmi` ist nur für den eigenen Rechner gedacht.

### Backend

```bash
# (einmalig) ersten Administrator anlegen – siehe weiter unten "create-admin"

cd apps/api
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
export SAANMI_ENV=development
export DATABASE_URL=postgresql+psycopg://saanmi:saanmi@localhost:5432/saanmi
alembic upgrade head
python -m app.cli create-admin --family-name "Familie Test" --username admin \
  --email admin@example.de --first-name Admin --last-name Test   # nur beim ersten Mal
uvicorn app.main:app --reload
# → http://localhost:8000/api/v1/health und http://localhost:8000/api/v1/docs
```

In der lokalen Entwicklung (http) wird das Refresh-Cookie ohne `Secure`-Flag gesetzt, in Produktion immer mit. Das steuert `COOKIE_SECURE` (Standard: an in Produktion).

### App

```bash
npm install                       # im Hauptverzeichnis (alle Workspaces)
cd apps/client
EXPO_PUBLIC_API_URL=http://localhost:8000/api npx expo start
# w = Browser, i = iOS-Simulator (Mac), a = Android-Emulator, QR-Code = Expo Go
```

Für den Browser muss das Backend den Ursprung erlauben, z. B. `CORS_ORIGINS=http://localhost:8081`. Auf einem echten Smartphone statt `localhost` die IP-Adresse des Entwicklungsrechners eintragen.

## 2. Produktivserver (Phase 10, vorbereitet)

**Ziel:** Oracle Cloud Always Free, VM.Standard.A1.Flex, **2 OCPU / 12 GB RAM** (aktuelle Obergrenze des kostenlosen Kontingents, nicht überschreiten), Ubuntu 24.04 ARM64, Bootvolume 50 GB, Region Frankfurt, wenn sie als Heimatregion verfügbar ist.

### 2.1 Server vorbereiten (einmalig)

```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y ca-certificates curl git ufw unattended-upgrades fail2ban
# Docker (offizielles Repository, unterstützt arm64)
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
echo "deb [arch=arm64 signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu noble stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt update && sudo apt install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo usermod -aG docker $USER

# Firewall: nur SSH, HTTP, HTTPS
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp
sudo ufw enable
```

Zusätzlich müssen in der Oracle Security List die Ports 80 und 443 (TCP) sowie 443 (UDP) für eingehenden Verkehr freigegeben sein.

### 2.2 Anwendung installieren

```bash
sudo mkdir -p /srv/saanmi && sudo chown $USER /srv/saanmi
git clone https://github.com/DeepDance77/SaAnMi-APP.git /srv/saanmi/app
cd /srv/saanmi/app
cp .env.example .env && chmod 600 .env
nano .env       # ALLE CHANGE_ME-Werte ersetzen (openssl rand -hex 32)
docker compose up -d --build
docker compose ps                                   # alle Dienste "running/healthy"
curl -s https://DEINE-DOMAIN/api/v1/health/ready    # {"status":"ok","database":"ok",…}

# Ersten Administrator anlegen (Passwort wird verdeckt abgefragt)
docker compose exec api python -m app.cli create-admin \
  --family-name "Familie Muster" --username andreas \
  --email andreas@example.de --first-name Andreas --last-name Muster
```

Danach meldest du dich in der App an und legst die weiteren Familienmitglieder unter **Benutzerverwaltung** an.

**Passwort des Administrators vergessen?**

```bash
docker compose exec api python -m app.cli reset-password --username andreas
```

Der Befehl setzt das Passwort neu, entsperrt das Konto und meldet alle Geräte ab.

Weil das Repository privat ist, braucht der Server zum Klonen einen Zugang mit Leserechten. Empfohlen ist ein **Deploy Key** (SSH, nur lesend, nur für dieses Repository).

### 2.3 Updates einspielen

```bash
cd /srv/saanmi/app
./infrastructure/scripts/backup.sh      # immer zuerst sichern
git pull
docker compose up -d --build            # baut neu, Migrationen laufen beim Start
docker compose ps && docker compose logs --tail=50 api
```

**Zurück zur Vorversion:** `git checkout <vorheriger-tag>` und `docker compose up -d --build`. Hat die neue Version das Datenbankschema geändert, vorher das Backup zurückspielen (siehe BACKUP.md).

### 2.4 Nützliche Befehle

| Zweck | Befehl |
|---|---|
| Status | `docker compose ps` |
| Logs | `docker compose logs -f api` (oder `caddy`, `db`) |
| Neustart | `docker compose restart api` |
| Datenbank-Konsole | `docker compose exec db psql -U saanmi_admin -d saanmi` |
| Alles stoppen | `docker compose down` (**ohne** `-v`, sonst werden die Daten gelöscht!) |

## 3. Push-Benachrichtigungen einrichten (Phase 4)

Der Server versendet Push-Nachrichten **kostenlos** auf zwei Wegen: an die Android-App über den Expo Push Service und an Browser bzw. iPhones (Web-App auf dem Home-Bildschirm) per **Web-Push**. Alle Meldungen stehen außerdem im Verlauf (Glocke).

**Einmalig nötig (alles kostenlos):**

1. **Expo-Konto** anlegen (https://expo.dev). Danach im Projektordner `apps/client`:
   `npx eas-cli@latest init`. Das trägt die **EAS-Projekt-ID** in `app.json` (`extra.eas.projectId`) ein. Die ID ist kein Geheimnis.
2. **Android:** In einem kostenlosen **Firebase-Projekt** (Google-Konto) eine Android-App mit der Kennung `de.saanmi.app` anlegen.
   - Den **FCM-V1-Dienstkonto-Schlüssel** in EAS hochladen: `npx eas-cli credentials`, dann Android, dann „Google Service Account Key for FCM V1“.
   - Die Datei `google-services.json` gehört **nicht** ins Repository (steht in `.gitignore`). Sie wird beim Build über EAS-Secrets bzw. eine Umgebungsvariable eingebunden.
3. **Web-Push (Browser und iPhone):** Schlüsselpaar erzeugen mit `docker compose run --rm api python -m app.cli vapid-keys` und die drei Zeilen `VAPID_*` in die `.env` eintragen (der private Schlüssel ist geheim). Danach `docker compose up -d`.
   **iPhone/iPad (iOS 16.4+):** SaAnMi in Safari öffnen → Teilen → „Zum Home-Bildschirm“ → über das neue Symbol öffnen, anmelden → Einstellungen → „Push aktivieren“. Kein Apple Developer Program nötig.
   **Ankunft/Abfahrt auf dem iPhone:** Favoritenort öffnen → „Links für Kurzbefehl erstellen“ → die Anleitung in der App befolgen (Kurzbefehle-App, Automation „Ankommen“/„Verlassen“, Aktion „Inhalte von URL abrufen“ mit Methode POST).
4. Optional, wenn im Expo-Konto „Enhanced Security for Push“ aktiviert ist: Zugriffstoken als `EXPO_ACCESS_TOKEN` in `.env` eintragen.

### Family Locator (Phase 6)

- **Karte:** Standard ist `https://tiles.openfreemap.org/styles/liberty` (kostenlos, ohne Schlüssel). Ein anderer Stil lässt sich beim Bauen der App mit `EXPO_PUBLIC_MAP_STYLE_URL` setzen.
- **Adresssuche:** `GEOCODER_URL` in `.env` (Standard: Nominatim). Leer lassen schaltet die Suche ab; Orte werden dann auf der Karte gesetzt. Der API-Container braucht dafür ausgehenden Internetzugang (vorhanden über das Netz `frontend`).
- **Native Apps:** Karte und Hintergrundortung brauchen einen Development- bzw. Release-Build (nicht Expo Go). Die Berechtigungstexte und Hintergrundmodi stehen in `apps/client/app.json` (Plugins `expo-location`, `expo-task-manager`, `@maplibre/maplibre-react-native`).

**Prüfen:** In der App unter Einstellungen → „Push auf diesem Gerät“ steht „Aktiv“. Im Benachrichtigungsverlauf zeigt jede Meldung ihren Push-Status. Der Worker läuft, wenn `/api/v1/health/ready` ein aktuelles `worker_last_seen` liefert. Logs: `docker compose logs -f worker`.

## 4. Releases

- Jede abgeschlossene Phase wird im `CHANGELOG.md` beschrieben und als Git-Tag `vX.Y.Z` mit GitHub-Release veröffentlicht.
- Entwickelt wird auf Branches (`phase-N/...`, `fix/...`). Änderungen kommen per Pull Request nach `main`, wenn die automatischen Tests grün sind.
