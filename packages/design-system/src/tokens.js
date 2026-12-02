/* SaAnMi Design-Tokens (CommonJS, damit auch tailwind.config.js sie laden kann). */
module.exports = {
  colors: {
    light: {
      background: '#F6F7FB',
      surface: '#FFFFFF',
      surfaceMuted: '#EEF0F6',
      border: '#DDE1EA',
      text: '#111827',
      textMuted: '#5B6477',
      primary: '#3B5BDB',
      primaryText: '#FFFFFF',
      success: '#2F9E44',
      warning: '#E8590C',
      danger: '#E03131',
    },
    dark: {
      background: '#0E1117',
      surface: '#171B24',
      surfaceMuted: '#1F2430',
      border: '#2C3240',
      text: '#F1F3F7',
      textMuted: '#A3ACBD',
      primary: '#748FFC',
      primaryText: '#0E1117',
      success: '#51CF66',
      warning: '#FF922B',
      danger: '#FF6B6B',
    },
  },
  memberColors: ['#3B5BDB', '#E64980', '#2F9E44', '#F08C00', '#7048E8', '#0C8599'],
  // Gemeinsame Familientermine (ohne Teilnehmer) – bewusst neutral, keine Personenfarbe
  familyColor: '#868E96',
  radius: { sm: 6, md: 10, lg: 16, xl: 24 },
  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  // Ab dieser Fensterbreite (px) gilt das Tablet- bzw. Desktop-Layout
  breakpoints: { tablet: 640, desktop: 1024 },
};
