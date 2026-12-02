import type { Conversation } from '@saanmi/shared-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';

export default function NewConversationScreen() {
  const { user } = useAuth();
  const { members } = useFamily();
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const others = members.filter((m) => m.id !== user?.id);

  const start = async () => {
    if (!selected.length) return setError('Bitte mindestens ein Familienmitglied auswählen.');
    try {
      const conv = await api<Conversation>('/conversations', {
        method: 'POST',
        json: { member_ids: selected, title: title.trim() || null },
      });
      router.replace({ pathname: '/messages/[id]', params: { id: conv.id } });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <Card title="Mit wem?">
        <View className="flex-row flex-wrap gap-2">
          {others.map((m) => (
            <Chip
              key={m.id}
              label={m.first_name}
              selected={selected.includes(m.id)}
              onPress={() => setSelected((s) => (s.includes(m.id) ? s.filter((x) => x !== m.id) : [...s, m.id]))}
            />
          ))}
        </View>
        <Field label="Gruppenname (optional)" value={title} onChangeText={setTitle} placeholder="z. B. Familienrat" />
        <Muted>Mit einer Person ohne Namen entsteht ein Einzelchat; bestehende Einzelchats werden wiederverwendet.</Muted>
      </Card>
      <ErrorBanner message={error} />
      <Button label="Unterhaltung starten" onPress={start} />
    </Screen>
  );
}
