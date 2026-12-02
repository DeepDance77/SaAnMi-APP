/** Datums- und Textformatierung (deutsch, Zeitzone Europe/Berlin). */

/** Begrüßung je nach Tageszeit in Deutschland. */
export function greeting(date = new Date()): string {
  // formatToParts statt format: "de-DE" liefert sonst z. B. "07 Uhr" (nicht als Zahl lesbar)
  const part = new Intl.DateTimeFormat('de-DE', {
    hour: 'numeric',
    hourCycle: 'h23',
    timeZone: 'Europe/Berlin',
  })
    .formatToParts(date)
    .find((p) => p.type === 'hour');
  const h = Number(part?.value ?? date.getHours());
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Hallo';
  return 'Guten Abend';
}

export function todayLabel(date = new Date()): string {
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Berlin',
  }).format(date);
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Berlin',
  }).format(new Date(iso));
}
