import { useCallback } from 'react';

import { api } from '@/api';
import { unregisterPushToken } from '@/services/pushToken';
import { useSession } from '@/store/session';
import { useUi } from '@/store/ui';

import { queryClient } from './api';

/**
 * Logout (side menu and profile, build spec §7): clears the session, keeps the mock DB, and
 * lands on Login. The RootNavigator swaps to the auth stack when the session becomes null.
 */
export function useLogout() {
  return useCallback(async () => {
    useUi.getState().closeMenu();
    try {
      // ADR-0016: stop pushes to this device while the session can still say whose it is.
      await unregisterPushToken();
      await api.logout();
    } finally {
      queryClient.clear();
      useSession.getState().signOut();
    }
  }, []);
}
