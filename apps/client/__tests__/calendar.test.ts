import { formToInput } from '@/calendar/form';
import type { EventForm } from '@/calendar/form';
import { daysTouched, isoWeek, rangeFor, shift, title, visibleDays } from '@/calendar/range';
import { berlinIso, berlinParts, dateText, fromBerlin, parseGermanDate, parseTime, timeText } from '@/lib/berlin';

describe('Berliner Zeit unabhängig von der Gerätezeitzone', () => {
  test('Winter- und Sommerzeit', () => {
    expect(berlinIso(2026, 12, 9, 19, 0)).toBe('2026-12-09T19:00:00+01:00');
    expect(berlinIso(2026, 7, 1, 8, 30)).toBe('2026-07-01T08:30:00+02:00');
    expect(fromBerlin(2026, 12, 9, 19, 0).toISOString()).toBe('2026-12-09T18:00:00.000Z');
  });
  test('Tag der Zeitumstellung', () => {
    expect(berlinIso(2026, 10, 25, 12, 0)).toBe('2026-10-25T12:00:00+01:00');
    expect(berlinIso(2026, 3, 29, 12, 0)).toBe('2026-03-29T12:00:00+02:00');
  });
  test('Zerlegen und Formatieren', () => {
    const p = berlinParts('2026-12-31T23:30:00Z');
    expect(p).toMatchObject({ year: 2027, month: 1, day: 1, hour: 0, minute: 30, weekday: 4 });
    expect(dateText('2026-12-09T18:00:00Z')).toBe('09.12.2026');
    expect(timeText('2026-12-09T18:00:00Z')).toBe('19:00');
  });
  test('Eingaben prüfen', () => {
    expect(parseGermanDate('9.12.2026')).toEqual({ year: 2026, month: 12, day: 9 });
    expect(parseGermanDate('31.02.2026')).toBeNull();
    expect(parseGermanDate('2026-12-09')).toBeNull();
    expect(parseTime('7:05')).toEqual({ hour: 7, minute: 5 });
    expect(parseTime('24:00')).toBeNull();
  });
});

describe('Kalenderansichten', () => {
  const anchor = { year: 2026, month: 12, day: 9 };
  test('Monatsraster beginnt montags und umfasst 6 Wochen', () => {
    const days = visibleDays('month', anchor);
    expect(days).toHaveLength(42);
    expect(days[0]).toEqual({ year: 2026, month: 11, day: 30 }); // Montag
    expect(rangeFor('month', anchor)).toEqual({
      start: '2026-11-30T00:00:00+01:00',
      end: '2027-01-11T00:00:00+01:00',
    });
  });
  test('Woche, Kalenderwoche und Blättern', () => {
    expect(visibleDays('week', anchor)[0]).toEqual({ year: 2026, month: 12, day: 7 });
    expect(isoWeek(anchor)).toBe(50);
    expect(isoWeek({ year: 2027, month: 1, day: 1 })).toBe(53);
    expect(title('week', anchor)).toBe('KW 50 · 7.12. – 13.12.2026');
    expect(shift('month', { year: 2026, month: 12, day: 9 }, 1)).toEqual({ year: 2027, month: 1, day: 1 });
    expect(shift('month', { year: 2026, month: 1, day: 9 }, -1)).toEqual({ year: 2025, month: 12, day: 1 });
    expect(title('day', anchor)).toBe('Mi, 9. Dezember 2026');
  });
  test('mehrtägige und ganztägige Termine erscheinen an jedem Tag', () => {
    // Urlaub 1.–7.3. (Ende exklusiv 8.3. 00:00)
    expect(daysTouched('2027-02-28T23:00:00Z', '2027-03-07T23:00:00Z', true)).toEqual([
      '2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07',
    ]);
    expect(daysTouched('2026-12-09T18:00:00Z', '2026-12-09T19:30:00Z', false)).toEqual(['2026-12-09']);
    expect(daysTouched('2026-12-09T22:00:00Z', '2026-12-10T01:00:00Z', false)).toEqual(['2026-12-09', '2026-12-10']);
  });
});

describe('Terminformular', () => {
  const base: EventForm = {
    title: 'Elternabend',
    location: '',
    description: '',
    startDate: '09.12.2026',
    startTime: '19:00',
    endDate: '09.12.2026',
    endTime: '20:30',
    allDay: false,
    category: 'appointment',
    isPrivate: false,
    recurrence: null,
    participants: [],
    reminders: [60],
  };
  test('gültige Eingabe wird in Berliner Zeit übertragen', () => {
    expect(formToInput(base)).toMatchObject({
      title: 'Elternabend',
      start_at: '2026-12-09T19:00:00+01:00',
      end_at: '2026-12-09T20:30:00+01:00',
      location: null,
      reminder_minutes: [60],
    });
  });
  test('ganztägig: Ende ist der Folgetag 00:00', () => {
    const r = formToInput({ ...base, allDay: true, endDate: '11.12.2026' });
    expect(r).toMatchObject({ start_at: '2026-12-09T00:00:00+01:00', end_at: '2026-12-12T00:00:00+01:00', all_day: true });
  });
  test('verständliche Fehlermeldungen', () => {
    expect(formToInput({ ...base, title: ' ' })).toBe('Bitte einen Titel eingeben.');
    expect(formToInput({ ...base, startDate: '32.12.2026' })).toMatch(/Startdatum/);
    expect(formToInput({ ...base, endTime: '25:00' })).toMatch(/Endzeit/);
    expect(formToInput({ ...base, endTime: '18:00' })).toBe('Das Ende darf nicht vor dem Beginn liegen.');
  });
});

test('Push im Browser: ehrlich „nicht verfügbar“', async () => {
  jest.resetModules();
  jest.doMock('react-native', () => {
    const rn = jest.requireActual('react-native');
    rn.Platform.OS = 'web';
    return rn;
  });
  const { registerForPush } = require('@/lib/push');
  const state = await registerForPush();
  expect(state.status).toBe('unsupported');
});

