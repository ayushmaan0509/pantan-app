# ADR-0004: The Rewards & Loyalty module is in v1 scope, with a confirmed settlement model

- **Status:** Accepted
- **Date:** 2026-09-27
- **Source:** Client input, spec review session (reward engine walkthrough)
- **Supersedes:** BRD p.14 confirmation item ("Not Yet Finalized"), BRD p.24's "fulfilment to
  be finalized" language, BRD p.20–21's allocation-before-earning framing
- **Affects:** `domain/*.schema.json`, `rules/reward-rules.yaml`, `api/openapi.yaml`,
  `ui/screens.yaml`; the mobile/admin app split in ADR-0001

## Context

README and ADR-0002 both point at a not-yet-written `0004-rewards-in-v1.md` and instruct: for
the rewards programme, **model it, do not spec its UI yet**, because BRD p.14 lists it as "Not
Yet Finalized" and the client had not confirmed the settlement mechanism.

That blocker is now removed. In this spec session the client walked through the reward engine
end to end, unprompted and specifically enough to settle the open questions:

> Electrician buys goods → scans QR → gets 100 points (upon dealer approval) → once he gathers
> 500 points he can encash it from the dealer → dealer gets 500 points, in turn gives ₹500 →
> dealer goes to distributor → gives 500 points, takes ₹500 → distributor collects all points,
> sends to owner (Pantan) for approval → Pantan gives that amount to distributor → done via
> admin panel.

The client separately confirmed, in the same session:

- `xyz-rewards-prototype.html` (electrician-facing, 20 screens) is **the real target**, not a
  reference sketch — "XYZ" is a placeholder brand to re-skin as Pantan.
- Dealer and Distributor portals are **not yet built and should be added** — the prototype is
  electrician-only today.
- The full feature surface already in the prototype (product catalogue, brochure viewer,
  offers feed, notifications, OTP login, help/FAQ) is confirmed in scope, not exploratory.

This is a materially different model from the BRD's own Rewards chapter, which described an
**upfront allocation**: Pantan grants a Distributor reward capacity sized to the Distributor's
own purchase volume (BRD p.20, "₹1,00,000 purchase → 10,000 points"), which the Distributor
then sub-allocates to Dealers *before* any electrician activity (BRD p.21). The confirmed
engine is not allocation-first; it is **claim-first, reimbursed upward**: nothing moves until
an electrician earns and redeems, and cash is fronted at the Dealer and recovered step by step.

Both concepts are kept — see Decision — because they answer different questions and neither
contradicts the other once separated.

## Decision

**1. Rewards is in v1 scope**, not deferred. BRD p.14's "Not Yet Finalized" status is
superseded for the mechanism below; it still holds for the 20 BRD-R12 rule *values* not
addressed here (see `rules/reward-rules.yaml`).

**2. The settlement mechanism is the reimbursement chain above, and it is now specified, not
modelled-only.** Concretely, four ledger events per redemption cycle:

| Step | Actor | Points movement | Cash movement |
|---|---|---|---|
| Earn | Electrician | `+N` credited to electrician's balance on Dealer approval of a claim | none |
| Redeem | Electrician → Dealer | electrician's balance `-500`, Dealer's pending-reimbursement `+500` | Dealer pays Electrician ₹500 immediately |
| Reimburse (tier 1) | Dealer → Distributor | Dealer's pending-reimbursement `-500`, Distributor's collected `+500` | Distributor pays Dealer ₹500 |
| Reimburse (tier 2, approval-gated) | Distributor → Pantan | Distributor's collected `-500`, recorded as settled | Pantan pays Distributor ₹500, only after admin-panel approval |

Pantan is the only actor in the chain that is not itself reimbursed — this is what "Pantan
ultimately bears the reward cost" (BRD p.19, p.25) means operationally.

**3. The BRD's allocation concept (p.20–21) is reinterpreted as a separate, optional capacity
ceiling, not the trigger for point movement.** If Pantan wants to cap how much a given
Distributor or Dealer can be reimbursed for in a period, that is a **limit check** applied at
the Reimburse steps above (reject/hold if it would exceed the ceiling), not a pre-funding step
that has to happen before an electrician can earn. Whether Pantan wants this ceiling at all is
BRD-R12 item 19 ("Pantan's reward budget and limits") — still open, see `rules/reward-rules.yaml`.
The domain schema (`domain/reimbursement.schema.json`) supports an optional cap; nothing
requires one to exist.

**4. App/role split**, resolving ADR-0001's silence on where Dealer and Distributor live:

- **Mobile app (Expo/React Native, ADR-0001) — one codebase, role-based navigation** for
  **Electrician, Dealer, and Distributor.** All three are field roles transacting at point of
  sale or shortly after; a phone is the right form factor for all three, and the client's own
  phrasing ("app is react native", singular) matches one shared app rather than three.
- **Admin panel (React/Vite, ADR-0001/0002) — Pantan-facing only.** Approves Distributor→Pantan
  reimbursement submissions, holds reward-programme oversight/reporting, and (per ADR-0002)
  owns catalogue/brochure/promotion content management.

This is an inference from combining ADR-0001 with this session's input, not a direct client
quote — flagged here so it can be corrected in a superseding ADR if wrong, rather than silently
assumed downstream.

## Rationale

- Modelling the chain as four discrete, auditable ledger events (rather than one "redemption"
  black box) is what makes gate 4 in ADR-0003 (the reward-arithmetic Gherkin suite) meaningful:
  each step is independently testable, and a partial failure (e.g. Distributor reimburses
  Dealer but Pantan hasn't yet approved) has a defined, queryable state instead of an
  undefined one.
- Keeping "allocation" as an optional ceiling rather than deleting it preserves the BRD's
  intent (Pantan wants visibility and control, p.27 "Reward Control & Transparency") without
  forcing a redesign of the confirmed engine to fit a pre-funding model nobody described when
  asked directly.

## Consequences

**Accepted costs**

- The reimbursement chain requires the Dealer and Distributor apps to exist before an
  electrician's redemption can be marked fully settled end-to-end — a redemption can be "paid
  to electrician" without yet being "reimbursed to dealer." `claim.status` and
  `reimbursement.status` are therefore separate state machines, not one combined status field.
  Get this wrong and a dashboard will report a Dealer as unpaid when the electrician has
  already received cash, or vice versa.
- Cash is fronted before Pantan approves anything (Dealer pays Electrician immediately, before
  Distributor or Pantan have seen the claim). This is a deliberate UX choice the client
  described unprompted, but it means Pantan's admin-panel approval is **downstream of an
  already-completed customer-facing transaction** — it cannot block or reverse the Electrician
  payout, only the upstream reimbursement. This should be surfaced to Pantan explicitly during
  review, since it is a real financial-control trade-off, not a technicality.
- The app/role split (§4) is my inference, not a confirmed client decision. If wrong, it forks
  `ui/screens.yaml` and the mobile/admin package boundary in ADR-0003's monorepo layout.

**Enabled**

- `ui/screens.yaml` can now include Dealer and Distributor screens as first-class entries
  rather than a "to be added" stub.
- `rules/reward-rules.yaml` can carry real values (earning example, ₹1=1pt conversion, 500-pt
  minimum) sourced from the confirmed engine and the prototype, instead of all 20 rows reading
  "pending."

## Open questions — do not block this ADR, but block full BRD-R12 rule sign-off

Carried over from BRD-R12 (`spec/rules/reward-rules.yaml` marks each `status: pending`):
eligible products/distributors/dealers/electricians, redemption catalogue vs. flat cash-only
redemption, points expiry, product return/cancellation treatment, fraud/duplicate-claim
handling beyond the three reasons already in the prototype's Help FAQ, Pantan's reward budget
ceiling (§3 above), and reporting requirements.

## Required follow-up

- Confirm the app/role split in §4 with the client directly; supersede this ADR if it's wrong.
- ADR-0002 Q2 (who builds the admin panel) still blocks final acceptance of ADR-0002, and now
  also determines whether Dealer/Distributor — if they turn out to belong on the admin side
  instead of mobile — ship on the same atomic-deploy guarantee this ADR assumes.
