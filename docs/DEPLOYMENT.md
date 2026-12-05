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

## 2. Produktivserver (Phase 10)

Diese Anleitung führt vom leeren Oracle-Konto bis zur laufenden App. Schritte mit 👤 kannst nur du erledigen (Konten, Zahlungsdaten). Alles andere erledigen die Skripte im Repository. Jedes Skript lässt sich gefahrlos ein zweites Mal ausführen.

**Kosten:** Alles bleibt im kostenlosen Rahmen (Oracle Always Free, DuckDNS, Let's Encrypt, ntfy). Die Oracle-Konsole bietet ein Upgrade auf „Pay As You Go“ an. Bitte nicht ohne Absprache upgraden: Ab dann kann Oracle Nutzung oberhalb des Gratis-Kontingents berechnen.

### 2.1 👤 Oracle-Konto und Server

1. Konto bei Oracle Cloud anlegen (Always Free). Oracle verlangt eine Kreditkarte zur Identitätsprüfung.
2. **Heimatregion** wählen, z. B. Germany Central (Frankfurt). Die Region lässt sich später nicht ändern, und Always-Free-Server gibt es nur dort.
3. *Compute → Instances → Create instance*:
   - Image: **Canonical Ubuntu 24.04** (nicht „Minimal“)
   - Shape: **VM.Standard.A1.Flex**, **1–2 OCPU und 6–12 GB RAM**. Mehr ist nicht kostenlos (Grenze seit 2026: insgesamt 2 OCPU / 12 GB).
   - Boot-Volume: 50 GB
   - SSH-Schlüssel: deinen öffentlichen Schlüssel hochladen. Den privaten Schlüssel gut aufbewahren.
   - „Out of capacity“: Das kommt bei kostenlosen ARM-Servern sehr häufig vor (Frankfurt im Dezember 2026: alle drei Bereiche tagelang voll). Dann den Server nicht von Hand, sondern mit dem Wiederholungs-Skript anlegen (siehe unten).
   - Tipp: Das Netz **vorher** mit *Networking → Virtual cloud networks → Start VCN Wizard → „Create VCN with Internet Connectivity“* anlegen (Name `saanmi-vcn`). Mit „Create new public subnet“ im Server-Formular lässt sich die öffentliche IP sonst oft nicht einschalten.

**Server anlegen mit automatischen Wiederholungen (kostenlos):** In der Oracle-Konsole oben **`>_`** (Cloud Shell) öffnen. Dort ist die Oracle-Kommandozeile schon angemeldet.

```bash
ssh-keygen -t rsa -b 4096 -N "" -f ~/.ssh/saanmi     # ed25519 ist in der Cloud Shell gesperrt (FIPS)
# Inhalt von infrastructure/scripts/oci-create-instance.sh als ~/saanmi-launch.sh speichern, dann:
bash ~/saanmi-launch.sh
```

Das Skript probiert reihum alle Availability Domains, erst 2 OCPU / 12 GB, dann 1 OCPU / 6 GB (beides kostenlos). Meldet Oracle zu viele Anfragen, wartet es kurz. Es legt nie einen zweiten Server an und zeigt am Ende die öffentliche IP an. Die Cloud Shell beendet sich nach 60 Minuten ohne Eingabe; dann einfach neu starten.
4. *Networking → Virtual Cloud Network → Security List* der Instanz. Eingehende Regeln ergänzen:
   - TCP 80 und 443 von 0.0.0.0/0
   - UDP 443 von 0.0.0.0/0 (HTTP/3, optional)

**Hinweis zu „untätigen“ Servern:** Oracle kann kostenlose Server anhalten, wenn sie 7 Tage lang kaum ausgelastet sind (CPU, Netzwerk und Arbeitsspeicher jeweils unter 20 %). Eine Familien-App ist meist wenig ausgelastet. Was das für uns heißt:
- Die Überwachung (Abschnitt 2.6) meldet einen Ausfall sofort aufs Handy.
- Der Server lässt sich in der Konsole wieder starten. Die Daten bleiben dabei erhalten.
- Die verschlüsselten Backups ermöglichen notfalls einen Neuaufbau (BACKUP.md).

### 2.2 👤 Kostenlose Adresse (DuckDNS)

1. Auf https://www.duckdns.org mit einem vorhandenen Konto anmelden (z. B. GitHub oder Google).
2. Subdomain anlegen, z. B. `familie-muster` → `familie-muster.duckdns.org`.
3. Als IP die **öffentliche IP** des Oracle-Servers eintragen (steht in der Oracle-Konsole bei der Instanz).

### 2.3 Server vorbereiten

Mit dem Server verbinden: `ssh ubuntu@<öffentliche-IP>`.

Weil das Repository privat ist, braucht der Server einen **Deploy Key**, der nur lesen darf:
1. Auf dem Server einen Schlüssel erzeugen: `ssh-keygen -t ed25519 -f ~/.ssh/saanmi_deploy -N ""`
2. 👤 Den Inhalt von `~/.ssh/saanmi_deploy.pub` bei GitHub eintragen: *Repository → Settings → Deploy keys → Add* (ohne Schreibrecht).

```bash
printf 'Host github.com\n  IdentityFile ~/.ssh/saanmi_deploy\n' >> ~/.ssh/config
sudo mkdir -p /srv/saanmi && sudo chown $USER /srv/saanmi
git clone git@github.com:DeepDance77/SaAnMi-APP.git /srv/saanmi/app
cd /srv/saanmi/app
sudo ./infrastructure/scripts/server-setup.sh --dry-run   # zuerst ansehen, was passiert
sudo ./infrastructure/scripts/server-setup.sh
exit   # einmal ab- und wieder anmelden (Docker-Gruppe)
```

`server-setup.sh` erledigt Folgendes:
- Updates und automatische Sicherheitsupdates
- Docker mit begrenzten Protokollen
- Firewall: nur 22, 80 und 443. Bei Oracle-Images passt das Skript `/etc/iptables/rules.v4` an, weil UFW dort nicht greift.
- fail2ban
- SSH nur noch mit Schlüssel, sofern einer hinterlegt ist
- 2 GB Auslagerungsdatei
- Verzeichnisse `/srv/saanmi/app` und `/srv/saanmi/backups`

### 2.4 Konfiguration (.env)

```bash
cd /srv/saanmi/app
./infrastructure/scripts/init-env.sh --domain familie-muster.duckdns.org --email du@example.de --ntfy
```

`init-env.sh` legt eine `.env` mit langen Zufallspasswörtern an. Die Datei ist nur für dich lesbar.

**Wichtig:** Das Skript zeigt **einmalig den geheimen Backup-Schlüssel** an (`AGE-SECRET-KEY-…`). Speichere ihn sofort in deinem Passwortmanager. Er wird nirgends gespeichert und gehört nicht auf den Server. Ohne ihn lassen sich die verschlüsselten Backups nicht wiederherstellen.

Mit `--ntfy` meldet die Überwachung Störungen aufs Handy. Dafür die App „ntfy“ (kostenlos, Android und iPhone) installieren und das angezeigte Thema abonnieren.

Optional: `DUCKDNS_DOMAIN` und `DUCKDNS_TOKEN` in der `.env` eintragen, falls sich die IP ändern kann.

### 2.5 Starten

```bash
./infrastructure/scripts/check-production.sh .env    # muss ohne ✘ durchlaufen
docker compose up -d --build                         # erster Bau dauert einige Minuten
docker compose ps                                    # alle Dienste „running“ bzw. „healthy“
curl -s https://familie-muster.duckdns.org/api/v1/health/ready

# Web-Push (iPhone-Meldungen): Schlüssel erzeugen, beide Zeilen in .env eintragen, neu starten
docker compose run --rm api python -m app.cli vapid-keys
nano .env && docker compose up -d

# Ersten Administrator anlegen (Passwort wird verdeckt abgefragt)
docker compose exec api python -m app.cli create-admin \
  --family-name "Familie Muster" --username andreas \
  --email andreas@example.de --first-name Andreas --last-name Muster
```

Danach meldest du dich unter `https://familie-muster.duckdns.org` an und legst die Familienmitglieder in der **Benutzerverwaltung** an. Auf dem iPhone öffnest du die Seite in Safari und wählst *Teilen → Zum Home-Bildschirm*.

### 2.6 Backups und Überwachung einschalten

```bash
sudo ./infrastructure/scripts/install-timers.sh
./infrastructure/scripts/backup.sh          # erstes Backup sofort
systemctl list-timers 'saanmi-*'
```

| Timer | Wann | Was |
|---|---|---|
| `saanmi-backup` | täglich 03:15 (verpasste Läufe werden nachgeholt) | verschlüsseltes Backup, alte Backups nach 14 Tagen löschen |
| `saanmi-monitor` | alle 5 Minuten | HTTPS-Erreichbarkeit mit Datenbank, Container, Speicherplatz, Alter des Backups, Zertifikat. Meldung nur bei Änderung („Problem“ / „wieder in Ordnung“) |
| `saanmi-duckdns` | alle 10 Minuten | nur wenn `DUCKDNS_TOKEN` gesetzt ist |

Protokolle: `journalctl -u saanmi-backup` (bzw. `-monitor`, `-duckdns`).

### 2.7 Updates einspielen

```bash
cd /srv/saanmi/app
./infrastructure/scripts/backup.sh      # immer zuerst sichern
git pull
./infrastructure/scripts/check-production.sh .env
docker compose up -d --build            # baut neu, Migrationen laufen beim Start
docker compose ps && docker compose logs --tail=50 api
```

**Zurück zur Vorversion:** `git checkout <vorheriger-tag>` und danach `docker compose up -d --build`. Hat die neue Version das Datenbankschema geändert, vorher das Backup zurückspielen (siehe BACKUP.md).

### 2.8 Nützliche Befehle

| Zweck | Befehl |
|---|---|
| Status | `docker compose ps` |
| Logs | `docker compose logs -f api` (oder `worker`, `caddy`, `db`) |
| Neustart | `docker compose restart api` |
| Überwachung jetzt prüfen | `./infrastructure/scripts/monitor.sh` |
| Datenbank-Konsole | `docker compose exec db psql -U saanmi_admin -d saanmi` |
| Admin-Passwort zurücksetzen | `docker compose exec api python -m app.cli reset-password --username andreas` |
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

## 5. Android-App (APK, ohne Play Store)

Die Android-App baut GitHub Actions kostenlos, ohne Expo- oder Google-Konto. Auf iPhones läuft SaAnMi als Web-App vom Home-Bildschirm (Abschnitt 2.5).

### 5.1 Einmalig: eigenen Signaturschlüssel anlegen

Android installiert ein Update nur, wenn es mit **demselben Schlüssel** signiert ist wie die installierte App. Den Schlüssel erzeugt ein Skript, z. B. auf dem Server; es braucht nur `openssl`:

```bash
cd /srv/saanmi/app
./infrastructure/scripts/android-keystore.sh ~
```

Das Skript zeigt vier Werte. 👤 Trage sie bei GitHub ein unter *Repository → Settings → Secrets and variables → Actions → New repository secret*:

| Secret | Wert |
|---|---|
| `SAANMI_KEYSTORE_BASE64` | Inhalt der Datei `~/saanmi-android.keystore.base64` |
| `SAANMI_KEYSTORE_PASSWORD` | angezeigtes Passwort |
| `SAANMI_KEY_PASSWORD` | dasselbe Passwort |
| `SAANMI_KEY_ALIAS` | `saanmi` |

Danach Folgendes erledigen:
1. Die Datei `~/saanmi-android.keystore` und das Passwort **im Passwortmanager sichern**. Geht der Schlüssel verloren, müssten alle die App deinstallieren und neu installieren.
2. Die Base64-Datei löschen: `rm ~/saanmi-android.keystore.base64`
3. Die Schlüsseldatei vom Server entfernen, sobald sie gesichert ist.

### 5.2 APK bauen und installieren

1. GitHub → *Actions* → **Android-APK** → *Run workflow*. Als Adresse z. B. `https://familie-muster.duckdns.org/api` eintragen.
2. Nach etwa 20 Minuten unter dem Lauf das Artefakt **SaAnMi-APP-…-signiert** herunterladen. Es ist ein ZIP mit der APK und ihrer Prüfsumme.
3. ZIP entpacken. In der App als Administrator: *Einstellungen → Android-App → Neue Version hochladen* → die `.apk` auswählen → *Hochladen*.
   Der Server prüft Paketname, Version und Signaturschlüssel (muss zur ersten hochgeladenen APK passen).
4. Familienmitglieder laden die App unter *Einstellungen → Android-App → Android-App herunterladen* (am Android-Handy im Browser oder in der App), öffnen die Datei und tippen auf *Installieren*. Android fragt einmalig, ob der Browser Apps installieren darf; Google Play Protect warnt ggf. vor einer „unbekannten App“ → *Trotzdem installieren*.
5. **Updates:** Version erhöhen (`apps/client/package.json` und `app.json`), bauen, hochladen. Die Android-App zeigt auf der Startseite den Hinweis „Neue App-Version … verfügbar“. Die App behält ihre Daten und bleibt angemeldet.

Die APK liegt auf dem Server unter `uploads/app-releases/` (nur die neueste) und ist **nicht im Backup**. Musste der Signaturschlüssel ausnahmsweise gewechselt werden (alle installieren die App neu), lässt sich die Bindung an den alten Schlüssel aufheben:
`docker compose exec api rm /data/uploads/app-releases/latest.json` – danach nimmt der Server die nächste APK als neue Referenz.

**Grenzen der APK (ehrlich):**
- **Push-Benachrichtigungen** brauchen bei nativen Android-Apps einen Google-Dienst (Firebase) und ein Expo-Konto. Beide sind kostenlos, müssten aber von dir angelegt werden. Ohne sie zeigt die App „Push noch nicht eingerichtet“. Meldungen erscheinen dann in der App (live) und in der Glocke.
- **Hintergrundortung** für den Family Locator funktioniert dagegen ohne weitere Konten. Sie ist der Hauptgrund für die native App.
- Testbauten aus Branches heißen `…-test` und sind mit einem Wegwerf-Schlüssel signiert. Sie sind nicht zum Verteilen gedacht.


## Push für Android (0.15.0)

Die Android-App bekommt Push über den **Expo-Push-Dienst**, der an **Firebase Cloud Messaging (FCM)** weitergibt. Beides ist kostenlos, braucht aber je ein Konto. iPhone/iPad nutzen weiterhin Web-Push über die Web-App auf dem Home-Bildschirm (VAPID, bereits eingerichtet).

1. **Firebase** (console.firebase.google.com): Projekt anlegen (Google Analytics nicht nötig) → *Android-App hinzufügen* mit Paketname `de.saanmi.app` → `google-services.json` herunterladen.
2. **Firebase-Dienstkonto**: *Projekteinstellungen → Dienstkonten → Neuen privaten Schlüssel generieren*. Die JSON-Datei ist **geheim** (nicht ins Repository, nicht weitergeben).
3. **Expo** (expo.dev): Konto anlegen → Projekt `saanmi-app` anlegen → die **Projekt-ID** (UUID) steht in `apps/client/app.json` unter `extra.eas.projectId` (nicht geheim; aktuell `fec04ffb-25b0-4695-a251-c2f8c13f0030`) → *Credentials → Android → Application identifier* `de.saanmi.app` hinzufügen → bei *FCM V1 service account key* die Datei aus Schritt 2 hochladen. Danach die Datei aus Schritt 2 lokal löschen.
4. **GitHub-Secret** (Settings → Secrets and variables → Actions): `GOOGLE_SERVICES_JSON` = kompletter Inhalt der `google-services.json`.
5. APK neu bauen, hochladen und installieren. In der App: *Einstellungen → Push auf diesem Gerät* zeigt „Aktiv“.

`google-services.json` enthält nur öffentliche Kennungen (kein Schlüssel), liegt aber trotzdem nicht im Repository. Der Server braucht keine weitere Einstellung (`EXPO_PUSH_URL` ist voreingestellt).
