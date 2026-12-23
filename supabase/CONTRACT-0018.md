# Backend contract: ADR-0018 (push notifications for every cash event)

What `supabase/migrations/20261221000026_push_all_cash.sql` adds to ADR-0016's pushes
(`CONTRACT-0016.md`, still valid for tokens, delivery and deploy). Tests:
`supabase/tests/push_all_cash.test.ts`.

No new operation, no new secret, and no change to the Edge Function `push`.

## 1. What sends a push

Every push carries `data { kind, redemptionId | claimId, screen }`; `kind` is also the outbox
`event`. ⟨name⟩ is the redeemer and ⟨shop⟩ the receiver (`app.display_name`: shop or business name
for dealers and distributors). Amounts are shown as in the in-app notifications (`₹1,200`,
`1,200`). Screens are listed as E2D | D2S.

| `kind` | Change of `app.redemptions` | To | title | body | `screen` |
|---|---|---|---|---|---|
| `REDEMPTION_REQUEST` | insert, `HELD` | receiver | Cash Request | as CONTRACT-0016 | `DealerRequestDetail` \| `DistRequestDetail` |
| `CASH_GIVEN` | `HELD → CASH_GIVEN` | redeemer | Cash Given | as CONTRACT-0016 | `RedeemWaiting` \| `DealerSettleWaiting` |
| `REDEMPTION_DECLINED` | `HELD → RETURNED` (DECLINED) | redeemer | Request Declined | as CONTRACT-0016 | `Home` |
| `REDEMPTION_CANCELLED` | `HELD → RETURNED` (CANCELLED) | receiver | Request Cancelled | "⟨name⟩ cancelled the ₹N cash request." | `DealerRequestDetail` \| `DistRequestDetail` |
| `REDEMPTION_EXPIRED` | `HELD → RETURNED` (EXPIRED) | redeemer | Request Expired | "⟨shop⟩ didn't answer in time. Your N points are back." | `RedeemCancelled` \| `DealerSettleCancelled` |
| | | receiver | Request Expired | "The ₹N request from ⟨name⟩ expired." | `DealerRequestDetail` \| `DistRequestDetail` |
| `REDEMPTION_COMPLETED` | `CASH_GIVEN → COMPLETED` (by the redeemer) | receiver | Cash Confirmed | "⟨name⟩ confirmed receiving ₹N. N points added to your account." | `DealerRequestDetail` \| `DistRequestDetail` |
| | | redeemer | Redemption Complete | "₹N received from ⟨shop⟩. N points redeemed." | `RedeemDone` \| `DealerSettleDone` |
| `REDEMPTION_AUTO_COMPLETED` | `CASH_GIVEN → COMPLETED` (AUTO) | receiver | Redemption Complete | "₹N to ⟨name⟩ completed automatically. N points added." | `DealerRequestDetail` \| `DistRequestDetail` |
| | | redeemer | Redemption Complete | "Your ₹N redemption with ⟨shop⟩ completed automatically." | `RedeemDone` \| `DealerSettleDone` |
| `REDEMPTION_DISPUTED` | `CASH_GIVEN → DISPUTED` | receiver | Cash Disputed | "⟨name⟩ says the ₹N cash wasn't received. Pantan will review it." | `DealerReported` \| `DistReported` |
| | | redeemer | Dispute Raised | "Your report on ₹N with ⟨shop⟩ is with Pantan. Your points are held until it's resolved." | `RedeemDisputed` (both) |
| `DISPUTE_RESOLVED` | `DISPUTED → RESOLVED_*` | receiver | Dispute Resolved | to him: "Resolved: N points went to you." / back: "Resolved: the N points went back to ⟨name⟩." | `DealerReported` \| `DistReported` |
| | | redeemer | Dispute Resolved | to the receiver: "Resolved: N points went to ⟨shop⟩." / back: "Resolved: the N points went back to you." | `RedeemDisputed` (both) |

| `kind` | Change of `app.claims` | To | title | body | `screen` |
|---|---|---|---|---|---|
| `CLAIM_PAID` | `→ PAID` | distributor | Claim Paid | "Pantan paid claim CL-0937: ₹N." | `DistClaimDone` |
| `CLAIM_REJECTED` | `→ REJECTED` | distributor | Claim Rejected | "Claim CL-0937 was rejected: ⟨reason⟩. Your N points are back." | `DistClaimDone` |

- Each `screen` is the one the app itself shows that redemption in for its state and side
  (`redeemerRoute`, receiver `screenFor`), so a tap never bounces to another screen. Declined stays
  `Home`, as ADR-0016 says.
- The reason is the admin's text without its trailing full stops. Without a reason the body reads
  "Claim CL-0937 was rejected. Your N points are back."
- The triggers fire on the row change itself, so it doesn't matter who made it. That covers the
  user's operation, the timers (`process_due_timers`, run lazily in `public.api` for either
  party and by `job_timers`), and the admin's `admin_resolve_dispute`, `admin_pay_claim` and
  `admin_reject_claim`.
- No push for claim review or approval, or for the pre-ADR-0014 paths: `CANCELLED_RETURNING →
  RETURNED`, and `→ DISPUTED` through `report_cash_given`.
- As ADR-0016, for every row:
  - There is at most one row per person and event. A repeated call (confirm, report, cancel)
    writes nothing.
  - No row is written for a recipient who is `BLOCKED` or `TERMINATED`, or who has no token.
    The other party still gets his.
  - A failure only loses the push (a warning), never the operation.

## 2. Outbox changes

- `app.push_outbox.redemption_id` may now be null, and a new column `claim_id text` was added.
  Exactly one of the two is set (`push_outbox_one_ref`). Both `(redemption_id, event, uid)` and
  `(claim_id, event, uid)` are unique.
- `event` accepts the 11 kinds above.
- `app.push_insert(...)` writes one row after the recipient checks. `app.push_enqueue(r, event)`
  writes the receiver's and/or the redeemer's row. `app.push_on_redemption()` is redefined, and
  `app.push_on_claim()` is new, on the trigger `pantan_push_on_claim` (`after update of status on
  app.claims`).

## 3. Edge Function

Unchanged. `svc_push_claim` returns `data` as stored, so a claim push carries `claimId`. The
Android `tag` falls back to the outbox id when there's no `redemptionId`, so each claim push is its
own notification. `ttl` is still set only for `REDEMPTION_REQUEST`.

## 4. App (tap routing)

`apps/mobile/src/services/push.ts` opens `screen` with `{ id: redemptionId ?? claimId }` for the
role that owns that screen. `RedeemDisputed` belongs to both electricians and dealers. A push of
a known `kind` whose screen or id this version can't open goes Home. Older APKs show the new pushes
in the tray, but tapping one only opens the app.

## 5. Deploy

`supabase db push --remote --yes` (migration 26). No secrets, Vault entries or function redeploy
are needed.
