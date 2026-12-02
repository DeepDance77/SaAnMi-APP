// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'node_modules/*'],
  },
  {
    rules: {
      // Namensauflösung prüft bereits TypeScript (tsc); die Import-Regel erkennt
      // Re-Exporte von TS-Enums nicht (Fehlalarm bei expo-notifications).
      'import/namespace': 'off',
      // Empfehlung des React Compilers. Ältere Bildschirme laden Daten noch per Effekt
      // (bewährt und getestet); Umstellung schrittweise, daher vorerst nur Warnung.
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  {
    files: ['__tests__/**'],
    rules: {
      // jest.mock() muss vor den Imports stehen und nutzt require()
      '@typescript-eslint/no-require-imports': 'off',
      'import/first': 'off',
    },
  },
]);
