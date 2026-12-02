import { colors, memberColor, memberColors } from '@saanmi/design-system';
import { FEATURE_AREAS, PERMISSION_ACTIONS, ROLE_LABELS } from '@saanmi/shared-types';
import {
  validateEmail,
  validatePassword,
  validatePlaceRadius,
  validateUsername,
} from '@saanmi/validation';

describe('@saanmi/shared-types', () => {
  test('Rollen und Rechte entsprechen dem Masterauftrag', () => {
    expect(Object.values(ROLE_LABELS)).toEqual(['Administrator', 'Erwachsener', 'Kind', 'Gast']);
    expect(PERMISSION_ACTIONS).toHaveLength(6);
    expect(FEATURE_AREAS).toContain('locator');
  });
});

describe('@saanmi/validation', () => {
  test('E-Mail', () => {
    expect(validateEmail('andreas@example.de').ok).toBe(true);
    expect(validateEmail('kein-at.de').ok).toBe(false);
    expect(validateEmail('   ').ok).toBe(false);
  });
  test('Benutzername', () => {
    expect(validateUsername('mia.s').ok).toBe(true);
    expect(validateUsername('a').ok).toBe(false);
    expect(validateUsername('mit leerzeichen').ok).toBe(false);
  });
  test('Passwort', () => {
    expect(validatePassword('lang-genug-123').ok).toBe(true);
    expect(validatePassword('kurz').ok).toBe(false);
    expect(validatePassword('x'.repeat(129)).ok).toBe(false);
  });
  test('Radius eines Favoritenorts', () => {
    expect(validatePlaceRadius(100).ok).toBe(true);
    expect(validatePlaceRadius(10).ok).toBe(false);
    expect(validatePlaceRadius(Number.NaN).ok).toBe(false);
  });
});

describe('@saanmi/design-system', () => {
  test('hell und dunkel haben dieselben Farbschlüssel', () => {
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
  });
  test('Mitgliedsfarben wiederholen sich zyklisch', () => {
    expect(memberColor(0)).toBe(memberColors[0]);
    expect(memberColor(memberColors.length)).toBe(memberColors[0]);
    expect(memberColor(-1)).toBe(memberColors[memberColors.length - 1]);
  });
});
