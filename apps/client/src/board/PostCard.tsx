import type { BoardPostOut } from '@saanmi/shared-types';
import { BOARD_KIND_LABELS } from '@saanmi/shared-types';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { AuthImage } from '@/components/AuthImage';
import { Avatar } from '@/components/Avatar';
import { Badge, Muted } from '@/components/ui';
import { useFamily } from '@/lib/family';
import { formatDateTime } from '@/lib/format';

/** Karte eines Pinnwand-Beitrags (Pinnwand und Dashboard). */
export function PostCard({ post, compact = false }: { post: BoardPostOut; compact?: boolean }) {
  const { byId } = useFamily();
  const author = post.author_id ? byId[post.author_id] : undefined;
  const important = post.kind === 'important';
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={post.title ?? post.body.slice(0, 60)}
      onPress={() => router.push({ pathname: '/board/[id]', params: { id: post.id } })}
      className={`gap-2 rounded-lg border bg-light-surface p-4 dark:bg-dark-surface ${
        important ? 'border-light-warning dark:border-dark-warning' : 'border-light-border dark:border-dark-border'
      }`}
    >
      <View className="flex-row items-center gap-2">
        {author ? <Avatar user={author} size={28} /> : null}
        <Text className="flex-1 text-sm text-light-textMuted dark:text-dark-textMuted">
          {author?.first_name ?? 'Ehemaliges Mitglied'} · {formatDateTime(post.created_at)}
        </Text>
        {post.pinned ? <Badge label="📌 Angeheftet" tone="primary" /> : null}
        {post.kind !== 'info' ? <Badge label={BOARD_KIND_LABELS[post.kind]} tone={important ? 'warning' : 'muted'} /> : null}
      </View>
      {post.title ? <Text className="text-lg font-semibold text-light-text dark:text-dark-text">{post.title}</Text> : null}
      <Text numberOfLines={compact ? 2 : 6} className="text-base text-light-text dark:text-dark-text">
        {post.body}
      </Text>
      {post.has_image && !compact ? (
        <AuthImage path={`/board/${post.id}/thumb`} label="Bild zum Beitrag" style={{ width: '100%', height: 180, borderRadius: 8 }} />
      ) : null}
      <Muted>
        {post.comment_count ? `${post.comment_count} ${post.comment_count === 1 ? 'Kommentar' : 'Kommentare'}` : 'Kommentieren'}
        {post.expires_at ? ` · sichtbar bis ${formatDateTime(post.expires_at)}` : ''}
      </Muted>
    </Pressable>
  );
}
