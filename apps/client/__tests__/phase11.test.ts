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
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ellipsePath, ringText } = require('../src/components/FamilyLogo') as typeof import('../src/components/FamilyLogo');
  expect(ringText('Andreas · Sabrina · Mia')).toBe('ANDREAS  ·  SABRINA  ·  MIA');
  expect(ringText('Andreas, Sabrina,Mia')).toBe('ANDREAS  ·  SABRINA  ·  MIA');
  expect(ringText('  ')).toBe('');
  expect(ellipsePath(100, 50, 80, 40)).toBe('M 20 50 A 80 40 0 0 1 180 50 A 80 40 0 0 1 20 50');
});
