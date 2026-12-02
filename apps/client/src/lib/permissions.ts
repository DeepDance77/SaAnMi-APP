import type {
  FeatureArea,
  PermissionAction,
  PermissionMap,
  PermissionOverride,
} from '@saanmi/shared-types';
import { FEATURE_AREAS, PERMISSION_ACTIONS } from '@saanmi/shared-types';

/**
 * Berechnet aus gewünschten wirksamen Rechten die minimalen Abweichungen
 * von den Standardrechten der Rolle (so speichert sie auch das Backend).
 */
export function diffOverrides(defaults: PermissionMap, desired: PermissionMap): PermissionOverride[] {
  const result: PermissionOverride[] = [];
  for (const area of FEATURE_AREAS) {
    for (const action of PERMISSION_ACTIONS) {
      const byDefault = defaults[area]?.includes(action) ?? false;
      const want = desired[area]?.includes(action) ?? false;
      if (byDefault !== want) result.push({ area, action, allowed: want });
    }
  }
  return result;
}

/** Schaltet ein einzelnes Recht in einer Rechte-Tabelle um (unveränderlich). */
export function toggle(map: PermissionMap, area: FeatureArea, action: PermissionAction): PermissionMap {
  const current = new Set(map[area] ?? []);
  if (current.has(action)) current.delete(action);
  else current.add(action);
  return { ...map, [area]: PERMISSION_ACTIONS.filter((a) => current.has(a)) };
}
