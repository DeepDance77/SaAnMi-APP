import type { ShoppingItem, Store } from '@saanmi/shared-types';

import { formatSize } from '@/lib/files';
import { wsUrl } from '@/lib/realtime';
import { groupByStore } from '@/shopping/group';

const item = (name: string, store_id: string | null): ShoppingItem => ({
  id: name,
  list_id: 'l1',
  name,
  quantity: null,
  note: null,
  category: null,
  store_id,
  checked: false,
  checked_at: null,
  checked_by: null,
  created_by: null,
});

test('Artikel werden nach Geschäft in Geschäftsreihenfolge gruppiert', () => {
  const stores: Store[] = [
    { id: 's1', name: 'Aldi', sort_order: 0, favorite: false },
    { id: 's2', name: 'dm', sort_order: 1, favorite: true },
  ];
  const groups = groupByStore([item('Shampoo', 's2'), item('Milch', 's1'), item('Batterien', null), item('Brot', 's1'), item('Alt', 'gelöscht')], stores);
  expect(groups.map((g) => [g.title, g.items.map((i) => i.name)])).toEqual([
    ['Aldi', ['Milch', 'Brot']],
    ['dm', ['Shampoo']],
    ['Ohne Geschäft', ['Batterien', 'Alt']],
  ]);
});

test('WebSocket-Adresse aus der API-Adresse', () => {
  expect(wsUrl('https://familie.example/api')).toBe('wss://familie.example/api/v1/ws');
  expect(wsUrl('http://127.0.0.1:8000/api')).toBe('ws://127.0.0.1:8000/api/v1/ws');
  expect(wsUrl('/api', { protocol: 'https:', host: 'familie.example' })).toBe('wss://familie.example/api/v1/ws');
  expect(wsUrl('/api', { protocol: 'http:', host: 'localhost:8081' })).toBe('ws://localhost:8081/api/v1/ws');
});

test('Dateigrößen auf Deutsch', () => {
  expect(formatSize(512)).toBe('512 B');
  expect(formatSize(2048)).toBe('2 KB');
  expect(formatSize(3.5 * 1024 * 1024)).toBe('3,5 MB');
});
