import { familyColor } from '@saanmi/design-system';
import type {
  AppNotification,
  BoardPostOut,
  CalendarOccurrence,
  Conversation,
  MealPlanEntry,
  ShoppingItem,
  Store,
  Task,
  TripOut,
  UserPublic,
  WishlistOut,
} from '@saanmi/shared-types';
import { MEAL_SLOT_LABELS, ROLE_LABELS } from '@saanmi/shared-types';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { PresenceAvatar } from '@/components/PresenceAvatar';
import { EmptyState, Icon } from '@/components/ui';
import { dayKey, timeText, WEEKDAYS_SHORT, berlinParts } from '@/lib/berlin';
import { useConversationTitle } from '@/lib/chat';
import { formatDateTime } from '@/lib/format';
import { useFamily } from '@/lib/family';
import { useThemeColors } from '@/theme/theme';

import type { WidgetCounts, WidgetId } from './widgets';
import { WIDGETS } from './widgets';

export interface DashboardData {
  family: UserPublic[] | null;
  upcoming: CalendarOccurrence[] | null;
  myTasks: Task[] | null;
  dueSoon: Task[] | null;
  notifications: AppNotification[] | null;
  /** Offene Artikel aller Listen (nach Geschäft sortiert) + Geschäfte für die Namen */
  shopping: { items: ShoppingItem[]; stores: Store[] } | null;
  conversations: Conversation[] | null;
  board: BoardPostOut[] | null;
  meals: MealPlanEntry[] | null;
  trips: TripOut[] | null;
  wishlists: WishlistOut[] | null;
}

/** Nur, was wirklich etwas zu sagen hat (Kachel erscheint erst dann). */
const openItems = (s: { items: ShoppingItem[] }) => s.items.filter((i) => !i.checked);
const withUnread = (l: Conversation[]) => l.filter((x) => x.unread > 0);
const upcomingTrips = (l: TripOut[]) =>
  l.filter((t) => t.end_date >= dayKey(new Date())).sort((a, b) => a.start_date.localeCompare(b.start_date));
const withWishes = (l: WishlistOut[]) => l.filter((w) => w.item_count > 0);

/** Anzahl anzeigbarer Einträge je Kachel (null = lädt noch) – Grundlage fürs Ausblenden leerer Kacheln. */
export function countsOf(d: DashboardData): WidgetCounts {
  const n = <T,>(l: T[] | null, f: (l: T[]) => T[] = (x) => x) => (l === null ? null : f(l).length);
  return {
    family: n(d.family),
    upcoming: n(d.upcoming),
    myTasks: n(d.myTasks),
    dueSoon: n(d.dueSoon),
    notifications: n(d.notifications),
    shopping: d.shopping === null ? null : openItems(d.shopping).length,
    conversations: n(d.conversations, withUnread),
    board: n(d.board),
    meals: n(d.meals),
    trips: n(d.trips, upcomingTrips),
    wishlists: n(d.wishlists, withWishes),
  };
}

/** "2026-12-24" → "24.12." */
function shortDate(day: string): string {
  const [, m, d] = day.split('-');
  return `${Number(d)}.${Number(m)}.`;
}

function dayLabel(iso: string): string {
  const today = dayKey(new Date());
  const tomorrow = dayKey(new Date(Date.now() + 86400000));
  const k = dayKey(iso);
  if (k === today) return 'Heute';
  if (k === tomorrow) return 'Morgen';
  const p = berlinParts(iso);
  return `${WEEKDAYS_SHORT[p.weekday]}, ${p.day}.${p.month}.`;
}

function Row({ children, onPress, label }: { children: ReactNode; onPress: () => void; label: string }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} className="flex-row items-center gap-2 py-1">
      {children}
    </Pressable>
  );
}

function Loading() {
  return <EmptyState icon="hourglass-outline" text="Wird geladen …" />;
}

function FamilyContent({ family }: { family: UserPublic[] | null }) {
  if (!family) return <Loading />;
  return (
    <View className="flex-row flex-wrap gap-4">
      {family.map((m) => (
        <View key={m.id} className="w-16 items-center gap-1">
          <PresenceAvatar user={m} size={44} />
          <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
            {m.first_name}
          </Text>
          <Text numberOfLines={1} className="text-xs text-light-textMuted dark:text-dark-textMuted">
            {ROLE_LABELS[m.role]}
          </Text>
        </View>
      ))}
    </View>
  );
}

function CalendarContent({ items }: { items: CalendarOccurrence[] | null }) {
  const { colorOf } = useFamily();
  if (!items) return <Loading />;
  if (!items.length) return <EmptyState icon="calendar-clear-outline" text="Keine Termine in den nächsten 14 Tagen." />;
  return (
    <View>
      {items.slice(0, 5).map((o) => (
        <Row
          key={`${o.event_id}-${o.start_at}`}
          label={o.title}
          onPress={() => router.push({ pathname: '/calendar/edit', params: { id: o.event_id, occ: o.start_at } })}
        >
          <View
            style={{
              width: 4,
              height: 28,
              borderRadius: 2,
              backgroundColor: o.participant_ids[0] ? colorOf(o.participant_ids[0]) : familyColor,
            }}
          />
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
              {o.title}
            </Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
              {dayLabel(o.start_at)}
              {o.all_day ? '' : ` · ${timeText(o.start_at)}`}
            </Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function TaskContent({ items, emptyText }: { items: Task[] | null; emptyText: string }) {
  const { c } = useThemeColors();
  if (!items) return <Loading />;
  if (!items.length) return <EmptyState icon="checkmark-done-outline" text={emptyText} />;
  return (
    <View>
      {items.slice(0, 5).map((t) => (
        <Row key={t.id} label={t.title} onPress={() => router.push({ pathname: '/tasks/edit', params: { id: t.id } })}>
          <Icon
            name={t.priority === 'high' ? 'alert-circle' : 'ellipse-outline'}
            size={18}
            color={t.priority === 'high' ? c.warning : c.textMuted}
          />
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
              {t.title}
            </Text>
            {t.due_at ? (
              <Text
                className={`text-xs ${t.overdue ? 'text-light-danger dark:text-dark-danger' : 'text-light-textMuted dark:text-dark-textMuted'}`}
              >
                {t.overdue ? 'Überfällig · ' : ''}
                {dayLabel(t.due_at)} · {timeText(t.due_at)}
              </Text>
            ) : null}
          </View>
        </Row>
      ))}
    </View>
  );
}

function NotificationContent({ items }: { items: AppNotification[] | null }) {
  if (!items) return <Loading />;
  if (!items.length) return <EmptyState icon="notifications-off-outline" text="Keine neuen Benachrichtigungen." />;
  return (
    <View>
      {items.slice(0, 4).map((n) => (
        <Row key={n.id} label={n.title} onPress={() => router.push('/notifications')}>
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
              {n.title}
            </Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">{formatDateTime(n.created_at)}</Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

/** Kurze Übersicht: die ersten Artikel mit Menge und Geschäft – Rest als „+ N weitere“. */
export const SHOPPING_TILE_ROWS = 5;

function ShoppingContent({ data }: { data: DashboardData['shopping'] }) {
  if (!data) return <Loading />;
  const open = openItems(data);
  if (!open.length) return <EmptyState icon="cart-outline" text="Nichts zu kaufen." />;
  const store = (id: string | null) => data.stores.find((s) => s.id === id)?.name;
  const more = open.length - SHOPPING_TILE_ROWS;
  return (
    <View className="gap-1">
      {open.slice(0, SHOPPING_TILE_ROWS).map((i) => (
        <View key={i.id} className="flex-row items-center gap-2">
          <Text className="text-sm text-light-textMuted dark:text-dark-textMuted">•</Text>
          <Text numberOfLines={1} className="flex-1 text-sm text-light-text dark:text-dark-text">
            {i.name}
            {i.quantity ? <Text className="text-light-textMuted dark:text-dark-textMuted"> · {i.quantity}</Text> : null}
          </Text>
          {store(i.store_id) ? (
            <Text numberOfLines={1} className="max-w-[40%] text-xs text-light-textMuted dark:text-dark-textMuted">
              {store(i.store_id)}
            </Text>
          ) : null}
        </View>
      ))}
      {more > 0 ? (
        <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
          + {more} {more === 1 ? 'weiterer Artikel' : 'weitere Artikel'}
        </Text>
      ) : null}
    </View>
  );
}

function MessagesContent({ items }: { items: Conversation[] | null }) {
  const titleOf = useConversationTitle();
  if (!items) return <Loading />;
  const unread = withUnread(items);
  if (!unread.length) return <EmptyState icon="chatbubbles-outline" text="Keine ungelesenen Nachrichten." />;
  return (
    <View>
      {unread.slice(0, 4).map((c) => (
        <Row key={c.id} label={titleOf(c)} onPress={() => router.push({ pathname: '/messages/[id]', params: { id: c.id } })}>
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm font-semibold text-light-text dark:text-dark-text">
              {titleOf(c)} ({c.unread})
            </Text>
            <Text numberOfLines={1} className="text-xs text-light-textMuted dark:text-dark-textMuted">
              {c.last_message_preview}
            </Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function BoardContent({ items }: { items: BoardPostOut[] | null }) {
  if (!items) return <Loading />;
  if (!items.length) return <EmptyState icon="clipboard-outline" text="Nichts Neues an der Pinnwand." />;
  return (
    <View>
      {items.slice(0, 3).map((p) => (
        <Row
          key={p.id}
          label={p.title ?? p.body.slice(0, 60)}
          onPress={() => router.push({ pathname: '/board/[id]', params: { id: p.id } })}
        >
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
              {p.pinned ? '📌 ' : ''}
              {p.kind === 'important' ? 'Wichtig: ' : ''}
              {p.title ?? p.body}
            </Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">{formatDateTime(p.created_at)}</Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function MealsContent({ items }: { items: MealPlanEntry[] | null }) {
  if (!items) return <Loading />;
  if (!items.length) return <EmptyState icon="restaurant-outline" text="Für heute und morgen ist nichts geplant." />;
  const today = dayKey(new Date());
  return (
    <View>
      {items.slice(0, 5).map((e) => (
        <Row key={e.id} label={`${MEAL_SLOT_LABELS[e.slot]}: ${e.title}`} onPress={() => router.push('/meals')}>
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
              {e.title}
            </Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
              {e.day === today ? 'Heute' : 'Morgen'} · {MEAL_SLOT_LABELS[e.slot]}
            </Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function TripsContent({ items }: { items: TripOut[] | null }) {
  if (!items) return <Loading />;
  const trips = upcomingTrips(items);
  if (!trips.length) return <EmptyState icon="airplane-outline" text="Kein Urlaub geplant." />;
  const today = dayKey(new Date());
  return (
    <View>
      {trips.slice(0, 3).map((t) => (
        <Row key={t.id} label={t.title} onPress={() => router.push({ pathname: '/trips/[id]', params: { id: t.id } })}>
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
              {t.title}
              {t.destination ? ` · ${t.destination}` : ''}
            </Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
              {t.start_date <= today ? 'Läuft gerade · ' : ''}
              {shortDate(t.start_date)} – {shortDate(t.end_date)}
              {t.packing_open ? ` · ${t.packing_open} zu packen` : ''}
            </Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function WishlistsContent({ items }: { items: WishlistOut[] | null }) {
  if (!items) return <Loading />;
  const lists = withWishes(items);
  if (!lists.length) return <EmptyState icon="gift-outline" text="Noch keine Wünsche." />;
  return (
    <View>
      {lists.slice(0, 4).map((w) => (
        <Row key={w.id} label={w.title} onPress={() => router.push({ pathname: '/wishlists/[id]', params: { id: w.id } })}>
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
              {w.title}
            </Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
              {w.item_count} {w.item_count === 1 ? 'Wunsch' : 'Wünsche'}
            </Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

/** Eine Dashboard-Kachel; antippen öffnet den Bereich. */
export function WidgetCard({ id, data }: { id: WidgetId; data: DashboardData }) {
  const def = WIDGETS[id];
  const { c } = useThemeColors();
  let content: ReactNode;
  switch (id) {
    case 'family':
      content = <FamilyContent family={data.family} />;
      break;
    case 'calendar':
      content = <CalendarContent items={data.upcoming} />;
      break;
    case 'tasks':
      content = <TaskContent items={data.myTasks} emptyText="Keine offenen Aufgaben für dich." />;
      break;
    case 'reminders':
      content = <TaskContent items={data.dueSoon} emptyText="In den nächsten 7 Tagen ist nichts fällig." />;
      break;
    case 'notifications':
      content = <NotificationContent items={data.notifications} />;
      break;
    case 'shopping':
      content = <ShoppingContent data={data.shopping} />;
      break;
    case 'messages':
      content = <MessagesContent items={data.conversations} />;
      break;
    case 'board':
      content = <BoardContent items={data.board} />;
      break;
    case 'meals':
      content = <MealsContent items={data.meals} />;
      break;
    case 'trips':
      content = <TripsContent items={data.trips} />;
      break;
    case 'wishlists':
      content = <WishlistsContent items={data.wishlists} />;
      break;
  }
  // „grow“ statt „h-full“: Prozent-Höhen in einer ScrollView lösen Android/iOS anders auf als der
  // Browser (Kachel wurde riesig, die übrigen landeten weit unten). grow füllt nur die Zeile.
  // Die ganze Kachel ist antippbar und öffnet den Bereich; einzelne Zeilen öffnen den Eintrag selbst.
  return (
    <Pressable
      testID={`widget-${id}`}
      accessibilityRole="button"
      accessibilityLabel={`${def.title} öffnen`}
      onPress={() => router.push(def.href as never)}
      className="grow gap-3 rounded-lg border border-light-border bg-light-surface p-4 active:opacity-80 dark:border-dark-border dark:bg-dark-surface"
    >
      <View className="flex-row items-center gap-2">
        <Icon name={def.icon} size={20} color={c.primary} />
        <Text className="flex-1 text-base font-semibold text-light-text dark:text-dark-text">{def.title}</Text>
        <Icon name="chevron-forward" size={18} color={c.textMuted} />
      </View>
      {content}
    </Pressable>
  );
}
