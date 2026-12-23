import type { Role, UserStatus } from '@/api/types';
import type { Tone } from '@/ui';

/**
 * A user's status in plain words. PENDING_APPROVAL means different things by role: an
 * electrician is waiting for his dealer (ADR-0013), a dealer for his distributor (ADR-0014 §2), a
 * distributor for Pantan (their application). BLOCKED is shown as "Paused" (ADR-0014 §3), and
 * TERMINATED as "Closed".
 */
export function userStatus(role: Role, status: UserStatus): { text: string; tone: Tone } {
  switch (status) {
    case 'ACTIVE':
      return { text: 'Active', tone: 'green' };
    case 'BLOCKED':
      return { text: 'Paused', tone: 'red' };
    case 'TERMINATED':
      return { text: 'Closed', tone: 'ink' };
    case 'PENDING_APPROVAL':
      return role === 'ELECTRICIAN'
        ? { text: 'Awaiting dealer approval', tone: 'amber' }
        : role === 'DEALER'
          ? { text: 'Awaiting distributor approval', tone: 'amber' }
          : { text: 'Application pending', tone: 'amber' };
  }
}

/** "Distributor ID", "Dealer ID" or "Electrician ID" (ADR-0014 §6: never "public ID"). */
export function idLabel(role: Role): string {
  return role === 'DISTRIBUTOR' ? 'Distributor ID' : role === 'DEALER' ? 'Dealer ID' : 'Electrician ID';
}
