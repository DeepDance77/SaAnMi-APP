import type { FeatureArea, PermissionAction } from '@saanmi/shared-types';

import type { IconName } from '@/components/ui';

type Can = (area: FeatureArea, action: PermissionAction) => boolean;

export interface MenuEntry {
  title: string;
  icon: IconName;
  href: string;
  allowed: (can: Can) => boolean;
}

/** Alle Bereiche der App in Menü-Reihenfolge (Seitenmenü am Handy, „Mehr“). */
export const MENU: MenuEntry[] = [
  { title: 'Start', icon: 'home', href: '/', allowed: () => true },
  { title: 'Kalender', icon: 'calendar', href: '/calendar', allowed: (can) => can('calendar', 'read') },
  { title: 'Aufgaben', icon: 'checkbox', href: '/tasks', allowed: (can) => can('tasks', 'read') },
  { title: 'Einkauf', icon: 'cart', href: '/shopping', allowed: (can) => can('shopping', 'read') },
  { title: 'Nachrichten', icon: 'chatbubbles', href: '/messages', allowed: (can) => can('messages', 'read') },
  { title: 'Urlaub', icon: 'airplane', href: '/trips', allowed: (can) => can('trips', 'read') },
  { title: 'Dokumente', icon: 'folder', href: '/documents', allowed: (can) => can('documents', 'read') },
  { title: 'Galerie', icon: 'images', href: '/gallery', allowed: (can) => can('gallery', 'read') },
  { title: 'Pinnwand', icon: 'clipboard', href: '/board', allowed: (can) => can('board', 'read') },
  { title: 'Essensplan und Rezepte', icon: 'restaurant', href: '/meals', allowed: (can) => can('meals', 'read') },
  { title: 'Haushaltsbudget', icon: 'wallet', href: '/budget', allowed: (can) => can('budget', 'read') },
  { title: 'Wunschlisten', icon: 'gift', href: '/wishlists', allowed: (can) => can('wishlists', 'read') },
  { title: 'Familienkarte', icon: 'map', href: '/locator', allowed: (can) => can('locator', 'read') },
  { title: 'Familie', icon: 'people', href: '/family', allowed: (can) => can('users', 'read') },
  { title: 'Benachrichtigungen', icon: 'notifications', href: '/notifications', allowed: () => true },
  { title: 'Einstellungen', icon: 'settings', href: '/settings', allowed: () => true },
  { title: 'Benutzerverwaltung', icon: 'shield-checkmark', href: '/admin/users', allowed: (can) => can('users', 'manage') },
];

export function menuFor(can: Can): MenuEntry[] {
  return MENU.filter((m) => m.allowed(can));
}

/** Ist der Menüpunkt für die aktuelle Seite aktiv? („/“ nur exakt, sonst auch Unterseiten) */
export function isActive(href: string, pathname: string): boolean {
  if (href === '/') return pathname === '/' || pathname === '';
  return pathname === href || pathname.startsWith(`${href}/`);
}
