import type { ChatMessage, Conversation } from '@saanmi/shared-types';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { AuthImage } from '@/components/AuthImage';
import { ErrorBanner, Icon, IconButton, Loading } from '@/components/ui';
import { api } from '@/lib/api';
import { timeText } from '@/lib/berlin';
import { useConversationTitle } from '@/lib/chat';
import { useFamily } from '@/lib/family';
import { formatSize, openAttachment } from '@/lib/files';
import { useNotifications } from '@/lib/notifications';
import { useRealtimeEvent } from '@/lib/realtime';
import { useThemeColors } from '@/theme/theme';

interface Pending {
  name: string;
  mime: string;
  uri?: string;
  file?: File;
}

function appendFile(form: FormData, p: Pending) {
  if (Platform.OS === 'web' && p.file) form.append('attachments', p.file, p.name);
  else form.append('attachments', { uri: p.uri, name: p.name, type: p.mime } as unknown as Blob);
}

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { byId } = useFamily();
  const { refresh } = useNotifications();
  const { c } = useThemeColors();
  const titleOf = useConversationTitle();
  const [conv, setConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(() => {
    Promise.all([api<Conversation>(`/conversations/${id}`), api<ChatMessage[]>(`/conversations/${id}/messages`)])
      .then(([cv, ms]) => {
        setConv(cv);
        setMessages(ms);
        setError(null);
        // Geöffnet = gelesen (Lesebestätigung für die anderen)
        api(`/conversations/${id}/read`, { method: 'POST' }).then(refresh).catch(() => {});
      })
      .catch((e: Error) => setError(e.message));
  }, [id, refresh]);
  useFocusEffect(load);
  useRealtimeEvent((e) => (e.type === 'message' || e.type === 'read') && e.conversation_id === id, load);
  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [messages?.length]);

  if (!messages || !conv) return error ? <ErrorBanner message={error} /> : <Loading />;

  const pickImage = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, allowsMultipleSelection: true, selectionLimit: 5 });
    if (r.canceled) return;
    setPending((p) => [
      ...p,
      ...r.assets.map((a) => ({ name: a.fileName ?? 'bild.jpg', mime: a.mimeType ?? 'image/jpeg', uri: a.uri, file: a.file })),
    ].slice(0, 5));
  };
  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], multiple: true });
    if (r.canceled) return;
    setPending((p) => [
      ...p,
      ...r.assets.map((a) => ({ name: a.name, mime: a.mimeType ?? 'application/octet-stream', uri: a.uri, file: a.file })),
    ].slice(0, 5));
  };

  const send = async () => {
    if (!text.trim() && !pending.length) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      if (text.trim()) form.append('body', text.trim());
      pending.forEach((p) => appendFile(form, p));
      await api(`/conversations/${id}/messages`, { method: 'POST', form });
      setText('');
      setPending([]);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const others = conv.members.filter((m) => m.user_id !== user?.id);

  return (
    <View className="flex-1 bg-light-background dark:bg-dark-background">
      <Stack.Screen options={{ title: titleOf(conv) }} />
      <ScrollView ref={scroll} className="flex-1" contentContainerClassName="mx-auto w-full max-w-3xl gap-2 p-4">
        {messages.length === 0 ? (
          <Text className="text-center text-sm text-light-textMuted dark:text-dark-textMuted">Schreib die erste Nachricht.</Text>
        ) : null}
        {messages.map((m) => {
          const mine = m.sender_id === user?.id;
          const sender = m.sender_id ? byId[m.sender_id] : undefined;
          const readNames = m.read_by.map((uid) => byId[uid]?.first_name).filter(Boolean);
          return (
            <View key={m.id} testID="chat-message" className={`flex-row items-end gap-2 ${mine ? 'justify-end' : ''}`}>
              {!mine && sender ? <Avatar user={sender} size={28} /> : null}
              <View
                className={`max-w-[80%] gap-1 rounded-lg px-3 py-2 ${mine ? 'bg-light-primary dark:bg-dark-primary' : 'bg-light-surface dark:bg-dark-surface'}`}
              >
                {!mine && conv.is_group && sender ? (
                  <Text className="text-xs font-semibold text-light-primary dark:text-dark-primary">{sender.first_name}</Text>
                ) : null}
                {m.attachments.map((a) =>
                  a.kind === 'image' ? (
                    <Pressable key={a.id} accessibilityRole="imagebutton" accessibilityLabel={`Bild ${a.original_name} öffnen`} onPress={() => openAttachment(a)}>
                      <AuthImage
                        path={`/attachments/${a.id}`}
                        label={a.original_name}
                        style={{ width: 220, height: a.width && a.height ? Math.min(300, (220 * a.height) / a.width) : 160, borderRadius: 8 }}
                      />
                    </Pressable>
                  ) : (
                    <Pressable
                      key={a.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${a.original_name} öffnen`}
                      onPress={() => openAttachment(a).catch((e: Error) => setError(e.message))}
                      className="flex-row items-center gap-2 rounded-md bg-light-surfaceMuted p-2 dark:bg-dark-surfaceMuted"
                    >
                      <Icon name="document-attach" size={20} color={c.primary} />
                      <Text className="text-sm text-light-text dark:text-dark-text">
                        {a.original_name} ({formatSize(a.size_bytes)})
                      </Text>
                    </Pressable>
                  ),
                )}
                {m.body ? (
                  <Text className={mine ? 'text-base text-light-primaryText dark:text-dark-primaryText' : 'text-base text-light-text dark:text-dark-text'}>
                    {m.body}
                  </Text>
                ) : null}
                <Text className={`text-[10px] ${mine ? 'text-light-primaryText dark:text-dark-primaryText' : 'text-light-textMuted dark:text-dark-textMuted'}`}>
                  {timeText(m.created_at)}
                  {mine ? (readNames.length ? (others.length > 1 ? ` · gelesen von ${readNames.join(', ')}` : ' · ✓✓ gelesen') : ' · ✓ gesendet') : ''}
                </Text>
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View className="mx-auto w-full max-w-3xl gap-2 border-t border-light-border bg-light-surface p-2 dark:border-dark-border dark:bg-dark-surface">
        <ErrorBanner message={error} />
        {pending.length ? (
          <View className="flex-row flex-wrap gap-2">
            {pending.map((p, i) => (
              <Pressable
                key={`${p.name}-${i}`}
                accessibilityLabel={`${p.name} entfernen`}
                onPress={() => setPending((ps) => ps.filter((_, j) => j !== i))}
                className="rounded-md bg-light-surfaceMuted px-2 py-1 dark:bg-dark-surfaceMuted"
              >
                <Text className="text-xs text-light-text dark:text-dark-text">📎 {p.name} ✕</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View className="flex-row items-end gap-1">
          <IconButton icon="image-outline" label="Bild anhängen" onPress={pickImage} />
          <IconButton icon="attach" label="Datei anhängen" onPress={pickFile} />
          <TextInput
            accessibilityLabel="Nachricht"
            placeholder="Nachricht …"
            placeholderTextColor="#8A93A6"
            value={text}
            onChangeText={setText}
            multiline
            maxLength={4000}
            className="max-h-32 min-h-10 flex-1 rounded-md border border-light-border bg-light-background px-3 py-2 text-base text-light-text dark:border-dark-border dark:bg-dark-background dark:text-dark-text"
          />
          <IconButton icon="send" label="Senden" disabled={busy || (!text.trim() && !pending.length)} onPress={send} />
        </View>
      </View>
    </View>
  );
}
