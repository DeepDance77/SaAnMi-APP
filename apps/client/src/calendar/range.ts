import { addDays, berlinIso, berlinParts, MONTHS, WEEKDAYS_SHORT } from '@/lib/berlin';

export type CalendarMode = 'day' | 'week' | 'month';
export interface Ymd {
  year: number;
  month: number;
  day: number;
}

export function todayYmd(now = new Date()): Ymd {
  const p = berlinParts(now);
  return { year: p.year, month: p.month, day: p.day };
}

function weekday(d: Ymd): number {
  // 0 = Montag
  return (new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() + 6) % 7;
}

export function mondayOf(d: Ymd): Ymd {
  return addDays(d.year, d.month, d.day, -weekday(d));
}

/** ISO-Kalenderwoche */
export function isoWeek(d: Ymd): number {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day));
  const dayNum = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

/** Erster und letzter (exklusiv) Tag, der angezeigt wird. */
export function visibleDays(mode: CalendarMode, anchor: Ymd): Ymd[] {
  if (mode === 'day') return [anchor];
  if (mode === 'week') {
    const mon = mondayOf(anchor);
    return Array.from({ length: 7 }, (_, i) => addDays(mon.year, mon.month, mon.day, i));
  }
  const first = mondayOf({ year: anchor.year, month: anchor.month, day: 1 });
  return Array.from({ length: 42 }, (_, i) => addDays(first.year, first.month, first.day, i));
}

export function rangeFor(mode: CalendarMode, anchor: Ymd): { start: string; end: string } {
  const days = visibleDays(mode, anchor);
  const first = days[0];
  const last = days[days.length - 1];
  const after = addDays(last.year, last.month, last.day, 1);
  return { start: berlinIso(first.year, first.month, first.day), end: berlinIso(after.year, after.month, after.day) };
}

export function shift(mode: CalendarMode, anchor: Ymd, dir: -1 | 1): Ymd {
  if (mode === 'day') return addDays(anchor.year, anchor.month, anchor.day, dir);
  if (mode === 'week') return addDays(anchor.year, anchor.month, anchor.day, 7 * dir);
  const m = anchor.month + dir;
  const year = anchor.year + Math.floor((m - 1) / 12);
  const month = ((m - 1 + 12) % 12) + 1;
  return { year, month, day: 1 };
}

export function title(mode: CalendarMode, anchor: Ymd): string {
  if (mode === 'month') return `${MONTHS[anchor.month - 1]} ${anchor.year}`;
  if (mode === 'week') {
    const days = visibleDays('week', anchor);
    const a = days[0];
    const b = days[6];
    return `KW ${isoWeek(anchor)} · ${a.day}.${a.month}. – ${b.day}.${b.month}.${b.year}`;
  }
  return `${WEEKDAYS_SHORT[weekday(anchor)]}, ${anchor.day}. ${MONTHS[anchor.month - 1]} ${anchor.year}`;
}

export const ymdKey = (d: Ymd) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;

/** Alle Kalendertage (Berlin), die ein Vorkommen berührt – für mehrtägige Termine und Urlaube. */
export function daysTouched(startIso: string, endIso: string, allDay: boolean): string[] {
  const s = berlinParts(startIso);
  const endMs = new Date(endIso).getTime() - (allDay ? 1 : 0);
  const result: string[] = [];
  let cur: Ymd = { year: s.year, month: s.month, day: s.day };
  for (let i = 0; i < 400; i++) {
    result.push(ymdKey(cur));
    const next = addDays(cur.year, cur.month, cur.day, 1);
    if (new Date(berlinIso(next.year, next.month, next.day)).getTime() > endMs) break;
    cur = next;
  }
  return result;
}
