import { familyColor } from '@saanmi/design-system';
import type {
  AppNotification,
  BoardPostOut,
  BudgetSummary,
  CalendarOccurrence,
  Conversation,
  FamilyMemberLocation,
  MealPlanEntry,
  ShoppingListSummary,
  Task,
  UserPublic,
} from '@saanmi/shared-types';
import { MEAL_SLOT_LABELS, ROLE_LABELS } from '@saanmi/shared-types';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { EmptyState, Icon } from '@/components/ui';
import { dayKey, timeText, WEEKDAYS_SHORT, berlinParts } from '@/lib/berlin';
import { formatEuro } from '@/budget/format';
import { useConversationTitle } from '@/lib/chat';
import { formatDateTime } from '@/lib/format';
import { useFamily } from '@/lib/family';
import { ageLabel } from '@/locator/geo';
import { useThemeColors } from '@/theme/theme';

import type { WidgetId } from './widgets';
import { WIDGETS } from './widgets';

export interface DashboardData {
  family: UserPublic[] | null;
  upcoming: CalendarOccurrence[] | null;
  myTasks: Task[] | null;
  dueSoon: Task[] | null;
  notifications: AppNotification[] | null;
  shopping: ShoppingListSummary[] | null;
  conversations: Conversation[] | null;
  locations: FamilyMemberLocation[] | null;
  board: BoardPostOut[] | null;
  meals: MealPlanEntry[] | null;
  /** Monatsübersicht des ersten Haushaltsbuchs; undefined-Name = kein Buch */
  budget: { name: string | null; summary: BudgetSummary | null } | null;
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
          <Avatar user={m} size={44} />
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
          <View style={{ width: 4, height: 28, borderRadius: 2, backgroundColor: o.participant_ids[0] ? colorOf(o.participant_ids[0]) : familyColor }} />
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">{o.title}</Text>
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
          <Icon name={t.priority === 'high' ? 'alert-circle' : 'ellipse-outline'} size={18} color={t.priority === 'high' ? c.warning : c.textMuted} />
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">{t.title}</Text>
            {t.due_at ? (
              <Text className={`text-xs ${t.overdue ? 'text-light-danger dark:text-dark-danger' : 'text-light-textMuted dark:text-dark-textMuted'}`}>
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
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">{n.title}</Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">{formatDateTime(n.created_at)}</Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function ShoppingContent({ items }: { items: ShoppingListSummary[] | null }) {
  if (!items) return <Loading />;
  if (!items.length) return <EmptyState icon="cart-outline" text="Keine Einkaufslisten." />;
  return (
    <View>
      {items.slice(0, 4).map((l) => (
        <Row key={l.id} label={l.name} onPress={() => router.push({ pathname: '/shopping/[id]', params: { id: l.id } })}>
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">{l.name}</Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">{l.open_items} offen</Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function MessagesContent({ items }: { items: Conversation[] | null }) {
  const titleOf = useConversationTitle();
  if (!items) return <Loading />;
  const unread = items.filter((c) => c.unread > 0);
  if (!unread.length) return <EmptyState icon="chatbubbles-outline" text="Keine ungelesenen Nachrichten." />;
  return (
    <View>
      {unread.slice(0, 4).map((c) => (
        <Row key={c.id} label={titleOf(c)} onPress={() => router.push({ pathname: '/messages/[id]', params: { id: c.id } })}>
          <View className="flex-1">
            <Text numberOfLines={1} className="text-sm font-semibold text-light-text dark:text-dark-text">
              {titleOf(c)} ({c.unread})
            </Text>
            <Text numberOfLines={1} className="text-xs text-light-textMuted dark:text-dark-textMuted">{c.last_message_preview}</Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function LocatorContent({ items }: { items: FamilyMemberLocation[] | null }) {
  const { byId } = useFamily();
  if (!items) return <Loading />;
  const shared = items.filter((i) => i.location && byId[i.user_id]);
  if (!shared.length) return <EmptyState icon="map-outline" text="Gerade teilt niemand seinen Standort." />;
  return (
    <View>
      {shared.slice(0, 5).map((i) => {
        const u = byId[i.user_id];
        const loc = i.location!;
        const where = i.at_place ?? (loc.motion === 'moving' ? 'unterwegs' : 'Standort geteilt');
        return (
          <Row key={i.user_id} label={`${u.first_name}: ${where}`} onPress={() => router.push('/locator')}>
            <Avatar user={u} size={28} />
            <View className="flex-1">
              <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
                {u.first_name} · {where}
              </Text>
              <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
                {ageLabel(loc.age_seconds)}
                {loc.stale ? ' · veraltet' : ''}
                {loc.simulated ? ' · Simulation' : ''}
              </Text>
            </View>
          </Row>
        );
      })}
    </View>
  );
}

function BoardContent({ items }: { items: BoardPostOut[] | null }) {
  if (!items) return <Loading />;
  if (!items.length) return <EmptyState icon="clipboard-outline" text="Nichts Neues an der Pinnwand." />;
  return (
    <View>
      {items.slice(0, 3).map((p) => (
        <Row key={p.id} label={p.title ?? p.body.slice(0, 60)} onPress={() => router.push({ pathname: '/board/[id]', params: { id: p.id } })}>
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
            <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">{e.title}</Text>
            <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
              {e.day === today ? 'Heute' : 'Morgen'} · {MEAL_SLOT_LABELS[e.slot]}
            </Text>
          </View>
        </Row>
      ))}
    </View>
  );
}

function BudgetContent({ data }: { data: DashboardData['budget'] }) {
  if (!data) return <Loading />;
  if (!data.name || !data.summary) return <EmptyState icon="wallet-outline" text="Du bist in keinem Haushaltsbuch eingetragen." />;
  const s = data.summary;
  const warn = s.categories.filter((x) => x.percent !== null && x.percent >= 80);
  return (
    <Row label={`${data.name}: Ausgaben ${formatEuro(s.expense_cents)}`} onPress={() => router.push('/budget')}>
      <View className="flex-1 gap-1">
        <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">{data.name} · diesen Monat</Text>
        <Text className="text-sm text-light-text dark:text-dark-text">
          Ausgaben {formatEuro(s.expense_cents)} · Saldo {formatEuro(s.balance_cents, { sign: true })}
        </Text>
        {warn.length ? (
          <Text className="text-xs text-light-warning dark:text-dark-warning">
            {warn.map((x) => `${x.name} ${x.percent} %`).join(' · ')}
          </Text>
        ) : null}
      </View>
    </Row>
  );
}

/** Eine Dashboard-Kachel. Noch nicht gebaute Module zeigen ehrlich ihren Status. */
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
      content = <ShoppingContent items={data.shopping} />;
      break;
    case 'messages':
      content = <MessagesContent items={data.conversations} />;
      break;
    case 'locator':
      content = <LocatorContent items={data.locations} />;
      break;
    case 'board':
      content = <BoardContent items={data.board} />;
      break;
    case 'meals':
      content = <MealsContent items={data.meals} />;
      break;
    case 'budget':
      content = <BudgetContent data={data.budget} />;
      break;
    default:
      content = (
        <EmptyState icon={`${def.icon}-outline` as never} text={`Wird in Phase ${def.availableFrom} freigeschaltet.`} />
      );
  }
  // „grow“ statt „h-full“: Prozent-Höhen in einer ScrollView lösen Android/iOS anders auf als der
  // Browser (Kachel wurde riesig, die übrigen landeten weit unten). grow füllt nur die Zeile.
  return (
    <View
      testID={`widget-${id}`}
      className="grow gap-3 rounded-lg border border-light-border bg-light-surface p-4 dark:border-dark-border dark:bg-dark-surface"
    >
      <View className="flex-row items-center gap-2">
        <Icon name={def.icon} size={20} color={c.primary} />
        <Text className="text-base font-semibold text-light-text dark:text-dark-text">{def.title}</Text>
      </View>
      {content}
    </View>
  );
}
