# ADR-0008: Instant-credit earning, hold-and-confirm redemption, and the Phase 1 build spec

- **Status:** Accepted
- **Date:** 2026-11-02
- **Source:** Client build spec `PANTAN_REWARDS_BUILD_SPEC_1.md` and final prototype
  `pantan-rewards-prototype_4.html` (both in the repo root), confirmed by the project owner on
  2026-11-02 as reflecting the client's current decisions
- **Supersedes:** ADR-0004 §2 (four-event settlement mechanics and dealer approval of earning)
  and §4's role list (now confirmed directly, with changed onboarding); ADR-0005 §3 (phone/OTP
  sign-in); `xyz-rewards-prototype.html` as the visual reference
- **Affects:** `rules/reward-rules.yaml`, `ui/screens.yaml`, `ui/tokens.json`,
  `domain/*.schema.json`, `api/openapi.yaml`, `apps/mobile` (rebuilt)

## Context

ADR-0004 recorded the client's reward-engine walkthrough: the electrician earns points **on
dealer approval**, redeems in 500-point blocks at **their** dealer, and the dealer and
distributor are reimbursed upward. ADR-0005 chose Firebase phone/OTP sign-in to match the old
prototype's Login/OTP screens.

The client has since delivered a full build spec and a 90-screen final prototype that keep the
upward cash flow but change almost every mechanic around it:

- Points are credited **the moment** an electrician scans an eligible product. Nobody approves.
- Electricians **sign themselves up** and are **not linked to a dealer**. They can redeem at
  any dealer, from **100 points**.
- Redemption is **hold-and-confirm**: the redeemer scans the receiver's QR, the points go on
  hold, the receiver hands over cash, and the redeemer taps *I Got the Cash*. The receiver
  never approves or rejects. The same engine runs electrician→dealer and dealer→distributor.
- Dealers sign up with their distributor's ID and are active immediately. Distributors need
  admin approval, which issues their `DS-` ID.
- Login is username/email plus password. OTP is used once, at sign-up, to verify the mobile.
- Phase 1 is a complete front-end against a **mock API** with no backend. Firebase arrives in
  Phase 2 behind the same TypeScript interface.

## Decision

1. **The build spec is the source of truth for Phase 1 behaviour, and the final prototype for
   visuals and copy.** Where the two disagree on visuals or copy the prototype wins; on
   behaviour and business rules the build spec wins (build spec §1). Everything in `spec/`
   that conflicts with them is superseded as listed below.

2. **Earning:** each product QR is unique and single-use. Scanning credits the SKU's points
   instantly, with active-offer multipliers applied. Error outcomes: `ALREADY_USED`,
   `NOT_ELIGIBLE`, `INVALID`, `WRONG_ROLE` (build spec §10.1).

3. **Redemption:** one state machine for both legs, `HELD → COMPLETED` (redeemer confirms, or
   automatically after `AUTO_COMPLETE_HOURS`), or `HELD → CANCELLED_RETURNING → RETURNED |
   DISPUTED → RESOLVED_RECEIVER | RESOLVED_REDEEMER`. The receiver's only action is reporting
   that cash was given, within 24 hours of a cancellation. At most one `HELD` redemption per
   redeemer. Electrician minimum 100 points; dealer and distributor have no minimum. A dealer
   can redeem only with their one linked distributor (build spec §10.2).

4. **Pantan's leg:** distributors submit claims (`SUBMITTED → UNDER_REVIEW → APPROVED → PAID`,
   or `REJECTED`). Points are reserved on submission and deducted only when Pantan pays. This
   keeps ADR-0004's core property: Pantan is the only actor never reimbursed (build spec
   §10.3).

5. **Onboarding:** electricians self-register and are active immediately (`PAN-`); dealers
   register with an approved distributor's ID and are active immediately (`DL-`); distributors
   start `PENDING_APPROVAL` (`AP-`) and receive a `DS-` ID on admin approval (build spec
   §10.4).

6. **Phase 1 contract:** the `PantanApi` TypeScript interface (`apps/mobile/src/api/types.ts`,
   build spec §11.1) is the contract a Phase 2 Firebase implementation must satisfy, with no
   screen changes allowed. It replaces `api/openapi.yaml` and `domain/*.schema.json` as the
   working contract until Phase 2 regenerates them from it.

7. **ADR-0006 still holds.** All product-QR validation and consumption lives in one module.
   In Phase 1 that is the mock's QR service; `verifyProductCode` and `claimProductPoints` are
   its only callers.

8. **Stack** (build spec §4): Expo + React Native + TypeScript strict, React Navigation v7,
   Zustand, TanStack Query, i18next (en, bn, hi). The app is rebuilt in `apps/mobile`; the
   previous Expo Router app is archived in `archive/`.

## Rationale

- Instant credit removes the step electricians found slowest (waiting for a dealer to review a
  scan) and removes the dealer's incentive to sit on claims.
- Hold-and-confirm removes every "approve" button at the counter. The person who receives
  points can't block them, and the person who redeems can't lose them, because they stay on
  hold until cash changes hands or the cancellation window ends.
- A typed interface, not a hand-maintained OpenAPI file, is the cheapest contract that a
  Phase 2 Firebase implementation can be compile-checked against.

## Consequences

**Accepted costs**

- **No human check on earning.** A QR is the only control. Duplicate scans are blocked, but a
  stolen batch of unused labels is spendable until voided. QR batch voiding (admin, Phase 2)
  is the mitigation.
- **Auto-complete moves points without confirmation.** If the redeemer neither confirms nor
  cancels within `AUTO_COMPLETE_HOURS` (demo value 2, not yet confirmed), the points move to
  the receiver. That favours the receiver; the cancel-and-report path is the redeemer's
  protection.
- **Disputes need a human.** `DISPUTED` redemptions are resolved by the admin portal (Phase 2)
  or the demo panel (Phase 1). There is no automatic resolution.
- **`api/openapi.yaml` and `domain/*.schema.json` are stale** until Phase 2 regenerates them
  from `PantanApi`. They're kept for history, not deleted.
- **The old app is not migrated.** Phase 1 rebuilds `apps/mobile` from scratch. Nothing from the
  Expo Router app carries over except what the new prototype also contains.

**Enabled**

- A one-phone pitch: the demo panel simulates the other party, the admin and the clock.
- Phase 2 can swap the mock for Firebase by implementing one interface.

## Open questions (placeholders in `apps/mobile/src/config/app.ts`, build spec §13)

- `AUTO_COMPLETE_HOURS` (demo 2), `REVIEW_TIME_TEXT` (demo "1–2 working days").
- Support phone and hours, social links, About/Privacy/Terms text.
- Android package name (`com.pantan.rewards` proposed) and final font family.
- Sign-up mobile verification provider: Firebase Phone Auth or MSG91.
- Still unanswered from BRD-R12: points expiry, return/cancellation of purchased products,
  Pantan's reward budget ceiling, and reporting cadence.
