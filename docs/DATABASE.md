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
| `0003_calendar_tasks` | Phase 4: Kalender, Aufgaben, Benachrichtigungen, Geräte, Zustellversuche |
| `0004_shopping_messages` | Phase 5: Geschäfte, Einkaufslisten und -artikel, Gespräche, Mitglieder, Nachrichten, Anhänge |
| `0005_locator` | Phase 6: Family Locator (9 Tabellen, PostGIS-Spalten mit GiST-Index) |
| `0007_trips_docs_gallery` | Phase 7: Urlaubsplaner, Dokumente, Galerie (12 Tabellen) |
| `0008_wishlists_meals_board` | Phase 8: Wunschlisten, Rezepte und Essensplan, Familien-Pinnwand (9 Tabellen) |
| `0009_budget` | Phase 9: Haushaltsbudget (7 Tabellen) |
| `0010_family_logo` | 0.11.0: `families.logo_path`, `logo_updated_at`, `logo_caption` (Familienlogo auf der Startseite) |
| `0006_webpush_shortcuts` | 0.6.1: `devices.push_token` bis 1000 Zeichen und `devices.web_push_keys` (JSONB) für Web-Push; `family_place_members.shortcut_token_hash` (eindeutig, SHA-256), `shortcut_created_at`, `shortcut_last_used_at` für iPhone-Kurzbefehle. Hinweis: Das Zurückrollen kürzt `push_token` wieder auf 255 Zeichen und scheitert, solange lange Web-Push-Endpunkte gespeichert sind. |

## Aktuelles Schema (Stand Phase 9)

**`app_meta`**: Systeminformationen als Schlüssel/Wert, ohne Geheimnisse.

| Spalte | Typ | |
|---|---|---|
| key | varchar(100) | Primärschlüssel |
| value | text | |
| updated_at | timestamptz | |

Einträge: `schema_baseline = 0001`, `installed_at = <Zeitpunkt>`.

**`families`**: eine Familie (Name). Alle Daten sind einer Familie zugeordnet. Seit 0.11.0 zusätzlich das Familienlogo: `logo_path` (relativer Pfad im Upload-Verzeichnis, WebP ohne Metadaten), `logo_updated_at`, `logo_caption` (eigener Text, sonst die Vornamen).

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

**`calendar_events`**: `title`, `description`, `location`, `start_at`/`end_at` (timestamptz, UTC), `all_day`, `category` (Check-Constraint), `is_private`, `recurrence` (RFC-5545-Regel), `exdates` (timestamptz[], ausgelassene Vorkommen), `reminder_minutes` (int[]), `created_by`. Index (family_id, start_at). Check: Ende ≥ Beginn.
**`calendar_event_participants`**: (event_id, user_id).

**`tasks`**: `title`, `description`, `due_at`, `priority` (low/normal/high), `status` (open/done), `recurrence`, `reminder_minutes`, `completed_at`, `completed_by`, `created_by`. Index (family_id, status, due_at).
**`task_assignees`**: (task_id, user_id). **`task_completions`**: Verlauf jeder Erledigung (wer, wann, welche Fälligkeit).

**`notifications`**: ein Eintrag je Empfänger: `type`, `category`, `title`, `body`, `data` (jsonb, z. B. Verweis auf Termin), `push_requested`, `read_at`. **Eindeutig (user_id, dedupe_key)**: Dieselbe Meldung wird nie doppelt angelegt, auch nicht nach Neustarts oder bei mehrfachen Durchläufen des Workers.
**`devices`**: Push-Token (eindeutig), Plattform, Gerätename, `disabled_at`/`disabled_reason` (z. B. `DeviceNotRegistered`, `logout`).
**`notification_deliveries`**: ein Zustellversuch je Meldung und Gerät: `status` (queued/sent_to_provider/delivered_to_provider/failed), `provider_ticket_id`, `error`, `attempts`, `next_attempt_at` (Wiederholung mit 2, 4, 8, 16 Minuten Abstand, max. 5 Versuche).

**`app_meta`** enthält zusätzlich `worker_heartbeat`, das letzte Lebenszeichen des Hintergrunddienstes. Die Docker-Gesundheitsprüfung des Workers (`python -m app.worker --healthcheck`) gilt als bestanden, wenn es höchstens 2 Minuten alt ist.

**`stores`**: Geschäfte je Familie: `name` (eindeutig je Familie), `sort_order`. **`store_favorites`**: persönliche Favoriten (user_id, store_id).
**`shopping_lists`**: `name`, optionales Standardgeschäft `store_id`, `created_by`.
**`shopping_items`**: `name`, `quantity`, `note`, `category`, `store_id`, `checked`, `checked_at`, `checked_by`, `position`, `created_by`. Index (list_id, checked).

**`conversations`**: `is_group`, `title` (nur Gruppen), `created_by`, `last_message_at` (für die Sortierung).
**`conversation_members`**: (conversation_id, user_id), `last_read_at` (Grundlage für Ungelesen-Zähler und Lesebestätigungen), `joined_at`.
**`messages`**: `sender_id`, `body`, `created_at`. Index (conversation_id, created_at).
**`message_attachments`**: `kind` (image/file), `file_path` (zufälliger Name unter `uploads/attachments`), `original_name`, `mime_type`, `size_bytes`, `width`, `height`.

Beim Löschen eines Gesprächs oder einer Liste werden abhängige Zeilen mitgelöscht (`ON DELETE CASCADE`).

**Family Locator (Phase 6).** Koordinaten stehen in `latitude`/`longitude` (WGS84). Daraus generiert PostgreSQL die Spalte `geog geography(Point,4326)` (`GENERATED ALWAYS … STORED`) mit GiST-Index.

| Tabelle | Inhalt |
|---|---|
| `location_settings` | Je Benutzer: `sharing` (off/on/paused), `paused_until`, `sharing_until` (befristete Freigabe), `sharing_since`, `visibility` (family/selected), `history_enabled`, `history_retention_days` (1–365, Standard 7), `share_battery`, `guardian_consent_at/by` (Zustimmung der Eltern bei Kinderkonten). Ohne Zeile gilt: aus. |
| `location_shares` | Bei „nur ausgewählte“: (owner_id, viewer_id), optional `expires_at` |
| `location_updates` | **Nur der letzte** Standort je Benutzer: Position, `accuracy_m`, `speed_mps`, `heading`, `motion` (moving/stationary/unknown), Akku (nur wenn freigegeben), `source` (gps/network/browser/simulated), `recorded_at` (Messung), `received_at` (Empfang). Wird beim Beenden der Freigabe gelöscht. |
| `location_history` | Optionaler, ausgedünnter Verlauf (höchstens ein Punkt pro Minute oder nach 50 m). Wird nach der persönlichen Frist vom Worker gelöscht. |
| `family_places` | Favoritenorte: `name`, `category` (home, work, school, kindergarten, sports, gym, friends, family, other), `address`, Mittelpunkt, `radius_m` (50–5000), `active`, `created_by` |
| `family_place_members` | Überwachung je (Ort, Benutzer): `notify_arrival`, `notify_departure`, getrennte Empfängerlisten (`arrival_recipient_ids`, `departure_recipient_ids`), Ruhezeit `quiet_start`/`quiet_end` |
| `geofence_states` | Zustandsmaschine je (Benutzer, Ort): `state`, `state_since`, angefangener Wechsel (`candidate`, `candidate_since`, `candidate_count`, `candidate_best_accuracy`, `candidate_gap_s`), `last_evidence_at` |
| `geofence_events` | Ankunft/Abfahrt mit `occurred_at` (erster Nachweis), `detected_at`, `simulated`, `details` (Abstand, Genauigkeit, Anzahl Messungen, Art der Bestätigung, ggf. Lücke) und `notification_status` (z. B. `sent:2`, `quiet_hours`, `disabled`) |
| `location_notifications` | Versandte Ortsmeldung je Empfänger, verknüpft mit `notifications` (Zustellstatus dort). Eindeutig je (Ereignis, Empfänger). |

„Alle meine Standortdaten löschen“ entfernt letzten Standort, Verlauf, Zustände, Ereignisse und die daraus entstandenen Benachrichtigungen bei den Empfängern.

**Urlaubsplaner, Dokumente, Galerie (Phase 7).**

| Tabelle | Inhalt |
|---|---|
| `trips` | `title`, `destination`, `start_date`/`end_date` (Datum, Rückkehr ≥ Beginn), `notes`, Unterkunft (`accommodation_name/_address/_notes`), `outbound_at`/`return_at` + Hinweise, `reminder_days` (0/1/3/7/14), `calendar_event_id` (eindeutig, verknüpfter Ganztagstermin), `created_by` |
| `trip_participants` | (trip_id, user_id) |
| `packing_items` | `title`, `assignee_id` (leer = für alle), `packed`, `packed_by`, `position` |
| `documents` | `owner_id`, `title`, `category`, `note`, `visibility` (private/family, Standard private), `trip_id`, `file_path`, `thumb_path`, `original_name`, `mime_type`, `size_bytes` |
| `document_persons` | Zu wem gehört das Dokument (reine Zuordnung, kein Zugriffsrecht) |
| `document_shares` | Ausdrückliche Lesefreigabe für einzelne Personen |
| `albums` | `title`, `description`, `visibility` (family/members), `trip_id`, `cover_photo_id`, `created_by` |
| `album_members` | Bei „members“: wer das Album sehen darf |
| `photos` | `album_id`, `uploaded_by`, `file_path` (max. 4096 px), `thumb_path` (480 px), `width`, `height`, `size_bytes`, `caption`, `taken_at` (aus EXIF, sonst leer) |
| `photo_persons`, `photo_favorites` | Personen auf dem Foto; persönliche Favoriten |
| `photo_comments` | `user_id`, `body` |

Beim Löschen eines Urlaubs bleiben verknüpfte Dokumente und Alben erhalten (`trip_id` wird leer). Beim Löschen eines Albums werden Fotos, Kommentare und Dateien entfernt.

**Wunschlisten, Rezepte und Essensplan, Pinnwand (Phase 8).**

| Tabelle | Inhalt |
|---|---|
| `wishlists` | `owner_id`, `title`, `description`, `kind` (personal/shared), `visibility` (family/selected/private) |
| `wishlist_shares` | Bei „selected“: wer die Liste sehen darf |
| `wish_items` | `title`, `description`, `url`, `price_cents`, `priority` (1–3), `status` (open/done), `done_at`, `image_path`, `thumb_path`, `position`, `reserved_by`, `reserved_at`, `created_by` |
| `recipes` | `title`, `description`, `instructions`, `servings` (1–100), `prep_minutes`, `source_url`, `image_path`, `thumb_path`, `created_by` |
| `recipe_ingredients` | `name`, `amount` (Dezimal 10,3, leer = „nach Geschmack“), `unit`, `note`, `position` |
| `recipe_favorites` | Persönliche Favoriten (recipe_id, user_id) |
| `meal_plan_entries` | `day`, `slot` (breakfast/lunch/dinner/snack), `recipe_id` **oder** `title` (beim Löschen des Rezepts bleibt der Titel als Text), `servings`, `note`, `created_by` |
| `board_posts` | `author_id`, `kind` (info/important/announcement), `title`, `body`, `pinned`, `expires_at`, `image_path`, `thumb_path` |
| `board_comments` | `post_id`, `user_id`, `body` |

Löscht man eine Wunschliste, ein Rezept oder einen Beitrag, werden Unterelemente und Bilddateien mit entfernt. Reservierungen verweisen per `SET NULL` auf die Person, damit ein deaktiviertes Konto keine Daten blockiert.

**Haushaltsbudget (Phase 9).** Beträge immer als ganze Cent (`integer`, keine Rundungsfehler).

| Tabelle | Inhalt |
|---|---|
| `budget_books` | Haushaltsbuch: `name`, `created_by` |
| `budget_members` | (book_id, user_id) mit `role` viewer/editor/owner. **Nur wer hier steht, sieht das Buch** – unabhängig von der Rolle in der Familie |
| `budget_categories` | `kind` income/expense, `name` (eindeutig je Buch und Art), `color`, `monthly_limit_cents` (Budgetgrenze, nur Ausgaben), `position`, `archived` |
| `budget_entries` | `kind` income/expense/settlement, `amount_cents` (> 0), `category_id` (beim Löschen der Kategorie leer), `booked_on`, `note`, `paid_by`, `recurring_id`, `created_by` |
| `budget_entry_shares` | Gemeinsame Kosten: auf wen die Buchung gleichmäßig verteilt wird; beim Ausgleich genau die empfangende Person |
| `budget_recurring` | Dauerauftrag: `kind`, `amount_cents`, `category_id`, `note`, `paid_by`, `day_of_month` (31 = Monatsende), `start_on`, `end_on`, `last_booked_month`, `active` |
| `budget_limit_alerts` | Bereits gesendete Grenzwarnungen je (Kategorie, Monat, Schwelle 80/100) – keine Doppelmeldungen |

Löscht man ein Buch, verschwinden alle Kategorien, Buchungen und Daueraufträge mit (der Vorgang steht im Sicherheitsprotokoll).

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

Für das Haushaltsbudget reicht das Bereichsrecht allein nicht: Zusätzlich muss man im jeweiligen Haushaltsbuch eingetragen sein (siehe oben).
