import type { ShoppingItem, Store } from '@saanmi/shared-types';

/** Artikel nach Geschäft gruppieren (Reihenfolge der Geschäfte), ohne Geschäft zuletzt. */
export function groupByStore(items: ShoppingItem[], stores: Store[]): { title: string; items: ShoppingItem[] }[] {
  const groups: { title: string; items: ShoppingItem[] }[] = [];
  for (const s of stores) {
    const list = items.filter((i) => i.store_id === s.id);
    if (list.length) groups.push({ title: s.name, items: list });
  }
  const rest = items.filter((i) => !i.store_id || !stores.some((s) => s.id === i.store_id));
  if (rest.length) groups.push({ title: 'Ohne Geschäft', items: rest });
  return groups;
}
