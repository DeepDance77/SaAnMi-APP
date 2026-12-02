# Datenbank – SaAnMi APP

PostgreSQL 16 mit den Erweiterungen **PostGIS 3** (Geodaten), **pgcrypto** (`gen_random_uuid()`) und **citext** (Text, bei dem Groß- und Kleinschreibung nicht zählt, z. B. für E-Mail-Adressen).

## Rollen

| Rolle | Rechte | Verwendung |
|---|---|---|
| `POSTGRES_ADMIN_USER` (z. B. `saanmi_admin`) | Superuser | Erstinstallation, Erweiterungen, Backups, Wiederherstellung |
| `POSTGRES_USER` (z. B. `saanmi`) | **kein** Superuser, Eigentümer der App-Datenbank | Backend und Alembic-Migrationen |

Beide Rollen und die Erweiterungen legt `infrastructure/database/init/10-saanmi-init.sh` beim ersten Start des Datenbank-Containers an. Die Datenbank hat keinen Port nach außen und ist nur im internen Docker-Netz erreichbar.

## Konventionen

- Primärschlüssel: `UUID`, serverseitig erzeugt (`gen_random_uuid()`)
- Zeitstempel: `timestamptz`, gespeichert in UTC (`created_at`, `updated_at`)
- Geodaten: `geography(Point, 4326)` (WGS84, Entfernungen in Metern)
- Constraint-Namen nach fester Konvention (`pk_`, `fk_`, `uq_`, `ix_`, `ck_`), damit Migrationen stabil bleiben
- Löschen: Personenbezogene Daten werden wirklich gelöscht, nicht nur ausgeblendet. Ausnahmen werden pro Tabelle begründet.

## Migrationen (Alembic)

```bash
cd apps/api
alembic upgrade head                      # auf neuesten Stand bringen
alembic revision --autogenerate -m "…"    # neue Migration aus Modelländerungen
alembic downgrade -1                      # einen Schritt zurück
alembic history                           # Übersicht
```

Im Docker-Betrieb führt der Backend-Container `alembic upgrade head` bei jedem Start automatisch aus. Ein Test (`test_modelle_und_migrationen_sind_synchron`) schlägt fehl, wenn eine Modelländerung ohne Migration eingecheckt wird.

### Vorhandene Migrationen

| Revision | Inhalt |
|---|---|
| `0001_baseline` | Erweiterungen postgis, pgcrypto, citext; Tabelle `app_meta` |
| `0002_users` | Phase 2: `families`, `users`, `user_permissions`, `auth_sessions`, `security_events` |

## Aktuelles Schema (Stand Phase 2)

**`app_meta`**: Systeminformationen als Schlüssel/Wert, ohne Geheimnisse.

| Spalte | Typ | |
|---|---|---|
| key | varchar(100) | Primärschlüssel |
| value | text | |
| updated_at | timestamptz | |

Einträge: `schema_baseline = 0001`, `installed_at = <Zeitpunkt>`.

**`families`**: eine Familie (Name). Alle Daten sind einer Familie zugeordnet.

**`users`**

| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid | Primärschlüssel |
| family_id | uuid → families | Löschen der Familie löscht ihre Benutzer |
| username, email | citext, jeweils eindeutig | Groß-/Kleinschreibung egal |
| first_name, last_name | varchar(100) | |
| password_hash | varchar(255) | Argon2id im PHC-Format, **nie Klartext** |
| role | varchar(20) | `admin` / `adult` / `child` / `guest` (Check-Constraint) |
| is_active | boolean | deaktivierte Konten können sich nicht anmelden |
| avatar_path, avatar_updated_at | | relativer Pfad im Upload-Verzeichnis |
| settings, notification_settings | jsonb | per Pydantic geprüft: `theme`, `dashboard_widgets` (seit Phase 3), Benachrichtigungsarten |
| failed_login_count, locked_until | | Kontosperre nach Fehlversuchen |
| password_changed_at, last_login_at, created_at, updated_at | timestamptz | |

**`user_permissions`**: individuelle Abweichungen von den Rollenrechten. Primärschlüssel (user_id, area, action), Spalte `allowed` (true = zusätzlich erlaubt, false = entzogen). Gespeichert werden nur echte Abweichungen.

**`auth_sessions`**: ein Eintrag pro angemeldetem Gerät: `refresh_token_hash` (eindeutig), `previous_token_hash` (Erkennung von Token-Diebstahl), `client_type` (web/native), Gerätename, IP (inet), User-Agent, `expires_at`, `revoked_at` und `revoked_reason`.

**`security_events`**: Sicherheitsprotokoll mit `event_type`, `user_id` (betroffen), `actor_id` (handelnd), IP, User-Agent und `details` (jsonb, ohne Geheimnisse). Beim Löschen eines Benutzers bleibt das Protokoll erhalten, die Verweise werden auf NULL gesetzt.

### Rollen-Standardrechte

| Bereich | Erwachsener | Kind | Gast |
|---|---|---|---|
| Dashboard | alles außer Verwalten | Lesen | Lesen |
| Kalender, Einkauf, Aufgaben | alles außer Verwalten | Lesen, Erstellen, Bearbeiten | Kalender/Einkauf: Lesen |
| Nachrichten | alles außer Verwalten | Lesen, Erstellen | – |
| Galerie | alles außer Verwalten | Lesen, Erstellen | – |
| Wunschlisten | alles außer Verwalten | Lesen, Erstellen, Bearbeiten, Löschen | – |
| Urlaub, Essensplan, Family Locator | alles außer Verwalten | Lesen | – |
| Pinnwand | alles außer Verwalten | Lesen, Erstellen | Lesen |
| Dokumente, Haushaltsbudget | alles außer Verwalten | – | – |
| Benutzer | Lesen | Lesen | – |

Administratoren haben immer alle Rechte. Die Werte stehen in `apps/api/app/modules/users/permissions.py` und lassen sich pro Person in der App anpassen.

## Geplantes Datenmodell (Überblick)

Die Tabellen werden in der jeweiligen Phase angelegt und hier dann genau beschrieben.

**Phase 4 – Kalender, Aufgaben, Benachrichtigungen**
`calendar_events`, `calendar_event_participants`, `recurrence_rules`, `tasks`, `task_assignees`, `reminders`, `devices` (Push-Tokens), `notifications`, `notification_preferences`, `notification_deliveries`

**Phase 5** – `shopping_lists`, `shopping_items`, `stores`, `store_favorites`, `conversations`, `conversation_members`, `messages`, `message_reads`, `attachments`

**Phase 6 – Family Locator** (Tabellen laut Masterauftrag Abschnitt 10.9)

| Tabelle | Zweck |
|---|---|
| `location_settings` | Pro Benutzer: Freigabe an/aus/pausiert (bis), Verlauf an/aus, Aufbewahrungsdauer |
| `location_shares` | Wer darf wessen Standort sehen (optional zeitlich begrenzt) |
| `location_updates` | **Letzter** bekannter Standort pro Benutzer: Position, Genauigkeit, Zeitpunkt der Messung, Bewegungsstatus, Akku (optional), Quelle (gps/network/simuliert) |
| `location_history` | Optionaler Verlauf; abschaltbar, löschbar, automatisch begrenzt |
| `family_places` | Favoritenorte: Name, Adresse, Mittelpunkt (geography), Radius in Metern, aktiv, Ersteller |
| `family_place_members` | Für welche Benutzer ein Ort überwacht wird, mit eigener Einstellung je Benutzer und Ort: Ankunft/Abfahrt getrennt, Empfänger, Ruhezeiten |
| `geofence_states` | Zustandsmaschine pro (Benutzer, Ort): inside/outside/unknown, seit wann |
| `geofence_events` | Erkannte Ankünfte und Abfahrten mit Begründung (Genauigkeit, Stabilisierung) |
| `location_notifications` | Versandte Ortsmeldungen mit Deduplizierungsschlüssel und Zustellstatus |

Für schnelle Abfragen bekommen die Geodaten-Spalten räumliche Indizes (GiST).

**Phase 7–9** – `trips`, `trip_participants`, `packing_lists`, `documents`, `document_shares`, `albums`, `photos`, `photo_comments`, `wishlists`, `wishlist_items`, `recipes`, `recipe_ingredients`, `meal_plans`, `board_posts`, `board_comments`, `budget_categories`, `budget_entries`, `budget_limits`
