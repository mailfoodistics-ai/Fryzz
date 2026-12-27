import { Redirect } from 'expo-router';
import { homeForRole } from '@/lib/roles';
import { useAppStatus } from '@/state/app';
import { useAuth } from '@/state/auth';

export default function Index() {
  const configured = useAppStatus((state) => state.configured);
  const user = useAuth((state) => state.user);
  if (!configured) return <Redirect href="/welcome" />;
  if (!user) return <Redirect href="/login" />;
  // Each role opens its own dashboard.
  return <Redirect href={homeForRole(user.role) as never} />;
}
