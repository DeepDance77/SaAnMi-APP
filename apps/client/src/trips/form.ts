import type { TripOut } from '@saanmi/shared-types';

import { berlinIso, berlinParts, parseGermanDate, parseTime } from '@/lib/berlin';

export interface TripForm {
  title: string;
  destination: string;
  startDate: string; // TT.MM.JJJJ
  endDate: string;
  notes: string;
  accommodationName: string;
  accommodationAddress: string;
  accommodationNotes: string;
  outboundDate: string;
  outboundTime: string;
  outboundNotes: string;
  returnDate: string;
  returnTime: string;
  returnNotes: string;
  reminderDays: number;
  participantIds: string[];
}

export const EMPTY_TRIP: TripForm = {
  title: '',
  destination: '',
  startDate: '',
  endDate: '',
  notes: '',
  accommodationName: '',
  accommodationAddress: '',
  accommodationNotes: '',
  outboundDate: '',
  outboundTime: '',
  outboundNotes: '',
  returnDate: '',
  returnTime: '',
  returnNotes: '',
  reminderDays: 1,
  participantIds: [],
};

const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD → TT.MM.JJJJ */
export function isoDateToGerman(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function germanToIsoDate(text: string): string | null {
  const p = parseGermanDate(text);
  return p ? `${p.year}-${pad(p.month)}-${pad(p.day)}` : null;
}

/** Datum + optionale Uhrzeit (deutsche Zeit) → ISO mit Zeitzone; leer → null; Fehler → undefined */
function dateTime(date: string, time: string): string | null | undefined {
  if (!date.trim() && !time.trim()) return null;
  const d = parseGermanDate(date);
  if (!d) return undefined;
  const t = time.trim() ? parseTime(time) : { hour: 0, minute: 0 };
  if (!t) return undefined;
  return berlinIso(d.year, d.month, d.day, t.hour, t.minute);
}

export interface TripInput {
  title: string;
  destination: string | null;
  start_date: string;
  end_date: string;
  notes: string | null;
  accommodation_name: string | null;
  accommodation_address: string | null;
  accommodation_notes: string | null;
  outbound_at: string | null;
  outbound_notes: string | null;
  return_at: string | null;
  return_notes: string | null;
  reminder_days: number;
  participant_ids: string[];
}

const opt = (s: string) => s.trim() || null;

/** Formular → API-Eingabe oder verständliche Fehlermeldung. */
export function formToTrip(f: TripForm): TripInput | string {
  if (!f.title.trim()) return 'Bitte einen Namen für den Urlaub eingeben.';
  const start = germanToIsoDate(f.startDate);
  const end = germanToIsoDate(f.endDate);
  if (!start) return 'Bitte den Beginn als TT.MM.JJJJ eingeben.';
  if (!end) return 'Bitte die Rückkehr als TT.MM.JJJJ eingeben.';
  if (end < start) return 'Die Rückkehr darf nicht vor dem Beginn liegen.';
  const outbound = dateTime(f.outboundDate, f.outboundTime);
  if (outbound === undefined) return 'Anreise: Datum als TT.MM.JJJJ, Uhrzeit als HH:MM.';
  const ret = dateTime(f.returnDate, f.returnTime);
  if (ret === undefined) return 'Rückreise: Datum als TT.MM.JJJJ, Uhrzeit als HH:MM.';
  return {
    title: f.title.trim(),
    destination: opt(f.destination),
    start_date: start,
    end_date: end,
    notes: opt(f.notes),
    accommodation_name: opt(f.accommodationName),
    accommodation_address: opt(f.accommodationAddress),
    accommodation_notes: opt(f.accommodationNotes),
    outbound_at: outbound,
    outbound_notes: opt(f.outboundNotes),
    return_at: ret,
    return_notes: opt(f.returnNotes),
    reminder_days: f.reminderDays,
    participant_ids: f.participantIds,
  };
}

function splitDateTime(iso: string | null): [string, string] {
  if (!iso) return ['', ''];
  const p = berlinParts(iso);
  return [`${pad(p.day)}.${pad(p.month)}.${p.year}`, `${pad(p.hour)}:${pad(p.minute)}`];
}

export function tripToForm(t: TripOut): TripForm {
  const [od, ot] = splitDateTime(t.outbound_at);
  const [rd, rt] = splitDateTime(t.return_at);
  return {
    title: t.title,
    destination: t.destination ?? '',
    startDate: isoDateToGerman(t.start_date),
    endDate: isoDateToGerman(t.end_date),
    notes: t.notes ?? '',
    accommodationName: t.accommodation_name ?? '',
    accommodationAddress: t.accommodation_address ?? '',
    accommodationNotes: t.accommodation_notes ?? '',
    outboundDate: od,
    outboundTime: ot,
    outboundNotes: t.outbound_notes ?? '',
    returnDate: rd,
    returnTime: rt,
    returnNotes: t.return_notes ?? '',
    reminderDays: t.reminder_days,
    participantIds: t.participant_ids,
  };
}

/** „in 12 Tagen“, „läuft (Tag 3 von 11)“, „vorbei“ – Grundlage ist der Kalendertag in Berlin. */
export function tripStatus(t: Pick<TripOut, 'start_date' | 'end_date'>, now: Date = new Date()): {
  kind: 'upcoming' | 'running' | 'past';
  label: string;
} {
  const p = berlinParts(now);
  const today = Date.UTC(p.year, p.month - 1, p.day);
  const toUtc = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const start = toUtc(t.start_date);
  const end = toUtc(t.end_date);
  const day = 86_400_000;
  if (today < start) {
    const n = Math.round((start - today) / day);
    return { kind: 'upcoming', label: n === 1 ? 'morgen' : `in ${n} Tagen` };
  }
  if (today > end) return { kind: 'past', label: 'vorbei' };
  const total = Math.round((end - start) / day) + 1;
  const current = Math.round((today - start) / day) + 1;
  return { kind: 'running', label: `läuft – Tag ${current} von ${total}` };
}

export function dateRangeLabel(t: Pick<TripOut, 'start_date' | 'end_date'>): string {
  return `${isoDateToGerman(t.start_date)} – ${isoDateToGerman(t.end_date)}`;
}
