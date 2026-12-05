import { Text } from 'react-native';

import { Muted } from '@/components/ui';

import { useFamily } from './family';
import { typingText, useTypingIn } from './presence';

/** Vorschau in der Chatliste: „schreibt …“ hat Vorrang vor der letzten Nachricht. */
export function TypingPreview({ conversationId, isGroup, fallback }: { conversationId: string; isGroup: boolean; fallback: string }) {
  const ids = useTypingIn(conversationId);
  const { byId } = useFamily();
  if (!ids.length) return <Muted>{fallback}</Muted>;
  const names = ids.map((id) => byId[id]?.first_name).filter((n): n is string => !!n);
  return (
    <Text className="text-sm italic text-light-primary dark:text-dark-primary">{isGroup ? typingText(names) : 'schreibt …'}</Text>
  );
}
