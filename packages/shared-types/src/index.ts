/**
 * Gemeinsame Typen für Client (Web/iOS/Android) und – als Spiegel – für das Backend.
 * Die Backend-Schemas (Pydantic) sind die maßgebliche Quelle; diese Typen müssen
 * dazu passen. Ab Phase 2 werden sie aus der OpenAPI-Beschreibung abgeglichen.
 */

/** Antwort von GET /api/v1/health */
export interface HealthResponse {
  status: 'ok';
  app: string;
  version: string;
  environment: 'development' | 'test' | 'production';
  time: string;
}

/** Antwort von GET /api/v1/health/ready */
export interface ReadinessResponse {
  status: 'ok' | 'unavailable';
  database: 'ok' | 'unavailable';
  postgis: string | null;
}

/** Rollen laut Masterauftrag (Abschnitt 7). Umsetzung in Phase 2. */
export const ROLES = ['admin', 'adult', 'child', 'guest'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  adult: 'Erwachsener',
  child: 'Kind',
  guest: 'Gast',
};

/** Rechte je Funktionsbereich (Abschnitt 7). Geprüft wird IMMER im Backend. */
export const PERMISSION_ACTIONS = ['read', 'create', 'update', 'delete', 'share', 'manage'] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const PERMISSION_ACTION_LABELS: Record<PermissionAction, string> = {
  read: 'Lesen',
  create: 'Erstellen',
  update: 'Bearbeiten',
  delete: 'Löschen',
  share: 'Freigeben',
  manage: 'Verwalten',
};

/** Funktionsbereiche = Module der SaAnMi APP (Abschnitte 9 und 10). */
export const FEATURE_AREAS = [
  'dashboard',
  'calendar',
  'shopping',
  'messages',
  'trips',
  'tasks',
  'documents',
  'gallery',
  'wishlists',
  'meals',
  'board',
  'budget',
  'locator',
  'users',
] as const;
export type FeatureArea = (typeof FEATURE_AREAS)[number];

export const FEATURE_AREA_LABELS: Record<FeatureArea, string> = {
  dashboard: 'Familien-Dashboard',
  calendar: 'Familienkalender',
  shopping: 'Einkaufsmanager',
  messages: 'Familiennachrichten',
  trips: 'Urlaubsplaner',
  tasks: 'Aufgaben und Erinnerungen',
  documents: 'Dokumentenverwaltung',
  gallery: 'Familiengalerie',
  wishlists: 'Wunschlisten',
  meals: 'Essensplan und Rezepte',
  board: 'Familien-Pinnwand',
  budget: 'Haushaltsbudget',
  locator: 'SaAnMi Family Locator',
  users: 'Benutzerverwaltung',
};

/** WebSocket-Nachrichten (Protokoll 1, Phase 1: nur welcome/pong/error) */
export type ServerMessage =
  | { type: 'welcome'; protocol: number }
  | { type: 'pong' }
  | { type: 'error'; detail: string };
