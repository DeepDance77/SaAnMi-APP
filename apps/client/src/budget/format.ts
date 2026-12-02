/**
 * Phase 9: Beträge, Monate und Diagrammwerte für das Haushaltsbudget (reine Funktionen, getestet).
 * Beträge kommen immer als ganze Cent vom Server.
 */
import { MONTHS } from '@/lib/berlin';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 123456 -> "1.234,56 €"; mit sign: "+1.234,56 €" / "−42,99 €" (echtes Minuszeichen) */
export function formatEuro(cents: number, opts: { sign?: boolean } = {}): string {
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100).toLocaleString('de-DE');
  const text = `${euros},${pad2(abs % 100)} €`;
  if (cents < 0) return `−${text}`;
  if (opts.sign && cents > 0) return `+${text}`;
  return text;
}

/** "2027-03" für ein Datum JJJJ-MM-TT */
export function monthOf(dayKey: string): string {
  return dayKey.slice(0, 7);
}

/** shiftMonth("2027-01", -1) -> "2026-12" */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

/** "2027-03" -> "März 2027" */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** "2027-03" -> "Mär" (kurz für Diagrammachsen) */
export function monthShort(month: string): string {
  return MONTHS[Number(month.slice(5, 7)) - 1].slice(0, 3);
}

/** "2027-03-05" -> "05.03.2027" */
export function isoToGerman(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

/** Ampel für Budgetgrenzen: bis 79 % ok, ab 80 % Warnung, über 100 % überschritten */
export function limitTone(percent: number | null): 'none' | 'ok' | 'warn' | 'over' {
  if (percent === null) return 'none';
  if (percent > 100) return 'over';
  if (percent >= 80) return 'warn';
  return 'ok';
}

/** Breite eines Fortschrittsbalkens in Prozent (0–100, auch bei Überschreitung voll). */
export function barWidth(total: number, limit: number | null): number {
  if (!limit) return 0;
  return Math.max(0, Math.min(100, Math.round((total * 100) / limit)));
}

/** Höhe der Säulen relativ zum größten Wert (0–1); alles 0 -> 0. */
export function scaleBars(values: number[]): number[] {
  const max = Math.max(0, ...values);
  return values.map((v) => (max ? v / max : 0));
}

/** Gleichmäßige Aufteilung wie im Backend (Rest-Cent an die ersten IDs, sortiert). */
export function splitCents(amount: number, userIds: string[]): Record<string, number> {
  const ids = [...new Set(userIds)].sort();
  if (!ids.length) return {};
  const base = Math.floor(amount / ids.length);
  const rest = amount - base * ids.length;
  return Object.fromEntries(ids.map((id, i) => [id, base + (i < rest ? 1 : 0)]));
}
