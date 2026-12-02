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

## Aktuelles Schema (Phase 1)

**`app_meta`**: Systeminformationen als Schlüssel/Wert, ohne Geheimnisse.

| Spalte | Typ | |
|---|---|---|
| key | varchar(100) | Primärschlüssel |
| value | text | |
| updated_at | timestamptz | |

Einträge: `schema_baseline = 0001`, `installed_at = <Zeitpunkt>`.

## Geplantes Datenmodell (Überblick)

Die Tabellen werden in der jeweiligen Phase angelegt und hier dann genau beschrieben.

**Phase 2 – Benutzer und Rechte**
`families`, `users` (Vorname, Nachname, Benutzername citext, E-Mail citext, Argon2id-Hash, Rolle, aktiv), `user_settings`, `user_permissions` (Benutzer × Bereich × Aktion), `sessions` / `refresh_tokens` (nur Hashes der Tokens), `security_events` (Audit-Protokoll)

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
