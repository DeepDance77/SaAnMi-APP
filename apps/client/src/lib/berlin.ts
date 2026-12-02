/**
 * Datum/Uhrzeit in der Familienzeitzone Europe/Berlin – unabhängig von der
 * Zeitzone des Geräts (z. B. im Urlaub im Ausland bleibt der Kalender korrekt).
 */

const TZ = 'Europe/Berlin';

export interface BerlinParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Montag … 6 = Sonntag
}

const fmt = new Intl.DateTimeFormat('de-DE', {
  timeZone: TZ,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
  weekday: 'short',
});
const WD: Record<string, number> = { Mo: 0, Di: 1, Mi: 2, Do: 3, Fr: 4, Sa: 5, So: 6 };

export function berlinParts(d: Date | string): BerlinParts {
  const date = typeof d === 'string' ? new Date(d) : d;
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: WD[String(p.weekday).replace('.', '')] ?? 0,
  };
}

/** Berliner Ortszeit -> echter Zeitpunkt (berücksichtigt Sommer-/Winterzeit). */
export function fromBerlin(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = berlinParts(new Date(guess));
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += target - shown;
  }
  return new Date(guess);
}

/** ISO-String mit korrektem Berliner Versatz, z. B. 2026-12-09T19:00:00+01:00 */
export function berlinIso(year: number, month: number, day: number, hour = 0, minute = 0): string {
  const d = fromBerlin(year, month, day, hour, minute);
  const offsetMin = Math.round((Date.UTC(year, month - 1, day, hour, minute) - d.getTime()) / 60000);
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** "09.12.2026" -> {year, month, day} oder null */
export function parseGermanDate(text: string): { year: number; month: number; day: number } | null {
  const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\s*$/.exec(text);
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** "7:05" / "19:00" -> {hour, minute} oder null */
export function parseTime(text: string): { hour: number; minute: number } | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function dateText(d: Date | string): string {
  const p = berlinParts(d);
  return `${pad2(p.day)}.${pad2(p.month)}.${p.year}`;
}

export function timeText(d: Date | string): string {
  const p = berlinParts(d);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Schlüssel eines Kalendertags in Berlin, z. B. "2026-12-09" */
export function dayKey(d: Date | string): string {
  const p = berlinParts(d);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Tage addieren (kalendarisch, in Berliner Zeit, Mittag als Anker gegen Zeitumstellung). */
export function addDays(year: number, month: number, day: number, n: number) {
  const d = new Date(Date.UTC(year, month - 1, day + n, 12));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const MONTHS = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
];
