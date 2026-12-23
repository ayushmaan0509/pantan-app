/**
 * The FCM token this device registered for the signed-in user (ADR-0016). Kept apart from
 * ./push.ts so logout can unregister it without loading expo-notifications.
 */
import { api } from '@/api';

let current: string | null = null;

/** Set by ./push.ts once the token is registered (or registering). */
export function setRegisteredPushToken(token: string | null): void {
  current = token;
}

export function registeredPushToken(): string | null {
  return current;
}

/**
 * Logout: tells the backend to stop pushing to this device. Never throws, and gives up after
 * 3 s so a slow network can't hold up signing out.
 */
export async function unregisterPushToken(): Promise<void> {
  const token = current;
  current = null;
  if (!token) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([api.unregisterPushToken(token), new Promise((resolve) => (timer = setTimeout(resolve, 3000)))]);
  } catch {
    // Best effort: the backend also drops tokens FCM reports as invalid.
  } finally {
    if (timer) clearTimeout(timer);
  }
}
