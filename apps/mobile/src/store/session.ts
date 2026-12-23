import { create } from 'zustand';

import type { DeepLink, Role, Session } from '@/api';

/**
 * Who is logged in. The RootNavigator renders the auth screens or the role's app from this,
 * so setting or clearing it IS the navigation reset after login/logout (build spec §7: Back
 * can't return to auth). The mock API persists the session itself; this store mirrors it.
 */
type SessionState = {
  /** null = logged out; undefined = not checked yet (splash). */
  session: Session | null | undefined;
  /** Where to go once the role's app mounts, e.g. SignupDone "Start Scanning" → Scan. */
  afterSignIn?: DeepLink;
  /** First auth screen: Welcome on a fresh launch, Login after logout (build spec §7). */
  authStart: 'Welcome' | 'Login';
  /**
   * Why he was signed out, shown once on Login: "Your account is paused. Contact Pantan." /
   * "This account has been closed." (ADR-0014 §3).
   */
  signOutNotice?: string;
  signIn(session: Session, then?: DeepLink): void;
  signOut(notice?: string): void;
  clearSignOutNotice(): void;
  setChecked(session: Session | null): void;
  consumeAfterSignIn(): DeepLink | undefined;
};

export const useSession = create<SessionState>((set, get) => ({
  session: undefined,
  afterSignIn: undefined,
  authStart: 'Welcome',
  signOutNotice: undefined,
  signIn: (session, then) => set({ session, afterSignIn: then, signOutNotice: undefined }),
  signOut: (notice) => set({ session: null, afterSignIn: undefined, authStart: 'Login', signOutNotice: notice }),
  clearSignOutNotice: () => set({ signOutNotice: undefined }),
  setChecked: (session) => set({ session }),
  consumeAfterSignIn: () => {
    const link = get().afterSignIn;
    if (link) set({ afterSignIn: undefined });
    return link;
  },
}));

export const useRole = (): Role | undefined => useSession((s) => s.session?.role);
