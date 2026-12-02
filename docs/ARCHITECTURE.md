# Architektur – SaAnMi APP

## Gesamtbild

```
  Smartphone (iOS/Android-App)      Browser (PC, Laptop, Smartphone)
              │                                  │
              └──────────── HTTPS / WSS ─────────┘
                                 │  Ports 80/443 (einzige offene Ports)
                     ┌───────────▼────────────┐
                     │ Caddy                  │  TLS (Let's Encrypt), Sicherheits-Header,
                     │  /        → Web-App    │  liefert die Web-App aus
                     │  /api/*   → Backend    │
                     └───────────┬────────────┘
                     Netz "frontend"
                     ┌───────────▼────────────┐
                     │ FastAPI (api)          │  REST /api/v1, WebSocket /api/v1/ws,
                     │                        │  Rechteprüfung, Push-Versand (ab Phase 4)
                     └───────────┬────────────┘
                     Netz "backend" (intern, ohne Internet)
                     ┌───────────▼────────────┐
                     │ PostgreSQL 16 + PostGIS│  keine Ports nach außen
                     └────────────────────────┘
  Volumes: db-data, uploads, caddy-data (Zertifikate), caddy-config
  Backups: infrastructure/scripts/backup.sh → /srv/saanmi/backups (Host)
```

Der Server läuft vollständig in der Oracle Cloud und ist unabhängig vom Heimnetz und vom Raspberry Pi. Im Heimrouter werden keine Ports freigegeben.

## Eine Codebasis für drei Plattformen

`apps/client` ist eine Expo-App. Expo Router bildet die Bildschirme aus `src/app/` ab, und daraus entstehen:

- die **Web-App**: `expo export --platform web` erzeugt statische Dateien, die Caddy ausliefert
- die **iOS- und Android-Apps** (Development Builds bzw. Store-Builds ab Phase 10)

Gemeinsamer Code liegt in `packages/`:

| Paket | Zweck |
|---|---|
| `shared-types` | Rollen, Rechte, Funktionsbereiche, API-Antworttypen |
| `validation` | Eingabeprüfung für eine bessere Bedienung; die Prüfung im Backend bleibt maßgeblich |
| `design-system` | Farb-Tokens (hell/dunkel), Mitgliedsfarben, Abstände; auch von Tailwind/NativeWind genutzt |

**Bildschirmaufbau (`apps/client/src/app`, Expo Router):**

```
_layout.tsx            AuthProvider, ThemeController, Stack
login.tsx              Anmeldung (öffentlich)
(app)/_layout.tsx      Anmeldepflicht für alles darunter
(app)/_layout.tsx      FamilyProvider > RealtimeProvider > NotificationsProvider
(app)/(tabs)/          Hauptnavigation: Tab-Leiste (Handy) bzw. Seitenleiste (ab 640 px)
    index.tsx          Dashboard (Kacheln je Berechtigung, anpassbar)
    calendar.tsx       Kalender
    shopping.tsx       Einkaufslisten
    messages.tsx       Gespräche (Tab mit Ungelesen-Zähler)
    more.tsx           „Mehr“ (nur Handy): Aufgaben, Familie, Einstellungen, Verwaltung
    tasks.tsx, family.tsx, settings.tsx, admin.tsx
                       Am Handy als Tab ausgeblendet (über „Mehr“ erreichbar), in der Seitenleiste sichtbar
(app)/shopping/[id].tsx, shopping/stores.tsx       Liste, Geschäfte
(app)/messages/[id].tsx, messages/new.tsx          Chat, neues Gespräch
(app)/profile.tsx, dashboard-edit.tsx, admin/users/...   weitere Unterseiten (Stack)
```

**Designsystem:** Die Tokens (Farben hell/dunkel, Abstände, Radien, Breakpoints) liegen in `packages/design-system` und gelten für NativeWind und Code gleichermaßen. Die Komponenten (`Card`, `Button`, `Field`, `ListItem`, `Icon`, `EmptyState`, `Badge` …) liegen in `apps/client/src/components/ui.tsx`. Hell/Dunkel steuert der `ThemeController` nach der Benutzereinstellung („Wie System“, „Hell“, „Dunkel“).

Plattformspezifisches (z. B. Hintergrundortung) kommt in Dateien mit `.ios.tsx` / `.android.tsx` / `.web.tsx` oder in `Platform.OS`-Abfragen.

## Backend-Aufbau (`apps/api/app`)

```
app/
├── main.py           App-Fabrik, Middleware, Router-Registrierung
├── core/             config (Umgebungsvariablen), security (Argon2id), middleware
├── db/               base (Basisklasse, UUID- und Zeitstempel-Mixins), session
├── models/           Datenmodelle (Phase 1: app_meta)
├── api/              system-nahe Endpunkte: health, realtime (WebSocket)
├── cli.py            Verwaltungsbefehle (create-admin, reset-password)
└── modules/          Fachmodule, je ein Paket:
    ├── auth/         Login, Tokens, Sitzungen, Rechteprüfung (deps.py), Protokoll (audit.py)
    └── users/        Benutzer, Rollen und Rechte (permissions.py), Profilbilder (avatar.py)
                      jeweils models.py, schemas.py, service.py, router.py
```

**Schichten in jedem Modul:** `router` (HTTP, Rechteprüfung) → `service` (Fachlogik, testbar ohne HTTP) → `models` (Datenbank). Die Pydantic-`schemas` legen fest, was hinein- und hinausgeht. Interne Felder wie Passwort-Hashes gelangen so nie in eine Antwort.

## Anmeldung und Berechtigungen (umgesetzt in Phase 2)

- **Rolle** (Administrator, Erwachsener, Kind, Gast) bringt Standardrechte mit.
- **Individuelle Rechte** je Benutzer und Funktionsbereich überschreiben die Standardrechte: Lesen, Erstellen, Bearbeiten, Löschen, Freigeben, Verwalten.
- **Objektrechte**: Für private Dokumente, Standortfreigaben und Finanzdaten gelten zusätzlich Einzelfreigaben pro Objekt.
- Jeder Endpunkt erklärt seine Anforderung, z. B. `Depends(require("calendar", "update"))`. Ein automatischer Test (`tests/test_permissions.py`) lässt jeden Endpunkt ohne Anmeldung durchfallen, außer denen auf der begründeten öffentlichen Liste.
- `require` lädt bei jeder Anfrage Sitzung, Benutzer und Rechte frisch aus der Datenbank. Rechteänderungen, Deaktivierung und Abmeldung wirken deshalb sofort.

**Anmeldeablauf:**

```
Login ──► Access-Token (15 Min., im Arbeitsspeicher der App)
      └─► Refresh-Token (30 Tage) ── Web: HttpOnly-Cookie | iOS/Android: Keychain/Keystore
Anfrage mit abgelaufenem Access-Token → 401 → App erneuert einmalig (Rotation) → wiederholt die Anfrage
Erneuerung mit altem, bereits ersetztem Token → alle Sitzungen beendet (Diebstahlschutz)
```

**Ersteinrichtung:** Es gibt keine offene Registrierung. Den ersten Administrator legt man auf dem Server mit `python -m app.cli create-admin` an. Weitere Konten legen Berechtigte in der App an.
- Das Frontend blendet nur aus. **Entscheidend ist immer das Backend.**

## Echtzeit (WebSockets)

`/api/v1/ws` verlangt seit Phase 2 eine Anmeldung: Die erste Nachricht muss das Access-Token enthalten.

**Umgesetzt in Phase 5:** Der Verteiler (`app/api/realtime.py`, `hub`) merkt sich zu jeder Verbindung Benutzer, Familie und die Bereiche, die der Benutzer lesen darf. Module veröffentlichen entweder an einen Bereich (`area="shopping"`: alle der Familie mit Leserecht) oder an bestimmte Benutzer (`user_ids=…`: Mitglieder eines Gesprächs, Empfänger einer Benachrichtigung). Die Ereignisse enthalten **keine Inhalte**, nur Kennungen. Der Client lädt daraufhin über die REST-Schnittstelle nach, wo die Rechte erneut geprüft werden. Ein Client bekommt also nie mehr zu sehen, als er auch über die REST-Schnittstelle lesen dürfte.

Der Verteiler ist auch aus synchronem Code (FastAPI-Threadpool, Worker im selben Prozess) aufrufbar (`asyncio.run_coroutine_threadsafe`). Er lebt im Arbeitsspeicher eines Backend-Prozesses. Bei mehreren Prozessen wäre PostgreSQL LISTEN/NOTIFY der nächste Schritt.

Im Client verbindet `RealtimeProvider` (`src/lib/realtime.tsx`) automatisch neu (mit wachsender Wartezeit), sendet alle 25 Sekunden ein Ping und holt bei Code 4401 ein neues Access-Token. Bildschirme abonnieren Ereignisse mit `useRealtimeEvent`.

**Phase 6:** Standortänderungen (`location`) gehen nur an Berechtigte. Bei Pause oder Ende bekommen auch die bisherigen Betrachter das Ereignis, damit der Standort bei ihnen sofort verschwindet.

## Benachrichtigungssystem (umgesetzt in Phase 4)

```
Ereignis (z. B. Termin, Ankunft) ─► notifications (Verlauf in der App)
                                 └► notification_deliveries (pro Gerät)
                                        └► Push-Worker → Expo Push Service → APNs/FCM
                                               └► Quittung (receipt) → Status
```

Statuswerte: `queued` → `sent_to_provider` → `delivered_to_provider` / `failed`. Die App behauptet **nie**, dass eine Nachricht zugestellt wurde, wenn nur der Versand angestoßen wurde. Ein Deduplizierungsschlüssel pro Ereignis und Empfänger verhindert doppelte Meldungen.

**Umsetzung:**
- `app/modules/notifications/service.py` → `notify()`: von allen Modulen genutzt. Legt Verlaufseinträge an und, je nach Benachrichtigungseinstellungen des Empfängers, Zustellversuche für seine aktiven Geräte.
- `app/worker.py` läuft als **eigener Docker-Dienst `worker`**, alle 30 Sekunden:
  1. Erinnerungen erzeugen: Termine (auch Wiederholungen) und Aufgaben, mit 15 Minuten Rückschau, damit nach einer Unterbrechung nichts verloren geht
  2. Wartende Meldungen in Paketen von 100 an den Expo Push Service übergeben
  3. Nach 15 Minuten die Quittungen abholen. Ungültige Geräte werden deaktiviert, Fehler werden mit Wartezeit wiederholt.
  4. Lebenszeichen schreiben (`/health/ready` → `worker_last_seen`)
- Der Expo Push Service ist kostenlos und leitet an APNs (Apple) und FCM (Google) weiter. Die Zugangsdaten für Apple und Google liegen bei Expo (EAS Credentials), nicht im Repository.

## SaAnMi Family Locator (umgesetzt in Phase 6)

**Im Gerät** (`apps/client/src/locator/`):

| Datei | Aufgabe |
|---|---|
| `LocationSharing.tsx` | Liest die Freigabe vom Server. Ortung läuft **nur** bei „an“ und stoppt bei Pause, Ende, Abmelden oder wenn der Server ablehnt (409). Änderungen von anderen Geräten kommen per Echtzeit. |
| `tracking.native.ts` | iOS/Android: `expo-location` + `expo-task-manager`. Mit „Immer erlauben“ im Hintergrund (ausgewogene Genauigkeit, ab 50 m Bewegung, gebündelt, automatische Pause bei Stillstand auf iOS). Android zeigt einen Vordergrunddienst mit dauerhafter Benachrichtigung, iOS den Standortindikator. Zusätzlich meldet das Betriebssystem die eigenen Favoritenorte an (Geofencing, max. 20 Bereiche) und weckt die App beim Betreten oder Verlassen. Ohne „Immer“ wird nur übertragen, solange die App geöffnet ist. |
| `tracking.ts` | Browser: `navigator.geolocation.watchPosition`, **nur solange SaAnMi geöffnet ist** (Browser erlauben keine Hintergrundortung). Das wird in der App angezeigt. |
| `sender.ts` | Warteschlange: sammelt ohne Internet (Handy: Datei, max. 500 Punkte) und reicht in zeitlicher Reihenfolge nach. Gleichzeitig eingereihte Punkte gehen nicht verloren. Gesendet wird nur bei relevanter Änderung (≥ 25 m bzw. mehr als die Ungenauigkeit, deutlich genauere Messung oder alle 2 Minuten). |
| `LocatorMap.tsx` / `.native.tsx` | Karte mit MapLibre (Web `maplibre-gl` 5, nativ `@maplibre/maplibre-react-native`), Stil von OpenFreeMap. Personen mit Profilbild/Initialen, Genauigkeitskreis, Favoritenorte mit Radius. Veraltete Standorte sind blass und gestrichelt, Simulationen orange beschriftet. |

**Im Server** (`apps/api/app/modules/locator/`): Der Server entscheidet über Ankunft und Abfahrt, nicht das Gerät. Die Logik liegt als reine Funktion in `geofence.py` und ist einzeln getestet:

1. **Genauigkeitsfilter:** Messungen über 150 m Ungenauigkeit zählen nicht. „Drinnen“ gilt nur, wenn die Messung im Radius liegt und genau genug ist (≤ Radius, mindestens 75 m erlaubt).
2. **Pufferzone (Hysterese):** „Draußen“ gilt erst, wenn der Punkt auch bei einem Messfehler Richtung Ortsmitte noch außerhalb von *Radius + Puffer* liegt (Puffer = max. 25 m oder 20 % des Radius). Dazwischen gibt es keine Aussage.
3. **Sprungschutz:** Mehr als 500 m (abzüglich Ungenauigkeit) mit über ~250 km/h innerhalb von 10 Minuten gilt als GPS-Sprung. Der Punkt wird verworfen.
4. **Zeitliche Stabilisierung:** Ein Wechsel braucht zwei übereinstimmende Messungen im Abstand von mindestens 30 s oder drei Messungen. Ausnahme: Das Betriebssystem meldet selbst Ein- oder Austritt, und die Messung ist genau (≤ 50 m).
5. **Zustandsmaschine** pro (Benutzer, Ort) in `geofence_states`: Der erste Nachweis setzt nur den Zustand (keine erfundene Ankunft). Meldungen gibt es nur beim Zustandswechsel, also keine doppelten. Ein einzelner Ausreißer setzt einen angefangenen Wechsel zurück.
6. **Verbindungsunterbrechung:** Nachgereichte Punkte werden nach Messzeit verarbeitet. Das Ereignis bekommt den Zeitpunkt des ersten Nachweises und vermerkt die Lücke (`after_gap_minutes`). Punkte von vor der Freigabe (mehr als 2 Minuten) werden nicht übernommen.
7. **Meldungen:** je Ort und Person getrennt für Ankunft und Abfahrt, eigene Empfänger, optionale Ruhezeit (deutsche Zeit, auch über Mitternacht). Sie laufen über das Benachrichtigungssystem aus Phase 4 (Push, Verlauf, Zustellstatus, Deduplizierung über `geofence:<Ereignis>`).

Abstände berechnet PostGIS (`geography`, `ST_Distance`). Die Spalte `geog` wird aus Breite und Länge generiert und hat einen GiST-Index.

**Ehrlichkeit:** Jede Position trägt Messzeit, Empfangszeit, Genauigkeit und Quelle. Älter als 30 Minuten heißt „veraltet“. Meldet Android eine simulierte Position („mocked“), wird sie als `simulated` gespeichert und überall als Simulation gekennzeichnet, Meldungen beginnen dann mit „[Simulation]“. Die App behauptet keine sekundengenaue Aktualisierung.

**Grenzen der Plattformen:** iOS und Android begrenzen Hintergrundortung (Energiesparen, Hersteller-Akkuoptimierungen). Meldungen können sich deshalb um einige Minuten verzögern. Die App fordert „Immer erlauben“ an und erklärt warum, kann aber nichts erzwingen.

## Urlaub, Dokumente, Galerie (Phase 7)

- **Module:** `app/modules/trips`, `documents`, `gallery` (je `models.py` + `router.py`). Die Sichtbarkeitsregeln stehen als Abfragen bereit (`visible_documents_query`, `visible_albums_query`) und werden auch von der Urlaubsseite genutzt. So zeigt sie nur Dokumente und Alben, die die Person sehen darf.
- **Kalender:** Jeder Urlaub pflegt einen Ganztagstermin (`sync_calendar_event`). Erinnerungen laufen über den bestehenden Worker.
- **Dateien:** `core/files.py` → `store_image()` erzeugt Bild (max. 4096 px) und Vorschau (480 px) als WebP und liest vorher das Aufnahmedatum aus. Alle Metadaten (auch GPS) fallen weg. PDFs werden an der Signatur erkannt.
- **Empfänger von Meldungen** prüft `users/access.py` (`family_users_with`), damit nur Personen mit Leserecht benachrichtigt werden.
- **Client:** Listen als Tabs (am Handy unter „Mehr“), Unterseiten unter `app/(app)/trips|documents|gallery`. Hochladen mit `expo-document-picker` und `expo-image-picker`. Geschützte Bilder lädt `AuthImage` (Web: Blob mit Anmeldung, nativ: Token-Header).

## Wunschlisten, Essensplan, Pinnwand (Phase 8)

- **Module:** `app/modules/wishlists`, `meals`, `board` (je `models.py` + `router.py`). Sichtbarkeit der Wunschlisten zentral in `visible_lists_query`; der Überraschungsschutz entscheidet pro Antwort (`_hide_reservation`), nicht im Client.
- **Rezept → Einkaufsliste:** `meals/router.py` rechnet Mengen auf die Portionen um, fasst gleiche Zutaten (Name + Einheit, Groß-/Kleinschreibung egal) zusammen und legt normale Einträge der Einkaufsliste an (mit Hinweis „für …“). Dafür ist zusätzlich `shopping:create` nötig; die Einkaufsliste bekommt ihr übliches Echtzeit-Ereignis.
- **Pinnwand:** Meldungen über den bestehenden Benachrichtigungsdienst (Kategorie `board`, abschaltbar), Anheften nur Verwaltung, `expires_at` blendet Ankündigungen automatisch aus.
- **Client:** Tabs „Pinnwand“, „Essensplan“, „Wunschlisten“ (am Handy unter „Mehr“); Unterseiten unter `app/(app)/wishlists|meals|board`. Preise, Mengen und Wochen rechnet `src/meals/format.ts` (deutsche Schreibweise, Europe/Berlin). Neue Dashboard-Kacheln „Pinnwand“ und „Essensplan“.

## Haushaltsbudget (Phase 9)

- **Modul:** `app/modules/budget` mit `models.py`, `service.py` (reine Fachlogik: Monate, Aufteilung auf den Cent, Salden, Ausgleichsvorschläge, Daueraufträge, Grenzwarnungen) und `router.py`. Jede Route geht über `_book()`, das Bereichsrecht **und** Buchrolle prüft.
- **Gemeinsame Kosten:** Jede Buchung mit Zahler und Aufteilung wirkt auf Salden (Zahler +Betrag, Beteiligte −Anteil; Rest-Cent fest nach ID verteilt). Ein Ausgleich ist dieselbe Regel mit genau einer empfangenden Person und zählt nicht als Ausgabe. Vorschläge verbinden größte Schuldner mit größten Gläubigern (möglichst wenige Überweisungen).
- **Daueraufträge:** Der Worker (`budget_recurring`) bucht fällige Monate nach Berliner Datum, holt ausgefallene Monate nach und bucht nichts doppelt (`last_booked_month`, Zeilensperre).
- **Client:** Tab „Budget“ (am Handy unter „Mehr“), `src/budget/BookView.tsx` mit Monatsübersicht, Grenzbalken (Ampel ab 80 %), Verlaufsdiagramm aus einfachen Views (keine zusätzliche Bibliothek, Werte auch als Screenreader-Text), gemeinsamen Kosten und Buchungsliste. Unterseiten `app/(app)/budget/entry|book|recurring`. Rechenfunktionen in `src/budget/format.ts`. Dashboard-Kachel „Haushaltsbudget“.

## Kostenlose iPhone-Lösung (Version 0.6.1)

Ohne Apple Developer Program (Vorgabe: alles kostenlos):

- **Web-App auf dem Home-Bildschirm:** `apps/client/public/` enthält `manifest.webmanifest`, Symbole und eine eigene `index.html` mit Manifest- und Apple-Tags. Der Expo-Export übernimmt den Ordner.
- **Web-Push:** `public/sw.js` (Service Worker, ohne Offline-Zwischenspeicher) zeigt Meldungen an und öffnet beim Antippen die passende Seite. `src/lib/webpush.ts` fragt um Erlaubnis (nur auf Tippen; iOS verlangt das), meldet den Browser beim Push-Dienst an (VAPID) und registriert das Abo als Gerät `platform="web"`. Der Worker verschlüsselt und sendet direkt an den Push-Dienst des Browsers (Apple, Google, Mozilla). Das ist kostenlos und braucht kein Konto. Beim Abmelden wird das Abo gelöscht.
- **Ankunft/Abfahrt per Kurzbefehl:** Die Kurzbefehle-App erkennt das Ankommen/Verlassen eines Ortes selbst und ruft einen geheimen Link auf (`POST /location/shortcut/{token}/arrive|leave`). Der Server nutzt dieselbe Zustandsmaschine (keine Doppelmeldungen) und dieselben Meldeeinstellungen. Ohne Koordinaten bleibt die Karte unverändert.
- **Grenze:** Eine Live-Position im Hintergrund gibt es auf iPhones so nicht, nur bei geöffneter App.
- **Android:** native App als APK (kostenlos, ohne Play Store) mit voller Hintergrundortung.

## Vorbereitung 5tratumOS

Die Integration kommt später in ein eigenes Repository `SaAnMi-5tratumOS`. Vorbereitet ist sie über die versionierte REST-API (`/api/v1`). Eine Integration greift nur über die API zu, nicht direkt auf die Datenbank. Am Produktivsystem und an den Mining-Knoten wird nichts verändert.
