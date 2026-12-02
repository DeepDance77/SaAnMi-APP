/**
 * Phase 8: Preise, Zutatenmengen und Wochen im Essensplan – reine Funktionen (getestet).
 * Zahlen werden deutsch geschrieben („1,5“, „29,99 €“), Tage in Europe/Berlin gerechnet.
 */
import { WEEKDAYS_SHORT, addDays, berlinParts } from '@/lib/berlin';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 2999 -> "29,99 €" */
export function formatPrice(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  const euros = Math.floor(cents / 100);
  const rest = cents % 100;
  return `${euros.toLocaleString('de-DE')},${pad2(rest)} €`;
}

/** "29,99" / "29.99" / "29" / "3.200" / "1.299,50 €" -> Cent; "" -> null; ungültig -> undefined */
export function parsePrice(text: string): number | null | undefined {
  let t = text.replace(/€/g, '').replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',')) {
    // Deutsch: Tausenderpunkte vor einem Dezimalkomma entfernen („1.299,50“)
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    // „3.200“ / „1.000.000“: Punkt mit genau drei Ziffern danach = Tausenderpunkt
    t = t.replace(/\./g, '');
  }
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  return Math.round(Number(t) * 100);
}

/** 1.5 -> "1,5"; 1000 -> "1000"; 0.333 -> "0,33" (höchstens zwei Nachkommastellen) */
export function formatAmount(n: number | null | undefined): string {
  if (n === null || n === undefined) return '';
  const rounded = Math.round(n * 100) / 100;
  return String(rounded).replace('.', ',');
}

/** "1,5" -> 1.5; "" -> null; ungültig oder ≤ 0 -> undefined */
export function parseAmount(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  const n = Number(t);
  return n > 0 ? n : undefined;
}

/** Menge für eine andere Portionenzahl (wie im Backend: Menge × Ziel / Rezept). */
export function scaleAmount(amount: number | null, recipeServings: number, servings: number): number | null {
  if (amount === null) return null;
  return (amount * servings) / Math.max(1, recipeServings);
}

/** Zutatenzeile wie auf der Einkaufsliste: "750 g Spaghetti" / "Salz" */
export function ingredientLine(i: { name: string; amount: number | null; unit: string | null }, factor = 1): string {
  const amount = i.amount === null ? '' : formatAmount(i.amount * factor);
  return [amount, amount ? i.unit ?? '' : '', i.name].filter(Boolean).join(' ');
}

/** Montag der Woche, in der `key` (JJJJ-MM-TT) liegt. */
export function mondayOf(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const noon = new Date(Date.UTC(y, m - 1, d, 12));
  const weekday = berlinParts(noon).weekday; // 0 = Montag
  return shiftDay(key, -weekday);
}

/** Tag verschieben: shiftDay("2027-03-01", 7) -> "2027-03-08" */
export function shiftDay(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const r = addDays(y, m, d, n);
  return `${r.year}-${pad2(r.month)}-${pad2(r.day)}`;
}

/** Die sieben Tage ab Montag. */
export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
}

/** "2027-03-01" -> "Mo, 01.03." */
export function shortDayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const weekday = berlinParts(new Date(Date.UTC(y, m - 1, d, 12))).weekday;
  return `${WEEKDAYS_SHORT[weekday]}, ${pad2(d)}.${pad2(m)}.`;
}

/** "Woche vom 01.03. bis 07.03.2027" */
export function weekLabel(monday: string): string {
  const [, m, d] = monday.split('-').map(Number);
  const [ey, em, ed] = shiftDay(monday, 6).split('-').map(Number);
  return `${pad2(d)}.${pad2(m)}. – ${pad2(ed)}.${pad2(em)}.${ey}`;
}
