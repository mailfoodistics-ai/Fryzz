import { useQuery } from '@tanstack/react-query';
import { checkForUpdate, getUpdateSettings } from './appUpdates';
import { useSync } from '@/state/sync';

/** How often the app asks GitHub for a new release while it is open. */
const CHECK_EVERY_MS = 120_000;
/** GitHub refused or the phone is offline. Wait longer on each new failure. */
const MAX_BACKOFF_MS = 30 * 60_000;

/**
 * One update check for the whole app. Home and the top bar ask together, so a
 * new release shows within two minutes with one network call.
 *
 * GitHub allows only 60 anonymous calls per hour for one address, and a shop
 * can share one address. When GitHub refuses, the wait grows: 2 minutes, then
 * 4, 8, 16 and at most 30 minutes. One good answer brings it back to 2 minutes.
 */
export function useUpdateCheck() {
  const online = useSync((state) => state.online);
  const settings = useQuery({ queryKey: ['updateSettings'], queryFn: getUpdateSettings });
  const enabled = !!settings.data?.manifestUrl && (settings.data?.autoCheck ?? true) && online;
  return useQuery({
    queryKey: ['updateCheck'],
    queryFn: checkForUpdate,
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: (query) => {
      if (!enabled) return false;
      const failures = query.state.fetchFailureCount ?? 0;
      if (failures <= 0) return CHECK_EVERY_MS;
      const refused = String((query.state.error as Error | null)?.message ?? '').includes('GitHub is busy');
      if (refused) return MAX_BACKOFF_MS;
      return Math.min(MAX_BACKOFF_MS, CHECK_EVERY_MS * 2 ** Math.min(failures, 4));
    },
    refetchOnWindowFocus: true,
    retry: false,
  });
}
