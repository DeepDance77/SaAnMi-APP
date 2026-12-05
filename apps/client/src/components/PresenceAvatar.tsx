import type { UserPublic } from '@saanmi/shared-types';
import { View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { usePresence } from '@/lib/presence';

/** Profilbild mit grünem Punkt, wenn das Familienmitglied gerade in der App ist. */
export function PresenceAvatar({ user, size = 48 }: { user: UserPublic; size?: number }) {
  const online = usePresence(user.id)?.online === true;
  const dot = Math.max(10, Math.round(size * 0.28));
  return (
    <View style={{ width: size, height: size }}>
      <Avatar user={user} size={size} />
      {online ? (
        <View
          testID={`online-${user.id}`}
          accessibilityLabel={`${user.first_name} ist online`}
          style={{ width: dot, height: dot, borderRadius: dot / 2, right: 0, bottom: 0, position: 'absolute', borderWidth: 2 }}
          className="border-light-surface bg-light-success dark:border-dark-surface dark:bg-dark-success"
        />
      ) : null}
    </View>
  );
}
