import type { Role, UserStatus } from '@/api/types';
import type { Tone } from '@/ui';

/**
 * A user's status in plain words. PENDING_APPROVAL means different things by role: an
 * electrician is waiting for his dealer (ADR-0013), a distributor for Pantan (their application).
 */
export function userStatus(role: Role, status: UserStatus): { text: string; tone: Tone } {
  switch (status) {
    case 'ACTIVE':
      return { text: 'Active', tone: 'green' };
    case 'BLOCKED':
      return { text: 'Blocked', tone: 'red' };
    case 'PENDING_APPROVAL':
      return role === 'ELECTRICIAN'
        ? { text: 'Awaiting dealer approval', tone: 'amber' }
        : role === 'DISTRIBUTOR'
          ? { text: 'Application pending', tone: 'amber' }
          : { text: 'Pending approval', tone: 'amber' };
  }
}
