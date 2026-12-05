import { isUpdateAvailable, versionCode } from '../src/lib/appUpdate';

const appJson = require('../app.json') as { expo: { version: string } };
const pkg = require('../package.json') as { version: string };

test('Versionsnummer wie im Android-Bau (MA*10000 + MI*100 + PA)', () => {
  expect(versionCode('0.10.1')).toBe(1001);
  expect(versionCode('0.11.0')).toBe(1100);
  expect(versionCode('1.0.0')).toBe(10000);
  expect(versionCode(' 2.3.4 ')).toBe(20304);
  expect(versionCode('1.100.0')).toBeNull(); // passt nicht ins Schema
  expect(versionCode('1.0')).toBeNull();
  expect(versionCode(null)).toBeNull();
});

test('Update-Hinweis nur in der Android-App und nur bei neuerer Version', () => {
  const release = { version_code: 1100 };
  expect(isUpdateAvailable(release, '0.10.1', 'android')).toBe(true);
  expect(isUpdateAvailable(release, '0.11.0', 'android')).toBe(false);
  expect(isUpdateAvailable(release, '0.12.0', 'android')).toBe(false);
  expect(isUpdateAvailable(release, '0.10.1', 'web')).toBe(false);
  expect(isUpdateAvailable(release, '0.10.1', 'ios')).toBe(false);
  expect(isUpdateAvailable(null, '0.10.1', 'android')).toBe(false);
  expect(isUpdateAvailable(release, null, 'android')).toBe(false);
});

test('Version in app.json (versionName) und package.json (versionCode) stimmen überein', () => {
  // Sonst würde die App eine andere Nummer anzeigen, als der Server zum Vergleich nutzt.
  expect(appJson.expo.version).toBe(pkg.version);
});

test('Familienlogo: Namen im Bogen, Pfad über den oberen Rand', () => {
  const { ellipsePath, ringText } = require('../src/components/FamilyLogo') as typeof import('../src/components/FamilyLogo');
  expect(ringText('Andreas · Sabrina · Mia')).toBe('ANDREAS  ·  SABRINA  ·  MIA');
  expect(ringText('Andreas, Sabrina,Mia')).toBe('ANDREAS  ·  SABRINA  ·  MIA');
  expect(ringText('  ')).toBe('');
  expect(ellipsePath(100, 50, 80, 40)).toBe('M 20 50 A 80 40 0 0 1 180 50 A 80 40 0 0 1 20 50');
});

test('Layout richtet sich nach Breite, Höhe und Systemschrift', () => {
  const { logoWidth, responsiveLayout } = require('../src/lib/layout') as typeof import('../src/lib/layout');
  // Samsung Galaxy hochkant: Leiste unten, eine Spalte
  expect(responsiveLayout(411, 915, 1)).toMatchObject({ sidebar: false, columns: 1, size: 'phone' });
  // Handy quer: breit, aber zu niedrig für 15 Menüpunkte -> Leiste unten
  expect(responsiveLayout(915, 411, 1)).toMatchObject({ sidebar: false, columns: 1 });
  // Tablet hochkant / Desktop
  expect(responsiveLayout(800, 1280, 1)).toMatchObject({ sidebar: true, columns: 2, size: 'tablet' });
  expect(responsiveLayout(1280, 900, 1)).toMatchObject({ sidebar: true, columns: 3, size: 'desktop' });
  // Tablet mit großer Systemschrift (130 %): 800/1.3 = 615 -> wie ein Handy
  expect(responsiveLayout(800, 1280, 1.3)).toMatchObject({ sidebar: false, columns: 1 });
  // Kleinere Schrift als normal zählt nicht als mehr Platz
  expect(responsiveLayout(600, 900, 0.85).sidebar).toBe(false);
  // Logo: etwa zwei Drittel der Breite, höchstens 300
  expect(logoWidth(411)).toBe(279);
  expect(logoWidth(1280)).toBe(300);
  expect(logoWidth(280)).toBe(200);
});

test('Seitenmenü am Handy: nur erlaubte Bereiche, aktive Seite erkannt', () => {
  const { isActive, menuFor } = require('../src/navigation/menu') as typeof import('../src/navigation/menu');
  const child = (area: string, action: string) => action === 'read' && !['budget', 'documents'].includes(area);
  const titles = menuFor(child).map((m) => m.title);
  expect(titles).toContain('Kalender');
  expect(titles).not.toContain('Haushaltsbudget');
  expect(titles).not.toContain('Benutzerverwaltung');
  expect(titles[0]).toBe('Start');
  expect(titles).toContain('Einstellungen');
  // Seit 0.14.0 entfernt – auch mit allen Rechten nicht im Menü
  const all = menuFor(() => true).map((m) => m.title);
  for (const gone of ['Dokumente', 'Galerie', 'Haushaltsbudget', 'Familienkarte']) expect(all).not.toContain(gone);
  expect(all).toEqual(expect.arrayContaining(['Urlaub', 'Pinnwand', 'Wunschlisten', 'Essensplan und Rezepte']));
  expect(isActive('/', '/')).toBe(true);
  expect(isActive('/', '/calendar')).toBe(false);
  expect(isActive('/budget', '/budget/entry')).toBe(true);
  expect(isActive('/board', '/budget')).toBe(false);
});

test('Live-Chat: Online-Text, „schreibt …“ und Zustellstatus', () => {
  const { presenceText, typingText, typingUsers, TYPING_SHOW_MS } = require('../src/lib/presence') as typeof import('../src/lib/presence');
  const { deliveryText, QUICK_EMOJIS } = require('../src/lib/chat') as typeof import('../src/lib/chat');
  const now = new Date('2026-12-05T16:00:00Z'); // 17:00 in Berlin
  expect(presenceText(undefined, now)).toBeNull();
  expect(presenceText({ user_id: 'a', online: true, last_seen_at: null }, now)).toBe('online');
  expect(presenceText({ user_id: 'a', online: false, last_seen_at: null }, now)).toBeNull(); // ausgeblendet
  expect(presenceText({ user_id: 'a', online: false, last_seen_at: '2026-12-05T13:03:00Z' }, now)).toBe(
    'zuletzt online heute um 14:03',
  );
  expect(presenceText({ user_id: 'a', online: false, last_seen_at: '2026-12-04T22:30:00Z' }, now)).toBe(
    'zuletzt online gestern um 23:30',
  );
  expect(presenceText({ user_id: 'a', online: false, last_seen_at: '2026-12-01T09:00:00Z' }, now)).toBe(
    'zuletzt online am 01.12. um 10:00',
  );
  expect(typingText([])).toBeNull();
  expect(typingText(['Mia'])).toBe('Mia schreibt …');
  expect(typingText(['Mia', 'Sabrina'])).toBe('Mia und Sabrina schreiben …');
  expect(typingText(['a', 'b', 'c'])).toBe('Mehrere schreiben …');
  const t = 1_000_000;
  expect(typingUsers({ mia: t - 1000, ich: t, alt: t - TYPING_SHOW_MS - 1 }, t, 'ich')).toEqual(['mia']);
  // „gesendet“ erst nach Server-Bestätigung (die Bildschirm-Logik zeigt vorher „wird gesendet …“)
  expect(deliveryText([], 1)).toBe('✓ gesendet');
  expect(deliveryText(['Sabrina'], 1)).toBe('✓✓ gelesen');
  expect(deliveryText(['Sabrina'], 2)).toBe('gelesen von Sabrina');
  expect(QUICK_EMOJIS).toContain('❤️');
});

test('Push antippen öffnet die passende Seite', () => {
  const { routeForNotification } = require('../src/lib/notificationRoute') as typeof import('../src/lib/notificationRoute');
  expect(routeForNotification({ kind: 'message', conversation_id: 'c1' })).toEqual({ pathname: '/messages/[id]', params: { id: 'c1' } });
  expect(routeForNotification({ kind: 'message' })).toBe('/messages');
  expect(routeForNotification({ kind: 'event', event_id: 'e1' })).toEqual({ pathname: '/calendar/edit', params: { id: 'e1' } });
  expect(routeForNotification({ kind: 'budget' })).toBeNull(); // entfernter Bereich
  expect(routeForNotification(null)).toBeNull();
});

test('Chat-Eingabe: über Tastatur und Navigationsleiste', () => {
  const { keyboardOverlap, restingBottom } = require('../src/lib/keyboard') as typeof import('../src/lib/keyboard');
  // Bildschirm 0..915, Tastatur ab 600 -> Eingabe 315 nach oben
  expect(keyboardOverlap(0, 915, 600)).toBe(315);
  expect(keyboardOverlap(0, 915, 1000)).toBe(0);
  // Hochkant: etwa 15 % vom unteren Rand, mindestens über der Navigationsleiste
  expect(restingBottom(915, 48, false)).toBe(137);
  expect(restingBottom(300, 48, false)).toBe(56);
  // Quer: nur über der Navigationsleiste
  expect(restingBottom(411, 0, true)).toBe(8);
});
