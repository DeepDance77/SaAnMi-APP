# API – SaAnMi APP

- Basis-URL: `https://<domain>/api/v1`
- Format: JSON (UTF-8), Zeitangaben nach ISO 8601 in UTC
- Versionierung: Inkompatible Änderungen bekommen eine neue Versionsnummer (`/api/v2`).
- Interaktive Dokumentation (nur außerhalb der Produktion): `/api/v1/docs`

## Fehlerformat

FastAPI-Standard: `{"detail": "<Beschreibung>"}`, bei Validierungsfehlern eine Liste mit Feld und Fehler. Ab Phase 2 kommen deutschsprachige Fehlermeldungen und ein einheitlicher `code` hinzu.

## Endpunkte (Phase 1)

### `GET /api/v1/health`
Lebenszeichen des Backends. Fragt die Datenbank bewusst nicht ab.

```json
{"status":"ok","app":"SaAnMi APP","version":"0.1.0","environment":"production","time":"2026-12-02T08:46:52Z"}
```

### `GET /api/v1/health/ready`
Betriebsbereitschaft: Datenbank erreichbar und PostGIS vorhanden.

- `200` `{"status":"ok","database":"ok","postgis":"3.4.2"}`
- `503` `{"status":"unavailable","database":"unavailable","postgis":null}`

### `WS /api/v1/ws`
WebSocket-Grundgerüst (Protokoll 1). In Phase 1 gibt es noch keine Anmeldung und keine Familiendaten.

| Richtung | Nachricht |
|---|---|
| Server → Client (nach Verbindungsaufbau) | `{"type":"welcome","protocol":1}` |
| Client → Server | `ping` |
| Server → Client | `{"type":"pong"}` |
| Server → Client (unbekannter Befehl) | `{"type":"error","detail":"Unbekannter Befehl"}` |

Nachrichten über 4 KB beendet der Server mit Code 1009.

## Geplant

Ab Phase 2 setzen alle Endpunkte außer `health` eine Anmeldung voraus.

| Phase | Bereich | Pfade (Entwurf) |
|---|---|---|
| 2 | Anmeldung | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` |
| 2 | Benutzer | `GET/POST /users`, `GET/PATCH/DELETE /users/{id}`, `GET/PUT /users/{id}/permissions`, `GET/PATCH /me` |
| 4 | Kalender, Aufgaben | `/calendar/events`, `/tasks`, `/reminders` |
| 4 | Geräte, Benachrichtigungen | `POST /devices`, `/notifications`, `/notification-preferences` |
| 5 | Einkauf, Nachrichten | `/shopping/lists`, `/stores`, `/conversations`, `/messages` |
| 6 | Family Locator | `PUT /location/settings`, `POST /location/updates`, `GET /location/family`, `/location/shares`, `/places`, `POST /places/{id}/events` (Geofence-Ereignis vom Gerät) |
| 7–9 | Weitere Module | `/trips`, `/documents`, `/gallery`, `/wishlists`, `/recipes`, `/meal-plans`, `/board`, `/budget` |
