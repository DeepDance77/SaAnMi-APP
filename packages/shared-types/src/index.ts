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

/** Wirksame Rechte: Bereich -> erlaubte Aktionen */
export type PermissionMap = Record<FeatureArea, PermissionAction[]>;

/** WebSocket-Nachrichten (Protokoll 2: erste Client-Nachricht {type:'auth', token}) */
export type ServerMessage =
  | { type: 'welcome'; protocol: number; user_id: string }
  | { type: 'pong' }
  | { type: 'error'; detail: string };

// ---------------------------------------------------------------- Phase 2

export type ThemePreference = 'system' | 'light' | 'dark';

export const DASHBOARD_WIDGETS = [
  'family',
  'calendar',
  'tasks',
  'shopping',
  'messages',
  'reminders',
  'notifications',
  'locator',
] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number];

export interface UserSettings {
  theme: ThemePreference;
  /** Sichtbare Dashboard-Kacheln in Reihenfolge; null = Standardauswahl */
  dashboard_widgets?: DashboardWidget[] | null;
}

export interface NotificationSettings {
  messages: boolean;
  calendar: boolean;
  tasks: boolean;
  shopping: boolean;
  documents: boolean;
  gallery: boolean;
  trips: boolean;
  locator_arrivals: boolean;
  locator_departures: boolean;
}

export const NOTIFICATION_LABELS: Record<keyof NotificationSettings, string> = {
  messages: 'Neue Nachrichten',
  calendar: 'Termine und Terminerinnerungen',
  tasks: 'Aufgaben',
  shopping: 'Einkaufslisten',
  documents: 'Neue Dokumente',
  gallery: 'Neue Fotos',
  trips: 'Urlaubsänderungen',
  locator_arrivals: 'Ankunft an Favoritenorten',
  locator_departures: 'Abfahrt von Favoritenorten',
};

/** Was jedes Familienmitglied mit Leserecht über andere sieht (ohne E-Mail). */
export interface UserPublic {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  display_name: string;
  role: Role;
  is_active: boolean;
  has_avatar: boolean;
  avatar_version: number | null;
}

export interface UserMe extends UserPublic {
  email: string;
  settings: UserSettings;
  notification_settings: NotificationSettings;
  permissions: PermissionMap;
  last_login_at: string | null;
}

export interface UserAdmin extends UserPublic {
  email: string;
  created_at: string;
  last_login_at: string | null;
  locked_until: string | null;
  failed_login_count: number;
}

export interface UserCreateInput {
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  role: Role;
  password: string;
}

export type UserUpdateInput = Partial<
  Pick<UserAdmin, 'username' | 'email' | 'first_name' | 'last_name' | 'role' | 'is_active'>
>;

export interface PermissionOverride {
  area: FeatureArea;
  action: PermissionAction;
  allowed: boolean;
}

export interface PermissionsView {
  role: Role;
  defaults: PermissionMap;
  overrides: PermissionOverride[];
  effective: PermissionMap;
}

export interface SessionView {
  id: string;
  client_type: 'web' | 'native';
  device_name: string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  last_used_at: string;
  current: boolean;
}

export interface TokenResponse {
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
  refresh_token: string | null;
  user: UserMe;
}
