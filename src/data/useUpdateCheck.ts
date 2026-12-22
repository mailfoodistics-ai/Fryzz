import { useQuery } from '@tanstack/react-query';
import { checkForUpdate, getUpdateSettings } from './appUpdates';
import { useSync } from '@/state/sync';

/** How often the app asks GitHub for a new release while it is open. */
const CHECK_EVERY_MS = 120_000;

/**
 * One update check for the whole app. Home and the top bar ask together, so a
 * new release shows within two minutes with one network call, and the GitHub
 * rate limit stays safe.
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
    refetchInterval: enabled ? CHECK_EVERY_MS : false,
    refetchOnWindowFocus: true,
    retry: false,
  });
}
