import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, ErrorBanner, Field, Loading, Muted } from '@/components/ui';

export default function LoginScreen() {
  const { state, login } = useAuth();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === 'loading') return <Loading />;
  if (state.status === 'signedIn') return <Redirect href="/" />;

  const submit = async () => {
    if (!name.trim() || !password) {
      setError('Bitte Benutzername bzw. E-Mail und Passwort eingeben.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(name, password);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Tastatur (Android edge-to-edge) darf das Passwortfeld nicht verdecken
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <View className="flex-1 items-center justify-center bg-light-background p-4 dark:bg-dark-background">
        <View className="w-full max-w-sm gap-4">
          <View className="items-center gap-1">
            <Text className="text-3xl font-bold text-light-text dark:text-dark-text">SaAnMi APP</Text>
            <Muted>Eure Familienplattform</Muted>
          </View>
          <Card>
            <Field
              label="Benutzername oder E-Mail"
              value={name}
              onChangeText={setName}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
            />
            <Field
              label="Passwort"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
            />
            <ErrorBanner message={error} />
            <Button label="Anmelden" onPress={submit} loading={busy} />
          </Card>
          <Muted>
            Konten werden vom Familien-Administrator angelegt. Passwort vergessen? Bitte wende dich an den Administrator.
          </Muted>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
