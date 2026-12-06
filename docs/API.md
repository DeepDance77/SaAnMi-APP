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

### Kalender `/calendar` (Phase 4)

Sichtbar sind alle Termine der Familie mit **calendar:read**. **Private** Termine sehen nur Ersteller und Teilnehmer, auch Administratoren nicht.

| Methode | Pfad | Recht | Beschreibung |
|---|---|---|---|
| GET | `/calendar/occurrences?start=…&end=…[&mine=true]` | calendar:read | Alle Vorkommen im Zeitraum (max. 400 Tage), Wiederholungen aufgelöst, sortiert |
| POST | `/calendar/events` | calendar:create | Termin anlegen |
| GET | `/calendar/events/{id}` | calendar:read | Termin (Serie) |
| PATCH | `/calendar/events/{id}` | calendar:update | Ändern; das Ergebnis wird vollständig geprüft |
| POST | `/calendar/events/{id}/skip` | calendar:update | `{occurrence_start}`: ein Vorkommen einer Serie auslassen |
| DELETE | `/calendar/events/{id}` | calendar:delete | Termin bzw. ganze Serie löschen |

Felder eines Termins: `title`, `description`, `location`, `start_at`/`end_at` (ISO 8601 **mit Zeitzone**), `all_day` (dann ist `end_at` exklusiv, also 00:00 des Folgetags), `category` (`appointment`, `birthday`, `school_holiday`, `vacation`, `other`), `is_private`, `recurrence` (RFC-5545-Regel ohne DTSTART, z. B. `FREQ=WEEKLY;BYDAY=MO,WE`; erlaubt: FREQ DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT ≤ 1000, UNTIL, BYDAY, BYMONTHDAY, BYMONTH), `participant_ids`, `reminder_minutes` (bis zu 5 Werte, 0 bis 40 320).

Wiederholungen werden in **Europe/Berlin** berechnet: Ein wöchentlicher Termin um 10:00 bleibt auch nach der Zeitumstellung um 10:00 Ortszeit.

### Aufgaben `/tasks` (Phase 4)

| Methode | Pfad | Recht | Beschreibung |
|---|---|---|---|
| GET | `/tasks?status=open\|done\|all&mine=true` | tasks:read | Offene sortiert nach Fälligkeit und Priorität, erledigte nach Erledigungszeit |
| POST | `/tasks` | tasks:create | `{title, description, due_at, priority: low\|normal\|high, recurrence, assignee_ids, reminder_minutes}` |
| GET / PATCH / DELETE | `/tasks/{id}` | read / update / delete | |
| POST | `/tasks/{id}/complete` | tasks:update | Erledigt. Bei **wiederkehrenden** Aufgaben bleibt die Aufgabe offen und die Fälligkeit rückt auf das nächste Vorkommen; der Verlauf steht in `task_completions`. |
| POST | `/tasks/{id}/reopen` | tasks:update | Wieder öffnen |

Antwortfeld `overdue`: offen und Fälligkeit überschritten.

### Benachrichtigungen und Geräte (Phase 4)

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/notifications?unread_only=true&limit=50` | Eigener Verlauf, neueste zuerst, mit **Push-Status** |
| GET | `/notifications/unread-count` | `{unread}` |
| POST | `/notifications/{id}/read` | Als gelesen markieren |
| POST | `/notifications/read-all` | Alle als gelesen markieren |
| POST | `/devices` | Gerät für Push registrieren. iOS/Android-App: `{platform, push_token: "ExponentPushToken[…]", device_name}`. Browser/iPhone-Web-App (ab 0.6.1): `{platform: "web", push_token: "<https-Endpunkt des Push-Dienstes>", web_push_keys: {p256dh, auth}, device_name}`. Ein bekanntes Token wird dem aktuellen Benutzer zugeordnet. |
| GET | `/devices/web-push-key` | Öffentlicher VAPID-Schlüssel `{public_key}`; `null`, wenn Web-Push auf dem Server nicht eingerichtet ist |
| GET | `/devices` | Eigene Geräte |
| POST | `/devices/unregister` | `{push_token}`: beim Abmelden keine Push-Nachrichten mehr an dieses Gerät |

**Push-Status (`push.status`), bewusst ehrlich formuliert:**

| Wert | Bedeutung |
|---|---|
| `disabled` | Der Empfänger hat diese Art in seinen Einstellungen abgeschaltet; die Meldung steht nur im Verlauf |
| `none` | Kein Gerät für Push registriert |
| `pending` | Wartet auf Versand bzw. erneuten Versuch |
| `sent_to_provider` | Vom Expo Push Service angenommen; die Zustellung ist **noch nicht** bestätigt |
| `delivered_to_provider` | Quittung: an Apple/Google weitergeleitet (Web-Push: der Push-Dienst des Browsers hat mit HTTP 201 angenommen). Ob die Meldung auf dem Gerät erschienen ist, kann technisch niemand bestätigen. |
| `failed` | Endgültig fehlgeschlagen (z. B. App deinstalliert) |

**Wer wird benachrichtigt?**
- Neuer bzw. geänderter Termin: die Teilnehmer; bei gemeinsamen Terminen ohne Teilnehmer die ganze Familie (jeweils ohne den Auslöser)
- Terminerinnerung: die Teilnehmer, sonst der Ersteller
- Neue Zuweisung einer Aufgabe: die neu Zuständigen
- Aufgabe fällig und Aufgabenerinnerung: die Zuständigen, sonst der Ersteller

`GET /health/ready` meldet zusätzlich `worker_last_seen`, das letzte Lebenszeichen des Hintergrunddienstes.

### Einkauf `/shopping` (Phase 5)

Recht: Bereich `shopping` (Lesen, Erstellen, Bearbeiten, Löschen, Verwalten).

| Methode und Pfad | Zweck |
|---|---|
| `GET /shopping/stores` | Geschäfte in Familienreihenfolge, mit eigenem Favoritenkennzeichen. Beim ersten Aufruf werden Aldi, Lidl, REWE, EDEKA, dm, Baumarkt und Sonstige angelegt |
| `POST /shopping/stores`, `PATCH/DELETE /shopping/stores/{id}` | Geschäft anlegen, umbenennen, löschen (Verwalten bzw. Bearbeiten) |
| `PUT /shopping/stores/order` | Reihenfolge setzen (`{"store_ids":[…]}`) |
| `PUT /shopping/stores/{id}/favorite?favorite=true` | Persönlicher Favorit |
| `GET/POST /shopping/lists`, `GET/PATCH/DELETE /shopping/lists/{id}` | Listen mit Zählern (offen/erledigt) bzw. mit Artikeln |
| `POST /shopping/lists/{id}/items` | Artikel: Name, Menge, Notiz, Kategorie, Geschäft (sonst das der Liste) |
| `PATCH/DELETE /shopping/items/{id}` | Ändern, abhaken (`checked` setzt Zeitpunkt und Person) |
| `POST /shopping/lists/{id}/clear-checked` | Erledigte Artikel entfernen |

| `GET /shopping/items` | **Gesamtliste** (0.17.0): alle Artikel aller Listen, sortiert nach Geschäft |
| `POST /shopping/items` | Neuer Eintrag in die Gesamtliste (landet in der ältesten Liste ohne festes Geschäft; gibt es keine, wird „Einkaufsliste“ angelegt) |
| `POST /shopping/clear-checked` | Erledigte Artikel aller Listen entfernen (Löschen) |
| `GET /shopping/suggestions` | Vorschläge: früher eingetragene Artikel (je Name einer, mit letzter Menge und Geschäft), die gerade nicht offen sind; häufige zuerst, höchstens 40 |
| `POST /shopping/suggestions/{id}/add` | Vorschlag wieder auf die Liste setzen (Erstellen) |
| `DELETE /shopping/suggestions/{id}` | Vorschlag entfernen (Löschen) |
| `GET /shopping/reminders` | Anstehende Einkaufs-Erinnerungen der Familie |
| `POST /shopping/reminders` | `{"remind_at": "2026-12-12T10:00:00+01:00", "recipient_ids": […]}` – Zeitpunkt mit Zeitzone und in der Zukunft; ohne Empfänger nur man selbst (Erstellen) |
| `DELETE /shopping/reminders/{id}` | Erinnerung löschen (Erstellen) |

Artikel kommen sortiert nach Geschäftsreihenfolge, Kategorie und Eingabe. Jeder neue Artikel wird als Vorschlag gemerkt.
Fällige Erinnerungen verschickt der Worker einmal als Meldung `shopping_reminder` (Kategorie `shopping`) mit den offenen Artikeln; ist nichts offen, entfällt sie, mehr als 12 Stunden verpasste werden still erledigt.

### Nachrichten `/conversations` (Phase 5)

Recht: Bereich `messages`. Zusätzlich gilt immer: **Nur Mitglieder eines Gesprächs** sehen es, seine Nachrichten und Anhänge. Auch Administratoren lesen fremde Gespräche nicht.

| Methode und Pfad | Zweck |
|---|---|
| `GET /conversations` | Eigene Gespräche mit letzter Nachricht und Ungelesen-Zähler |
| `GET /conversations/unread-count` | Summe ungelesener Nachrichten |
| `POST /conversations` | `{"member_ids":[…],"title":…}`. Ein Gegenüber ohne Titel: Einzelchat (ein bestehender wird wiederverwendet), sonst Gruppe |
| `GET /conversations/{id}` | Gespräch mit Mitgliedern und deren Lesezeitpunkten |
| `GET /conversations/{id}/messages?before=&limit=` | Nachrichten, neueste zuerst, seitenweise |
| `POST /conversations/{id}/messages` | Multipart: `body` und bis zu 5 Dateien `attachments` (Bilder JPEG/PNG/WebP/HEIC, PDF; max. 10 MB je Datei) |
| `POST /conversations/{id}/read` | Als gelesen markieren (Lesebestätigung) |
| `GET /attachments/{id}` | Anhang herunterladen (nur Mitglieder) |

Bilder werden neu kodiert (WebP, max. 2048 px), dabei fallen EXIF- und GPS-Daten weg. Neue Nachrichten erzeugen eine Benachrichtigung vom Typ `message` (Kategorie `messages`) für alle anderen Mitglieder.

### Family Locator `/location` (Phase 6)

Recht: Bereich `locator` (Kinder lesen, Gäste haben keinen Zugriff). Zusätzlich gelten die Freigaben der jeweiligen Person.

| Methode und Pfad | Zweck |
|---|---|
| `GET /location/settings` | Eigene Freigabe (wirksamer Zustand: on/paused/off, inkl. abgelaufener Pausen) |
| `PUT /location/settings` | Teiländerung: `sharing` (on/paused/off), `paused_until`, `sharing_until`, `visibility` (family/selected), `viewers` (`[{user_id, expires_at}]`), `history_enabled`, `history_retention_days`, `share_battery`. Kinder ohne Zustimmung: 409 |
| `GET /location/settings/{user_id}` | Für Verwaltung: Status und Zustimmung eines Kontos (ohne Standort) |
| `PUT /location/consent/{user_id}` | Eltern: Zustimmung für ein Kinderkonto (`{"consent": true}`), Widerruf beendet die Freigabe |
| `POST /location/updates` | Bis zu 100 Punkte: `latitude`, `longitude`, `accuracy_m`, `recorded_at` (mit Zeitzone), `source`, optional `mocked`, `speed_mps`, `heading`, Akku, `os_trigger` (enter/exit) mit `os_trigger_place_id`. Antwort: `accepted`, `rejected` (Grund: `gps_sprung`, `zu_alt`, `in_der_zukunft`, `vor_freigabe`), erkannte `events`. Ohne aktive Freigabe: 409 |
| `GET /location/family` | Alle Familienmitglieder: `status` und, falls sichtbar, `location` (inkl. `age_seconds`, `stale`, `simulated`) und `at_place` |
| `GET /location/history`, `DELETE /location/history` | Eigener Verlauf |
| `DELETE /location/data` | Alle eigenen Standortdaten löschen (inkl. Ereignissen und daraus entstandenen Meldungen) |
| `GET /location/events?limit=` | Eigene Ankünfte/Abfahrten und solche, über die man benachrichtigt wurde |
| `GET/POST /location/places`, `GET/PATCH/DELETE /location/places/{id}` | Favoritenorte (anlegen: `locator:create`; ändern: Ersteller oder Verwaltung) |
| `PUT/DELETE /location/places/{id}/rules/{user_id}` | Überwachung und Meldungen für eine Person an einem Ort (nur die Person selbst bzw. Eltern für Kinder) |
| `GET /location/geofences` | Orte, an denen ich überwacht werde (für das Geofencing des Betriebssystems) |
| `POST/DELETE /location/places/{id}/rules/{user_id}/shortcut` | iPhone-Kurzbefehl (0.6.1): geheime Links erzeugen/erneuern (`arrive_path`, `leave_path`, nur einmal angezeigt) bzw. löschen |
| `POST /location/shortcut/{token}/arrive` bzw. `/leave` | **Ohne Anmeldung** (Link = Schlüssel), für die Kurzbefehle-App. Antwort `{"result": "arrival"/"departure"/"unchanged", "text"}`. Freigabe nicht aktiv oder Ort deaktiviert: 409; unbekannter Link: 404; zu viele Aufrufe: 429 |
| `GET /location/geocode?q=` | Adresssuche (Nominatim, über den Server, zwischengespeichert, max. 1/s). Nicht erreichbar: 502; abgeschaltet: 503 |

### Urlaubsplaner `/trips` (Phase 7)

Recht: Bereich `trips`. Bearbeiten: Ersteller und Teilnehmer mit `update`, außerdem `manage`. Packliste: zusätzlich alle Teilnehmer.

| Methode und Pfad | Zweck |
|---|---|
| `GET /trips` | Alle Urlaube der Familie mit Packlisten-Zählern |
| `POST /trips`, `PUT /trips/{id}` | Anlegen/Ändern: `title`, `destination`, `start_date`, `end_date` (YYYY-MM-DD), `notes`, Unterkunft (`accommodation_name/_address/_notes`), `outbound_at`/`return_at` (mit Zeitzone) und Hinweise, `reminder_days` (0, 1, 3, 7, 14), `participant_ids`. Legt bzw. aktualisiert einen Ganztagstermin (Kategorie `vacation`) mit Erinnerung um 18 Uhr |
| `GET /trips/{id}` | Mit Packliste, **nur sichtbaren** Dokumenten und Alben |
| `DELETE /trips/{id}` | Ersteller mit `delete` oder `manage`; löscht auch den Kalendertermin |
| `POST /trips/{id}/packing`, `PATCH/DELETE /trips/packing/{item_id}` | Packliste: `title`, `assignee_id`, `packed` |

Kalendertermine eines Urlaubs lassen sich im Kalender nicht ändern oder löschen (409), sonst würde die nächste Änderung im Urlaubsplaner sie überschreiben.

### Dokumente `/documents` (Phase 7)

Recht: Bereich `documents`. Sichtbarkeit siehe SECURITY.md (standardmäßig privat).

| Methode und Pfad | Zweck |
|---|---|
| `GET /documents?category=&person_id=&trip_id=&q=` | Sichtbare Dokumente, neueste zuerst |
| `POST /documents` | Multipart: `file` (PDF, JPEG, PNG, WebP), `title`, `category` (identity, insurance, contract, health, school, finance, home, vehicle, travel, other), `visibility` (private/family, Standard private), `note`, mehrfach `person_ids` und `share_ids`, `trip_id` |
| `GET /documents/{id}` | Angaben; `share_ids` nur für den Eigentümer |
| `PATCH /documents/{id}` | Titel, Kategorie, Notiz, Personen, Urlaub; `visibility` und `share_ids` nur der Eigentümer |
| `DELETE /documents/{id}` | Eigentümer (bzw. Verwaltung bei Familiendokumenten) mit `delete` |
| `GET /documents/{id}/file?download=` | Datei (inline oder als Download); Zugriffe auf fremde Dokumente werden protokolliert |
| `GET /documents/{id}/thumb` | Vorschaubild (nur bei Bildern) |

### Galerie `/gallery` (Phase 7)

Recht: Bereich `gallery` (Kinder: lesen und hochladen/kommentieren).

| Methode und Pfad | Zweck |
|---|---|
| `GET/POST /gallery/albums`, `GET/PATCH/DELETE /gallery/albums/{id}` | Alben: `title`, `description`, `visibility` (family/members), `member_ids`, `trip_id`, `cover_photo_id` |
| `GET /gallery/albums/{id}/photos?limit=&offset=` | Fotos, nach Aufnahmedatum |
| `POST /gallery/albums/{id}/photos` | Multipart: bis zu 20 × `photos`, optional `caption`. Alles oder nichts |
| `GET/PATCH/DELETE /gallery/photos/{id}` | Foto mit Kommentaren; ändern: Beschreibung und Personen (`person_ids`) |
| `GET /gallery/photos/{id}/file?download=`, `/thumb` | Bild (max. 4096 px) bzw. Vorschau (480 px), WebP ohne Metadaten |
| `PUT /gallery/photos/{id}/favorite?favorite=` | Persönlicher Favorit |
| `GET /gallery/favorites` | Eigene Favoriten (nur aus sichtbaren Alben) |
| `POST /gallery/photos/{id}/comments`, `DELETE /gallery/comments/{id}` | Kommentare |

### Wunschlisten `/wishlists` (Phase 8)

Recht: Bereich `wishlists` (Kinder: lesen, anlegen, ändern, löschen). Persönliche Listen (`kind=personal`) befüllt und ändert nur die Eigentümerin bzw. der Eigentümer; gemeinsame Familienwünsche (`kind=shared`) alle mit `create`/`update`.

| Methode und Pfad | Zweck |
|---|---|
| `GET /wishlists`, `POST /wishlists` | Sichtbare Listen mit Zählern; anlegen: `title`, `description`, `kind` (personal/shared), `visibility` (family/selected/private), `share_ids` |
| `GET/PATCH/DELETE /wishlists/{id}` | Liste mit Wünschen; Titel, Beschreibung, Sichtbarkeit und Freigaben ändert nur der Eigentümer (bzw. `manage`) |
| `POST /wishlists/{id}/items`, `PATCH/DELETE /wishlists/items/{item_id}` | Wunsch: `title`, `description`, `url` (nur http/https), `price_cents`, `priority` (1 sehr wichtig, 2 normal, 3 wäre schön), `status` (open/done) |
| `PUT/DELETE /wishlists/items/{item_id}/reservation` | Reservieren (409, wenn schon reserviert oder eigener Wunsch) bzw. aufheben (nur wer reserviert hat) |
| `PUT /wishlists/items/{item_id}/image`, `GET …/image`, `GET …/thumb` | Bild (WebP ohne Metadaten, max. 1600 px; Vorschau 320 px) |

**Überraschungsschutz:** Bei persönlichen Listen erhält die Eigentümerin `reserved: null` und `reserved_by: null` – sie erfährt nicht einmal, *ob* reserviert wurde. Alle anderen sehen `reserved: true/false` und wer reserviert hat.

### Essensplan und Rezepte `/meals` (Phase 8)

Recht: Bereich `meals` (Kinder: nur lesen). Zutaten auf die Einkaufsliste setzen braucht zusätzlich `shopping:create`.

| Methode und Pfad | Zweck |
|---|---|
| `GET /meals/recipes?q=&favorites=` | Rezepte; `q` sucht in Titel, Beschreibung und Zutaten |
| `POST /meals/recipes`, `GET/PUT/DELETE /meals/recipes/{id}` | Rezept: `title`, `description`, `instructions`, `servings` (1–100), `prep_minutes`, `source_url`, `ingredients` (`name`, `amount`, `unit`, `note`). Beim Löschen behalten Planeinträge den Titel als Text |
| `PUT /meals/recipes/{id}/favorite?favorite=` | Persönlicher Favorit |
| `PUT /meals/recipes/{id}/image`, `GET …/image`, `GET …/thumb` | Foto (WebP ohne Metadaten) |
| `GET /meals/plan?start=&days=` | Planeinträge ab `start` (YYYY-MM-DD), 1–31 Tage, nach Tag und Mahlzeit sortiert |
| `POST /meals/plan`, `PATCH/DELETE /meals/plan/{id}` | Eintrag: `day`, `slot` (breakfast/lunch/dinner/snack), `recipe_id` **oder** `title`, `servings`, `note` |
| `POST /meals/to-shopping` | `{list_id, recipe_id, servings}` oder `{list_id, start, end}` (alle geplanten Rezepte des Zeitraums). Mengen werden auf die Portionen umgerechnet, gleiche Zutat + Einheit zusammengefasst (Groß-/Kleinschreibung egal). Antwort `{added, items}`, z. B. `"750 g Spaghetti"` |

### Familien-Pinnwand `/board` (Phase 8)

Recht: Bereich `board` (Kinder: lesen und schreiben; Gäste: lesen). Eigene Beiträge ändern/löschen mit `update`/`delete`, fremde und Anheften nur mit `manage`.

| Methode und Pfad | Zweck |
|---|---|
| `GET /board?include_expired=&limit=` | Beiträge, angeheftete zuerst, dann neueste; abgelaufene nur auf Wunsch |
| `POST /board` | Multipart: `body`, `kind` (info/important/announcement), `title`, `pinned` (nur Verwaltung), `expires_at` (mit Zeitzone), optional `image`. Meldet allen Leseberechtigten außer dem Autor („Wichtig: …“ bzw. „Ankündigung: …“) |
| `GET/PATCH/DELETE /board/{id}` | Beitrag mit Kommentaren; `pinned` ändern nur Verwaltung |
| `POST /board/{id}/comments`, `DELETE /board/comments/{id}` | Kommentare; der Autor des Beitrags wird benachrichtigt |
| `GET /board/{id}/image`, `/thumb` | Bild (WebP ohne Metadaten) |

### Haushaltsbudget `/budget` (Phase 9)

**Zwei Prüfungen, beide müssen passen:** das Bereichsrecht `budget` (Aktion `read`/`create`/`update`/`delete`) **und** die Mitgliedschaft im Buch mit ausreichender Rolle (`viewer` < `editor` < `owner`). Nicht-Mitglieder erhalten 404 – auch Administratoren. Beträge in Cent (`amount_cents`), Daten als `YYYY-MM-DD`, Monate als `YYYY-MM`.

| Methode und Pfad | Rolle im Buch | Zweck |
|---|---|---|
| `GET /budget/books` | – | Eigene Bücher mit Mitgliedern (`has_access` = Person hat das Bereichsrecht) |
| `POST /budget/books` | (Recht `create`) | `name`, `members` [{`user_id`, `role`}], `default_categories` (Standard: ja). Ersteller wird `owner` |
| `GET/PATCH/DELETE /budget/books/{id}` | viewer / owner / owner | Name und Mitglieder ändern; mindestens eine Person bleibt `owner` |
| `GET /budget/books/{id}/categories`, `POST …` | viewer / owner | Kategorien: `kind`, `name`, `color` (#RRGGBB), `monthly_limit_cents` (nur Ausgaben) |
| `PATCH/DELETE /budget/categories/{id}` | owner | Ändern, archivieren, löschen (Buchungen bleiben ohne Kategorie) |
| `GET /budget/books/{id}/entries?month=&category_id=&kind=&q=` | viewer | Buchungen eines Monats, neueste zuerst |
| `POST /budget/books/{id}/entries` | editor | `kind` income/expense/settlement, `amount_cents`, `category_id`, `booked_on`, `note`, `paid_by`, `share_ids`. Ausgleich: `paid_by` zahlt an genau eine Person in `share_ids` |
| `PATCH/DELETE /budget/entries/{id}` | editor | Ändern/Löschen |
| `GET/POST /budget/books/{id}/recurring`, `PATCH/DELETE /budget/recurring/{id}` | viewer / editor | Daueraufträge (`day_of_month` 1–31, 31 = Monatsende). Bereits fällige Monate werden beim Anlegen sofort gebucht, danach vom Worker |
| `GET /budget/books/{id}/summary?month=` | viewer | Einnahmen, Ausgaben, Saldo, Kategorien mit Grenze und Prozent, wer wie viel bezahlt hat, Salden der gemeinsamen Kosten (gesamt) und Ausgleichsvorschläge |
| `GET /budget/books/{id}/trend?months=&end=` | viewer | Einnahmen/Ausgaben je Monat (1–24 Monate) |
| `GET /budget/books/{id}/export.csv?year=&month=` | viewer | CSV für Excel (Semikolon, Dezimalkomma, UTF-8 mit BOM), Formel-Einschleusung entschärft, `Cache-Control: no-store`; jeder Export wird protokolliert |

**Grenzwarnungen:** Bei 80 % und 100 % einer Monatsgrenze erhalten alle Mitglieder mit Leserecht je Schwelle einmal pro Monat eine Meldung (`budget_limit`, Einstellung `budget`). **Meldungen enthalten keine Beträge** (Sperrbildschirm). Nachträge für vergangene Monate lösen keine Meldung aus.

### Familienlogo `/family/logo` (0.11.0)

| Methode und Pfad | Wer | Zweck |
|---|---|---|
| `GET /family/logo-info` | alle Angemeldeten | `has_logo`, `caption` (eigener Text oder Vornamen der Familie ohne Gäste: Admins, Erwachsene, Kinder, mit „ · “ getrennt), `custom_caption`, `updated_at` |
| `GET /family/logo` | alle Angemeldeten | Foto (WebP, ohne Metadaten, Querformat erhalten, längste Seite 1200 px); 404 ohne Logo |
| `PUT /family/logo` | Verwaltungsrecht `users`/`manage` | Multipart `file` (JPEG/PNG/WebP); ersetzt das alte Foto |
| `PATCH /family/logo` | Verwaltungsrecht | `{caption}` (≤ 120 Zeichen, leer = Vornamen) |
| `DELETE /family/logo` | Verwaltungsrecht | Logo entfernen |

Jede Änderung sendet das Echtzeit-Ereignis `{"type": "family_logo"}`.

### Android-App `/app/android` (0.11.0)

| Methode und Pfad | Wer | Zweck |
|---|---|---|
| `GET /app/android` | alle Angemeldeten | Aktuelle Version: `version`, `version_code`, `size_bytes`, `sha256`, `signer_sha256`, `uploaded_at`; 404, solange keine hinterlegt ist |
| `POST /app/android` | nur Administratoren | Multipart `file` (APK, ≤ 150 MB). Geprüft: Paket `de.saanmi.app`, `version_code` nicht kleiner als bisher (409), Signaturzertifikat gleich dem der ersten APK (409), gültiges Manifest und v2/v3-Signaturblock (422). Ersetzt die bisherige Datei; wird protokolliert |
| `POST /app/android/link` | alle Angemeldeten | `{url, expires_at}`: Download-Link relativ zur API-Basis, 15 Minuten gültig, nur für die aktuelle Version |
| `GET /app/android/download/{token}` | öffentlich, nur mit gültigem Link | Die APK (`application/vnd.android.package-archive`, `no-store`); ungültig/abgelaufen → 404; 20 Aufrufe je 5 Min. und IP |

### Live-Chat (0.13.0)

- `POST /conversations/{id}/messages`: nur noch `body` (Text, Emojis erlaubt, ≤ 4000 Zeichen); Anhänge → 422. Antwort enthält `expires_at` (= `created_at` + 72 h)
- Nachrichten älter als `MESSAGE_RETENTION_HOURS` (Standard 72) werden nicht mehr ausgeliefert (Liste, Vorschau, Ungelesen-Zähler, Anhänge) und vom Worker gelöscht
- `GET /presence` (`users`/`read`): `[{user_id, online, last_seen_at}]` für die anderen aktiven Familienmitglieder; bei ausgeschaltetem „Online-Status zeigen“ immer `online: false`, `last_seen_at: null`
- Einstellung `settings.show_online` in `PATCH /me` (Standard `true`)

### WebSocket `WS /ws` (Protokoll 3)

Neu in Protokoll 3 (Client → Server, JSON): `{"type":"presence","active":bool}` (App im Vorder-/Hintergrund) und `{"type":"typing","conversation_id":"…"}` (höchstens alle 2 s, nur als Mitglied). Server → Client: `{"type":"presence","user_id","online","last_seen_at"}` an alle mit `users`/`read` außer der Person selbst, und `{"type":"typing","conversation_id","user_id"}` nur an die anderen Mitglieder.

#### Bisher (Protokoll 2)

1. Verbindung öffnen
2. Innerhalb von 5 Sekunden senden: `{"type":"auth","token":"<Access-Token>"}`. Das Token steht bewusst nicht in der URL, damit es nicht in Server-Logs landet.
3. Antwort: `{"type":"welcome","protocol":2,"user_id":"…"}`, danach `ping` → `{"type":"pong"}`

Ohne gültige Anmeldung schließt der Server mit Code **4401**. Nachrichten über 4 KB beendet er mit Code 1009.

**Ereignisse (ab Phase 5).** Der Server sendet nur Hinweise, keine Inhalte. Der Client lädt danach über die REST-Schnittstelle neu, wo die Rechte geprüft werden.

| Ereignis | Empfänger |
|---|---|
| `{"type":"shopping","list_id","action","by"}` | Alle mit Leserecht für `shopping` |
| `{"type":"message","conversation_id","message_id","by"}` | Mitglieder des Gesprächs |
| `{"type":"read","conversation_id","user_id"}` | Mitglieder des Gesprächs |
| `{"type":"location","user_id"}` (ab Phase 6) | Alle, die diesen Standort sehen dürfen |
| `{"type":"notification"}` (ab Phase 6) | Empfänger einer neuen Ankunfts- oder Abfahrtsmeldung |
| `{"type":"trip","trip_id"}` (ab Phase 7) | Alle mit Leserecht `trips` |
| `{"type":"document","document_id"}` (ab Phase 7) | Personen, die das Dokument neu sehen dürfen |
| `{"type":"gallery","album_id"}` (ab Phase 7) | Alle, die das Album sehen dürfen (bei Änderungen auch die bisherigen) |
| `{"type":"wishlist","wishlist_id"}` (ab Phase 8) | Alle, die die Liste sehen dürfen (bei Freigabeänderungen auch die bisherigen) |
| `{"type":"meals"}` (ab Phase 8) | Alle mit Leserecht `meals` |
| `{"type":"board","post_id"}` (ab Phase 8) | Alle mit Leserecht `board` |
| `{"type":"budget","book_id"}` (ab Phase 9) | Nur Mitglieder des Buchs (bei Mitgliederänderungen auch die bisherigen) |
