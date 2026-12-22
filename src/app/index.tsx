import { Redirect } from 'expo-router';
import { useAppStatus } from '@/state/app';
import { useAuth } from '@/state/auth';

export default function Index() {
  const configured = useAppStatus((state) => state.configured);
  const user = useAuth((state) => state.user);
  if (!configured) return <Redirect href="/welcome" />;
  if (!user) return <Redirect href="/login" />;
  return <Redirect href="/(app)/home" />;
}
