import { useMemo } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useActivityHistory } from '@/hooks/useActivityHistory';
import { DEFAULT_DISCOVERY, learnedDiscoveryTerms } from '@/lib/discoveryPreferences';
/** Uses only the caller's existing private account-synced activity; never changes visibility or search. */
export function useDiscoveryPreferences() {
  const { user } = useAuth();
  const { history, ready, save } = useActivityHistory(user?.id);
  const preferences = history.discovery ?? DEFAULT_DISCOVERY;
  const learned = useMemo(() => learnedDiscoveryTerms(preferences, history.viewed), [preferences, history.viewed]);
  return { preferences, learned, history, ready, save, userId: user?.id };
}
