import {
  formatAmount,
  formatPrice,
  ingredientLine,
  mondayOf,
  parseAmount,
  parsePrice,
  scaleAmount,
  shiftDay,
  shortDayLabel,
  weekDays,
  weekLabel,
} from '@/meals/format';
import { WIDGETS, WIDGET_IDS, visibleWidgets } from '@/dashboard/widgets';

test('Preise deutsch anzeigen und eingeben', () => {
  expect(formatPrice(2999)).toBe('29,99 €');
  expect(formatPrice(5)).toBe('0,05 €');
  expect(formatPrice(129950)).toBe('1.299,50 €');
  expect(formatPrice(null)).toBe('');
  expect(parsePrice('29,99')).toBe(2999);
  expect(parsePrice('29.99')).toBe(2999);
  expect(parsePrice(' 29 € ')).toBe(2900);
  expect(parsePrice('1.299,50')).toBe(129950);
  // Tausenderpunkt ohne Komma (im Browser-Test von Phase 9 gefunden)
  expect(parsePrice('3.200')).toBe(320000);
  expect(parsePrice('1.000.000')).toBe(100000000);
  expect(parsePrice('3.20')).toBe(320); // zwei Nachkommastellen = Dezimalpunkt
  expect(parsePrice('3.2000')).toBeUndefined();
  expect(parsePrice('')).toBeNull();
  expect(parsePrice('zwölf')).toBeUndefined();
  expect(parsePrice('1,999')).toBeUndefined();
  // Hin und zurück ergibt denselben Betrag (Formular beim Bearbeiten)
  expect(parsePrice(formatPrice(129950).replace(' €', ''))).toBe(129950);
});

test('Mengen: deutsch, skaliert wie im Backend', () => {
  expect(formatAmount(1.5)).toBe('1,5');
  expect(formatAmount(1000)).toBe('1000');
  expect(formatAmount(1 / 3)).toBe('0,33');
  expect(parseAmount('1,5')).toBe(1.5);
  expect(parseAmount('')).toBeNull();
  expect(parseAmount('0')).toBeUndefined();
  expect(parseAmount('etwas')).toBeUndefined();
  expect(scaleAmount(500, 4, 6)).toBe(750);
  expect(scaleAmount(null, 4, 6)).toBeNull();
  expect(ingredientLine({ name: 'Spaghetti', amount: 500, unit: 'g' }, 1.5)).toBe('750 g Spaghetti');
  expect(ingredientLine({ name: 'Tomaten', amount: 1, unit: 'Dose' }, 1.5)).toBe('1,5 Dose Tomaten');
  expect(ingredientLine({ name: 'Salz', amount: null, unit: null })).toBe('Salz');
  expect(ingredientLine({ name: 'Eier', amount: 2, unit: null }, 2)).toBe('4 Eier');
});

test('Wochen im Essensplan (Montag bis Sonntag, über Monats- und Zeitumstellung)', () => {
  expect(mondayOf('2027-03-03')).toBe('2027-03-01'); // Mittwoch
  expect(mondayOf('2027-03-07')).toBe('2027-03-01'); // Sonntag gehört zur Woche davor
  expect(mondayOf('2027-03-01')).toBe('2027-03-01');
  expect(mondayOf('2027-03-28')).toBe('2027-03-22'); // Tag der Sommerzeit-Umstellung
  expect(shiftDay('2027-02-26', 3)).toBe('2027-03-01');
  expect(shiftDay('2027-01-01', -1)).toBe('2026-12-31');
  expect(weekDays('2027-03-29')).toEqual([
    '2027-03-29', '2027-03-30', '2027-03-31', '2027-04-01', '2027-04-02', '2027-04-03', '2027-04-04',
  ]);
  expect(shortDayLabel('2027-03-01')).toBe('Mo, 01.03.');
  expect(shortDayLabel('2027-03-07')).toBe('So, 07.03.');
  expect(weekLabel('2026-12-28')).toBe('28.12. – 03.01.2027');
});

test('Neue Dashboard-Kacheln nur mit Leserecht', () => {
  expect(WIDGET_IDS).toEqual(expect.arrayContaining(['board', 'meals']));
  expect(WIDGETS.board.area).toBe('board');
  const guest = (area: string) => ['dashboard', 'calendar', 'shopping', 'board'].includes(area);
  const shown = visibleWidgets(null, guest);
  expect(shown).toContain('board');
  expect(shown).not.toContain('meals');
});
