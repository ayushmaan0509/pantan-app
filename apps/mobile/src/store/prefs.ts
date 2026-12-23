import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Lang } from '@/api';

/**
 * Per-device preferences that aren't account data: app language, downloaded files, the
 * "Sounds & vibration" switch and the last milestone level each user has seen.
 */
type PrefsState = {
  language: Lang;
  /** Download id → local file URI (Downloads "Open" state persists, build spec §9.6 #71). */
  downloads: Record<string, string>;
  /** Feedback sounds and haptics (src/services/feedback.ts). On by default. */
  feedback: boolean;
  /** User id → index of the highest milestone level seen on My Rewards (plays the level-up sound once). */
  milestoneSeen: Record<string, number>;
  hydrated: boolean;
  setLanguage(lang: Lang): void;
  markDownloaded(id: string, uri: string): void;
  setFeedback(on: boolean): void;
  /** Records `index` for `uid`; true when it's higher than the level stored before (a level-up). */
  seeMilestone(uid: string, index: number): boolean;
};

export const usePrefs = create<PrefsState>()(
  persist(
    (set, get) => ({
      language: 'en',
      downloads: {},
      feedback: true,
      milestoneSeen: {},
      hydrated: false,
      setLanguage: (language) => set({ language }),
      markDownloaded: (id, uri) => set((s) => ({ downloads: { ...s.downloads, [id]: uri } })),
      setFeedback: (feedback) => set({ feedback }),
      seeMilestone: (uid, index) => {
        const before = get().milestoneSeen[uid];
        if (before === index) return false;
        set((s) => ({ milestoneSeen: { ...s.milestoneSeen, [uid]: index } }));
        // The first time we see this user, just remember where he is.
        return before !== undefined && index > before;
      },
    }),
    {
      name: 'pantan.prefs.v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ language, downloads, feedback, milestoneSeen }) => ({ language, downloads, feedback, milestoneSeen }),
      onRehydrateStorage: () => () => usePrefs.setState({ hydrated: true }),
    },
  ),
);
