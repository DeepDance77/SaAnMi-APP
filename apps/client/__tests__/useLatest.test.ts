import { renderHook } from '@testing-library/react-native';

import { useLatestRequest } from '@/lib/useLatest';

test('veraltete Antworten überschreiben keine neueren (schneller Filterwechsel)', async () => {
  const { result } = await renderHook(() => useLatestRequest());
  const seen: string[] = [];
  let resolveSlow: (v: string) => void = () => {};
  const slow = new Promise<string>((r) => (resolveSlow = r));
  result.current(slow, (v) => seen.push(v));
  result.current(Promise.resolve('neu'), (v) => seen.push(v));
  await Promise.resolve();
  resolveSlow('alt');
  await new Promise((r) => setTimeout(r, 0));
  expect(seen).toEqual(['neu']);
});
