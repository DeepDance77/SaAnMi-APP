import { fireEvent, render, screen } from '@testing-library/react-native';

import { ServerStatus } from '@/components/ServerStatus';

afterEach(() => jest.restoreAllMocks());

test('zeigt Version bei erreichbarem Server', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(
      JSON.stringify({ status: 'ok', app: 'SaAnMi APP', version: '0.1.0', environment: 'test', time: '' }),
      { status: 200 },
    ),
  );
  await render(<ServerStatus />);
  expect(await screen.findByTestId('server-ok')).toHaveTextContent('Verbunden · Version 0.1.0');
});

test('zeigt Fehler und erlaubt erneuten Versuch', async () => {
  const spy = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
  await render(<ServerStatus />);
  expect(await screen.findByTestId('server-error')).toHaveTextContent('Server nicht erreichbar');
  await fireEvent.press(screen.getByRole('button', { name: 'Erneut versuchen' }));
  await screen.findByTestId('server-error');
  expect(spy).toHaveBeenCalledTimes(2);
});
