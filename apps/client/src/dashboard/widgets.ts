import type { FeatureArea, PermissionAction } from '@saanmi/shared-types';
import { DASHBOARD_WIDGETS } from '@saanmi/shared-types';

import type { IconName } from '@/components/ui';

/** Seit 0.12.0 nicht mehr in der App (Familienkarte entfernt); bleibt im Backend gültig. */
type RetiredWidget = 'locator';
export type WidgetId = Exclude<(typeof DASHBOARD_WIDGETS)[number], RetiredWidget>;

/** Kachel-IDs (Teilmenge der Prüfung im Backend, UserSettings.dashboard_widgets). */
export const WIDGET_IDS: readonly WidgetId[] = DASHBOARD_WIDGETS.filter(
  (id): id is WidgetId => id !== 'locator',
);

export interface WidgetDef {
  id: WidgetId;
  title: string;
  icon: IconName;
  /** Benötigtes Recht, damit die Kachel angeboten wird */
  area: FeatureArea;
  /** Phase, in der der Inhalt freigeschaltet wird (null = schon verfügbar) */
  availableFrom: number | null;
}

export const WIDGETS: Record<WidgetId, WidgetDef> = {
  family: { id: 'family', title: 'Familie', icon: 'people', area: 'users', availableFrom: null },
  calendar: { id: 'calendar', title: 'Nächste Termine', icon: 'calendar', area: 'calendar', availableFrom: null },
  tasks: { id: 'tasks', title: 'Meine Aufgaben', icon: 'checkbox', area: 'tasks', availableFrom: null },
  shopping: { id: 'shopping', title: 'Einkaufslisten', icon: 'cart', area: 'shopping', availableFrom: null },
  messages: { id: 'messages', title: 'Nachrichten', icon: 'chatbubbles', area: 'messages', availableFrom: null },
  reminders: { id: 'reminders', title: 'Bald fällig', icon: 'alarm', area: 'tasks', availableFrom: null },
  notifications: {
    id: 'notifications',
    title: 'Benachrichtigungen',
    icon: 'notifications',
    area: 'dashboard',
    availableFrom: null,
  },
  board: { id: 'board', title: 'Pinnwand', icon: 'clipboard', area: 'board', availableFrom: null },
  meals: { id: 'meals', title: 'Essensplan', icon: 'restaurant', area: 'meals', availableFrom: null },
  budget: { id: 'budget', title: 'Haushaltsbudget', icon: 'wallet', area: 'budget', availableFrom: null },
};

/** Standardauswahl, solange der Benutzer nichts angepasst hat. */
export const DEFAULT_WIDGETS: WidgetId[] = [...WIDGET_IDS];

type Can = (area: FeatureArea, action: PermissionAction) => boolean;

/** Kacheln, die der Benutzer überhaupt sehen darf (Anzeige – Prüfung erfolgt im Backend). */
export function allowedWidgets(can: Can): WidgetId[] {
  return WIDGET_IDS.filter((id) => can(WIDGETS[id].area, 'read'));
}

/** Sichtbare Kacheln in gewünschter Reihenfolge, gefiltert nach Berechtigung. */
export function visibleWidgets(saved: string[] | null | undefined, can: Can): WidgetId[] {
  const allowed = new Set(allowedWidgets(can));
  const order = (saved ?? DEFAULT_WIDGETS).filter((id): id is WidgetId =>
    (WIDGET_IDS as readonly string[]).includes(id),
  );
  return order.filter((id) => allowed.has(id));
}

/** Verschiebt eine Kachel um eine Position (unveränderlich). */
export function move(list: WidgetId[], id: WidgetId, delta: -1 | 1): WidgetId[] {
  const i = list.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
