import { ApiError, apiGet, fetchHealth, getApiBaseUrl } from '@/lib/api';

const okHealth = {
  status: 'ok',
  app: 'SaAnMi APP',
  version: '0.1.0',
  environment: 'test',
  time: '2026-12-02T08:00:00Z',
};

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.EXPO_PUBLIC_API_URL;
});

test('Basis-URL nutzt EXPO_PUBLIC_API_URL ohne abschließenden Schrägstrich', () => {
  process.env.EXPO_PUBLIC_API_URL = 'https://familie.example/api/';
  expect(getApiBaseUrl()).toBe('https://familie.example/api');
});

test('fetchHealth ruft /v1/health auf und liefert die Antwort', async () => {
  process.env.EXPO_PUBLIC_API_URL = 'https://familie.example/api';
  const spy = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(okHealth), { status: 200 }));
  await expect(fetchHealth()).resolves.toEqual(okHealth);
  expect(spy.mock.calls[0][0]).toBe('https://familie.example/api/v1/health');
});

test('HTTP-Fehler werden als ApiError mit Status gemeldet', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('x', { status: 503 }));
  await expect(apiGet('/health')).rejects.toMatchObject({ name: 'ApiError', status: 503 });
});

test('Netzwerkfehler werden als "Server nicht erreichbar" gemeldet', async () => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
  await expect(apiGet('/health')).rejects.toEqual(new ApiError('Server nicht erreichbar'));
});
