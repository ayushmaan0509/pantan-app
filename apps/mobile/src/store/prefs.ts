import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Lang } from '@/api';

/** Per-device preferences that aren't account data: app language and downloaded files. */
type PrefsState = {
  language: Lang;
  /** Download id → local file URI (Downloads "Open" state persists, build spec §9.6 #71). */
  downloads: Record<string, string>;
  hydrated: boolean;
  setLanguage(lang: Lang): void;
  markDownloaded(id: string, uri: string): void;
};

export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      language: 'en',
      downloads: {},
      hydrated: false,
      setLanguage: (language) => set({ language }),
      markDownloaded: (id, uri) => set((s) => ({ downloads: { ...s.downloads, [id]: uri } })),
    }),
    {
      name: 'pantan.prefs.v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ language, downloads }) => ({ language, downloads }),
      onRehydrateStorage: () => () => usePrefs.setState({ hydrated: true }),
    },
  ),
);
