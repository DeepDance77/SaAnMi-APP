import { DOCUMENT_CATEGORY_LABELS } from '@saanmi/shared-types';
import type { DocumentCategory, DocumentOut } from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AuthImage } from '@/components/AuthImage';
import { Badge, Button, Card, Chip, ErrorBanner, Field, Loading, Muted, Screen, SectionTitle, SuccessBanner } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { formatSize, openProtectedFile, viewProtectedFile } from '@/lib/files';
import { useFamily } from '@/lib/family';

const CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[];

/** Dokument: Vorschau, Download, Zuordnung und – für den Eigentümer – Freigaben. */
export default function DocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, can } = useAuth();
  const { byId, members } = useFamily();
  const [doc, setDoc] = useState<DocumentOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [armedDelete, setArmedDelete] = useState(false);

  const apply = useCallback((d: DocumentOut) => {
    setDoc(d);
    setTitle(d.title);
    setNote(d.note ?? '');
  }, []);
  useEffect(() => {
    api<DocumentOut>(`/documents/${id}`)
      .then(apply)
      .catch((e: Error) => setError(e.message));
  }, [id, apply]);

  if (!doc) return error ? <ErrorBanner message={error} /> : <Loading />;
  const isOwner = doc.owner_id === user?.id;
  const isImage = doc.mime_type.startsWith('image/');
  const filePath = `/documents/${doc.id}/file`;

  const patch = async (json: Record<string, unknown>, message = 'Gespeichert.') => {
    setError(null);
    setDone(null);
    try {
      apply(await api<DocumentOut>(`/documents/${doc.id}`, { method: 'PATCH', json }));
      setDone(message);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const toggleIn = (list: string[], uid: string) => (list.includes(uid) ? list.filter((x) => x !== uid) : [...list, uid]);
  const remove = async () => {
    try {
      await api(`/documents/${doc.id}`, { method: 'DELETE' });
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />
      <Card>
        <View className="flex-row items-start justify-between gap-2">
          <Text className="flex-1 text-xl font-semibold text-light-text dark:text-dark-text">{doc.title}</Text>
          <Badge label={doc.visibility === 'private' ? '🔒 privat' : 'Familie'} tone={doc.visibility === 'private' ? 'warning' : 'muted'} />
        </View>
        <Muted>
          {[
            DOCUMENT_CATEGORY_LABELS[doc.category],
            isOwner ? 'von dir' : `von ${byId[doc.owner_id]?.first_name ?? '?'}`,
            formatDateTime(doc.created_at),
            formatSize(doc.size_bytes),
          ].join(' · ')}
        </Muted>
        {doc.person_ids.length ? <Muted>{`Gehört zu: ${doc.person_ids.map((p) => byId[p]?.first_name ?? '?').join(', ')}`}</Muted> : null}
        {doc.note ? <Text className="text-base text-light-text dark:text-dark-text">{doc.note}</Text> : null}
        {isImage ? (
          <AuthImage path={filePath} label={`Vorschau: ${doc.title}`} style={{ width: '100%', height: 360, borderRadius: 8 }} resizeMode="contain" />
        ) : null}
        <View className="flex-row flex-wrap gap-2">
          <Button label="Anzeigen" onPress={() => void viewProtectedFile(filePath, doc.original_name, doc.mime_type).catch((e: Error) => setError(e.message))} />
          <Button
            label="Herunterladen"
            variant="secondary"
            onPress={() =>
              void openProtectedFile(`${filePath}?download=true`, doc.original_name, doc.mime_type).catch((e: Error) => setError(e.message))
            }
          />
        </View>
      </Card>

      {isOwner ? (
        <>
          <SectionTitle>Wer darf es sehen?</SectionTitle>
          <Card>
            <View className="flex-row flex-wrap gap-2">
              <Chip label="🔒 Nur ich (privat)" selected={doc.visibility === 'private'} onPress={() => void patch({ visibility: 'private' }, 'Jetzt privat.')} />
              <Chip label="Ganze Familie" selected={doc.visibility === 'family'} onPress={() => void patch({ visibility: 'family' }, 'Für die Familie freigegeben.')} />
            </View>
            {doc.visibility === 'private' ? (
              <>
                <Muted>Zusätzlich freigegeben für:</Muted>
                <View className="flex-row flex-wrap gap-2">
                  {members
                    .filter((m) => m.is_active && m.id !== user?.id)
                    .map((m) => (
                      <Chip
                        key={m.id}
                        label={m.first_name}
                        selected={doc.share_ids.includes(m.id)}
                        onPress={() => void patch({ share_ids: toggleIn(doc.share_ids, m.id) }, 'Freigaben gespeichert.')}
                      />
                    ))}
                </View>
              </>
            ) : null}
          </Card>
        </>
      ) : (
        <Muted>Freigaben verwaltet {byId[doc.owner_id]?.first_name ?? 'die hochladende Person'}.</Muted>
      )}

      {doc.can_edit ? (
        <>
          <SectionTitle>Angaben</SectionTitle>
          <Card>
            <Field label="Titel" value={title} onChangeText={setTitle} />
            <Field label="Notiz" value={note} onChangeText={setNote} multiline />
            <Button label="Titel und Notiz speichern" variant="secondary" onPress={() => void patch({ title, note })} />
            <SectionTitle>Kategorie</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <Chip key={c} label={DOCUMENT_CATEGORY_LABELS[c]} selected={doc.category === c} onPress={() => void patch({ category: c })} />
              ))}
            </View>
            <SectionTitle>Gehört zu</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {members.filter((m) => m.is_active).map((m) => (
                <Chip key={m.id} label={m.first_name} selected={doc.person_ids.includes(m.id)} onPress={() => void patch({ person_ids: toggleIn(doc.person_ids, m.id) })} />
              ))}
            </View>
            {can('documents', 'delete') ? (
              armedDelete ? (
                <View className="flex-row flex-wrap gap-2">
                  <Button label="Dokument endgültig löschen" variant="danger" onPress={remove} />
                  <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
                </View>
              ) : (
                <Button label="Dokument löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
              )
            ) : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
