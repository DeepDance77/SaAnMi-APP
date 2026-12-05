# Sicherheit und Datenschutz – SaAnMi APP

## Umgesetzt (Phase 1 und 2)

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
| Anmeldung | Access-Token (JWT, 15 Min.) + rotierendes Refresh-Token (30 Tage, nur SHA-256-Hash gespeichert) | ✔ `test_auth.py` |
| Token-Diebstahl erkennen | Wird ein bereits ersetztes Refresh-Token erneut benutzt, werden alle Sitzungen des Benutzers beendet. **Ausnahme seit 0.8.0, nur im Browser:** Erneuern zwei Tabs (gemeinsames Cookie) innerhalb von 30 Sekunden, bekommt der zweite nur ein neues Zugriffstoken (15 Min.) und **kein** neues Refresh-Token. Vorher wurde man dabei überall abgemeldet (im Browser-Test entdeckt). Danach greift die Erkennung wie gehabt; für die native App gilt sie ohne Ausnahme. | ✔ `test_auth.py` |
| Sofortige Wirkung | Jede Anfrage prüft Sitzung und Benutzerstatus: Abmeldung, Deaktivierung und Passwortänderung wirken sofort | ✔ `test_auth.py`, `test_users.py` |
| Token-Speicherung im Client | Web: Refresh-Token als HttpOnly-, Secure-, SameSite=Strict-Cookie (für JavaScript unsichtbar), Access-Token nur im Arbeitsspeicher. iOS/Android: `expo-secure-store` (Keychain/Keystore) | ✔ Browser-E2E-Test, `api.test.ts` |
| CSRF-Schutz | Cookie nur auf `/api/v1/auth` gültig, SameSite=Strict, Erneuerung verlangt zusätzlich den Header `X-SaAnMi-Client: web` | ✔ `test_auth.py` |
| Brute-Force-Schutz | Max. 10 Login-Versuche je 5 Min. und IP (429); Kontosperre 15 Min. nach 5 Fehlversuchen (423) | ✔ `test_auth.py` |
| Keine Konto-Ausspähung | Gleiche Meldung und gleiche Rechenzeit bei unbekanntem Benutzer, falschem Passwort und deaktiviertem Konto | ✔ `test_auth.py` |
| Keine offene Registrierung | Erster Administrator nur über die Server-Kommandozeile (`python -m app.cli create-admin`); weitere Konten nur durch Berechtigte | ✔ `test_users.py`, CI-Systemtest |
| Rechteprüfung im Backend | Zentrale Dependency `require(bereich, aktion)`; automatischer Test, dass **jeder** Endpunkt außer einer kurzen, begründeten Liste eine Anmeldung verlangt | ✔ `test_permissions.py` |
| Rechteausweitung verhindert | Nur Administratoren verwalten Administratoren und vergeben users:manage; letzter Administrator geschützt; Selbst-Herabstufung/-Löschung gesperrt | ✔ `test_users.py` |
| Familien getrennt | Alle Abfragen sind auf die eigene Familie beschränkt | ✔ `test_users.py` |
| Profilbilder | Inhaltsprüfung mit Pillow (nur JPEG/PNG/WebP), Größen- und Pixelgrenze, Neukodierung als WebP 512×512 **ohne Metadaten (EXIF/GPS)**, zufälliger Dateiname, Auslieferung nur mit Anmeldung | ✔ `test_users.py` (GPS-Testbild) |
| Sicherheitsprotokoll | Tabelle `security_events`: Anmeldungen, Fehlversuche, Sperren, Abmeldungen, Token-Missbrauch, Passwort-, Rechte-, Rollen- und Kontoänderungen, Löschungen; ohne Passwörter und Tokens | ✔ `test_users.py` |
| WebSocket-Anmeldung | Token in der ersten Nachricht (nicht in der URL); ohne Anmeldung Abbruch mit Code 4401 | ✔ `test_auth.py`, `test_api.py` |

| Private Termine | Nur Ersteller und Teilnehmer sehen sie, auch Administratoren nicht. Gilt für Liste, Einzelabruf und Benachrichtigungen. | ✔ `test_calendar.py` |
| Familien- und Empfängergrenzen | Teilnehmer und Zuständige müssen zur eigenen Familie gehören; Benachrichtigungen sind nur für den Empfänger sichtbar | ✔ `test_calendar.py`, `test_notifications.py` |
| Push-Tokens | Nur gültige Expo-Tokens. Beim Abmelden wird das Gerät deaktiviert, vom Push-Dienst abgelehnte Tokens automatisch. Push-Inhalte enthalten nur Titel und kurzen Text, keine Dokumente oder Standorte. | ✔ `test_notifications.py` |
| Eingabegrenzen | Wiederholungsregeln nur in erlaubter Teilmenge (max. 1000 Wiederholungen); Abfragezeitraum max. 400 Tage; max. 5 Erinnerungen | ✔ `test_timeutil.py`, `test_calendar.py` |

| Privatsphäre im Chat | Gespräche, Nachrichten und Anhänge sehen nur Mitglieder; auch Administratoren nicht. Gesprächspartner müssen zur eigenen Familie gehören. | ✔ `test_messages.py` |
| Chat-Anhänge | Inhaltsprüfung (Bilder mit Pillow, PDF an der Signatur), max. 10 MB und 5 je Nachricht, Bilder als WebP **ohne EXIF/GPS**, zufällige Dateinamen außerhalb des Web-Verzeichnisses, Download nur nach Mitgliedsprüfung | ✔ `test_messages.py` |
| Echtzeit-Ereignisse | Ohne Inhalte, nur an Berechtigte (Bereichs-Leserecht bzw. Gesprächsmitglieder); Inhalte nur über die geprüfte REST-Schnittstelle | ✔ `test_shopping.py`, `test_messages.py` |
| Einkauf | Familiengrenzen für Listen, Artikel und Geschäfte; Gäste nur lesend | ✔ `test_shopping.py` |

| Standortfreigabe | Standard „aus“. Einschalten kann nur die Person selbst (keine Fernaktivierung, auch nicht durch Admins). Pausieren und Beenden jederzeit; der Server nimmt bei Pause/Ende keine Standorte an (409). Beim Beenden wird der letzte Standort gelöscht. | ✔ `test_locator.py` |
| Sichtbarkeit | Ganze Familie oder nur ausgewählte Personen, auch befristet. Andere sehen nur „teilt nicht“, keine Details. Prüfung bei jeder Abfrage und jedem Echtzeit-Ereignis im Backend. | ✔ `test_locator.py` |
| Kinderkonten | Freigabe erst nach Zustimmung eines Elternteils (Administrator); einschalten muss das Kind selbst. Eltern sehen den Freigabestatus und bei aktiver Freigabe immer den Standort. Widerruf beendet die Freigabe sofort. **Die rechtliche Prüfung (DSGVO Art. 8) ersetzt das nicht.** | ✔ `test_locator.py` |
| Keine heimliche Ortung | Android: Vordergrunddienst mit dauerhafter Benachrichtigung. iOS: Standortindikator. App: Freigabestatus immer oben auf der Familienkarte. | Konfiguration in `app.json`; auf echten Geräten noch nicht getestet |
| Verlauf | Standardmäßig aus, nur für die Person selbst sichtbar, Löschfrist 1–365 Tage, jederzeit löschbar. „Alle Standortdaten löschen“ entfernt auch abgeleitete Meldungen. | ✔ `test_locator.py` |
| Simulation | Vom Betriebssystem als simuliert gemeldete Positionen werden als `simulated` gespeichert und überall gekennzeichnet | ✔ `test_locator.py`, E2E |
| Drittanbieter | Kartenkacheln von OpenFreeMap (ohne Schlüssel und Benutzerkennung, die IP-Adresse sieht der Dienst technisch). Adresssuche über den Server bei Nominatim: nur auf Klick, zwischengespeichert, max. 1 Anfrage/s, ohne Benutzerdaten. Abschaltbar mit leerem `GEOCODER_URL`. | ✔ `test_locator.py` |

| Web-Push | Privater VAPID-Schlüssel nur in `.env` (nie im Repository). Push-Inhalte werden Ende-zu-Ende für den Browser verschlüsselt (RFC 8291, aes128gcm). Abos werden beim Abmelden gelöscht; vom Push-Dienst als ungültig gemeldete (404/410) automatisch deaktiviert. | ✔ `test_webpush.py` |
| iPhone-Kurzbefehl | Geheimer Link (256 Bit Zufall) je Person und Ort, gespeichert nur als SHA-256; erneuern macht den alten sofort ungültig; löschbar; 30 Aufrufe je 5 Min. und IP; meldet nur bei aktiver Freigabe und aktivem Ort | ✔ `test_locator.py` |
| Live-Chat (0.13.0) | Online-Status nur innerhalb der Familie und nur mit `users`/`read`, abschaltbar pro Person („Online-Status zeigen“); „schreibt …“ nur an Mitglieder der Unterhaltung (Mitgliedschaft wird im Backend geprüft, gedrosselt); Nachrichten nur Text, nach 72 h nicht mehr auslieferbar und endgültig gelöscht, nicht in Backups | ✔ `test_live_chat.py`, `test-backup-restore.sh` |
| Android-App-Download | Link nur für Angemeldete erzeugbar, HMAC-SHA256 mit `SECRET_KEY`, gültig 15 Minuten und nur für die aktuelle Version; kein Zugangstoken in der Adresse; 20 Aufrufe je 5 Min. und IP. Upload nur für Administratoren; Server prüft Paketname, Version und Signaturzertifikat (Bindung an die erste APK), Datei ≤ 150 MB, zufälliger Dateiname außerhalb des Web-Verzeichnisses | ✔ `test_appupdate.py`, CI-Systemtest über Caddy |
| Content Security Policy | `worker-src 'self' blob:` für die Karten-Worker, `manifest-src 'self'`; sonst unverändert streng | Browser-Test mit derselben Richtlinie; CI prüft den Header über Caddy |

| Dokumente (Phase 7) | **Standardmäßig privat.** Sichtbar nur für den Eigentümer, ausdrücklich Freigegebene oder – bei „Familie“ – alle mit Leserecht. Auch Administratoren sehen fremde private Dokumente nicht. Fremde Dokumente liefern dieselbe Antwort wie nicht vorhandene (404). Freigaben ändert nur der Eigentümer. Kinder und Gäste haben standardmäßig keinen Zugriff. | ✔ `test_phase7.py`, E2E |
| Dokument-Protokoll | Hochladen, Löschen und **jeder Zugriff auf fremde Dokumente** stehen im Sicherheitsprotokoll (`security_events`) | ✔ `test_phase7.py` |
| Uploads Dokumente/Galerie | Inhaltsprüfung (PDF an der Signatur, Bilder mit Pillow), Größen- und Pixelgrenze, Bilder neu kodiert als WebP **ohne EXIF/GPS** (nur das Aufnahmedatum wird vorher ausgelesen), Vorschaubilder, zufällige Dateinamen außerhalb des Web-Verzeichnisses, Auslieferung nur nach Rechteprüfung mit `X-Content-Type-Options: nosniff`. Galerie-Uploads: alles oder nichts. | ✔ `test_phase7.py`, E2E |
| Wunschlisten (Phase 8) | Sichtbarkeit Familie, ausgewählte Personen oder privat (404 für alle anderen). **Überraschungsschutz im Backend:** Bei eigenen Wunschlisten liefert die API weder ob noch von wem reserviert wurde (`reserved: null`). Nur wer reserviert hat, kann die Reservierung aufheben. Links nur `http(s)`. | ✔ `test_phase8.py`, E2E |
| Rezepte, Pinnwand (Phase 8) | Kinder lesen Rezepte und Essensplan, ändern aber nichts; an der Pinnwand lesen und schreiben sie. Anheften und fremde Beiträge nur mit `manage`. Meldungen nur an Personen mit Leserecht. Bilder wie in Phase 7 ohne Metadaten. | ✔ `test_phase8.py`, E2E |
| **Finanzdaten (Phase 9)** | Zwei Schlüssel: Bereichsrecht `budget` (individuell je Person einstellbar, Kinder/Gäste standardmäßig ohne) **und** Mitgliedschaft im Haushaltsbuch mit Rolle Ansehen/Buchen/Verwalten. **Auch Administratoren sehen fremde Bücher nicht** (404, nicht 403 – das Buch wird nicht einmal bestätigt). Entzug wirkt sofort. Bezahlt/geteilt werden kann nur mit Buchmitgliedern. | ✔ `test_phase9.py`, E2E |
| Finanzdaten: Protokoll und Meldungen | Anlegen, Mitgliederänderungen, Löschen und **jeder CSV-Export** stehen im Sicherheitsprotokoll. Grenzwarnungen nennen nur Kategorie und Prozent, **nie Beträge** (Sperrbildschirm, Push-Dienste). Echtzeit-Hinweise gehen nur an Mitglieder und enthalten keine Inhalte. | ✔ `test_phase9.py`, E2E |
| CSV-Export | Zellen, die mit `=`, `+`, `-`, `@` beginnen, werden mit `'` entschärft (keine Formel-Einschleusung in Excel); `Cache-Control: no-store` | ✔ `test_phase9.py` |
| **Backups verschlüsselt (0.10.0)** | age (X25519 + ChaCha20-Poly1305), direkt beim Schreiben verschlüsselt; der geheime Schlüssel liegt nicht auf dem Server. Kopien außerhalb dürfen deshalb überall liegen | ✔ `test-backup-restore.sh` (kein Klartext, falscher Schlüssel abgelehnt, byte-identisch) |
| **Server-Härtung (0.10.0)** | `server-setup.sh`: nur Ports 22/80/443 (auch in Oracles iptables-Regeln), fail2ban, SSH nur mit Schlüssel, automatische Sicherheitsupdates, begrenzte Docker-Protokolle | ✔ `test-ops.sh` (Regeln an der richtigen Stelle, Probelauf ändert nichts) |
| **Konfigurationsprüfung (0.10.0)** | `check-production.sh` lehnt Platzhalter, kurze Schlüssel, gleiche Passwörter, lesbare `.env`, `*` in CORS, geheime Backup-Schlüssel in der `.env` und zusätzliche offene Ports ab. Zeigt nie Geheimnisse an | ✔ `test-ops.sh` |
| **Überwachung (0.10.0)** | Meldungen per ntfy enthalten nur den technischen Zustand, keine Familiendaten; Thema lang und zufällig | ✔ `test-ops.sh` |
| **Android-Signatur (0.10.1)** | Eigener Schlüssel (RSA 4096) nur als GitHub-Secret und im Passwortmanager, nie im Repository; der Bau prüft, dass die APK wirklich damit signiert ist. Passwörter nur aus Umgebungsvariablen, in Protokollen maskiert | ✔ Testbau in GitHub Actions mit Wegwerf-Schlüssel, `phase10.test.ts` |
| Galerie | Alben für die Familie oder nur ausgewählte Mitglieder; Meldungen nur an Berechtigte; Löschen nur eigene Fotos (mit Löschrecht) oder Verwaltung | ✔ `test_phase7.py` |

**Öffentliche Endpunkte (bewusst ohne Anmeldung):** `/health`, `/health/ready`, `/auth/login`, `/auth/refresh`, der WebSocket, der selbst prüft, seit 0.6.1 `/location/shortcut/{token}/{action}` für die iPhone-Kurzbefehle (geheimer Link als Schlüssel, siehe Tabelle; seit 0.12.0 mit der ganzen Familienkarte abgeschaltet) und seit 0.11.0 `/app/android/download/{token}` für die Android-App (siehe Tabelle). Die Liste steht in `tests/test_permissions.py`. Jede Erweiterung ist eine bewusste Sicherheitsentscheidung.

**Bekannte Grenze:** Das Rate Limiting zählt im Arbeitsspeicher des einen Backend-Prozesses. Nach einem Neustart beginnt es von vorn. Die Kontosperre liegt dagegen dauerhaft in der Datenbank.

## Geplant


**Finanzdaten (Phase 9)**
Wie die Dokumente: standardmäßig privat, Freigabe pro Objekt, eigener Rechtebereich, Zugriffe werden protokolliert

**Phase 10 – Server**
SSH nur mit Schlüssel, Firewall (Oracle Security List + ufw) nur für 22/80/443, automatische Sicherheitsupdates (unattended-upgrades), fail2ban, regelmäßige Image-Updates

## Meldewege

Hinweise zu Sicherheitsproblemen bitte nicht als öffentliches Issue posten, sondern direkt an den Administrator melden.
