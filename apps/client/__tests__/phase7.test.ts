import { EMPTY_TRIP, dateRangeLabel, formToTrip, isoDateToGerman, tripStatus, tripToForm } from '@/trips/form';


test('Urlaubsformular: Pflichtfelder und verständliche Fehler', () => {
  expect(formToTrip(EMPTY_TRIP)).toBe('Bitte einen Namen für den Urlaub eingeben.');
  expect(formToTrip({ ...EMPTY_TRIP, title: 'Ostsee' })).toBe('Bitte den Beginn als TT.MM.JJJJ eingeben.');
  expect(formToTrip({ ...EMPTY_TRIP, title: 'Ostsee', startDate: '10.07.2027', endDate: '01.07.2027' })).toBe(
    'Die Rückkehr darf nicht vor dem Beginn liegen.',
  );
  expect(
    formToTrip({ ...EMPTY_TRIP, title: 'Ostsee', startDate: '10.07.2027', endDate: '20.07.2027', outboundDate: '10.07.2027', outboundTime: '8 Uhr' }),
  ).toBe('Anreise: Datum als TT.MM.JJJJ, Uhrzeit als HH:MM.');
});

test('Urlaubsformular: Umwandlung mit deutscher Sommerzeit', () => {
  const input = formToTrip({
    ...EMPTY_TRIP,
    title: '  Ostsee ',
    destination: ' Rügen ',
    startDate: '10.07.2027',
    endDate: '20.07.2027',
    outboundDate: '10.07.2027',
    outboundTime: '08:30',
    reminderDays: 3,
    participantIds: ['a'],
  });
  expect(input).toMatchObject({
    title: 'Ostsee',
    destination: 'Rügen',
    start_date: '2027-07-10',
    end_date: '2027-07-20',
    outbound_at: '2027-07-10T08:30:00+02:00',
    return_at: null,
    notes: null,
    reminder_days: 3,
    participant_ids: ['a'],
  });
});

test('Urlaub zurück ins Formular (Hin und Rück)', () => {
  const trip = {
    title: 'Ostsee',
    destination: null,
    start_date: '2027-12-27',
    end_date: '2028-01-03',
    notes: null,
    accommodation_name: 'Möwe',
    accommodation_address: null,
    accommodation_notes: null,
    outbound_at: '2027-12-27T06:15:00+01:00',
    outbound_notes: null,
    return_at: null,
    return_notes: null,
    reminder_days: 1,
    participant_ids: [],
  };
  const form = tripToForm(trip as never);
  expect(form.startDate).toBe('27.12.2027');
  expect(form.outboundDate).toBe('27.12.2027');
  expect(form.outboundTime).toBe('06:15');
  expect(formToTrip(form)).toMatchObject({ start_date: '2027-12-27', end_date: '2028-01-03', outbound_at: '2027-12-27T06:15:00+01:00' });
  expect(isoDateToGerman('2027-01-05')).toBe('05.01.2027');
  expect(dateRangeLabel(trip)).toBe('27.12.2027 – 03.01.2028');
});

test('Urlaubsstatus nach deutschem Kalendertag', () => {
  const t = { start_date: '2027-07-10', end_date: '2027-07-20' };
  expect(tripStatus(t, new Date('2027-07-09T10:00:00+02:00'))).toEqual({ kind: 'upcoming', label: 'morgen' });
  expect(tripStatus(t, new Date('2027-06-30T23:30:00+02:00'))).toEqual({ kind: 'upcoming', label: 'in 10 Tagen' });
  expect(tripStatus(t, new Date('2027-07-12T12:00:00+02:00'))).toEqual({ kind: 'running', label: 'läuft – Tag 3 von 11' });
  // 23:30 Uhr deutscher Zeit am letzten Tag ist UTC schon der nächste Tag – zählt noch als Urlaub
  expect(tripStatus(t, new Date('2027-07-20T23:30:00+02:00')).kind).toBe('running');
  expect(tripStatus(t, new Date('2027-07-21T08:00:00+02:00'))).toEqual({ kind: 'past', label: 'vorbei' });
});

test('Foto-Raster passt die Spaltenzahl an', () => {
  const { gridColumns } = require('@/gallery/grid');
  expect(gridColumns(390)).toBe(3);
  expect(gridColumns(768)).toBe(4);
  expect(gridColumns(1024)).toBe(5);
  expect(gridColumns(1440)).toBe(6);
});
