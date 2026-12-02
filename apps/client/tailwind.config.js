// Farben stammen aus dem gemeinsamen Designsystem (@saanmi/design-system).
const tokens = require('../../packages/design-system/src/tokens.js');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  // Phase 1: Systemeinstellung (hell/dunkel). Manuelle Umschaltung folgt in Phase 3.
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        light: tokens.colors.light,
        dark: tokens.colors.dark,
      },
      borderRadius: {
        sm: `${tokens.radius.sm}px`,
        md: `${tokens.radius.md}px`,
        lg: `${tokens.radius.lg}px`,
        xl: `${tokens.radius.xl}px`,
      },
    },
  },
  plugins: [],
};
