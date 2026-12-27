import { useQuery } from '@tanstack/react-query';
import { checkForUpdate, getUpdateSettings } from './appUpdates';
import { useSync } from '@/state/sync';

/** How often the app reads the release page while it is open. */
const CHECK_EVERY_MS = 15 * 60_000;
/** GitHub did not answer. Wait longer on each new failure. */
const MAX_BACKOFF_MS = 60 * 60_000;

/**
 * One update check for the whole app. Home and the top bar ask together, so a
 * new release shows with one small call.
 *
 * A release is rare, so the app reads the release page every 15 minutes only.
 * A few minutes are added at random, so the phones of one shop never ask at
 * the same second. When the answer fails, the wait grows up to one hour.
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
      const jitter = Math.floor(Math.random() * 180_000);
      if (failures <= 0) return CHECK_EVERY_MS + jitter;
      return Math.min(MAX_BACKOFF_MS, CHECK_EVERY_MS * 2 ** Math.min(failures, 3)) + jitter;
    },
    refetchOnWindowFocus: true,
    retry: false,
  });
}
