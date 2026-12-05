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
  expect(isActive('/', '/')).toBe(true);
  expect(isActive('/', '/calendar')).toBe(false);
  expect(isActive('/budget', '/budget/entry')).toBe(true);
  expect(isActive('/board', '/budget')).toBe(false);
});
