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
  'board',
  'meals',
  'budget',
  'trips',
  'wishlists',
] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number];

export interface UserSettings {
  theme: ThemePreference;
  /** Sichtbare Dashboard-Kacheln in Reihenfolge; null = Standardauswahl */
  dashboard_widgets?: DashboardWidget[] | null;
  /** Live-Chat: anderen zeigen, wann ich online bin (Standard: ja) */
  show_online?: boolean;
}

export interface NotificationSettings {
  messages: boolean;
  calendar: boolean;
  tasks: boolean;
  shopping: boolean;
  documents: boolean;
  gallery: boolean;
  trips: boolean;
  board: boolean;
  budget: boolean;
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
  board: 'Pinnwand',
  budget: 'Budgetgrenzen (ohne Beträge)',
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

// ---------------------------------------------------------------- Phase 4

export const EVENT_CATEGORIES = ['appointment', 'birthday', 'school_holiday', 'vacation', 'other'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  appointment: 'Termin',
  birthday: 'Geburtstag',
  school_holiday: 'Ferien',
  vacation: 'Urlaub',
  other: 'Sonstiges',
};

export interface CalendarEvent {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  category: EventCategory;
  is_private: boolean;
  recurrence: string | null;
  exdates: string[];
  participant_ids: string[];
  reminder_minutes: number[];
  created_by: string | null;
}

export type CalendarEventInput = Omit<CalendarEvent, 'id' | 'exdates' | 'created_by'>;

export interface CalendarOccurrence {
  event_id: string;
  title: string;
  location: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  category: EventCategory;
  is_private: boolean;
  recurring: boolean;
  participant_ids: string[];
}

export type TaskPriority = 'low' | 'normal' | 'high';
export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Niedrig',
  normal: 'Normal',
  high: 'Hoch',
};

export interface Task {
  id: string;
  title: string;
  description: string | null;
  due_at: string | null;
  priority: TaskPriority;
  status: 'open' | 'done';
  recurrence: string | null;
  assignee_ids: string[];
  reminder_minutes: number[];
  created_by: string | null;
  completed_at: string | null;
  completed_by: string | null;
  overdue: boolean;
}

export type TaskInput = Pick<
  Task,
  'title' | 'description' | 'due_at' | 'priority' | 'recurrence' | 'assignee_ids' | 'reminder_minutes'
>;

/** Ehrlicher Push-Status einer Benachrichtigung (siehe docs/API.md). */
export type PushStatus =
  | 'none'
  | 'disabled'
  | 'pending'
  | 'sent_to_provider'
  | 'delivered_to_provider'
  | 'failed';

export const PUSH_STATUS_LABELS: Record<PushStatus, string> = {
  none: 'Nur in der App (kein Gerät für Push registriert)',
  disabled: 'Nur in der App (Push für diese Art abgeschaltet)',
  pending: 'Push wird gesendet …',
  sent_to_provider: 'Push an den Push-Dienst übergeben',
  delivered_to_provider: 'Push an Apple/Google weitergeleitet',
  failed: 'Push fehlgeschlagen',
};

export interface AppNotification {
  id: string;
  type: string;
  category: string;
  title: string;
  body: string | null;
  data: { kind?: 'event' | 'task' | 'message' | 'shopping' | 'locator' | 'trip' | 'document' | 'gallery' | 'board' | 'budget'; post_id?: string; book_id?: string; month?: string; trip_id?: string; document_id?: string; album_id?: string; photo_id?: string; event_id?: string; task_id?: string; conversation_id?: string; [k: string]: unknown };
  created_at: string;
  read_at: string | null;
  push: { status: PushStatus; devices: number; counts: Record<string, number> };
}

/** Wiederholungen, die die Oberfläche anbietet (Backend versteht mehr, siehe RFC 5545). */
export const RECURRENCE_OPTIONS: { value: string | null; label: string }[] = [
  { value: null, label: 'Einmalig' },
  { value: 'FREQ=DAILY', label: 'Täglich' },
  { value: 'FREQ=WEEKLY', label: 'Wöchentlich' },
  { value: 'FREQ=WEEKLY;INTERVAL=2', label: 'Alle 2 Wochen' },
  { value: 'FREQ=MONTHLY', label: 'Monatlich' },
  { value: 'FREQ=YEARLY', label: 'Jährlich' },
];

export const REMINDER_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'Zum Termin' },
  { minutes: 15, label: '15 Min. vorher' },
  { minutes: 60, label: '1 Std. vorher' },
  { minutes: 1440, label: '1 Tag vorher' },
  { minutes: 10080, label: '1 Woche vorher' },
];

// ---------------------------------------------------------------- Phase 5

export interface Store {
  id: string;
  name: string;
  sort_order: number;
  favorite: boolean;
}

export interface ShoppingItem {
  id: string;
  list_id: string;
  name: string;
  quantity: string | null;
  note: string | null;
  category: string | null;
  store_id: string | null;
  checked: boolean;
  checked_at: string | null;
  checked_by: string | null;
  created_by: string | null;
}

/** Früher eingetragener Artikel zum schnellen erneuten Hinzufügen (0.17.0) */
export interface ShoppingSuggestion {
  id: string;
  name: string;
  quantity: string | null;
  store_id: string | null;
  use_count: number;
  last_used_at: string;
}

/** Einkaufs-Erinnerung (0.17.0); Empfänger bekommen eine Meldung mit den offenen Artikeln */
export interface ShoppingReminder {
  id: string;
  remind_at: string;
  recipient_ids: string[];
  created_by: string | null;
}

export interface ShoppingListSummary {
  id: string;
  name: string;
  store_id: string | null;
  open_items: number;
  checked_items: number;
  updated_at: string;
}

export interface ShoppingListDetail extends ShoppingListSummary {
  items: ShoppingItem[];
}

export interface Conversation {
  id: string;
  title: string | null;
  is_group: boolean;
  members: { user_id: string; last_read_at: string | null }[];
  last_message_at: string | null;
  last_message_preview: string | null;
  unread: number;
}

export interface MessageAttachment {
  id: string;
  kind: 'image' | 'file';
  original_name: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  body: string | null;
  created_at: string;
  /** Ab hier verschwindet die Nachricht (seit 0.13.0: nach 72 Stunden) */
  expires_at?: string;
  attachments: MessageAttachment[];
  read_by: string[];
}

/** Online-Status eines Familienmitglieds (GET /presence, Ereignis „presence“) */
export interface PresenceEntry {
  user_id: string;
  online: boolean;
  last_seen_at: string | null;
}

/** Echtzeit-Ereignisse über den WebSocket (ohne Inhalte – der Client lädt nach). */
export type RealtimeEvent =
  | { type: 'shopping'; list_id: string; action: string; by?: string }
  | { type: 'message'; conversation_id: string; message_id: string }
  | { type: 'read'; conversation_id: string; user_id: string }
  | { type: 'location'; user_id: string }
  | { type: 'notification' }
  | { type: 'trip'; trip_id: string }
  | { type: 'document'; document_id: string }
  | { type: 'gallery'; album_id: string }
  | { type: 'wishlist'; wishlist_id: string }
  | { type: 'meals' }
  | { type: 'board'; post_id: string }
  | { type: 'budget'; book_id: string }
  | { type: 'family_logo' }
  | { type: 'presence'; user_id: string; online: boolean; last_seen_at: string | null }
  | { type: 'typing'; conversation_id: string; user_id: string };

// ------------------------------------------------------------ Phase 6: Family Locator

export type SharingStatus = 'on' | 'paused' | 'off';
export type LocationSource = 'gps' | 'network' | 'browser' | 'simulated';
export type PlaceCategory =
  | 'home'
  | 'work'
  | 'school'
  | 'kindergarten'
  | 'sports'
  | 'gym'
  | 'friends'
  | 'family'
  | 'other';

export const PLACE_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  home: 'Zuhause',
  work: 'Arbeitsstelle',
  school: 'Schule',
  kindergarten: 'Kindergarten',
  sports: 'Sportverein',
  gym: 'Fitnessstudio',
  friends: 'Freunde',
  family: 'Familie',
  other: 'Sonstiger Ort',
};

export interface LocationSettingsOut {
  user_id: string;
  sharing: SharingStatus;
  paused_until: string | null;
  sharing_until: string | null;
  sharing_since: string | null;
  visibility: 'family' | 'selected';
  viewers: { user_id: string; expires_at: string | null }[];
  history_enabled: boolean;
  history_retention_days: number;
  share_battery: boolean;
  consent_required: boolean;
  guardian_consent_at: string | null;
}

export interface MemberLocation {
  latitude: number;
  longitude: number;
  accuracy_m: number;
  motion: 'moving' | 'stationary' | 'unknown';
  source: LocationSource;
  simulated: boolean;
  recorded_at: string;
  received_at: string;
  age_seconds: number;
  stale: boolean;
  battery_level: number | null;
  battery_charging: boolean | null;
}

export interface FamilyMemberLocation {
  user_id: string;
  /** on/paused/off: eigener Zustand (bzw. Kinder für Eltern); sonst not_shared */
  status: SharingStatus | 'not_shared';
  location: MemberLocation | null;
  at_place: string | null;
}

export interface PlaceRuleOut {
  user_id: string;
  notify_arrival: boolean;
  notify_departure: boolean;
  arrival_recipient_ids: string[];
  departure_recipient_ids: string[];
  quiet_start: string | null;
  quiet_end: string | null;
  state: 'inside' | 'outside' | 'unknown';
  /** iPhone-Kurzbefehl eingerichtet (kostenlose Ankunft/Abfahrt ohne App Store) */
  has_shortcut: boolean;
}

export interface ShortcutLinks {
  arrive_path: string;
  leave_path: string;
}

export interface FamilyPlaceOut {
  id: string;
  name: string;
  category: PlaceCategory;
  address: string | null;
  latitude: number;
  longitude: number;
  radius_m: number;
  active: boolean;
  created_by: string | null;
  can_edit: boolean;
  rules: PlaceRuleOut[];
}

export interface GeofenceEventOut {
  id: string;
  user_id: string;
  place_id: string;
  place_name: string;
  kind: 'arrival' | 'departure';
  occurred_at: string;
  detected_at: string;
  simulated: boolean;
  text: string;
  details: Record<string, unknown>;
  notification_status: string | null;
}

export interface GeocodeResult {
  label: string;
  latitude: number;
  longitude: number;
}

export interface LocationPointIn {
  latitude: number;
  longitude: number;
  accuracy_m: number;
  recorded_at: string;
  source: LocationSource;
  mocked?: boolean;
  speed_mps?: number | null;
  heading?: number | null;
  battery_level?: number | null;
  battery_charging?: boolean | null;
  os_trigger?: 'enter' | 'exit' | null;
  os_trigger_place_id?: string | null;
}

// ------------------------------------------------------------ Phase 7: Urlaub, Dokumente, Galerie

export const TRIP_REMINDER_DAYS = [0, 1, 3, 7, 14] as const;

export interface PackingItemOut {
  id: string;
  title: string;
  assignee_id: string | null;
  packed: boolean;
  packed_by: string | null;
}

export interface TripOut {
  id: string;
  title: string;
  destination: string | null;
  start_date: string; // YYYY-MM-DD
  end_date: string;
  notes: string | null;
  accommodation_name: string | null;
  accommodation_address: string | null;
  accommodation_notes: string | null;
  outbound_at: string | null;
  outbound_notes: string | null;
  return_at: string | null;
  return_notes: string | null;
  reminder_days: number;
  participant_ids: string[];
  created_by: string | null;
  calendar_event_id: string | null;
  can_edit: boolean;
  packing_total: number;
  packing_open: number;
}

export interface TripDetail extends TripOut {
  packing: PackingItemOut[];
  documents: { id: string; title: string; category: DocumentCategory; mime_type: string }[];
  albums: { id: string; title: string; photo_count: number }[];
}

export type DocumentCategory =
  | 'identity'
  | 'insurance'
  | 'contract'
  | 'health'
  | 'school'
  | 'finance'
  | 'home'
  | 'vehicle'
  | 'travel'
  | 'other';

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  identity: 'Ausweise',
  insurance: 'Versicherungen',
  contract: 'Verträge',
  health: 'Gesundheit',
  school: 'Schule',
  finance: 'Finanzen',
  home: 'Wohnen',
  vehicle: 'Fahrzeuge',
  travel: 'Reisen',
  other: 'Sonstiges',
};

export interface DocumentOut {
  id: string;
  title: string;
  category: DocumentCategory;
  note: string | null;
  visibility: 'private' | 'family';
  owner_id: string;
  person_ids: string[];
  /** nur für den Eigentümer gefüllt */
  share_ids: string[];
  trip_id: string | null;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  has_thumb: boolean;
  created_at: string;
  updated_at: string | null;
  can_edit: boolean;
}

export interface AlbumOut {
  id: string;
  title: string;
  description: string | null;
  visibility: 'family' | 'members';
  member_ids: string[];
  trip_id: string | null;
  created_by: string | null;
  photo_count: number;
  cover_photo_id: string | null;
  can_edit: boolean;
  created_at: string;
}

export interface PhotoOut {
  id: string;
  album_id: string;
  uploaded_by: string | null;
  width: number;
  height: number;
  size_bytes: number;
  caption: string | null;
  taken_at: string | null;
  created_at: string;
  person_ids: string[];
  favorite: boolean;
  comment_count: number;
  can_edit: boolean;
}

export interface PhotoComment {
  id: string;
  user_id: string | null;
  body: string;
  created_at: string;
}

export interface PhotoDetail extends PhotoOut {
  comments: PhotoComment[];
}

// ------------------------------------------------ Phase 8: Wunschlisten, Rezepte, Pinnwand

export type WishlistVisibility = 'family' | 'selected' | 'private';

export interface WishItemOut {
  id: string;
  title: string;
  description: string | null;
  url: string | null;
  price_cents: number | null;
  /** 1 = sehr wichtig, 2 = normal, 3 = nice to have */
  priority: 1 | 2 | 3;
  status: 'open' | 'done';
  has_image: boolean;
  /** null: Die beschenkte Person darf es nicht wissen (Überraschung). */
  reserved: boolean | null;
  reserved_by: string | null;
  reserved_by_me: boolean;
  created_by: string | null;
  can_edit: boolean;
}

export interface WishlistOut {
  id: string;
  title: string;
  description: string | null;
  kind: 'personal' | 'shared';
  visibility: WishlistVisibility;
  owner_id: string;
  /** nur für den Eigentümer gefüllt */
  share_ids: string[];
  item_count: number;
  open_count: number;
  can_edit: boolean;
  can_add: boolean;
  created_at: string;
}

export interface WishlistDetail extends WishlistOut {
  items: WishItemOut[];
}

export const WISH_PRIORITY_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Sehr wichtig',
  2: 'Normal',
  3: 'Wäre schön',
};

export interface IngredientOut {
  id: string;
  name: string;
  amount: number | null;
  unit: string | null;
  note: string | null;
}

export interface RecipeOut {
  id: string;
  title: string;
  description: string | null;
  servings: number;
  prep_minutes: number | null;
  has_image: boolean;
  favorite: boolean;
  ingredient_count: number;
  created_by: string | null;
}

export interface RecipeDetail extends RecipeOut {
  instructions: string | null;
  source_url: string | null;
  ingredients: IngredientOut[];
}

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEAL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Frühstück',
  lunch: 'Mittagessen',
  dinner: 'Abendessen',
  snack: 'Snack',
};

export interface MealPlanEntry {
  id: string;
  /** JJJJ-MM-TT */
  day: string;
  slot: MealSlot;
  recipe_id: string | null;
  title: string;
  servings: number;
  note: string | null;
}

export interface ToShoppingResult {
  added: number;
  items: string[];
}

export type BoardKind = 'info' | 'important' | 'announcement';
export const BOARD_KIND_LABELS: Record<BoardKind, string> = {
  info: 'Info',
  important: 'Wichtig',
  announcement: 'Ankündigung',
};

export interface BoardPostOut {
  id: string;
  author_id: string | null;
  kind: BoardKind;
  title: string | null;
  body: string;
  pinned: boolean;
  expires_at: string | null;
  expired: boolean;
  has_image: boolean;
  comment_count: number;
  created_at: string;
  updated_at: string | null;
  can_edit: boolean;
  can_pin: boolean;
}

export interface BoardComment {
  id: string;
  user_id: string | null;
  body: string;
  created_at: string;
  can_delete: boolean;
}

export interface BoardPostDetail extends BoardPostOut {
  comments: BoardComment[];
}

// ------------------------------------------------------------ Phase 9: Haushaltsbudget

export type BudgetRole = 'viewer' | 'editor' | 'owner';
export const BUDGET_ROLE_LABELS: Record<BudgetRole, string> = {
  viewer: 'Ansehen',
  editor: 'Buchen',
  owner: 'Verwalten',
};

export interface BudgetMember {
  user_id: string;
  role: BudgetRole;
  /** false: Person hat kein Bereichsrecht „Budget“ und sieht das Buch trotzdem nicht */
  has_access: boolean;
}

export interface BudgetBook {
  id: string;
  name: string;
  my_role: BudgetRole;
  members: BudgetMember[];
  created_at: string;
}

export type BudgetKind = 'income' | 'expense';
export type BudgetEntryKind = BudgetKind | 'settlement';

export interface BudgetCategory {
  id: string;
  kind: BudgetKind;
  name: string;
  color: string;
  monthly_limit_cents: number | null;
  archived: boolean;
  position: number;
}

export interface BudgetEntry {
  id: string;
  kind: BudgetEntryKind;
  amount_cents: number;
  category_id: string | null;
  /** JJJJ-MM-TT */
  booked_on: string;
  note: string | null;
  paid_by: string | null;
  share_ids: string[];
  recurring: boolean;
  created_by: string | null;
}

export interface BudgetRecurring {
  id: string;
  kind: BudgetKind;
  amount_cents: number;
  category_id: string | null;
  note: string;
  paid_by: string | null;
  day_of_month: number;
  start_on: string;
  end_on: string | null;
  active: boolean;
  last_booked_month: string | null;
}

export interface BudgetCategorySummary {
  id: string | null;
  name: string;
  kind: BudgetKind;
  color: string;
  total_cents: number;
  monthly_limit_cents: number | null;
  percent: number | null;
}

export interface BudgetSummary {
  /** JJJJ-MM */
  month: string;
  income_cents: number;
  expense_cents: number;
  balance_cents: number;
  categories: BudgetCategorySummary[];
  paid_by: { user_id: string; paid_cents: number }[];
  /** positiv = andere schulden dieser Person Geld */
  balances: { user_id: string; balance_cents: number }[];
  suggestions: { from_user: string; to_user: string; amount_cents: number }[];
}

export interface BudgetTrendPoint {
  month: string;
  income_cents: number;
  expense_cents: number;
}

// ------------------------------------------------------------ 0.11.0: Familienlogo

export interface FamilyLogoInfo {
  has_logo: boolean;
  /** Eigener Text oder die Vornamen der Familie (ohne Gäste) */
  caption: string;
  custom_caption: string | null;
  updated_at: string | null;
}
