import type {
  PermissionMap,
  PermissionsView,
  Role,
  UserAdmin,
  UserUpdateInput,
} from '@saanmi/shared-types';
import {
  FEATURE_AREA_LABELS,
  FEATURE_AREAS,
  PERMISSION_ACTION_LABELS,
  PERMISSION_ACTIONS,
  ROLE_LABELS,
  ROLES,
} from '@saanmi/shared-types';
import { validatePassword } from '@saanmi/validation';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { RETIRED_AREAS } from '@/navigation/menu';
import { Avatar } from '@/components/Avatar';
import {
  Body,
  Button,
  Card,
  Chip,
  ErrorBanner,
  Field,
  Loading,
  Muted,
  Screen,
  SuccessBanner,
  ToggleRow,
} from '@/components/ui';
import { api } from '@/lib/api';
import { diffOverrides, toggle } from '@/lib/permissions';
import { pickImageForm } from '@/lib/upload';

export default function EditUserScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user: me } = useAuth();
  const [u, setU] = useState<UserAdmin | null>(null);
  const [form, setForm] = useState<UserUpdateInput>({});
  const [perms, setPerms] = useState<PermissionsView | null>(null);
  const [desired, setDesired] = useState<PermissionMap | null>(null);
  const [newPw, setNewPw] = useState('');
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    const [user, p] = await Promise.all([
      api<UserAdmin>(`/admin/users/${id}`),
      api<PermissionsView>(`/admin/users/${id}/permissions`),
    ]);
    setU(user);
    setForm({
      first_name: user.first_name,
      last_name: user.last_name,
      username: user.username,
      email: user.email,
      role: user.role,
    });
    setPerms(p);
    setDesired(p.effective);
  }, [id]);

  useEffect(() => {
    load().catch((e: Error) => setMsg({ err: e.message }));
  }, [load]);

  if (!u || !perms || !desired) {
    return msg.err ? (
      <Screen>
        <ErrorBanner message={msg.err} />
      </Screen>
    ) : (
      <Loading />
    );
  }

  const isSelf = me?.id === u.id;
  const targetIsAdmin = u.role === 'admin';
  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setMsg({});
    try {
      const ok = await fn();
      if (ok) setMsg({ ok });
    } catch (e) {
      setMsg({ err: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run('save', async () => {
      const changes: UserUpdateInput = {};
      (Object.keys(form) as (keyof UserUpdateInput)[]).forEach((k) => {
        if (form[k] !== undefined && form[k] !== u[k]) (changes as Record<string, unknown>)[k] = form[k];
      });
      if (!Object.keys(changes).length) return 'Keine Änderungen.';
      setU(await api<UserAdmin>(`/admin/users/${u.id}`, { method: 'PATCH', json: changes }));
      const p = await api<PermissionsView>(`/admin/users/${u.id}/permissions`);
      setPerms(p);
      setDesired(p.effective);
      return 'Gespeichert.';
    });

  const setActive = (active: boolean) =>
    run('active', async () => {
      setU(await api<UserAdmin>(`/admin/users/${u.id}`, { method: 'PATCH', json: { is_active: active } }));
      return active ? 'Konto aktiviert.' : 'Konto deaktiviert, alle Geräte abgemeldet.';
    });

  const savePermissions = () =>
    run('perms', async () => {
      const p = await api<PermissionsView>(`/admin/users/${u.id}/permissions`, {
        method: 'PUT',
        json: { overrides: diffOverrides(perms.defaults, desired) },
      });
      setPerms(p);
      setDesired(p.effective);
      return 'Berechtigungen gespeichert. Sie gelten sofort.';
    });

  const setPassword = () =>
    run('pw', async () => {
      const v = validatePassword(newPw);
      if (!v.ok) throw new Error(v.errors[0]);
      await api(`/admin/users/${u.id}/password`, { method: 'PUT', json: { new_password: newPw } });
      setNewPw('');
      return 'Neues Passwort gesetzt. Alle Geräte des Benutzers wurden abgemeldet.';
    });

  const unlock = () =>
    run('unlock', async () => {
      setU(await api<UserAdmin>(`/admin/users/${u.id}/unlock`, { method: 'POST' }));
      return 'Konto entsperrt.';
    });

  const avatar = () =>
    run('avatar', async () => {
      const form = await pickImageForm();
      if (!form) return;
      setU(await api<UserAdmin>(`/admin/users/${u.id}/avatar`, { method: 'PUT', form }));
      return 'Profilbild aktualisiert.';
    });

  const remove = () =>
    run('delete', async () => {
      await api(`/admin/users/${u.id}`, { method: 'DELETE' });
      router.back();
    });

  const locked = u.locked_until && new Date(u.locked_until) > new Date();
  const set = (k: keyof UserUpdateInput) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Screen>
      <Card>
        <View className="flex-row items-center gap-4">
          <Avatar user={u} size={64} />
          <View className="flex-1">
            <Body>{u.display_name}</Body>
            <Muted>
              {ROLE_LABELS[u.role]} · {u.is_active ? 'aktiv' : 'deaktiviert'}
              {locked ? ' · gesperrt' : ''}
            </Muted>
            <Muted>
              Letzte Anmeldung:{' '}
              {u.last_login_at ? new Date(u.last_login_at).toLocaleString('de-DE') : 'noch nie'}
            </Muted>
          </View>
        </View>
        <Button label="Profilbild ändern" variant="secondary" onPress={avatar} loading={busy === 'avatar'} />
      </Card>

      <ErrorBanner message={msg.err} />
      <SuccessBanner message={msg.ok} />

      <Card title="Stammdaten">
        <Field label="Vorname" value={form.first_name ?? ''} onChangeText={set('first_name')} />
        <Field label="Nachname" value={form.last_name ?? ''} onChangeText={set('last_name')} />
        <Field label="Benutzername" value={form.username ?? ''} onChangeText={set('username')} autoCapitalize="none" />
        <Field label="E-Mail" value={form.email ?? ''} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" />
        <Muted>Rolle</Muted>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {ROLES.filter((r) => r !== 'admin' || me?.role === 'admin').map((r) => (
            <Chip
              key={r}
              label={ROLE_LABELS[r]}
              selected={form.role === r}
              onPress={() => !isSelf && setForm((f) => ({ ...f, role: r as Role }))}
            />
          ))}
        </View>
        {isSelf ? <Muted>Die eigene Rolle kann nicht geändert werden.</Muted> : null}
        <Button label="Speichern" onPress={save} loading={busy === 'save'} />
      </Card>

      <Card title="Berechtigungen">
        {targetIsAdmin ? (
          <Muted>Administratoren haben immer alle Rechte.</Muted>
        ) : (
          <>
            <Muted>
              Grundlage sind die Standardrechte der Rolle „{ROLE_LABELS[u.role]}“. Markierte
              Abweichungen (●) gelten nur für diese Person.
            </Muted>
            {FEATURE_AREAS.filter((area) => !RETIRED_AREAS.has(area)).map((area) => (
              <View key={area} className="gap-1 border-t border-light-border pt-2 dark:border-dark-border">
                <Text className="text-sm font-medium text-light-text dark:text-dark-text">
                  {FEATURE_AREA_LABELS[area]}
                </Text>
                <View className="flex-row flex-wrap gap-1">
                  {PERMISSION_ACTIONS.map((action) => {
                    const on = desired[area].includes(action);
                    const changed = on !== perms.defaults[area].includes(action);
                    const label = `${PERMISSION_ACTION_LABELS[action]}${changed ? ' ●' : ''}`;
                    return (
                      <Pressable
                        key={action}
                        accessibilityRole="checkbox"
                        aria-checked={on}
                        accessibilityLabel={`${FEATURE_AREA_LABELS[area]}: ${PERMISSION_ACTION_LABELS[action]}`}
                        onPress={() => setDesired(toggle(desired, area, action))}
                        className={`rounded-sm px-2 py-1 ${on ? 'bg-light-primary dark:bg-dark-primary' : 'bg-light-surfaceMuted dark:bg-dark-surfaceMuted'}`}
                      >
                        <Text className={`text-xs ${on ? 'text-light-primaryText dark:text-dark-primaryText' : 'text-light-textMuted dark:text-dark-textMuted'}`}>
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
            <View className="flex-row flex-wrap gap-2">
              <Button label="Berechtigungen speichern" onPress={savePermissions} loading={busy === 'perms'} />
              <Button label="Auf Rollenstandard zurücksetzen" variant="secondary" onPress={() => setDesired(perms.defaults)} />
            </View>
          </>
        )}
      </Card>

      <Card title="Sicherheit">
        <Field label="Neues Passwort setzen" value={newPw} onChangeText={setNewPw} secureTextEntry autoComplete="new-password" />
        <Button label="Passwort setzen" variant="secondary" onPress={setPassword} loading={busy === 'pw'} />
        {locked ? <Button label="Konto entsperren" variant="secondary" onPress={unlock} loading={busy === 'unlock'} /> : null}
        {!isSelf ? (
          <ToggleRow label="Konto aktiv" value={u.is_active} onChange={setActive} disabled={busy === 'active'} />
        ) : null}
      </Card>

      {!isSelf ? (
        <Card title="Benutzer löschen">
          <Muted>Löscht das Konto endgültig. Dies kann nicht rückgängig gemacht werden.</Muted>
          {confirmDelete ? (
            <View className="flex-row flex-wrap gap-2">
              <Button label="Endgültig löschen" variant="danger" onPress={remove} loading={busy === 'delete'} />
              <Button label="Abbrechen" variant="secondary" onPress={() => setConfirmDelete(false)} />
            </View>
          ) : (
            <Button label="Löschen …" variant="danger" onPress={() => setConfirmDelete(true)} />
          )}
        </Card>
      ) : null}
    </Screen>
  );
}
