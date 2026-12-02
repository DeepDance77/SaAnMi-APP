import {
  ApiError,
  api,
  apiGet,
  fetchHealth,
  getAccessToken,
  getApiBaseUrl,
  loginRequest,
  setAccessToken,
  setOnAuthLost,
} from '@/lib/api';

// Sicherer Speicher als einfache Attrappe im Arbeitsspeicher
const store: { token: string | null } = { token: null };
jest.mock('@/lib/tokenStore', () => ({
  tokenStore: {
    getRefresh: async () => store.token,
    setRefresh: async (t: string | null) => {
      store.token = t;
    },
  },
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const okHealth = {
  status: 'ok',
  app: 'SaAnMi APP',
  version: '0.2.0',
  environment: 'test',
  time: '2026-12-02T08:00:00Z',
};
const tokenBody = (access: string, refresh: string) => ({
  access_token: access,
  token_type: 'bearer',
  expires_in: 900,
  refresh_token: refresh,
  user: { id: 'u1', first_name: 'Mia' },
});

beforeEach(() => {
  store.token = null;
  setAccessToken(null);
  setOnAuthLost(null);
});
afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.EXPO_PUBLIC_API_URL;
});

test('Basis-URL nutzt EXPO_PUBLIC_API_URL ohne abschließenden Schrägstrich', () => {
  process.env.EXPO_PUBLIC_API_URL = 'https://familie.example/api/';
  expect(getApiBaseUrl()).toBe('https://familie.example/api');
});

test('fetchHealth ruft /v1/health ohne Anmeldung auf', async () => {
  process.env.EXPO_PUBLIC_API_URL = 'https://familie.example/api';
  const spy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(json(okHealth));
  await expect(fetchHealth()).resolves.toEqual(okHealth);
  expect(spy.mock.calls[0][0]).toBe('https://familie.example/api/v1/health');
});

test('Fehlermeldungen des Servers werden übernommen (auch Validierungsfehler)', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(json({ detail: 'Dafür fehlt dir die Berechtigung.' }, 403));
  await expect(apiGet('/x')).rejects.toMatchObject({ status: 403, message: 'Dafür fehlt dir die Berechtigung.' });
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    json({ detail: [{ msg: 'Value error, Ungültige E-Mail-Adresse' }] }, 422),
  );
  await expect(apiGet('/x')).rejects.toMatchObject({ message: 'Ungültige E-Mail-Adresse' });
});

test('Netzwerkfehler werden als "Server nicht erreichbar" gemeldet', async () => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
  await expect(apiGet('/health')).rejects.toEqual(new ApiError('Server nicht erreichbar'));
});

test('Login speichert Refresh-Token sicher und Access-Token nur im Speicher', async () => {
  const spy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(json(tokenBody('A1', 'R1')));
  await loginRequest('mia', 'geheim-geheim');
  expect(getAccessToken()).toBe('A1');
  expect(store.token).toBe('R1');
  const body = JSON.parse(spy.mock.calls[0][1]!.body as string);
  expect(body).toMatchObject({ login: 'mia', client: 'native' });
});

test('bei 401 wird einmal erneuert und die Anfrage wiederholt', async () => {
  store.token = 'R1';
  setAccessToken('ALT');
  const spy = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(json({ detail: 'abgelaufen' }, 401))
    .mockResolvedValueOnce(json(tokenBody('NEU', 'R2')))
    .mockResolvedValueOnce(json({ ok: true }));
  await expect(api('/me')).resolves.toEqual({ ok: true });
  expect(store.token).toBe('R2');
  const retryHeaders = spy.mock.calls[2][1]!.headers as Record<string, string>;
  expect(retryHeaders.Authorization).toBe('Bearer NEU');
});

test('gleichzeitige 401-Antworten lösen nur EINE Erneuerung aus', async () => {
  store.token = 'R1';
  let refreshCalls = 0;
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const u = String(url);
    if (u.endsWith('/auth/refresh')) {
      refreshCalls++;
      return json(tokenBody('NEU', 'R2'));
    }
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    return auth === 'Bearer NEU' ? json({ ok: true }) : json({}, 401);
  });
  await Promise.all([api('/a'), api('/b'), api('/c')]);
  expect(refreshCalls).toBe(1);
});

test('scheitert die Erneuerung, wird abgemeldet', async () => {
  store.token = 'R1';
  const lost = jest.fn();
  setOnAuthLost(lost);
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(json({}, 401))
    .mockResolvedValueOnce(json({ detail: 'Sitzung ungültig' }, 401));
  await expect(api('/me')).rejects.toMatchObject({ status: 401 });
  expect(lost).toHaveBeenCalled();
  expect(store.token).toBeNull();
});
