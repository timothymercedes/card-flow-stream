import type { SavedCollection } from '@/lib/savedCenter';
import { tx, useTxLanguage } from '@/lib/phase2Text';

export function SavedCollectionPicker({ itemKey, label, collections, ready, onToggle }: { itemKey: string; label: string; collections: SavedCollection[]; ready: boolean; onToggle: (id: string, key: string) => void }) {
  useTxLanguage();
  if (!ready) return null;
  return <label className="mt-3 block text-[10px] font-semibold text-muted-foreground">{tx('Private collection')}
    <select aria-label={tx('Organize {{label}} in a private collection', { label })} value="" disabled={collections.length === 0} onChange={event => { if (event.target.value) onToggle(event.target.value, itemKey); event.target.value = ''; }} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-input px-2 text-xs text-foreground disabled:opacity-60">
      <option value="">{collections.length === 0 ? tx('Create a collection first') : tx('Add to or remove from a collection')}</option>
      {collections.map(collection => <option key={collection.id} value={collection.id}>{collection.itemKeys.includes(itemKey) ? tx('Remove from {{label}}', { label: collection.name }) : tx('Add to {{label}}', { label: collection.name })}</option>)}
    </select>
  </label>;
}