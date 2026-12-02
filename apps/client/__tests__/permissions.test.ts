import type { PermissionMap } from '@saanmi/shared-types';
import { FEATURE_AREAS } from '@saanmi/shared-types';

import { diffOverrides, toggle } from '@/lib/permissions';
import { validateNewUser } from '@/lib/validators';

const empty = Object.fromEntries(FEATURE_AREAS.map((a) => [a, []])) as unknown as PermissionMap;

test('toggle schaltet ein Recht ein und aus, Reihenfolge bleibt stabil', () => {
  const a = toggle(empty, 'budget', 'update');
  const b = toggle(a, 'budget', 'read');
  expect(b.budget).toEqual(['read', 'update']);
  expect(toggle(b, 'budget', 'read').budget).toEqual(['update']);
  expect(empty.budget).toEqual([]); // unverändert
});

test('diffOverrides liefert nur echte Abweichungen von der Rolle', () => {
  const defaults = { ...empty, calendar: ['read', 'create'] } as PermissionMap;
  const desired = { ...defaults, calendar: ['read'], budget: ['read'] } as PermissionMap;
  expect(diffOverrides(defaults, desired)).toEqual([
    { area: 'calendar', action: 'create', allowed: false },
    { area: 'budget', action: 'read', allowed: true },
  ]);
  expect(diffOverrides(defaults, defaults)).toEqual([]);
});

test('validateNewUser meldet fehlende und ungültige Angaben', () => {
  const errors = validateNewUser({
    username: 'a',
    email: 'kein-at',
    first_name: ' ',
    last_name: 'Muster',
    role: 'child',
    password: 'kurz',
  });
  expect(Object.keys(errors).sort()).toEqual(['email', 'first_name', 'password', 'username']);
  expect(
    validateNewUser({
      username: 'mia.m',
      email: 'mia@example.de',
      first_name: 'Mia',
      last_name: 'Muster',
      role: 'child',
      password: 'lang-genug-1',
    }),
  ).toEqual({});
});
