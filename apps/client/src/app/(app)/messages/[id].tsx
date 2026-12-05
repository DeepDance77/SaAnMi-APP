import type { ChatMessage, Conversation } from '@saanmi/shared-types';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import type { TextInputKeyPressEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/AuthContext';
import { AuthImage } from '@/components/AuthImage';
import { PresenceAvatar } from '@/components/PresenceAvatar';
import { ErrorBanner, Icon, IconButton, Loading } from '@/components/ui';
import { api } from '@/lib/api';
import { timeText } from '@/lib/berlin';
import { deliveryText, QUICK_EMOJIS, useConversationTitle } from '@/lib/chat';
import { useFamily } from '@/lib/family';
import { formatSize, openAttachment } from '@/lib/files';
import { restingBottom, useKeyboardOverlap } from '@/lib/keyboard';
import { useNotifications } from '@/lib/notifications';
import { presenceText, typingText, usePresence, useSendTyping, useTypingIn } from '@/lib/presence';
import { useRealtimeEvent } from '@/lib/realtime';
import { useThemeColors } from '@/theme/theme';

/** Nachricht, die gerade gesendet wird (noch nicht vom Server bestätigt). */
interface Outgoing {
  key: string;
  body: string;
  failed: boolean;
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
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [text, setText] = useState('');
  const [emojis, setEmojis] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const nativeText = useRef('');
  const sendTyping = useSendTyping(id);
  const box = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardOverlap(box);
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  // Ohne Tastatur: über der Navigationsleiste (edge-to-edge), hochkant etwa 15 % vom unteren Rand
  const bottomGap = Platform.OS === 'web' ? 0 : keyboard > 0 ? keyboard + 8 : restingBottom(winH, insets.bottom, winW > winH);
  const typingIds = useTypingIn(id);

  const others = conv ? conv.members.filter((m) => m.user_id !== user?.id) : [];
  const partnerId = conv && !conv.is_group ? others[0]?.user_id : undefined;
  const partner = usePresence(partnerId);

  const load = useCallback(() => {
    Promise.all([api<Conversation>(`/conversations/${id}`), api<ChatMessage[]>(`/conversations/${id}/messages`)])
      .then(([cv, ms]) => {
        setConv(cv);
        setMessages(ms);
        setError(null);
        // Geöffnet = gelesen (Lesebestätigung für die anderen)
        api(`/conversations/${id}/read`, { method: 'POST' })
          .then(refresh)
          .catch(() => {});
      })
      .catch((e: Error) => setError(e.message));
  }, [id, refresh]);
  useFocusEffect(load);
  useRealtimeEvent((e) => (e.type === 'message' || e.type === 'read') && e.conversation_id === id, load);
  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  }, [messages?.length, outgoing.length, typingIds.length]);

  if (!messages || !conv) return error ? <ErrorBanner message={error} /> : <Loading />;

  const deliver = async (o: Outgoing) => {
    const form = new FormData();
    form.append('body', o.body);
    try {
      const msg = await api<ChatMessage>(`/conversations/${id}/messages`, {
        method: 'POST',
        form,
      });
      // Erst jetzt gilt sie als gesendet (Server hat sie gespeichert)
      setMessages((ms) => (ms && !ms.some((m) => m.id === msg.id) ? [...ms, msg] : ms));
      setOutgoing((os) => os.filter((x) => x.key !== o.key));
    } catch (e) {
      setOutgoing((os) => os.map((x) => (x.key === o.key ? { ...x, failed: true } : x)));
      setError((e as Error).message);
    }
  };

  const send = () => {
    // Zusätzlich der zuletzt vom Eingabefeld gemeldete Text (manche Android-Tastaturen melden
    // Änderungen verzögert) – so geht keine getippte Nachricht verloren.
    const body = (text.trim() || nativeText.current.trim());
    if (!body) {
      input.current?.focus();
      return;
    }
    nativeText.current = '';
    const o = { key: `${Date.now()}-${Math.random()}`, body, failed: false };
    setText('');
    setOutgoing((os) => [...os, o]);
    setError(null);
    deliver(o);
  };

  const retry = (o: Outgoing) => {
    setOutgoing((os) => os.map((x) => (x.key === o.key ? { ...x, failed: false } : x)));
    deliver({ ...o, failed: false });
  };

  const onChange = (t: string) => {
    nativeText.current = t;
    setText(t);
    if (t.trim()) sendTyping();
  };

  // Web: Enter sendet, Umschalt+Enter macht eine neue Zeile (wie bei WhatsApp Web)
  const onKeyPress = (e: TextInputKeyPressEvent) => {
    if (Platform.OS === 'web' && e.nativeEvent.key === 'Enter' && !(e.nativeEvent as { shiftKey?: boolean }).shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const typingNames = typingIds.map((uid) => byId[uid]?.first_name).filter((n): n is string => !!n);
  const subtitle = typingNames.length
    ? conv.is_group
      ? typingText(typingNames)
      : 'schreibt …'
    : conv.is_group
      ? null
      : presenceText(partner);

  return (
    <View
      ref={box}
      style={{ paddingLeft: insets.left, paddingRight: insets.right }}
      className="flex-1 bg-light-background dark:bg-dark-background"
    >
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View>
              <Text numberOfLines={1} className="text-base font-semibold text-light-text dark:text-dark-text">
                {titleOf(conv)}
              </Text>
              {subtitle ? (
                <Text testID="chat-status" numberOfLines={1} className="text-xs text-light-textMuted dark:text-dark-textMuted">
                  {subtitle}
                </Text>
              ) : null}
            </View>
          ),
        }}
      />
      <ScrollView ref={scroll} className="flex-1" contentContainerClassName="mx-auto w-full max-w-3xl gap-2 p-4">
        <View className="mb-2 flex-row items-center justify-center gap-1 self-center rounded-md bg-light-surfaceMuted px-3 py-1 dark:bg-dark-surfaceMuted">
          <Icon name="timer-outline" size={14} color={c.textMuted} />
          <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">Nachrichten verschwinden nach 72 Stunden</Text>
        </View>
        {messages.length === 0 && outgoing.length === 0 ? (
          <Text className="text-center text-sm text-light-textMuted dark:text-dark-textMuted">Schreib die erste Nachricht.</Text>
        ) : null}
        {messages.map((m) => {
          const mine = m.sender_id === user?.id;
          const sender = m.sender_id ? byId[m.sender_id] : undefined;
          const readNames = m.read_by.map((uid) => byId[uid]?.first_name).filter((n): n is string => !!n);
          return (
            <View key={m.id} testID="chat-message" className={`flex-row items-end gap-2 ${mine ? 'justify-end' : ''}`}>
              {!mine && sender ? <PresenceAvatar user={sender} size={28} /> : null}
              <View
                className={`max-w-[80%] gap-1 rounded-lg px-3 py-2 ${mine ? 'bg-light-primary dark:bg-dark-primary' : 'bg-light-surface dark:bg-dark-surface'}`}
              >
                {!mine && conv.is_group && sender ? (
                  <Text className="text-xs font-semibold text-light-primary dark:text-dark-primary">{sender.first_name}</Text>
                ) : null}
                {/* Ältere Anhänge (vor 0.13.0) bis zu ihrem Verschwinden noch anzeigen */}
                {m.attachments.map((a) =>
                  a.kind === 'image' ? (
                    <Pressable
                      key={a.id}
                      accessibilityRole="imagebutton"
                      accessibilityLabel={`Bild ${a.original_name} öffnen`}
                      onPress={() => openAttachment(a)}
                    >
                      <AuthImage
                        path={`/attachments/${a.id}`}
                        label={a.original_name}
                        style={{
                          width: 220,
                          height: a.width && a.height ? Math.min(300, (220 * a.height) / a.width) : 160,
                          borderRadius: 8,
                        }}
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
                  <Text
                    className={
                      mine
                        ? 'text-base text-light-primaryText dark:text-dark-primaryText'
                        : 'text-base text-light-text dark:text-dark-text'
                    }
                  >
                    {m.body}
                  </Text>
                ) : null}
                <Text
                  className={`text-[10px] ${mine ? 'text-light-primaryText dark:text-dark-primaryText' : 'text-light-textMuted dark:text-dark-textMuted'}`}
                >
                  {timeText(m.created_at)}
                  {mine ? ` · ${deliveryText(readNames, others.length)}` : ''}
                </Text>
              </View>
            </View>
          );
        })}
        {outgoing.map((o) => (
          <View key={o.key} testID="chat-outgoing" className="flex-row items-end justify-end gap-2">
            <Pressable
              disabled={!o.failed}
              onPress={() => retry(o)}
              accessibilityRole={o.failed ? 'button' : undefined}
              accessibilityLabel={o.failed ? 'Nicht gesendet – erneut senden' : undefined}
              className="max-w-[80%] gap-1 rounded-lg bg-light-primary px-3 py-2 opacity-70 dark:bg-dark-primary"
            >
              <Text className="text-base text-light-primaryText dark:text-dark-primaryText">{o.body}</Text>
              <Text className="text-[10px] text-light-primaryText dark:text-dark-primaryText">
                {o.failed ? '⚠ nicht gesendet – antippen zum Wiederholen' : '🕓 wird gesendet …'}
              </Text>
            </Pressable>
          </View>
        ))}
        {typingNames.length ? (
          <View testID="chat-typing" className="flex-row items-center gap-2">
            <View className="rounded-lg bg-light-surface px-3 py-2 dark:bg-dark-surface">
              <Text className="text-sm italic text-light-textMuted dark:text-dark-textMuted">{typingText(typingNames)}</Text>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View
        testID="chat-input-bar"
        style={{ paddingBottom: Platform.OS === 'web' ? 8 : bottomGap }}
        className="mx-auto w-full max-w-3xl gap-2 border-t border-light-border bg-light-surface px-2 pt-2 dark:border-dark-border dark:bg-dark-surface"
      >
        <ErrorBanner message={error} />
        {emojis ? (
          <View testID="emoji-panel" className="flex-row flex-wrap justify-center gap-1">
            {QUICK_EMOJIS.map((e) => (
              <Pressable
                key={e}
                accessibilityRole="button"
                accessibilityLabel={`Emoji ${e} einfügen`}
                onPress={() => {
                  onChange(text + e);
                  input.current?.focus();
                }}
                className="h-11 w-11 items-center justify-center rounded-md"
              >
                <Text style={{ fontSize: 24 }}>{e}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View className="flex-row items-end gap-1">
          <IconButton
            icon={emojis ? 'close' : 'happy-outline'}
            label={emojis ? 'Emojis schließen' : 'Emojis'}
            onPress={() => setEmojis((v) => !v)}
          />
          <TextInput
            ref={input}
            accessibilityLabel="Nachricht"
            placeholder="Nachricht …"
            placeholderTextColor="#8A93A6"
            value={text}
            onChangeText={onChange}
            onChange={(e) => {
              nativeText.current = e.nativeEvent.text;
            }}
            onKeyPress={onKeyPress}
            multiline
            maxLength={4000}
            className="max-h-32 min-h-10 flex-1 rounded-md border border-light-border bg-light-background px-3 py-2 text-base text-light-text dark:border-dark-border dark:bg-dark-background dark:text-dark-text"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Senden"
            testID="chat-send"
            onPress={send}
            hitSlop={6}
            className={`h-12 w-12 items-center justify-center rounded-full bg-light-primary dark:bg-dark-primary ${text.trim() ? '' : 'opacity-60'}`}
          >
            <Icon name="send" size={22} color={c.primaryText} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}
