import { DOCUMENT_CATEGORY_LABELS } from '@saanmi/shared-types';
import type { DocumentCategory, DocumentOut } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, Field, ListItem, Loading, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { formatSize } from '@/lib/files';
import { useFamily } from '@/lib/family';
import { useLatestRequest } from '@/lib/useLatest';
import { useRealtimeEvent } from '@/lib/realtime';

const CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[];

/** Dokumente: standardmäßig privat; hier steht nur, was du sehen darfst. */
export default function DocumentsScreen() {
  const { can, user } = useAuth();
  const { byId } = useFamily();
  const [docs, setDocs] = useState<DocumentOut[] | null>(null);
  const [category, setCategory] = useState<DocumentCategory | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const latest = useLatestRequest();

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (q.trim()) params.set('q', q.trim());
    const qs = params.toString();
    latest(
      api<DocumentOut[]>(`/documents${qs ? `?${qs}` : ''}`),
      (d) => {
        setDocs(d);
        setError(null);
      },
      (e) => setError(e.message),
    );
  }, [category, q, latest]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'document', load);

  if (!docs && !error) return <Loading />;

  return (
    <Screen>
      <ErrorBanner message={error} />
      {can('documents', 'create') ? <Button label="Dokument hochladen" onPress={() => router.push('/documents/upload')} /> : null}
      <Field label="Suchen" value={q} onChangeText={setQ} placeholder="Titel oder Notiz" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View className="flex-row gap-2">
          <Chip label="Alle" selected={category === null} onPress={() => setCategory(null)} />
          {CATEGORIES.map((c) => (
            <Chip key={c} label={DOCUMENT_CATEGORY_LABELS[c]} selected={category === c} onPress={() => setCategory(c)} />
          ))}
        </View>
      </ScrollView>
      <Card>
        {docs && docs.length === 0 ? (
          <EmptyState icon="folder-open-outline" text={q || category ? 'Nichts gefunden.' : 'Noch keine Dokumente.'} />
        ) : null}
        {(docs ?? []).map((d) => {
          const owner = d.owner_id === user?.id ? 'von dir' : `von ${byId[d.owner_id]?.first_name ?? '?'}`;
          const persons = d.person_ids.map((p) => byId[p]?.first_name).filter(Boolean).join(', ');
          return (
            <ListItem
              key={d.id}
              icon={d.mime_type === 'application/pdf' ? 'document-text' : 'image'}
              title={d.title}
              subtitle={[DOCUMENT_CATEGORY_LABELS[d.category], persons ? `für ${persons}` : null, owner, formatSize(d.size_bytes)]
                .filter(Boolean)
                .join(' · ')}
              right={<Badge label={d.visibility === 'private' ? '🔒 privat' : 'Familie'} tone={d.visibility === 'private' ? 'warning' : 'muted'} />}
              onPress={() => router.push({ pathname: '/documents/[id]', params: { id: d.id } })}
            />
          );
        })}
      </Card>
      <Muted>Neue Dokumente sind privat. Erst eine Freigabe macht sie für andere sichtbar – auch Administratoren sehen private Dokumente nicht.</Muted>
    </Screen>
  );
}
