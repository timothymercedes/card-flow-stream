import { useMemo } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useActivityHistory } from '@/hooks/useActivityHistory';
import { useSearchTerm } from '@/lib/searchTerm';
import { DEFAULT_DISCOVERY, learnedDiscoveryTerms } from '@/lib/discoveryPreferences';
/** Uses only the caller's existing private account-synced activity; never changes visibility or search. */
export function useDiscoveryPreferences() {
  const { user } = useAuth();
  const { history, ready, save } = useActivityHistory(user?.id);
  const term = useSearchTerm();
  const saved = history.discovery ?? DEFAULT_DISCOVERY;
  // On the search results page the same sections show only what fits the search.
  const preferences = useMemo(() => (term ? { ...saved, search: term } : saved), [saved, term]);
  const learned = useMemo(() => learnedDiscoveryTerms(preferences, history.viewed), [preferences, history.viewed]);
  return { preferences, saved, learned, history, ready, save, userId: user?.id };
}
