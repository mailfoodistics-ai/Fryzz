import { create } from 'zustand';
import type { AuthUser } from '@/data/auth';

type AuthState = {
  user: AuthUser | null;
  setUser: (user: AuthUser | null) => void;
  can: (permission: string) => boolean;
};

export const useAuth = create<AuthState>()((set, get) => ({
  user: null,
  setUser: (user) => set({ user }),
  can: (permission) => {
    const user = get().user;
    if (!user) return false;
    return user.permissions.includes(permission);
  },
}));
