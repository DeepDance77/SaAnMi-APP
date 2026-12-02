# API – SaAnMi APP

- Basis-URL: `https://<domain>/api/v1`
- Format: JSON (UTF-8), Zeitangaben nach ISO 8601 in UTC
- Versionierung: Inkompatible Änderungen bekommen eine neue Versionsnummer (`/api/v2`).
- Interaktive Dokumentation (nur außerhalb der Produktion): `/api/v1/docs`

## Anmeldung und Tokens

| | Access-Token | Refresh-Token |
|---|---|---|
| Art | JWT (HS256), signiert mit `SECRET_KEY` | 256-Bit-Zufallswert, Server speichert nur den SHA-256-Hash |
| Gültigkeit | 15 Minuten | 30 Tage ab letzter Nutzung, wird bei jeder Erneuerung ersetzt (Rotation) |
| Übertragung | Header `Authorization: Bearer <token>` | Web: HttpOnly-Cookie `saanmi_refresh` (Pfad `/api/v1/auth`, SameSite=Strict, Secure). iOS/Android: im Antworttext, Ablage im Keychain/Keystore |

Wird ein bereits ersetztes Refresh-Token erneut benutzt, beendet der Server **alle** Sitzungen des Benutzers, denn das deutet auf einen Token-Diebstahl hin.

Bei jeder Anfrage prüft der Server Signatur, Ablaufzeit, Sitzung (nicht beendet) und Benutzer (aktiv). Eine Deaktivierung oder Abmeldung wirkt deshalb sofort, nicht erst nach Ablauf des Tokens.

## Fehlerformat

`{"detail": "<deutsche Meldung>"}`, bei Validierungsfehlern (422) eine Liste mit Feld und Meldung.

| Status | Bedeutung |
|---|---|
| 401 | nicht angemeldet, Token ungültig oder Sitzung beendet |
| 403 | angemeldet, aber ohne Berechtigung |
| 404 | nicht vorhanden oder gehört nicht zur eigenen Familie |
| 409 | Konflikt (z. B. Benutzername vergeben, letzter Administrator) |
| 413 / 415 | Datei zu groß / falscher Dateityp |
| 423 | Konto nach Fehlversuchen vorübergehend gesperrt |
| 429 | zu viele Versuche (Rate Limiting), Header `Retry-After` |

## Endpunkte

Rechte-Angaben in der Form *Bereich:Aktion*. „angemeldet“ heißt: jeder aktive Benutzer.

### System (öffentlich)

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/health` | Lebenszeichen (ohne Datenbankabfrage) |
| GET | `/health/ready` | Datenbank und PostGIS erreichbar (200 oder 503) |

### Anmeldung `/auth`

| Methode | Pfad | Zugriff | Beschreibung |
|---|---|---|---|
| POST | `/auth/login` | öffentlich, max. 10 Versuche je 5 Min. und IP | `{login, password, client: "web"\|"native", device_name?}` → Tokens + eigenes Profil |
| POST | `/auth/refresh` | öffentlich, Refresh-Token nötig | Web: Cookie + Header `X-SaAnMi-Client: web`. Native: `{refresh_token}` |
| POST | `/auth/logout` | angemeldet | beendet die aktuelle Sitzung, löscht das Cookie |

Nach 5 falschen Passwörtern in Folge wird das Konto für 15 Minuten gesperrt (423). Bei unbekanntem Benutzer, falschem Passwort und deaktiviertem Konto kommt dieselbe Meldung, damit sich nicht herausfinden lässt, welche Konten existieren.

### Eigenes Profil `/me`

| Methode | Pfad | Zugriff | Beschreibung |
|---|---|---|---|
| GET | `/me` | angemeldet | Profil inkl. E-Mail, Einstellungen, **wirksamer Rechte** |
| PATCH | `/me` | angemeldet | `first_name`, `last_name`, `settings` (`theme`: system/light/dark; `dashboard_widgets`: sichtbare Kacheln in Reihenfolge oder `null` für Standard), `notification_settings` |
| PUT | `/me/password` | angemeldet | `{current_password, new_password}`; meldet alle **anderen** Geräte ab |
| GET | `/me/sessions` | angemeldet | angemeldete Geräte |
| DELETE | `/me/sessions/{id}` | angemeldet | Gerät abmelden |
| PUT | `/me/avatar` | angemeldet | Profilbild hochladen (multipart, Feld `file`; JPEG/PNG/WebP, max. 10 MB) |
| DELETE | `/me/avatar` | angemeldet | Profilbild entfernen |

### Familienmitglieder `/users`

| Methode | Pfad | Zugriff | Beschreibung |
|---|---|---|---|
| GET | `/users` | users:read | aktive Familienmitglieder (ohne E-Mail) |
| GET | `/users/{id}` | users:read | einzelnes Mitglied (ohne E-Mail) |
| GET | `/users/{id}/avatar` | eigenes Bild oder users:read | Profilbild (WebP, 512×512) |

### Verwaltung `/admin`

Alle Endpunkte verlangen **users:manage**. Nur Administratoren dürfen Administratoren anlegen, bearbeiten oder löschen und das Recht users:manage vergeben.

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/admin/users` | alle Benutzer der Familie inkl. inaktiver, mit Sperrstatus |
| POST | `/admin/users` | Benutzer anlegen `{username, email, first_name, last_name, role, password}` |
| GET / PATCH / DELETE | `/admin/users/{id}` | anzeigen / ändern (inkl. Rolle, `is_active`) / löschen |
| PUT | `/admin/users/{id}/password` | neues Passwort setzen; beendet alle Sitzungen des Benutzers |
| POST | `/admin/users/{id}/unlock` | Sperre nach Fehlversuchen aufheben |
| PUT | `/admin/users/{id}/avatar` | Profilbild für den Benutzer hochladen |
| GET / PUT | `/admin/users/{id}/permissions` | Rechte anzeigen (Standard, Abweichungen, wirksam) / Abweichungen ersetzen `{overrides: [{area, action, allowed}]}` |
| GET | `/admin/security-events?limit=100` | Sicherheitsprotokoll |

Schutzregeln: Der letzte aktive Administrator kann nicht gelöscht, deaktiviert oder herabgestuft werden. Niemand kann sich selbst löschen, deaktivieren oder die eigene Rolle ändern.

### WebSocket `WS /ws` (Protokoll 2)

1. Verbindung öffnen
2. Innerhalb von 5 Sekunden senden: `{"type":"auth","token":"<Access-Token>"}`. Das Token steht bewusst nicht in der URL, damit es nicht in Server-Logs landet.
3. Antwort: `{"type":"welcome","protocol":2,"user_id":"…"}`, danach `ping` → `{"type":"pong"}`

Ohne gültige Anmeldung schließt der Server mit Code **4401**. Nachrichten über 4 KB beendet er mit Code 1009.

## Geplant

| Phase | Bereich | Pfade (Entwurf) |
|---|---|---|
| 4 | Kalender, Aufgaben | `/calendar/events`, `/tasks`, `/reminders` |
| 4 | Geräte, Benachrichtigungen | `POST /devices`, `/notifications`, `/notification-preferences` |
| 5 | Einkauf, Nachrichten | `/shopping/lists`, `/stores`, `/conversations`, `/messages` |
| 6 | Family Locator | `PUT /location/settings`, `POST /location/updates`, `GET /location/family`, `/location/shares`, `/places`, `POST /places/{id}/events` |
| 7–9 | Weitere Module | `/trips`, `/documents`, `/gallery`, `/wishlists`, `/recipes`, `/meal-plans`, `/board`, `/budget` |
