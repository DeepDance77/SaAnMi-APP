/**
 * Expo-Konfigurations-Plugin: eigener Signaturschlüssel und fortlaufender versionCode
 * für die Android-APK (Phase 10, Bau in GitHub Actions ohne Expo-Konto).
 *
 * - Ist SAANMI_KEYSTORE_FILE gesetzt, wird die Release-APK mit diesem Schlüssel signiert
 *   (Passwörter ebenfalls nur aus Umgebungsvariablen – nie im Repository).
 *   Ohne Schlüssel bleibt es beim Debug-Schlüssel der Vorlage (nur für Testbauten!).
 * - versionCode kommt aus SAANMI_VERSION_CODE, damit Android Updates als neuer erkennt.
 *
 * Geprüft gegen die Vorlage von Expo SDK 58 (android/app/build.gradle).
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// saanmi-release-signing';

function applyReleaseSigning(contents) {
  if (contents.includes(MARK)) return contents;
  const signingStart = /signingConfigs \{\n(\s*)debug \{/;
  if (!signingStart.test(contents)) throw new Error('withReleaseSigning: signingConfigs-Block nicht gefunden');
  let out = contents.replace(
    signingStart,
    (m, indent) =>
      `signingConfigs { ${MARK}\n` +
      `${indent}release {\n` +
      `${indent}    if (System.getenv("SAANMI_KEYSTORE_FILE")) {\n` +
      `${indent}        storeFile file(System.getenv("SAANMI_KEYSTORE_FILE"))\n` +
      `${indent}        storePassword System.getenv("SAANMI_KEYSTORE_PASSWORD")\n` +
      `${indent}        keyAlias System.getenv("SAANMI_KEY_ALIAS")\n` +
      `${indent}        keyPassword System.getenv("SAANMI_KEY_PASSWORD")\n` +
      `${indent}    }\n` +
      `${indent}}\n` +
      `${indent}debug {`,
  );
  const releaseUsesDebug = /(release \{\n(?:\s*\/\/[^\n]*\n)*\s*)signingConfig signingConfigs\.debug/;
  if (!releaseUsesDebug.test(out)) throw new Error('withReleaseSigning: release-Signatur nicht gefunden');
  out = out.replace(
    releaseUsesDebug,
    '$1signingConfig System.getenv("SAANMI_KEYSTORE_FILE") ? signingConfigs.release : signingConfigs.debug',
  );
  const versionCode = /versionCode \d+/;
  if (!versionCode.test(out)) throw new Error('withReleaseSigning: versionCode nicht gefunden');
  out = out.replace(versionCode, 'versionCode((System.getenv("SAANMI_VERSION_CODE") ?: "1").toInteger())');
  return out;
}

const withReleaseSigning = (config) =>
  withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') throw new Error('withReleaseSigning: nur Groovy-build.gradle unterstützt');
    cfg.modResults.contents = applyReleaseSigning(cfg.modResults.contents);
    return cfg;
  });

module.exports = withReleaseSigning;
module.exports.applyReleaseSigning = applyReleaseSigning;
