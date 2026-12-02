/**
 * SaAnMi Designsystem – Design-Tokens.
 * Einzige Quelle für Farben, Abstände und Radien. Die Werte stehen in tokens.js
 * (CommonJS), damit sowohl die App als auch tailwind.config.js (NativeWind)
 * dieselben Werte nutzen. Ergebnis: einheitliches Aussehen auf Web, iOS und Android.
 */
import tokens from './tokens.js';

export type { ColorScheme, Tokens } from './tokens.js';

export type ColorMode = 'light' | 'dark';

export const colors = tokens.colors;
/** Farben zur Kennzeichnung einzelner Familienmitglieder (Kalender, Karte). */
export const memberColors = tokens.memberColors;
export const radius = tokens.radius;
export const spacing = tokens.spacing;

/** Liefert die Farbe eines Familienmitglieds anhand eines stabilen Index. */
export function memberColor(index: number): string {
  const list = tokens.memberColors;
  return list[((index % list.length) + list.length) % list.length];
}
