import { addDays, berlinIso, berlinParts } from '@/lib/berlin';

export interface QuickTime {
  label: string;
  iso: string;
}

/**
 * Schnellauswahl für Einkaufs-Erinnerungen (Berliner Zeit):
 * „Heute 18:00“ (nur wenn noch nicht vorbei), „Morgen 10:00“, „Samstag 10:00“ (nächster Samstag).
 */
export function quickTimes(now: Date = new Date()): QuickTime[] {
  const p = berlinParts(now);
  const out: QuickTime[] = [];
  if (p.hour < 18) out.push({ label: 'Heute 18:00', iso: berlinIso(p.year, p.month, p.day, 18, 0) });
  const t = addDays(p.year, p.month, p.day, 1);
  out.push({ label: 'Morgen 10:00', iso: berlinIso(t.year, t.month, t.day, 10, 0) });
  // weekday: 0 = Montag … 5 = Samstag; morgen ist schon drin → frühestens übermorgen
  let ahead = (5 - p.weekday + 7) % 7;
  if (ahead <= 1) ahead += 7;
  const s = addDays(p.year, p.month, p.day, ahead);
  out.push({ label: 'Samstag 10:00', iso: berlinIso(s.year, s.month, s.day, 10, 0) });
  return out;
}
