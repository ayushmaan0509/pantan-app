/**
 * UI-side stand-ins for numbers the redemption API will return (ADR-0003: point arithmetic is
 * the server's job). Kept here, in one place, so they are replaced by response fields — not
 * copied into screens — when POST /redemptions and GET /reward-account are wired.
 */

export function balanceAfterRedemption(balance: number, thresholdPoints: number): number {
  return balance - thresholdPoints;
}

export function pointsNeededToRedeem(balance: number, thresholdPoints: number): number {
  return Math.max(0, thresholdPoints - balance);
}
