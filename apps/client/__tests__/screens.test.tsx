import { fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native');
    return <Text>{`redirect:${href}`}</Text>;
  },
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  // Wie im echten Router: erneut ausführen, wenn sich der Callback ändert
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(cb, [cb]);
  },
}));

const store: { token: string | null } = { token: null };
jest.mock('@/lib/tokenStore', () => ({
  tokenStore: {
    getRefresh: async () => store.token,
    setRefresh: async (t: string | null) => {
      store.token = t;
    },
  },
}));

import { AuthProvider } from '@/auth/AuthContext';
import { FamilyProvider } from '@/lib/family';
import HomeScreen from '@/app/(app)/(tabs)/index';
import LoginScreen from '@/app/login';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const allNone = {
  dashboard: ['read'],
  calendar: ['read', 'create'],
  shopping: ['read'],
  messages: [],
  trips: [],
  tasks: [],
  documents: [],
  gallery: [],
  wishlists: [],
  meals: [],
  board: [],
  budget: [],
  locator: ['read'],
  users: ['read'],
};

const mia = {
  id: 'u-mia',
  username: 'mia',
  first_name: 'Mia',
  last_name: 'Muster',
  display_name: 'Mia Muster',
  role: 'child',
  is_active: true,
  has_avatar: false,
  avatar_version: null,
  email: 'mia@example.de',
  settings: { theme: 'system' },
  notification_settings: {},
  permissions: allNone,
  last_login_at: null,
};

beforeEach(() => {
  store.token = null;
});
afterEach(() => jest.restoreAllMocks());

test('Login: ohne Sitzung erscheint das Formular, leeres Absenden zeigt Hinweis', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(json({}, 401));
  await render(
    <AuthProvider>
      <LoginScreen />
    </AuthProvider>,
  );
  await fireEvent.press(await screen.findByRole('button', { name: 'Anmelden' }));
  expect(screen.getByTestId('error-banner')).toHaveTextContent(/Benutzername bzw\. E-Mail/);
});

test('Login: falsches Passwort zeigt die Meldung des Servers', async () => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).endsWith('/auth/login')
      ? json({ detail: 'Benutzername/E-Mail oder Passwort ist falsch.' }, 401)
      : json({}, 401),
  );
  await render(
    <AuthProvider>
      <LoginScreen />
    </AuthProvider>,
  );
  await fireEvent.changeText(await screen.findByLabelText('Benutzername oder E-Mail'), 'mia');
  await fireEvent.changeText(screen.getByLabelText('Passwort'), 'falsch-falsch');
  await fireEvent.press(screen.getByRole('button', { name: 'Anmelden' }));
  expect(await screen.findByTestId('error-banner')).toHaveTextContent(/Passwort ist falsch/);
});

test('Login: erfolgreiche Anmeldung leitet zur Startseite', async () => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).endsWith('/auth/login')
      ? json({ access_token: 'A', token_type: 'bearer', expires_in: 900, refresh_token: 'R', user: mia })
      : json({}, 401),
  );
  await render(
    <AuthProvider>
      <LoginScreen />
    </AuthProvider>,
  );
  await fireEvent.changeText(await screen.findByLabelText('Benutzername oder E-Mail'), 'mia');
  await fireEvent.changeText(screen.getByLabelText('Passwort'), 'Richtiges-Passwort-1');
  await fireEvent.press(screen.getByRole('button', { name: 'Anmelden' }));
  expect(await screen.findByText('redirect:/')).toBeTruthy();
  expect(store.token).toBe('R');
});

test('Startseite: Begrüßung und nur Kacheln mit Berechtigung', async () => {
  store.token = 'R';
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const u = String(url);
    if (u.endsWith('/auth/refresh'))
      return json({ access_token: 'A', token_type: 'bearer', expires_in: 900, refresh_token: 'R2', user: mia });
    if (u.endsWith('/users')) return json([mia]);
    if (u.endsWith('/location/family'))
      return json([
        {
          user_id: mia.id,
          status: 'on',
          at_place: 'Schule',
          location: {
            latitude: 52.5,
            longitude: 13.4,
            accuracy_m: 20,
            motion: 'stationary',
            source: 'gps',
            simulated: false,
            recorded_at: new Date().toISOString(),
            received_at: new Date().toISOString(),
            age_seconds: 120,
            stale: false,
            battery_level: null,
            battery_charging: null,
          },
        },
      ]);
    return json({}, 404);
  });
  await render(
    <AuthProvider>
      <FamilyProvider>
        <HomeScreen />
      </FamilyProvider>
    </AuthProvider>,
  );
  expect(await screen.findByText(/Mia!/)).toBeTruthy();
  // Kind: Familie, Kalender, Einkauf, Benachrichtigungen, Karte – keine Aufgaben/Nachrichten
  for (const id of ['family', 'calendar', 'shopping', 'notifications', 'locator']) {
    expect(screen.getByTestId(`widget-${id}`)).toBeTruthy();
  }
  for (const id of ['tasks', 'messages', 'reminders']) {
    expect(screen.queryByTestId(`widget-${id}`)).toBeNull();
  }
  expect(await screen.findByText('Kind')).toBeTruthy(); // Rolle in der Familienkachel
  // Familienkarte mit echten Daten (seit Phase 6)
  expect(await screen.findByText('Mia · Schule')).toBeTruthy();
  expect(screen.getByText('vor 2 Min.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Startseite anpassen' })).toBeTruthy();
});

test('Startseite: gespeicherte Auswahl und Reihenfolge werden übernommen', async () => {
  store.token = 'R';
  const custom = { ...mia, settings: { theme: 'system', dashboard_widgets: ['locator', 'family', 'tasks'] } };
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const u = String(url);
    if (u.endsWith('/auth/refresh'))
      return json({ access_token: 'A', token_type: 'bearer', expires_in: 900, refresh_token: 'R2', user: custom });
    if (u.endsWith('/users')) return json([mia]);
    return json({}, 404);
  });
  await render(
    <AuthProvider>
      <FamilyProvider>
        <HomeScreen />
      </FamilyProvider>
    </AuthProvider>,
  );
  await screen.findByText(/Mia!/);
  const ids = screen.getAllByTestId(/^widget-/).map((n) => n.props.testID);
  expect(ids).toEqual(['widget-locator', 'widget-family']); // 'tasks' fehlt: keine Berechtigung
});
