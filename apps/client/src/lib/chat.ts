import type { Conversation } from '@saanmi/shared-types';

import { useAuth } from '@/auth/AuthContext';

import { useFamily } from './family';

/** Anzeigename einer Unterhaltung: Gruppenname oder Namen der anderen Teilnehmer. */
export function useConversationTitle() {
  const { user } = useAuth();
  const { byId } = useFamily();
  return (c: Conversation) =>
    c.title ??
    c.members
      .filter((m) => m.user_id !== user?.id)
      .map((m) => byId[m.user_id]?.first_name ?? 'Unbekannt')
      .join(', ');
}
/** Schnellauswahl – weitere Emojis kommen über die Tastatur des Handys. */
export const QUICK_EMOJIS = [
  '😀',
  '😂',
  '😍',
  '😘',
  '🥰',
  '😊',
  '😉',
  '😎',
  '🤔',
  '😅',
  '😢',
  '😡',
  '👍',
  '👎',
  '👏',
  '🙏',
  '💪',
  '👋',
  '❤️',
  '🎉',
  '🔥',
  '✅',
  '☀️',
  '🍕',
];

/** Status-Zeile unter der eigenen Nachricht – „zugestellt“ erst, wenn der Server sie hat. */
export function deliveryText(readNames: string[], othersCount: number): string {
  if (readNames.length) return othersCount > 1 ? `gelesen von ${readNames.join(', ')}` : '✓✓ gelesen';
  return '✓ gesendet';
}
