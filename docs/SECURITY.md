# Sicherheit und Datenschutz – SaAnMi APP

## Bereits umgesetzt (Phase 1)

| Maßnahme | Umsetzung | Getestet |
|---|---|---|
| Keine Geheimnisse im Repository | `.env` steht in `.gitignore` und `.dockerignore`. Im Repository liegt nur `.env.example` mit Platzhaltern. | ✔ Durchsicht vor dem Commit |
| Start mit unsicherer Konfiguration verhindert | In Produktion verweigert das Backend den Start, wenn SECRET_KEY zu kurz oder ein Platzhalter ist, DATABASE_URL einen Platzhalter enthält oder CORS `*` erlaubt. | ✔ `test_config.py` |
| Passwort-Hashing | Argon2id (m = 64 MiB, t = 3, p = 4), Salt pro Passwort, Klartext wird nie gespeichert | ✔ `test_security.py` |
| Datenbank nicht öffentlich | Kein Port-Mapping; die Datenbank hängt nur im internen Netz `backend` (`internal: true`) | ✔ `docker compose config`, CI-Systemtest prüft Port 5432 |
| Minimale DB-Rechte | Das Backend nutzt eine Rolle ohne Superuser-Rechte | ✔ lokaler Ende-zu-Ende-Test |
| HTTPS | Caddy holt und verlängert Let's-Encrypt-Zertifikate automatisch; HSTS ist aktiv | Phase 10 (benötigt Domain) |
| Sicherheits-Header | CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy (Caddy und Backend) | ✔ `test_api.py` (Backend) |
| API-Doku in Produktion aus | `/docs` und `/openapi.json` nur außerhalb der Produktion | ✔ `test_api.py` |
| CORS eingeschränkt | Nur ausdrücklich erlaubte Ursprünge | ✔ lokaler Test (fremder Ursprung abgewiesen) |
| Container ohne root | Das Backend läuft als Benutzer `saanmi` (UID 10001) | Image-Build in CI |
| Backups geschützt | `umask 077`: Dateien nur für den Eigentümer lesbar; Prüfsummen erkennen beschädigte Backups | ✔ `test-backup-restore.sh` |
| WebSocket-Begrenzung | Maximale Nachrichtengröße 4 KB | ✔ |

## Geplant

**Phase 2 – Authentifizierung**
- Kurzlebiges Access-Token (15 min) und rotierendes Refresh-Token (30 Tage). Gespeichert wird nur der Hash. Wird ein bereits verbrauchtes Refresh-Token erneut benutzt, werden alle Sitzungen beendet.
- Speicherort im Client: Web als `HttpOnly`-, `Secure`-, `SameSite=Strict`-Cookie; iOS/Android über `expo-secure-store` (Keychain/Keystore)
- Rate Limiting für Login und Passwort-Reset; Sperre nach mehreren Fehlversuchen
- Protokoll sicherheitsrelevanter Ereignisse (`security_events`): Logins, Fehlversuche, Rechteänderungen, Löschungen
- Zentrale Rechteprüfung im Backend und ein automatischer Test, der jeden Endpunkt auf Rechteprüfung kontrolliert

**Phase 5/7 – Datei-Uploads**
Prüfung von Typ und Größe (inhaltsbasiert, nicht nur nach Dateiendung), zufällige Dateinamen, Speicherung außerhalb des Web-Verzeichnisses, Auslieferung nur nach Rechteprüfung, Entfernen von EXIF-Standortdaten aus Fotos (abschaltbar)

**Phase 6 – Standortdaten**
- Freigabe nur nach bewusster Aktivierung, jederzeit pausier- und beendbar, immer sichtbar
- Keine heimliche Ortung; auf Android mit sichtbarer Benachrichtigung des Vordergrunddienstes
- Verlauf abschaltbar und löschbar, automatische Löschfrist; gespeichert wird nur der letzte Standort plus der Verlauf, falls aktiviert
- Keine Weitergabe an Dritte oder Werbeanbieter. Kartenkacheln werden ohne Benutzerkennung geladen.
- Kinderkonten: Freigabe nur mit Zustimmung eines Elternteils, Kind sieht den Freigabestatus. Die rechtliche Prüfung (DSGVO Art. 8, Einwilligung Minderjähriger) muss gesondert erfolgen.

**Finanz- und Dokumentdaten (Phase 7/9)**
Standardmäßig privat, Freigabe pro Objekt, eigene Rechtebereiche, Zugriffe werden protokolliert

**Phase 10 – Server**
SSH nur mit Schlüssel, Firewall (Oracle Security List + ufw) nur für 22/80/443, automatische Sicherheitsupdates (unattended-upgrades), fail2ban, regelmäßige Image-Updates

## Meldewege

Hinweise zu Sicherheitsproblemen bitte nicht als öffentliches Issue posten, sondern direkt an den Administrator melden.
