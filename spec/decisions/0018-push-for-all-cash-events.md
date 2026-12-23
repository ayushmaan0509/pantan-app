# ADR-0018: Push notifications for every cash event

- **Status:** Accepted (2026-12-21, owner: "for all the transactions related to cash, add push
  notifications, because that is very important for each of the people to know what is happening
  with their account")
- **Date:** 2026-12-21
- **Extends:** ADR-0016. Its three events stay as they are, and this adds the rest of the cash
  handshake (ADR-0014 §1) plus distributor claims. Everything else in ADR-0016 is unchanged:
  FCM, the outbox, best effort, the limits, Android only, and the in-app alerts.

## Events

**Cash handshake.** These apply to both tiers: electrician → dealer, and dealer →
distributor. ⟨name⟩ is the redeemer, ⟨shop⟩ is the receiver's shop or business name, and ₹N
equals N points.

| # | Event | Who gets it | Title | Body |
|---|---|---|---|---|
| 1 | Request created (`HELD`) | Receiver | Cash Request | *(as ADR-0016)* |
| 2 | Give cash (`CASH_GIVEN`) | Redeemer | Cash Given | *(as ADR-0016)* |
| 3 | Declined | Redeemer | Request Declined | *(as ADR-0016)* |
| 4 | Cancelled by the redeemer | Receiver | Request Cancelled | "⟨name⟩ cancelled the ₹N cash request." |
| 5 | Expired (no answer in time) | Redeemer | Request Expired | "⟨shop⟩ didn't answer in time. Your N points are back." |
| 5b | Expired | Receiver | Request Expired | "The ₹N request from ⟨name⟩ expired." |
| 6 | Completed (the redeemer slid) | Receiver | Cash Confirmed | "⟨name⟩ confirmed receiving ₹N. N points added to your account." |
| 6b | Completed | Redeemer | Redemption Complete | "₹N received from ⟨shop⟩. N points redeemed." |
| 7 | Completed automatically (`auto_complete_hours` after Give cash) | Both | Redemption Complete | Receiver: "₹N to ⟨name⟩ completed automatically. N points added." Redeemer: "Your ₹N redemption with ⟨shop⟩ completed automatically." |
| 8 | Disputed ("I didn't get the cash") | Receiver | Cash Disputed | "⟨name⟩ says the ₹N cash wasn't received. Pantan will review it." |
| 8b | Disputed | Redeemer | Dispute Raised | "Your report on ₹N with ⟨shop⟩ is with Pantan. Your points are held until it's resolved." |
| 9 | Dispute resolved by the admin | Both | Dispute Resolved | The outcome in one line: who got the points, for example "Resolved: the N points went back to you." or "Resolved: N points went to ⟨shop⟩." |

**Distributor claims.**

| # | Event | Who gets it | Title | Body |
|---|---|---|---|---|
| 10 | Claim paid | Distributor | Claim Paid | "Pantan paid claim ⟨id⟩: ₹N." |
| 11 | Claim rejected | Distributor | Claim Rejected | "Claim ⟨id⟩ was rejected: ⟨reason⟩. Your N points are back." |

## Rules

- Every push carries `data { kind, redemptionId | claimId, screen }`. Tapping it opens that
  redemption's or claim's detail screen for that role; if there isn't one, Home.
- **Where a push comes from:** the same database triggers as ADR-0016, on the status changes of
  `app.redemptions` and `app.claims`.
  - That includes changes made by the timers (expiry, auto-complete) and by admin actions.
  - Pushes never depend on which client made the change.
- There's never more than one push per person per event. Paused or closed recipients get none.
  Rows aren't created for recipients without a token, as in ADR-0016.
- **One phone, one account.** A phone gets pushes only for the account signed in on it. The
  token moves on sign-in, and it's removed on logout. This is deliberate, for privacy. Testers
  who switch accounts on one phone only get the current account's pushes.

## Consequences

- About 2–4 pushes per redemption instead of 1–2. That's still far within the free FCM and
  Supabase limits at Pantan's scale.
- No app-side change is needed to receive the new events, because the system tray shows them.
  Tap routing for the new kinds comes with the next APK.
