import { useEffect, useRef, useState } from 'react';
import type { ComponentRef, RefObject } from 'react';
import { Keyboard, Platform } from 'react-native';
import type { View } from 'react-native';

type ViewRef = ComponentRef<typeof View>;

/**
 * Wie weit verdeckt die Tastatur den Bereich `ref`? (0 = keine Tastatur)
 *
 * Android zeichnet seit Expo SDK 54 „edge-to-edge“: Das Fenster wird für die Tastatur nicht mehr
 * kleiner. Darum messen wir selbst, wie weit die Tastatur über den unteren Rand des Bereichs
 * ragt, und schieben die Eingabezeile um genau so viel nach oben.
 */
export function useKeyboardOverlap(ref: RefObject<ViewRef | null>): number {
  const [overlap, setOverlap] = useState(0);
  const latest = useRef(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (e) => {
      const top = e.endCoordinates.screenY;
      ref.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        // Der gemessene Bereich ist der ganze Bildschirm-Inhalt (ändert sich nicht mit dem Abstand)
        latest.current = keyboardOverlap(y, h, top);
        setOverlap(latest.current);
      });
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      latest.current = 0;
      setOverlap(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [ref]);
  return overlap;
}

/** Überdeckung: wie weit ragt die Tastatur (Oberkante `keyboardTop`) über den unteren Rand? */
export function keyboardOverlap(y: number, height: number, keyboardTop: number): number {
  return Math.max(0, Math.round(y + height - keyboardTop));
}

/** Abstand der Eingabezeile vom unteren Rand ohne Tastatur: über der Navigationsleiste, ~15 % hoch. */
export function restingBottom(windowHeight: number, insetBottom: number, landscape: boolean): number {
  if (landscape) return insetBottom + 8; // quer ist kaum Platz
  return Math.round(Math.max(insetBottom + 8, windowHeight * 0.15));
}
