import { columnsFor, layoutFor } from '@saanmi/design-system';
import type { FeatureArea } from '@saanmi/shared-types';

import { DEFAULT_WIDGETS, allowedWidgets, move, visibleWidgets } from '@/dashboard/widgets';
import { formatDateTime, greeting, todayLabel } from '@/lib/format';

const canOnly = (...areas: FeatureArea[]) => (area: FeatureArea) => areas.includes(area);

test('allowedWidgets filtert nach Leserecht', () => {
  expect(allowedWidgets(canOnly('users', 'calendar'))).toEqual(['family', 'calendar']);
  expect(allowedWidgets(() => true)).toEqual(DEFAULT_WIDGETS);
});

test('visibleWidgets: Standard, eigene Reihenfolge, unbekannte und unerlaubte Einträge', () => {
  const can = canOnly('users', 'tasks', 'dashboard');
  expect(visibleWidgets(null, can)).toEqual(['family', 'tasks', 'reminders', 'notifications']);
  expect(visibleWidgets(['reminders', 'family'], can)).toEqual(['reminders', 'family']);
  expect(visibleWidgets(['budget-geheim', 'locator', 'tasks'], can)).toEqual(['tasks']);
  expect(visibleWidgets([], can)).toEqual([]);
});

test('move verschiebt und bleibt an den Rändern stabil', () => {
  const list = ['family', 'calendar', 'tasks'] as const;
  expect(move([...list], 'tasks', -1)).toEqual(['family', 'tasks', 'calendar']);
  expect(move([...list], 'family', -1)).toEqual(['family', 'calendar', 'tasks']);
  expect(move([...list], 'tasks', 1)).toEqual(['family', 'calendar', 'tasks']);
});

test('Layout-Breakpoints: Handy 1, Tablet 2, Desktop 3 Spalten', () => {
  expect(layoutFor(390)).toBe('phone');
  expect(layoutFor(800)).toBe('tablet');
  expect(layoutFor(1280)).toBe('desktop');
  expect([columnsFor(390), columnsFor(800), columnsFor(1280)]).toEqual([1, 2, 3]);
});

test('Begrüßung richtet sich nach deutscher Uhrzeit (inkl. Sommerzeit)', () => {
  expect(greeting(new Date('2026-12-02T06:30:00Z'))).toBe('Guten Morgen'); // 07:30 MEZ
  expect(greeting(new Date('2026-12-02T13:00:00Z'))).toBe('Hallo');
  expect(greeting(new Date('2026-07-01T17:30:00Z'))).toBe('Guten Abend'); // 19:30 MESZ
  expect(greeting(new Date('2026-12-02T01:00:00Z'))).toBe('Gute Nacht');
});

test('Datumsangaben auf Deutsch in Europe/Berlin', () => {
  expect(todayLabel(new Date('2026-12-02T10:00:00Z'))).toBe('Mittwoch, 2. Dezember');
  expect(formatDateTime('2026-12-31T23:30:00Z')).toMatch(/01\.01\.2027, 00:30/);
});

test('Theme: „Wie System“ folgt dem Gerät, feste Auswahl hat Vorrang', () => {
  const { resolveTheme } = require('@/theme/theme');
  expect(resolveTheme('system', 'dark')).toBe('dark');
  expect(resolveTheme('system', 'light')).toBe('light');
  expect(resolveTheme('system', null)).toBe('light');
  expect(resolveTheme('dark', 'light')).toBe('dark');
  expect(resolveTheme('light', 'dark')).toBe('light');
});
