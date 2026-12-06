import type { FeatureArea, PermissionAction } from '@saanmi/shared-types';
import { DASHBOARD_WIDGETS } from '@saanmi/shared-types';

import type { IconName } from '@/components/ui';

/** Nicht mehr in der App (0.12.0 Familienkarte, 0.14.0 Budget); bleiben im Backend gültig. */
type RetiredWidget = 'locator' | 'budget';
export type WidgetId = Exclude<(typeof DASHBOARD_WIDGETS)[number], RetiredWidget>;

/** Kachel-IDs (Teilmenge der Prüfung im Backend, UserSettings.dashboard_widgets). */
export const WIDGET_IDS: readonly WidgetId[] = DASHBOARD_WIDGETS.filter(
  (id): id is WidgetId => id !== 'locator' && id !== 'budget',
);

export interface WidgetDef {
  id: WidgetId;
  title: string;
  icon: IconName;
  /** Benötigtes Recht, damit die Kachel angeboten wird */
  area: FeatureArea;
  /** Bereich, der beim Antippen der Kachel geöffnet wird */
  href: string;
}

export const WIDGETS: Record<WidgetId, WidgetDef> = {
  family: { id: 'family', title: 'Familie', icon: 'people', area: 'users', href: '/family' },
  calendar: { id: 'calendar', title: 'Nächste Termine', icon: 'calendar', area: 'calendar', href: '/calendar' },
  tasks: { id: 'tasks', title: 'Meine Aufgaben', icon: 'checkbox', area: 'tasks', href: '/tasks' },
  shopping: { id: 'shopping', title: 'Einkaufslisten', icon: 'cart', area: 'shopping', href: '/shopping' },
  messages: { id: 'messages', title: 'Nachrichten', icon: 'chatbubbles', area: 'messages', href: '/messages' },
  reminders: { id: 'reminders', title: 'Bald fällig', icon: 'alarm', area: 'tasks', href: '/tasks' },
  notifications: {
    id: 'notifications',
    title: 'Benachrichtigungen',
    icon: 'notifications',
    area: 'dashboard',
    href: '/notifications',
  },
  trips: { id: 'trips', title: 'Urlaub', icon: 'airplane', area: 'trips', href: '/trips' },
  board: { id: 'board', title: 'Pinnwand', icon: 'clipboard', area: 'board', href: '/board' },
  meals: { id: 'meals', title: 'Essensplan', icon: 'restaurant', area: 'meals', href: '/meals' },
  wishlists: { id: 'wishlists', title: 'Wunschlisten', icon: 'gift', area: 'wishlists', href: '/wishlists' },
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
  const order = (saved ?? DEFAULT_WIDGETS).filter((id): id is WidgetId => (WIDGET_IDS as readonly string[]).includes(id));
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

/** Geladene Inhalte je Kachel; null = wird noch geladen. */
export interface WidgetCounts {
  family: number | null;
  upcoming: number | null;
  myTasks: number | null;
  dueSoon: number | null;
  notifications: number | null;
  shopping: number | null;
  conversations: number | null;
  board: number | null;
  meals: number | null;
  trips: number | null;
  wishlists: number | null;
}

const COUNT_KEY: Record<WidgetId, keyof WidgetCounts> = {
  family: 'family',
  calendar: 'upcoming',
  tasks: 'myTasks',
  reminders: 'dueSoon',
  notifications: 'notifications',
  shopping: 'shopping',
  messages: 'conversations',
  board: 'board',
  meals: 'meals',
  trips: 'trips',
  wishlists: 'wishlists',
};

/**
 * Hat die Kachel etwas zu zeigen? true/false, oder null solange noch geladen wird.
 * Leere Kacheln erscheinen nicht – erst, wenn in dem Bereich wirklich etwas los ist.
 */
export function hasContent(id: WidgetId, counts: WidgetCounts): boolean | null {
  const n = counts[COUNT_KEY[id]];
  return n === null ? null : n > 0;
}
