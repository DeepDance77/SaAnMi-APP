import { columnsFor, layoutFor } from '@saanmi/design-system';
import type { LayoutSize } from '@saanmi/design-system';
import { useWindowDimensions } from 'react-native';

/** Mindesthöhe (in „Schrift-Punkten“) für die Seitenleiste – sonst passen die Menüpunkte nicht. */
export const SIDEBAR_MIN_HEIGHT = 560;

/**
 * Layout nach der Breite, die wirklich für Inhalt bleibt.
 *
 * Android und iOS vergrößern Schrift (und bei Samsung den „Bildschirmzoom“) systemweit.
 * Eine 411 dp breite Anzeige mit Schriftgröße 130 % hat für Text nur Platz wie 316 dp.
 * Darum zählt hier Breite ÷ Schriftfaktor; Höhe genauso für die Seitenleiste.
 */
export function responsiveLayout(width: number, height: number, fontScale = 1) {
  const scale = Math.max(1, fontScale || 1);
  const effWidth = width / scale;
  const effHeight = height / scale;
  const size: LayoutSize = layoutFor(effWidth);
  const sidebar = size !== 'phone' && effHeight >= SIDEBAR_MIN_HEIGHT;
  return {
    size: sidebar ? size : ('phone' as LayoutSize),
    sidebar,
    columns: sidebar ? columnsFor(effWidth) : 1,
    effWidth,
  };
}

export function useResponsiveLayout() {
  const { width, height, fontScale } = useWindowDimensions();
  return { width, height, ...responsiveLayout(width, height, fontScale) };
}

/** Breite des Familienlogos: gut sichtbar, aber nicht bildschirmfüllend. */
export function logoWidth(width: number): number {
  return Math.round(Math.max(200, Math.min(width * 0.68, 300)));
}
