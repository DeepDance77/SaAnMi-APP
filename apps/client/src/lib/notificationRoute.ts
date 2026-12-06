import type { Href } from 'expo-router';

/** Wohin führt eine Benachrichtigung? (Verlauf in der App und Antippen einer Push-Meldung) */
export function routeForNotification(data: Record<string, unknown> | null | undefined): Href | null {
  const d = data ?? {};
  const id = (k: string) => (typeof d[k] === 'string' && d[k] ? (d[k] as string) : null);
  switch (d.kind) {
    case 'event':
      return id('event_id') ? { pathname: '/calendar/edit', params: { id: id('event_id')! } } : null;
    case 'message':
      return id('conversation_id') ? { pathname: '/messages/[id]', params: { id: id('conversation_id')! } } : '/messages';
    case 'trip':
      return id('trip_id') ? { pathname: '/trips/[id]', params: { id: id('trip_id')! } } : null;
    case 'board':
      return id('post_id') ? { pathname: '/board/[id]', params: { id: id('post_id')! } } : null;
    case 'shopping':
      return '/shopping';
    case 'task':
      return id('task_id') ? { pathname: '/tasks/edit', params: { id: id('task_id')! } } : null;
    default:
      return null;
  }
}
