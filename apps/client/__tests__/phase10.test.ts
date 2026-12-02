/* eslint-disable @typescript-eslint/no-require-imports */
const { readFileSync } = require('fs') as { readFileSync: (p: string, e: string) => string };
const { applyReleaseSigning } = require('../plugins/withReleaseSigning') as { applyReleaseSigning: (s: string) => string };

/** Unveränderte android/app/build.gradle aus `expo prebuild` (SDK 58). */
const template = readFileSync(`${process.cwd()}/__tests__/fixtures/expo58-app-build.gradle`, 'utf8');

test('Release-APK: eigener Schlüssel aus Umgebungsvariablen, sonst Debug-Schlüssel', () => {
  const out: string = applyReleaseSigning(template);
  expect(out).toContain('storeFile file(System.getenv("SAANMI_KEYSTORE_FILE"))');
  expect(out).toContain('storePassword System.getenv("SAANMI_KEYSTORE_PASSWORD")');
  expect(out).toContain('signingConfig System.getenv("SAANMI_KEYSTORE_FILE") ? signingConfigs.release : signingConfigs.debug');
  // Debug-Build bleibt unverändert beim Debug-Schlüssel
  expect(out).toMatch(/debug \{\n\s*signingConfig signingConfigs\.debug/);
  expect(out).toContain('versionCode((System.getenv("SAANMI_VERSION_CODE") ?: "1").toInteger())');
  expect(out).not.toMatch(/versionCode \d+/);
  // Keine Passwörter im Klartext
  expect(out).not.toMatch(/storePassword '(?!android')/);
});

test('Plugin ist wiederholbar und bricht bei unbekannter Vorlage laut ab', () => {
  const once: string = applyReleaseSigning(template);
  expect(applyReleaseSigning(once)).toBe(once);
  expect(() => applyReleaseSigning('android { }')).toThrow('signingConfigs');
});
