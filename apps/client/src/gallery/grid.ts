/** Anzahl Spalten im Foto-Raster passend zur Breite (Handy 3, Tablet 4–5, Desktop 6). */
export function gridColumns(width: number): number {
  if (width < 500) return 3;
  if (width < 900) return 4;
  if (width < 1200) return 5;
  return 6;
}
