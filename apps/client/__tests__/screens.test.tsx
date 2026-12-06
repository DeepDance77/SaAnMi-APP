import { fireEvent, render, screen } from '@testing-library/react-native';

// Ränder für edge-to-edge (im Test: 0)
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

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
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) =>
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
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) =>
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
    if (u.includes('/calendar/occurrences'))
      return json([{ event_id: 'e1', title: 'Zahnarzt', start_at: '2099-01-02T09:00:00Z', all_day: false, participant_ids: [] }]);
    if (u.endsWith('/shopping/items'))
      return json(
        ['Milch', 'Brot', 'Eier', 'Käse', 'Äpfel', 'Reis', 'Nudeln'].map((name, i) => ({
          id: `i${i}`,
          list_id: 'l1',
          name,
          quantity: i === 0 ? '2 l' : null,
          store_id: i === 0 ? 's1' : null,
          checked: false,
        })),
      );
    if (u.endsWith('/shopping/stores')) return json([{ id: 's1', name: 'Aldi', sort_order: 0, favorite: false }]);
    if (u.includes('/notifications')) return json([{ id: 'n1', title: 'Neuer Termin', created_at: '2026-12-06T10:00:00Z' }]);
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
  // Kind: Familie, Kalender, Einkauf, Benachrichtigungen – keine Aufgaben/Nachrichten
  for (const id of ['family', 'calendar', 'shopping', 'notifications']) {
    expect(await screen.findByTestId(`widget-${id}`)).toBeTruthy();
  }
  // Einkauf: kurze Übersicht der Artikel (Menge, Geschäft), nicht alles
  expect(screen.getByText(/^Milch/)).toBeTruthy();
  expect(screen.getByText('Aldi')).toBeTruthy();
  expect(screen.getByText('Äpfel')).toBeTruthy();
  expect(screen.queryByText('Reis')).toBeNull();
  expect(screen.getByText('+ 2 weitere Artikel')).toBeTruthy();
  // Ganze Kachel antippen öffnet den Bereich
  const { router } = require('expo-router');
  await fireEvent.press(screen.getByRole('button', { name: 'Einkauf öffnen' }));
  expect(router.push).toHaveBeenCalledWith('/shopping');
  // Familienkarte gibt es seit 0.12.0 nicht mehr – auch nicht bei Leserecht
  for (const id of ['tasks', 'messages', 'reminders', 'locator']) {
    expect(screen.queryByTestId(`widget-${id}`)).toBeNull();
  }
  expect(await screen.findByText('Kind')).toBeTruthy(); // Rolle in der Familienkachel
  expect(screen.getByRole('button', { name: 'Startseite anpassen' })).toBeTruthy();
});

test('Startseite: leere Bereiche erscheinen nicht als Kachel', async () => {
  store.token = 'R';
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const u = String(url);
    if (u.endsWith('/auth/refresh'))
      return json({ access_token: 'A', token_type: 'bearer', expires_in: 900, refresh_token: 'R2', user: mia });
    if (u.endsWith('/users')) return json([mia]);
    if (u.endsWith('/shopping/items')) return json([{ id: 'x', list_id: 'l1', name: 'Gekauft', store_id: null, checked: true }]);
    return json([]); // keine Termine, keine Benachrichtigungen
  });
  await render(
    <AuthProvider>
      <FamilyProvider>
        <HomeScreen />
      </FamilyProvider>
    </AuthProvider>,
  );
  expect(await screen.findByTestId('widget-family')).toBeTruthy();
  for (const id of ['calendar', 'shopping', 'notifications']) expect(screen.queryByTestId(`widget-${id}`)).toBeNull();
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
  const ids = (await screen.findAllByTestId(/^widget-/)).map((n) => n.props.testID);
  // 'locator' (entfernte Familienkarte) wird übersprungen, 'tasks' fehlt: keine Berechtigung
  expect(ids).toEqual(['widget-family']);
});
