import type { Role, UserAdmin, UserCreateInput } from '@saanmi/shared-types';
import { ROLE_LABELS, ROLES } from '@saanmi/shared-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { validateNewUser } from '@/lib/validators';

export default function NewUserScreen() {
  const { user } = useAuth();
  const [form, setForm] = useState<UserCreateInput>({
    username: '',
    email: '',
    first_name: '',
    last_name: '',
    role: 'adult',
    password: '',
  });
  const [errors, setErrors] = useState<ReturnType<typeof validateNewUser>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (key: keyof UserCreateInput) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  // Nur Administratoren dürfen weitere Administratoren anlegen (wird im Backend erzwungen)
  const roles = ROLES.filter((r) => r !== 'admin' || user?.role === 'admin');

  const submit = async () => {
    const v = validateNewUser(form);
    setErrors(v);
    if (Object.keys(v).length) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api<UserAdmin>('/admin/users', { method: 'POST', json: form });
      router.replace({ pathname: '/admin/users/[id]', params: { id: created.id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Field label="Vorname" value={form.first_name} onChangeText={set('first_name')} error={errors.first_name} />
        <Field label="Nachname" value={form.last_name} onChangeText={set('last_name')} error={errors.last_name} />
        <Field label="Benutzername" value={form.username} onChangeText={set('username')} autoCapitalize="none" autoCorrect={false} error={errors.username} />
        <Field label="E-Mail" value={form.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" error={errors.email} />
        <Field label="Startpasswort (mind. 10 Zeichen)" value={form.password} onChangeText={set('password')} secureTextEntry autoComplete="new-password" error={errors.password} />
        <Muted>Gib das Startpasswort persönlich weiter. Es kann danach im Profil geändert werden.</Muted>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {roles.map((r) => (
            <Chip key={r} label={ROLE_LABELS[r]} selected={form.role === r} onPress={() => setForm((f) => ({ ...f, role: r as Role }))} />
          ))}
        </View>
        <ErrorBanner message={error} />
        <Button label="Anlegen" onPress={submit} loading={busy} />
      </Card>
    </Screen>
  );
}
