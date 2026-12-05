/* global __dirname */
/**
 * Ergänzt app.json beim Bau um Push-Einstellungen, die nicht im Repository stehen müssen:
 *  - EAS_PROJECT_ID (GitHub-Secret): Expo-Projekt für den Push-Dienst
 *  - google-services.json (aus dem GitHub-Secret GOOGLE_SERVICES_JSON geschrieben): Firebase/FCM
 * Fehlt beides, wird die App ohne Push gebaut (die App sagt das dann ehrlich in den Einstellungen).
 */
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const projectId = process.env.EAS_PROJECT_ID || config.extra?.eas?.projectId;
  const googleServices = path.join(__dirname, 'google-services.json');
  return {
    ...config,
    extra: { ...config.extra, ...(projectId ? { eas: { projectId } } : {}) },
    android: {
      ...config.android,
      ...(fs.existsSync(googleServices) ? { googleServicesFile: './google-services.json' } : {}),
    },
  };
};
