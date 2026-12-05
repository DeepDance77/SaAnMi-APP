# Datensicherung und Wiederherstellung – SaAnMi APP

## Was wird gesichert?

| Inhalt | Datei im Backup | Wie |
|---|---|---|
| PostgreSQL-Datenbank (alle Familiendaten, Standorte, Einstellungen) | `db.dump` | `pg_dump` im komprimierten Custom-Format |
| Hochgeladene Dateien (Dokumente, Fotos, Profilbilder) | `uploads.tar.gz` | tar.gz des Upload-Volumes (ohne die Android-App in `app-releases/` und ohne alte Chat-Anhänge in `messages/`) |
| **Nicht** im Backup (seit 0.13.0) | – | Inhalte der Tabellen `messages`, `message_attachments`, `notifications`, `notification_deliveries`: Chat-Nachrichten verschwinden nach 72 Stunden, Benachrichtigungen enthalten Textvorschauen. Nach einer Wiederherstellung sind Chats und Benachrichtigungsverlauf leer, Unterhaltungen bleiben |
| Prüfsummen | `SHA256SUMS` | sha256 beider Dateien |

**Nicht** im Backup ist die Datei `.env` mit den Passwörtern. Sie sollte einmalig und getrennt aufbewahrt werden, z. B. in einem Passwortmanager. Ohne sie kann das System nicht neu aufgebaut werden. Die Anwendungskonfiguration selbst (docker-compose.yml, Caddyfile) liegt im GitHub-Repository.

## Verschlüsselung (seit 0.10.0, empfohlen)

Backups enthalten alle Familiendaten, auch Finanzdaten, Dokumente und Standorte. Deshalb werden sie mit [age](https://age-encryption.org) verschlüsselt, sobald in der `.env` `BACKUP_AGE_RECIPIENT` steht (öffentlicher Schlüssel `age1…`). `init-env.sh` richtet das automatisch ein.

- Die Daten werden **beim Schreiben** verschlüsselt (`db.dump.age`, `uploads.tar.gz.age`). Unverschlüsselt landen sie nie auf der Platte.
- Der **geheime Schlüssel** (`AGE-SECRET-KEY-…`) liegt **nicht** auf dem Server, sondern nur in deinem Passwortmanager. Selbst wer den Server oder eine Backup-Kopie in die Hände bekommt, kann nichts lesen.
- Zum Wiederherstellen und Prüfen speicherst du den Schlüssel kurz in eine Datei, z. B. `~/saanmi-backup-key.txt` mit `chmod 600`, und gibst sie als `BACKUP_AGE_IDENTITY` an. Danach löschst du die Datei wieder.
- **Geht der geheime Schlüssel verloren, sind die verschlüsselten Backups wertlos.** Bewahre ihn deshalb an zwei Orten auf, z. B. im Passwortmanager und als Ausdruck an einem sicheren Ort.

## Automatische Backups

Diese Timer richtet `install-timers.sh` ein (siehe DEPLOYMENT.md 2.6):

| Was | Wann |
|---|---|
| Backup (`saanmi-backup.timer`) | täglich 03:15. War der Server aus, wird das Backup beim nächsten Start nachgeholt |
| Kontrolle (`saanmi-monitor.timer`) | alle 5 Minuten. Meldet unter anderem, wenn das letzte Backup älter als 26 Stunden ist |

**Aufbewahrung:** Backups älter als `BACKUP_RETENTION_DAYS` (Standard 14 Tage) löscht das Skript selbst. Abgebrochene Teil-Backups werden ebenfalls entfernt.

## Kopie außerhalb des Servers (dringend empfohlen)

Ein Backup, das nur auf dem Server liegt, hilft nicht, wenn der Server verloren geht. Bei Oracle kann das passieren, etwa wenn ein kostenloser Server zurückgefordert wird. Weil die Backups verschlüsselt sind, darf die Kopie überall liegen: auf deinem Rechner, einer externen Festplatte oder in einem Cloud-Speicher.

Abholen vom eigenen Rechner (Linux, macOS oder Windows mit OpenSSH). Die Verbindung geht **von zu Hause nach außen**, im Heimnetz wird kein Port geöffnet:

```bash
scp -r ubuntu@familie-muster.duckdns.org:/srv/saanmi/backups/saanmi-* ~/SaAnMi-Backups/
```

Ein Termin einmal pro Woche genügt, z. B. eine Kalender-Erinnerung in der App selbst.

## Probelauf (vierteljährlich)

Prüft, ob sich das neueste Backup wirklich lesen und entschlüsseln lässt. Die laufende App wird dabei nicht verändert:

```bash
cd /srv/saanmi/app
BACKUP_AGE_IDENTITY=~/saanmi-backup-key.txt ./infrastructure/scripts/verify-backup.sh
# ✔ Prüfsummen  ✔ Entschlüsselung  ✔ Datenbank-Dump lesbar (… Tabellen)  ✔ Datei-Archiv lesbar
```

Der Probelauf funktioniert auch auf einer heruntergeladenen Kopie auf deinem Rechner. Dafür braucht es den PostgreSQL-Client oder Docker.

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
BACKUP_AGE_IDENTITY=~/saanmi-backup-key.txt \
  ./infrastructure/scripts/restore.sh /srv/saanmi/backups/saanmi-JJJJMMTT-HHMMSS
# Sicherheitsfrage mit "ja" beantworten; danach: rm ~/saanmi-backup-key.txt
curl -s https://DEINE-DOMAIN/api/v1/health/ready
```

Das Skript geht so vor:

1. Es prüft die Prüfsummen und bricht bei einem beschädigten Backup ab. Verschlüsselte Backups entschlüsselt es in ein privates Temp-Verzeichnis, das am Ende gelöscht wird.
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
5. `BACKUP_AGE_IDENTITY=~/saanmi-backup-key.txt ./infrastructure/scripts/restore.sh <Backup-Verzeichnis>` (den geheimen Schlüssel aus dem Passwortmanager vorübergehend in diese Datei legen)
6. Bei geänderter IP-Adresse den DNS-Eintrag der Subdomain anpassen. Caddy holt dann automatisch ein neues Zertifikat.

## Wiederherstellungstests

`infrastructure/scripts/test-backup-restore.sh` prüft den gesamten Ablauf automatisch:

1. Es legt Testdaten mit Geodaten und Dateien an.
2. Es sichert sie, zerstört sie und stellt sie wieder her.
3. Es vergleicht das Ergebnis Byte für Byte.

Zusätzlich prüft es:
- Ein manipuliertes Backup wird abgelehnt, und die Dateirechte stimmen.
- Seit 0.10.0 auch der verschlüsselte Weg: Im Backup steht kein Klartext. Ohne Schlüssel oder mit einem falschen Schlüssel wird abgebrochen, mit dem richtigen wird byte-identisch wiederhergestellt. Der Probelauf erkennt gute Backups und falsche Schlüssel.

Der Test läuft bei jedem Pull Request in GitHub Actions.
