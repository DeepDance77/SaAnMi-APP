import type { CalendarEventInput, EventCategory } from '@saanmi/shared-types';

import { addDays, berlinIso, parseGermanDate, parseTime } from '@/lib/berlin';

export interface EventForm {
  title: string;
  location: string;
  description: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  allDay: boolean;
  category: EventCategory;
  isPrivate: boolean;
  recurrence: string | null;
  participants: string[];
  reminders: number[];
}

/** Formular -> API-Daten. Liefert Fehlermeldung (deutsch) oder die Eingabe. */
export function formToInput(f: EventForm): CalendarEventInput | string {
  if (!f.title.trim()) return 'Bitte einen Titel eingeben.';
  const sd = parseGermanDate(f.startDate);
  const ed = parseGermanDate(f.endDate);
  if (!sd) return 'Startdatum bitte als TT.MM.JJJJ eingeben.';
  if (!ed) return 'Enddatum bitte als TT.MM.JJJJ eingeben.';
  let start: string;
  let end: string;
  if (f.allDay) {
    start = berlinIso(sd.year, sd.month, sd.day);
    const after = addDays(ed.year, ed.month, ed.day, 1); // Ende exklusiv: Tag nach dem letzten Tag
    end = berlinIso(after.year, after.month, after.day);
  } else {
    const st = parseTime(f.startTime);
    const et = parseTime(f.endTime);
    if (!st) return 'Startzeit bitte als HH:MM eingeben.';
    if (!et) return 'Endzeit bitte als HH:MM eingeben.';
    start = berlinIso(sd.year, sd.month, sd.day, st.hour, st.minute);
    end = berlinIso(ed.year, ed.month, ed.day, et.hour, et.minute);
  }
  if (new Date(end).getTime() < new Date(start).getTime()) return 'Das Ende darf nicht vor dem Beginn liegen.';
  return {
    title: f.title.trim(),
    location: f.location.trim() || null,
    description: f.description.trim() || null,
    start_at: start,
    end_at: end,
    all_day: f.allDay,
    category: f.category,
    is_private: f.isPrivate,
    recurrence: f.recurrence,
    participant_ids: f.participants,
    reminder_minutes: f.reminders,
  };
}

