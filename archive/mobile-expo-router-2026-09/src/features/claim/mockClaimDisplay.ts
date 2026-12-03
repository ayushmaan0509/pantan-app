/**
 * MOCK — display values the prototype shows that src/mocks/mockStore.ts doesn't carry yet
 * (claim times, dealer town). Isolated here so they're deleted in one place once the store/API
 * provides them; real claims will carry ISO timestamps formatted in the UI.
 */
export const MOCK_DEALER_LOCATION = 'Dhanbad';
export const MOCK_CLAIM_SUBMITTED_TIME = '11:42 AM';
export const MOCK_CLAIM_APPROVED_TIME = '4:15 PM';

export const formatNumber = (n: number) => n.toLocaleString('en-IN');
