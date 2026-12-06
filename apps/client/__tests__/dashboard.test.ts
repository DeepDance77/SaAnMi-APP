import { columnsFor, layoutFor } from '@saanmi/design-system';
import type { FeatureArea } from '@saanmi/shared-types';

import { DEFAULT_WIDGETS, allowedWidgets, move, visibleWidgets } from '@/dashboard/widgets';
import { formatDateTime, greeting, todayLabel } from '@/lib/format';

const canOnly =
  (...areas: FeatureArea[]) =>
  (area: FeatureArea) =>
    areas.includes(area);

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

test('0.16: alle Menübereiche als Kachel, jede Kachel öffnet ihren Bereich', () => {
  const { WIDGETS, WIDGET_IDS } = require('@/dashboard/widgets');
  const { MENU } = require('@/navigation/menu');
  expect(WIDGET_IDS).toEqual(expect.arrayContaining(['trips', 'wishlists']));
  const menuHrefs = MENU.map((m: { href: string }) => m.href);
  for (const id of WIDGET_IDS) expect(menuHrefs).toContain(WIDGETS[id].href);
  for (const href of [
    '/calendar',
    '/tasks',
    '/shopping',
    '/messages',
    '/trips',
    '/board',
    '/meals',
    '/wishlists',
    '/family',
    '/notifications',
  ])
    expect(Object.values(WIDGETS).map((w) => (w as { href: string }).href)).toContain(href);
  expect(WIDGETS.wishlists.area).toBe('wishlists');
  expect(WIDGETS.trips.area).toBe('trips');
});

test('0.16: leere Kacheln werden ausgeblendet, erst mit Inhalt sichtbar', () => {
  const { countsOf } = require('@/dashboard/WidgetCard');
  const { hasContent } = require('@/dashboard/widgets');
  const empty = {
    family: null,
    upcoming: null,
    myTasks: null,
    dueSoon: null,
    notifications: null,
    shopping: null,
    conversations: null,
    board: null,
    meals: null,
    trips: null,
    wishlists: null,
  };
  // lädt noch → weder zeigen noch endgültig verstecken
  expect(hasContent('calendar', countsOf(empty))).toBeNull();
  const loaded = {
    ...empty,
    upcoming: [],
    notifications: [],
    shopping: [{ id: 'a', open_items: 0 }],
    conversations: [{ id: 'c', unread: 0 }],
    trips: [{ id: 't', start_date: '2020-01-01', end_date: '2020-01-10' }],
    wishlists: [{ id: 'w', item_count: 0 }],
  };
  const c = countsOf(loaded);
  for (const id of ['calendar', 'notifications', 'shopping', 'messages', 'trips', 'wishlists'])
    expect(hasContent(id, c)).toBe(false);
  const busy = {
    ...loaded,
    upcoming: [{ event_id: 'e' }],
    notifications: [{ id: 'n' }],
    shopping: [{ id: 'a', open_items: 2 }],
    conversations: [{ id: 'c', unread: 1 }],
    trips: [{ id: 't', start_date: '2099-01-01', end_date: '2099-01-10' }],
    wishlists: [{ id: 'w', item_count: 3 }],
  };
  const c2 = countsOf(busy);
  for (const id of ['calendar', 'notifications', 'shopping', 'messages', 'trips', 'wishlists'])
    expect(hasContent(id, c2)).toBe(true);
});
