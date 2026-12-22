import { create } from 'zustand';

type AppState = {
  ready: boolean;
  configured: boolean;
  bootError: string | null;
  setReady: (ready: boolean) => void;
  setConfigured: (configured: boolean) => void;
  setBootError: (message: string | null) => void;
};

export const useAppStatus = create<AppState>()((set) => ({
  ready: false,
  configured: false,
  bootError: null,
  setReady: (ready) => set({ ready }),
  setConfigured: (configured) => set({ configured }),
  setBootError: (bootError) => set({ bootError }),
}));
