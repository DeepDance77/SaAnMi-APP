# Datensicherung und Wiederherstellung – SaAnMi APP

## Was wird gesichert?

| Inhalt | Datei im Backup | Wie |
|---|---|---|
| PostgreSQL-Datenbank (alle Familiendaten, Standorte, Einstellungen) | `db.dump` | `pg_dump` im komprimierten Custom-Format |
| Hochgeladene Dateien (Dokumente, Fotos, Profilbilder) | `uploads.tar.gz` | tar.gz des Upload-Volumes |
| Prüfsummen | `SHA256SUMS` | sha256 beider Dateien |

**Nicht** im Backup ist die Datei `.env` mit den Passwörtern. Sie sollte einmalig und getrennt aufbewahrt werden, z. B. in einem Passwortmanager. Ohne sie kann das System nicht neu aufgebaut werden. Die Anwendungskonfiguration selbst (docker-compose.yml, Caddyfile) liegt im GitHub-Repository.

## Automatische Backups (einrichten in Phase 10)

```bash
sudo mkdir -p /srv/saanmi/backups && sudo chown $USER /srv/saanmi/backups && chmod 700 /srv/saanmi/backups
crontab -e
# täglich um 03:15 Uhr:
15 3 * * * cd /srv/saanmi/app && ./infrastructure/scripts/backup.sh >> /srv/saanmi/backups/backup.log 2>&1
```

**Aufbewahrung:** Backups älter als `BACKUP_RETENTION_DAYS` (Standard 14 Tage) löscht das Skript selbst. Abgebrochene Teil-Backups werden ebenfalls entfernt. So sammeln sich keine Backups unkontrolliert an.

**Kopie außerhalb des Servers (empfohlen):** Ein Backup, das nur auf demselben Server liegt, schützt nicht vor dem Verlust des Servers. Kostenlose Möglichkeiten, die in Phase 10 mit dir abgestimmt werden:

- Oracle Object Storage (Always Free: 20 GB)
- regelmäßiges Herunterladen auf einen eigenen Rechner, z. B. `rsync` per SSH

## Manuelles Backup

```bash
cd /srv/saanmi/app
./infrastructure/scripts/backup.sh
ls -l /srv/saanmi/backups/
```

## Wiederherstellung

**Achtung:** Die Wiederherstellung ersetzt die aktuelle Datenbank und alle hochgeladenen Dateien.

```bash
cd /srv/saanmi/app
./infrastructure/scripts/restore.sh /srv/saanmi/backups/saanmi-JJJJMMTT-HHMMSS
# Sicherheitsfrage mit "ja" beantworten
curl -s https://DEINE-DOMAIN/api/v1/health/ready
```

Das Skript geht so vor:

1. Es prüft die Prüfsummen und bricht bei einem beschädigten Backup ab.
2. Es stoppt das Backend.
3. Es legt die Datenbank als Administrator leer neu an, inklusive PostGIS, pgcrypto und citext.
4. Es spielt die Daten als Anwendungsrolle ein, sodass alle Tabellen wieder der richtigen Rolle gehören.
5. Es ersetzt die hochgeladenen Dateien.
6. Es startet das Backend.

## Komplettes System neu aufbauen (Totalverlust des Servers)

1. Neuen Server nach DEPLOYMENT.md, Abschnitt 2.1, vorbereiten
2. Repository klonen und die **gesicherte `.env`** nach `/srv/saanmi/app/.env` kopieren
3. `docker compose up -d --build` startet ein leeres System
4. Backup-Verzeichnis auf den Server kopieren (z. B. mit `scp -r`)
5. `./infrastructure/scripts/restore.sh <Backup-Verzeichnis>`
6. Bei geänderter IP-Adresse den DNS-Eintrag der Subdomain anpassen. Caddy holt dann automatisch ein neues Zertifikat.

## Wiederherstellungstests

`infrastructure/scripts/test-backup-restore.sh` prüft den gesamten Ablauf automatisch:

1. Es legt Testdaten mit Geodaten und Dateien an.
2. Es sichert sie, zerstört sie und stellt sie wieder her.
3. Es vergleicht das Ergebnis Byte für Byte.

Zusätzlich prüft es, dass ein manipuliertes Backup abgelehnt wird und die Dateirechte stimmen. Der Test läuft bei jedem Push in GitHub Actions.

Auf dem Produktivserver ist zusätzlich ein **vierteljährlicher Probelauf** vorgesehen. Dabei wird das neueste Backup in eine separate Testinstanz eingespielt. Das Verfahren wird in Phase 10 ergänzt.
