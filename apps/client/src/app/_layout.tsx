import '../../global.css';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/auth/AuthContext';
// Hintergrundaufgaben für die Ortung müssen beim Start registriert sein (iOS/Android)
import '@/locator/tracking';
import { ThemeController, useThemeColors } from '@/theme/theme';

function RootStack() {
  const { scheme, c } = useThemeColors();
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.surface },
          headerTintColor: c.text,
          contentStyle: { backgroundColor: c.background },
        }}
      >
        <Stack.Screen name="login" options={{ title: 'Anmelden', headerShown: false }} />
        <Stack.Screen name="(app)" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ThemeController />
        <RootStack />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
