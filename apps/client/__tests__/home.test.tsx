import { render, screen } from '@testing-library/react-native';

import HomeScreen from '@/app/index';

test('Startseite zeigt Begrüßung und geplante Module inkl. Family Locator', async () => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
  await render(<HomeScreen />);
  expect(screen.getByText('Willkommen bei SaAnMi APP')).toBeTruthy();
  expect(screen.getByText('SaAnMi Family Locator')).toBeTruthy();
  expect(screen.getByText('Einkaufsmanager')).toBeTruthy();
  await screen.findByTestId('server-error');
});
