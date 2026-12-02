import {
  barWidth,
  formatEuro,
  isoToGerman,
  limitTone,
  monthLabel,
  monthOf,
  monthShort,
  scaleBars,
  shiftMonth,
  splitCents,
} from '@/budget/format';
import { visibleWidgets } from '@/dashboard/widgets';

test('Beträge deutsch, mit echtem Minuszeichen', () => {
  expect(formatEuro(123456)).toBe('1.234,56 €');
  expect(formatEuro(5)).toBe('0,05 €');
  expect(formatEuro(0)).toBe('0,00 €');
  expect(formatEuro(-4299)).toBe('−42,99 €');
  expect(formatEuro(310000, { sign: true })).toBe('+3.100,00 €');
  expect(formatEuro(0, { sign: true })).toBe('0,00 €');
});

test('Monate blättern über Jahresgrenzen', () => {
  expect(monthOf('2027-03-05')).toBe('2027-03');
  expect(shiftMonth('2027-01', -1)).toBe('2026-12');
  expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  expect(shiftMonth('2027-03', -15)).toBe('2025-12');
  expect(monthLabel('2027-03')).toBe('März 2027');
  expect(monthShort('2027-12')).toBe('Dez');
  expect(isoToGerman('2027-03-05')).toBe('05.03.2027');
});

test('Budgetgrenzen: Ampel und Balken', () => {
  expect(limitTone(null)).toBe('none');
  expect(limitTone(79)).toBe('ok');
  expect(limitTone(80)).toBe('warn');
  expect(limitTone(100)).toBe('warn');
  expect(limitTone(101)).toBe('over');
  expect(barWidth(25000, 50000)).toBe(50);
  expect(barWidth(60000, 50000)).toBe(100);
  expect(barWidth(100, null)).toBe(0);
  expect(scaleBars([0, 50, 100])).toEqual([0, 0.5, 1]);
  expect(scaleBars([0, 0])).toEqual([0, 0]);
});

test('Aufteilung wie im Backend: auf den Cent genau, Reihenfolge egal', () => {
  const a = '00000000-0000-0000-0000-000000000001';
  const b = '00000000-0000-0000-0000-000000000002';
  const c = '00000000-0000-0000-0000-000000000003';
  const parts = splitCents(1000, [c, a, b]);
  expect(parts).toEqual({ [a]: 334, [b]: 333, [c]: 333 });
  expect(Object.values(parts).reduce((x, y) => x + y, 0)).toBe(1000);
  expect(splitCents(1000, [])).toEqual({});
});

test('Budget-Kachel nur mit Budget-Recht (z. B. nicht für Kinder ohne Freigabe)', () => {
  const child = (area: string) => ['dashboard', 'calendar', 'meals'].includes(area);
  expect(visibleWidgets(null, child)).not.toContain('budget');
  const adult = () => true;
  expect(visibleWidgets(null, adult)).toContain('budget');
});
