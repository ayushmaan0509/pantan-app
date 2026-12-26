# Backend contract: ADR-0014 (cash handshake, distributor approves dealers, pause/terminate, live alerts, admin feedback)

The operations, shapes and errors that `supabase/migrations/20261217000018_cash_handshake.sql`
through `20261217000022_alerts_admin.sql` implement, plus the sign-in Edge Function's changes. The
admin panel and the mobile app build against this file. Tests:
`supabase/tests/{cash_handshake,distributor_approval,user_status,alerts_admin,upgrade_0014}.test.ts`,
and the updated `redemptions`, `admin`, `box_codes` and `feature_flags` tests.

Not deployed. The backend and the new app must ship together (see "Compatibility" at the end).

## Conventions (unchanged from CONTRACT-0012-0013)

- Every call is `public.api(op, args)` → `{ data }` or `{ error: { code, message, meta? } }`.
- Dates are ISO 8601 UTC with milliseconds: `"2026-12-17T06:00:00.000Z"`.
- **Optional (`?`) fields are left out when empty, never `null`.** Fields typed `| null` are
  always present.
- Text arguments are trimmed; over-long text is `VALIDATION` with `meta: { field, max }`.
- Every operation can also return `RATE_LIMITED` (`meta.retryAfterSec`) and the access errors.
- `message` is always ready to show to the user as is.
- Shared shapes not repeated here: `PartnerSummary` (`app.partner_summary`), `Party` (the admin
  panel's `{ uid, role, publicId, name, businessName?, mobile, city }`), `Notification`
  (`{ id, type, title, body, createdAt, read, tone, icon, deepLink? }`), `Page<T>`
  (`{ items: T[], nextCursor: string | null }`, 50 per page).

### Order of checks in `public.api` (changed: step 2)

usage limits → access → feature flag → due redemption timers → the operation.

**Step 2, access, now also checks paused and closed accounts.** For every `user`, `guest` and
`account` operation:

| Caller's status | Error |
|---|---|
| `BLOCKED` (paused by Pantan) | `UNAUTHENTICATED` "Your account is paused. Contact Pantan." `meta: { reason: 'PAUSED' }` |
| `TERMINATED` (closed by Pantan) | `UNAUTHENTICATED` "This account has been closed." `meta: { reason: 'TERMINATED' }` |

The app signs out on `UNAUTHENTICATED` and shows `message`. `anon` operations (content,
`get_session`, `get_app_config`) still answer; `get_session` returns the session with `status`
`BLOCKED` or `TERMINATED`.

**The guest lock now covers dealers.** `app.is_guest` = role `ELECTRICIAN` **or `DEALER`**, with
status `PENDING_APPROVAL`. A guest calling a `user` operation gets `NOT_ACTIVE`:

| Guest | message | meta.reason |
|---|---|---|
| electrician (unchanged) | "Your dealer hasn't approved your account yet." | `AWAITING_DEALER_APPROVAL` |
| dealer (new) | "Your distributor hasn't approved your account yet." | `AWAITING_DISTRIBUTOR_APPROVAL` |

`guest` operations a pending dealer may call: `get_me`, `update_profile`, `get_notifications`,
`mark_all_notifications_read`, `mark_notification_read`, `get_alerts_since`,
`get_my_distributor_request`, `change_distributor`, plus every `anon` operation. Everything else
(box scans, cash requests, redeeming, approving electricians, wallet, ledger) is refused.

### New statuses

- `Profile.status`: `ACTIVE | PENDING_APPROVAL | BLOCKED | TERMINATED` (`TERMINATED` is new;
  `BLOCKED` now means "paused by Pantan").
- `Redemption.state`: `HELD | CASH_GIVEN | COMPLETED | CANCELLED_RETURNING | RETURNED | DISPUTED |
  RESOLVED_RECEIVER | RESOLVED_REDEEMER` (`CASH_GIVEN` is new; `CANCELLED_RETURNING` only for
  redemptions cancelled before this deploy).
- `DealerRequest.status`: `PENDING | APPROVED | REJECTED | CANCELLED`.

---

## 1. Sign-in (Edge Function `sign-in`)

`POST { role, identifier, password }`. Changes:

| Account | Answer |
|---|---|
| Dealer awaiting his distributor (new) | `{ data: { session, user } }`, `user.status = 'PENDING_APPROVAL'`, like a pending electrician. The app shows him around as a guest. |
| `BLOCKED` | `{ error: { code: 'NOT_ACTIVE', message: 'Your account is paused. Contact Pantan.', meta: { reason: 'PAUSED' } } }`, no session |
| `TERMINATED` | `{ error: { code: 'NOT_ACTIVE', message: 'This account has been closed.', meta: { reason: 'TERMINATED' } } }`, no session |

A pending distributor (application) is unchanged: `PENDING_APPROVAL` error plus `data.session`.

---

## 2. Cash handshake (§1): mobile

### `Redemption` (changed)

```ts
{
  id: string;                 // RD-12345 (E2D) or ST-1234 (D2S)
  kind: 'E2D' | 'D2S';
  redeemer: PartnerRef; receiver: PartnerRef;
  points: number;
  state: RedemptionState;
  createdAt: string;
  answerBy?: string;          // NEW: HELD (and after): when the request expires unanswered
  cashGivenAt?: string;       // NEW: when the receiver tapped Give cash
  autoCompleteAt?: string;    // CHANGED: set only from CASH_GIVEN (cashGivenAt + auto_complete_hours)
  completedAt?: string; completedBy?: 'REDEEMER' | 'AUTO';
  cancelledAt?: string;       // the redeemer cancelled
  returnedAt?: string;        // NEW: points back (RETURNED)
  returnReason?: 'CANCELLED' | 'DECLINED' | 'EXPIRED';   // NEW, with RETURNED
  disputedBy?: 'REDEEMER' | 'RECEIVER';                   // NEW, with DISPUTED / RESOLVED_*
  // Old cancel path only (CANCELLED_RETURNING): returnAt, reportDeadline, reportedAt
  returnAt?: string; reportDeadline?: string; reportedAt?: string;
  resolvedAt?: string; resolution?: 'RECEIVER' | 'REDEEMER';
}
```

`reportedAt` is also set when the redeemer says "I didn't get the cash" (the time of the dispute).

### The states

| From | Action (op) | Who | To | Points |
|---|---|---|---|---|
| — | `create_redemption` | redeemer | `HELD`, `answerBy` = now + 15 min | available → on hold |
| `HELD` | `answer_redemption` `GIVE_CASH` | receiver | `CASH_GIVEN`, `autoCompleteAt` = now + 2 h | stay on hold |
| `HELD` | `answer_redemption` `DECLINE` | receiver | `RETURNED` / `DECLINED` | back at once |
| `HELD` | `cancel_redemption` | redeemer | `RETURNED` / `CANCELLED` | back at once |
| `HELD` | timer at `answerBy` | — | `RETURNED` / `EXPIRED` | back at once |
| `CASH_GIVEN` | `confirm_cash_received` (the slide) | redeemer | `COMPLETED`, `completedBy: 'REDEEMER'` | to the receiver |
| `CASH_GIVEN` | timer at `autoCompleteAt` | — | `COMPLETED`, `completedBy: 'AUTO'` | to the receiver |
| `CASH_GIVEN` | `report_cash_not_received` | redeemer | `DISPUTED`, `disputedBy: 'REDEEMER'` | frozen until the admin resolves |
| `DISPUTED` | `admin_resolve_dispute` (unchanged) | admin | `RESOLVED_*` | as before |
| `CANCELLED_RETURNING` (old rows) | timer / `report_cash_given` | — / receiver | `RETURNED` / `DISPUTED` (`disputedBy: 'RECEIVER'`) | as before |

**The lock screen** shows while `get_active_redemption` returns a redemption in `HELD` or
`CASH_GIVEN` (it returns those first; otherwise the newest `CANCELLED_RETURNING` or `DISPUTED`,
which must not lock).

### New operations

**`answer_redemption`** `{ id, answer: 'GIVE_CASH' | 'DECLINE' }` → `Redemption`.
Access `user`, roles `DEALER, DISTRIBUTOR`; 20/min, 300/day; no flag.

| Error | When | meta |
|---|---|---|
| `VALIDATION` "Give cash or decline?" | `answer` missing or other | `{ field: 'answer' }` |
| `NOT_FOUND` | not his redemption | — |
| `INVALID_STATE` "Only the receiver answers a request." | he's the redeemer | `{ reason: 'NOT_RECEIVER' }` |
| `INVALID_STATE` "This request expired before it was answered." | expired | `{ state: 'RETURNED', reason: 'EXPIRED' }` |
| `INVALID_STATE` "⟨redeemer⟩ cancelled this request." | redeemer cancelled | `{ state: 'RETURNED', reason: 'CANCELLED' }` |
| `INVALID_STATE` "This redemption is ⟨state, lower case⟩." | any other state | `{ state }` |

Repeating the same answer returns the redemption unchanged (`GIVE_CASH` on `CASH_GIVEN`,
`DECLINE` on `RETURNED`/`DECLINED`).

**`report_cash_not_received`** `{ id }` → `Redemption` ("I didn't get the cash").
Access `user`, roles `ELECTRICIAN, DEALER`; 10/min, 60/day; no flag.
Errors: `NOT_FOUND`; `INVALID_STATE` "Only the person redeeming can say this."
`{ reason: 'NOT_REDEEMER' }`; `INVALID_STATE` "This redemption is …" `{ state }` unless
`CASH_GIVEN`. Repeating it on a redemption he already disputed returns it unchanged.

### Changed operations

- **`create_redemption`**: sets `answerBy`. `ACTIVE_EXISTS` while he has one `HELD` or
  `CASH_GIVEN` (`meta.redemptionId`). A partner who isn't `ACTIVE` now answers `NOT_ACTIVE`
  (was `INVALID`) — see §4 below.
- **`confirm_cash_received`** `{ id }`: only from `CASH_GIVEN`. On `HELD`:
  `INVALID_STATE` "Wait for ⟨receiver⟩ to give the cash." `{ state: 'HELD', reason: 'WAITING_FOR_RECEIVER' }`.
  On `COMPLETED` returns it unchanged. Not the redeemer: `INVALID_STATE` `{ reason: 'NOT_REDEEMER' }`.
- **`cancel_redemption`** `{ id }`: only from `HELD`; now `RETURNED`/`CANCELLED` at once (no 24 h).
  On `CASH_GIVEN`: `INVALID_STATE` "⟨receiver⟩ has already given the cash. Confirm it, or tap \"I didn't get the cash\"."
  `{ state: 'CASH_GIVEN', reason: 'CASH_GIVEN' }`. Repeating returns it unchanged.
- **`list_incoming_redemptions`**: `inProgress` = `HELD` and `CASH_GIVEN`.
- **`get_my_qr`**: `CASH_GIVEN` counts in today's and the week's totals; `inProgress?` is the
  newest `HELD` (waiting for his answer), else the newest `CASH_GIVEN`.
- **`get_active_redemption`**: as above.
- `report_cash_given` (receiver, old cancel path) is unchanged and only applies to old
  `CANCELLED_RETURNING` rows.

### Ledger rows (what History shows)

Redeemer's row (`led_⟨id⟩_out`, `REDEEM_DEBIT`):

| State | title | subtitle | status | struck |
|---|---|---|---|---|
| `HELD`, `CASH_GIVEN` | "Reward Redeemed" (E2D) / "Redeemed with ⟨rx⟩" (D2S) | "₹X cash · ⟨rx⟩" / "Collecting ₹X cash · ⟨id⟩" | `collecting` | false |
| `RETURNED` `DECLINED` | "Redemption Declined" | "⟨rx⟩ · Declined · points returned" | `cancelled` | true |
| `RETURNED` `EXPIRED` | "Redemption Expired" | "⟨rx⟩ · No answer · points returned" | `cancelled` | true |
| `RETURNED` `CANCELLED` | "Redemption Cancelled" | "⟨rx⟩ · Cancelled by you · points returned" | `cancelled` | true |
| `DISPUTED` by redeemer | as `HELD` | "⟨rx⟩ · Cash not received · under review" | `review` | false |

Receiver's memo (`REDEEM_CANCELLED`, never counted): "Request Declined" "⟨from⟩ · Declined by
you"; "Request Expired" "⟨from⟩ · Not answered in time"; "Request Cancelled" "⟨from⟩ · Cancelled
by electrician|dealer"; "Cash Disputed" "⟨from⟩ · Says cash not received" (status `review`).
The receiver still has no row while `HELD`/`CASH_GIVEN`. `COMPLETED` rows are unchanged.

---

## 3. The distributor approves dealers (§2): mobile

> **Changed by ADR-0025:** Pantan's admin now approves new dealers, not the distributor. See
> [`CONTRACT-0025.md`](CONTRACT-0025.md) for what this section no longer describes.

Flag **`dealer_distributor_approval`** ("Distributor approves dealers", **on** by default). Off:
new dealers are `ACTIVE` at once, as before. Existing dealers stay `ACTIVE`.

### `DealerRequest` shapes

```ts
// The dealer's view (get_my_distributor_request, change_distributor)
type MyDistributorRequest = {
  requestId: string;                 // DR-123456
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  distributor: PartnerSummary;
  requestedAt: string; decidedAt?: string; rejectReason?: string;
  requestsLeftToday: number;         // of dealer_requests_per_day (3), IST day
};
// The distributor's view (list_dealer_requests, approve_dealer, reject_dealer)
type DealerRequest = {
  requestId: string; status: 'PENDING' | 'APPROVED' | 'REJECTED';
  dealer: { uid: string; publicId: string; name: string; shopName: string; mobile: string;
            address?: string; city: string; state: string; pincode: string; gstin?: string };
  requestedAt: string; decidedAt?: string; rejectReason?: string;
};
```

### Operations

| Op | Access, roles | Args → result | Limits |
|---|---|---|---|
| `register_dealer` (changed) | `signup` | as before → `Session`; `status: 'PENDING_APPROVAL'` with the flag on, and a request is sent to the distributor | 5/min, 20/day; fails `NOT_FOUND, NOT_ACTIVE` 20/h |
| `lookup_distributor` (changed) | `anon` | `{ distributorId }` → `PartnerSummary` | unchanged |
| `get_my_distributor_request` | `guest`, `DEALER` | `{}` → `MyDistributorRequest \| null` (his pending one, else newest) | 30/min, 1000/day |
| `change_distributor` | `guest`, `DEALER` | `{ distributorId }` → `MyDistributorRequest` (cancels his pending one) | 5/min, 20/day; fails `NOT_FOUND, NOT_ACTIVE` 20/h |
| `list_dealer_requests` | `user`, `DISTRIBUTOR` | `{ status?: 'PENDING' \| 'DECIDED' }` → `DealerRequest[]` (PENDING oldest first, ≤100; DECIDED newest 50) | 30/min, 1000/day |
| `approve_dealer` | `user`, `DISTRIBUTOR` | `{ requestId }` → `DealerRequest` | 30/min, 300/day |
| `reject_dealer` | `user`, `DISTRIBUTOR` | `{ requestId, reason? (≤300) }` → `DealerRequest` | 30/min, 300/day |

`distributorId` accepts a typed DS- ID, a scanned distributor QR, or an approved AP- application
ID. Errors (`register_dealer`, `lookup_distributor`, `change_distributor`):

| Error | message | meta |
|---|---|---|
| `VALIDATION` | "Enter your distributor's ID." | `{ field: 'distributorId' }` |
| `NOT_FOUND` | "No distributor found with this ID." | — |
| `NOT_ACTIVE` | "This distributor is not active yet." | `{ reason: 'PENDING_APPROVAL' }` |
| `NOT_ACTIVE` | "This distributor's account is paused. Choose another distributor." | `{ reason: 'PAUSED' }` |
| `NOT_ACTIVE` | "This distributor's account is closed. Choose another distributor." | `{ reason: 'TERMINATED' }` |
| `LIMIT_REACHED` | "You can send 3 distributor requests a day. Please try again tomorrow." | `{ reason: 'REQUESTS_PER_DAY', limit: 3 }` |
| `LIMIT_REACHED` | "⟨distributor⟩ has too many requests waiting. Choose another distributor or try again later." | `{ reason: 'DISTRIBUTOR_PENDING', limit: 100 }` |

`change_distributor` also: `INVALID_STATE` "Your account is already active." `{ state: 'ACTIVE' }`;
`INVALID_STATE` "You're already waiting for this distributor." `{ state: 'PENDING' }`.
`approve_dealer` / `reject_dealer`: `NOT_FOUND` "Request not found." (not his);
`INVALID_STATE` "This request is approved|rejected|cancelled." `{ state }`.

Approving makes the dealer `ACTIVE` and links him to that distributor. A dealer paused while he
waited stays paused; Resume then makes him `ACTIVE`.

---

## 4. Partners who aren't active (§3): mobile

A dealer or distributor that is pending, paused or closed now answers **`NOT_ACTIVE`** (was
`INVALID`) from `resolve_partner_qr` and `create_redemption`:

- message: "⟨shop⟩ isn't approved yet. They can't take cash requests right now." /
  "⟨shop⟩'s account is paused. They can't take cash requests right now." /
  "⟨shop⟩'s account is closed. Choose another dealer|distributor."
- `meta: { reason: 'PENDING_APPROVAL' | 'PAUSED' | 'TERMINATED', partner: PartnerSummary }`

`lookup_dealer` / `register_electrician` / `change_dealer` (ADR-0013): `NOT_ACTIVE` "This dealer
isn't approved yet. Choose another dealer." / "This dealer's account is paused. Choose another
dealer." / "This dealer's account is closed. Choose another dealer.", `meta: { reason }`.

---

## 5. Live alerts (§4): mobile

**`get_alerts_since`** `{ since?: string }` → `{ items: Notification[]; serverTime: string; unreadCount: number }`.
Access `guest` (any role); 8/min, 4,000/day; no flag.

- Call it every 15 s while the app is in the foreground. Pass the previous answer's `serverTime`
  as `since`. Without `since`, `items` is `[]` (the first call just fetches the server's clock).
- `items`: newest first, at most 20, created after `since − 10 s` (so a slow write isn't missed).
  **Keep the ids already shown and skip them.** `since` older than a day counts as a day ago.
- Bad `since`: `VALIDATION` "Enter a valid date." `{ field: 'since' }`.
- The per-user ceiling `user_per_day` rises from 3,000 to **8,000** to make room.

### Notification types and deep links

`deepLink` is `{ screen, params? }`. `⟨in⟩` = `DealerRequestDetail` (E2D) / `DistRequestDetail`
(D2S); `⟨out-waiting⟩` = `RedeemWaiting` / `DealerSettleWaiting`; `⟨out-cancelled⟩` =
`RedeemCancelled` / `DealerSettleCancelled`.

| type | to | title | body | tone / icon | deepLink |
|---|---|---|---|---|---|
| `REDEMPTION_STARTED` (changed text) | receiver | Cash Request | "⟨from⟩ wants ₹X cash for N points. Give the cash or decline within 15 minutes." | amber / cash | `⟨in⟩ { id }` |
| `CASH_GIVEN` (new) | redeemer | Cash Given | "⟨rx⟩ gave you ₹X cash. Slide to confirm you received it." | amber / cash | `⟨out-waiting⟩ { id }` |
| `REDEMPTION_DECLINED` (new) | redeemer | Request Declined | "⟨rx⟩ declined your ₹X request. N points are back in your account." | red / close | `⟨out-cancelled⟩ { id }` |
| `REDEMPTION_EXPIRED` (new) | redeemer | Request Expired | "⟨rx⟩ didn't answer your ₹X request in time. N points are back in your account." | ink / clock | `⟨out-cancelled⟩ { id }` |
| `REDEMPTION_CANCELLED` (changed) | receiver | Request Cancelled | "⟨from⟩ cancelled the ₹X request. Don't give the cash." | ink / undo | `⟨in⟩ { id }` |
| `REDEMPTION_DISPUTED` (new) | receiver | Cash Not Received | "⟨from⟩ says the ₹X cash wasn't received. Pantan will check and decide; the points stay frozen until then." | red / alert | `⟨in⟩ { id }` |
| `REWARD_REDEEMED`, `POINTS_RECEIVED`, `POINTS_RETURNED`, `REDEMPTION_UNDER_REVIEW`, `REVIEW_COMPLETE` | | unchanged | | | unchanged |
| `DEALER_REQUEST` (new) | distributor | New Dealer | "⟨shop⟩ (DL-xxxx, ⟨city⟩) wants to join Pantan Rewards as your dealer. Approve or reject." | blue / store | `DistDealers` (**new route**) |
| `DEALER_APPROVED` (new) | dealer | You're approved | "⟨distributor⟩ approved your dealer account. You can now scan box codes, take cash requests and redeem points." | green / shieldCheck | `Main` |
| `DEALER_REJECTED` (new) | dealer | Request Not Approved | "⟨distributor⟩ didn't approve your request. Reason: ⟨reason⟩ You can choose another distributor." (no "Reason:" part without one) | red / close | `Main` |

`DealerCancelNotice` / `DistCancelNotice` are no longer linked by new notifications.
`ELECTRICIAN_*` and `CLAIM_*` notifications are unchanged. Closing an account rejects requests
waiting on it with reason "This dealer's account was closed." / "This distributor's account was
closed." (sent as `ELECTRICIAN_REJECTED` / `DEALER_REJECTED`).

---

## 6. Sign-up details check (§5): mobile

**`check_signup_details`** `{ role?, mobile?, username?, email?, gstin? }` →
`{ ok: boolean; fields: { [field]: { ok: true; value?: string } | { ok: false; reason: 'INVALID' | 'TAKEN'; message: string } } }`.
Access `anon`; 10/min, 60/day; no flag.

- Only the fields given are checked and returned; `ok` is false if any is.
- `value` is the normalised value (10-digit mobile, lower-case username/email, upper-case GSTIN).
- Messages: mobile "Enter a valid 10-digit mobile number." / "This mobile number is already
  registered."; username "Use 3–20 lower-case letters, numbers, dots or underscores." / "This
  username is taken."; email "Enter a valid email." / "This email is already registered.";
  gstin "Enter your GSTIN." (empty, role `DISTRIBUTOR`) / "Enter a valid 15-character GSTIN."
  An empty GSTIN for other roles is `{ ok: true }` with no `value`.
- `role` other than the three: `VALIDATION` "Unknown role." `{ field: 'role' }`.
- The register operations still check everything again at Submit.
- **Passwords never go to this op.** Supabase Auth requires at least 8 characters with letters
  and digits (`config.toml`: `minimum_password_length = 8`, `password_requirements =
  "letters_digits"`); the app must apply the same rule before sending.

---

## 7. Admin panel (§3, §6, §7)

### Changed shapes

```ts
type UserStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'BLOCKED' | 'TERMINATED';
type UserRow = Party & {
  status: UserStatus; username: string; email?: string; state: string; createdAt: string;
  wallet: AdminWallet;
  pausedFrom?: 'ACTIVE' | 'PENDING_APPROVAL';  // NEW, only while BLOCKED: what Resume restores
  statusChangedAt?: string;                    // NEW: when an admin last paused/resumed/closed
  dealerCount?: number;                        // NEW, distributors only: linked dealers ACTIVE or BLOCKED
};
type UserDetail = {
  user: UserRow & { /* unchanged extra fields */ };
  openItems: {                                 // NEW: warn before pausing/closing
    redemptionsAsRedeemer: number;             // HELD, CASH_GIVEN, CANCELLED_RETURNING
    redemptionsAsReceiver: number;             // same states
    claims: number;                            // SUBMITTED, UNDER_REVIEW, APPROVED
    disputes: number;                          // DISPUTED, either side
    requests: number;                          // PENDING electrician + dealer requests, either side
  };
  statusHistory: {                             // NEW, newest first, ≤20
    at: string; action: 'PAUSE' | 'RESUME' | 'TERMINATE';
    fromStatus: UserStatus; toStatus: UserStatus; reason?: string; by: string /* admin email */;
  }[];
  ledger: [...]; redemptions: [...]; scans: [...];          // unchanged
  claims: { id; status; points; createdAt; paidAt?; paymentRef?; notes? }[];   // `notes` NEW
  dealers?: {                                  // NEW, distributors only, by shop name, ≤200, any status
    uid: string; publicId: string; name: string; businessName?: string; mobile: string;
    city: string; status: UserStatus; available: number;
  }[];
};
type ClaimRow = { /* as before */ paymentRef?: string; notes?: string /* NEW */ };
type DisputeRow = { /* as before */ cashGivenAt?: string; disputedBy?: 'REDEEMER' | 'RECEIVER' /* NEW */ };
// `state` in redemption rows may be CASH_GIVEN.
type Dashboard = { /* as before */
  dealerRequestsPending: number;               // NEW
  users: { role; status /* may be TERMINATED, ordered after BLOCKED */; count }[];
  redemptionsHeld: { count; points };          // now HELD + CASH_GIVEN
};
type BatchRow = { /* as before */ active: boolean /* NEW: = !voided */ };
type LabelKind = {
  kind: 'PRODUCT' | 'BOX'; audience: 'ELECTRICIAN' | 'DEALER'; audienceLabel: 'Electrician' | 'Dealer';
  points: number | null;                       // null when that code doesn't earn now
  caption: string;                             // "Electrician / 25 pts", "Dealer / 10 pts", or just "Electrician"
};
type BatchDetail = {                           // admin_generate/get/void/set_qr_batch_active
  batchId; productId; firstSerial; count; voided: boolean; codes: string[]; boxCodes: string[];
  active: boolean;                             // NEW (= !voided)
  productName: string; series?: string;        // NEW
  label: { productCode: string; product: LabelKind; box: LabelKind };   // NEW
};
```

**Label layout (§7)**, top to bottom: `label.productCode` (P-101), the QR, `label.product.caption`
(or `label.box.caption` on box labels), the code itself.

**ID label by role (§6)** is display only: Distributor ID / Dealer ID / Electrician ID.

### New operations (all `admin`; audited ones are written to `app.admin_audit`)

**`admin_set_user_status`** `{ uid, action: 'PAUSE' | 'RESUME' | 'TERMINATE', reason?, confirm? }` →
`UserDetail`. 30/min, 500/day, **audited**.

- `PAUSE` (reason required, ≤300): `ACTIVE` or `PENDING_APPROVAL` → `BLOCKED`.
- `RESUME` (reason optional): `BLOCKED` → `pausedFrom`.
- `TERMINATE` (reason required; `confirm` must equal his public ID, case-insensitive): → `TERMINATED`,
  for good. Cancels his own pending electrician/dealer requests, rejects his pending distributor
  application ("Account closed."), and rejects requests waiting on him (those people are told).
- Repeating the status he's already in returns `UserDetail` unchanged. Open redemptions, claims
  and disputes carry on; timers still run.

| Error | message | meta |
|---|---|---|
| `VALIDATION` | "Pause, resume or terminate?" | `{ field: 'action' }` |
| `VALIDATION` | "Give a reason." | `{ field: 'reason' }` |
| `VALIDATION` | "Type ⟨publicId⟩ to confirm." | `{ field: 'confirm' }` |
| `NOT_FOUND` | "User not found." | — |
| `INVALID_STATE` | "Admin accounts can't be paused or closed here." | `{ reason: 'ADMIN' }` |
| `INVALID_STATE` | "This account is closed, and that can't be undone." | `{ state: 'TERMINATED' }` |

**`admin_alerts_since`** `{ since? }` → `{ items: AlertItem[]; counts; serverTime }`. 6/min,
5,000/day, not audited. Poll every 20 s with the previous `serverTime`.

```ts
type AlertItem = {
  id: string;                                  // CL-…, AP-…, DR-…, ER-…, RD-/ST-…
  type: 'CLAIM' | 'APPLICATION' | 'DEALER_REQUEST' | 'ELECTRICIAN_REQUEST' | 'DISPUTE';
  title: 'New claim' | 'New distributor application' | 'Dealer awaiting approval'
       | 'Electrician awaiting approval' | 'New dispute';
  who: string;                                 // "PQR Distributors (DS-0417)"
  uid: string;                                 // open /users/:uid
  detail?: string;  // "₹3,000 to pay" | city | "Distributor: … (DS-…)" | "Dealer: … (DL-…)" | "With … (DL-…) · ₹X"
  points?: number;                             // claims and disputes
  createdAt: string;
};
counts: { claims /* SUBMITTED+UNDER_REVIEW+APPROVED */; applications; dealerRequests; electricianRequests; disputes };
```

Only items still waiting are listed (claims `SUBMITTED`, requests/applications `PENDING`,
redemptions `DISPUTED`), newest first, ≤50, after `since − 10 s` (skip ids already shown).
Without `since`, `items` is `[]`; `since` older than 7 days counts as 7 days.

**`admin_list_transactions`** `{ type?, role?, from?, to?, search?, cursor? }` → `Page<TransactionRow>`.
60/min, 3,000/day.

```ts
type TransactionRow = {
  id: string; kind: 'PRODUCT_SCAN' | 'BOX_SCAN' | 'CASH_REDEMPTION' | 'DISPUTE_RESOLUTION' | 'CLAIM' | 'BONUS';
  type: LedgerType;   // SCAN_CREDIT, BONUS, REDEEM_DEBIT, REDEEM_CREDIT, RETURN, CLAIM_DEBIT, CLAIM_RETURN
  points: number; title: string; subtitle?: string; status?: string; struck: boolean; createdAt: string;
  refType?: string; refId?: string; user: Party;
};
```

`type` filters by `kind`; `role` by the user's role; `from` ≤ createdAt < `to` (ISO date-times;
`to` is exclusive); `search` (≤60) matches name, business name, username, public ID, mobile or
the reference (RD-…, CL-…, a PAN- code). Newest first. Receivers' struck memos
(`REDEEM_CANCELLED`) move no points and are left out. Errors: `VALIDATION` "Unknown type."
`{ field: 'type' }`, "Unknown role." `{ field: 'role' }`, "Enter a valid date." `{ field: 'from' | 'to' }`.

**`admin_set_qr_batch_active`** `{ batchId, active: boolean }` → `BatchDetail`. 10/min,
200/day, **audited**. Off: the batch's product and box codes don't scan (`INVALID`,
`meta.reason: 'VOID'`, as for a void). On: they scan again. Codes already scanned stay scanned.
Doing either twice is harmless. Errors: `VALIDATION` "On or off?" `{ field: 'active' }`;
`NOT_FOUND` "Batch not found.". `admin_void_qr_batch` stays (= Off).

**`admin_list_dealer_requests`** `{ status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED', distributorId?, cursor? }`
→ `Page<DealerRequestRow>`; 60/min, 3,000/day. PENDING (default) oldest first, others newest first.

```ts
type DealerRequestRow = {
  requestId: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  requestedAt: string; decidedAt?: string; decidedBy?: string /* 'DISTRIBUTOR' or admin email */;
  rejectReason?: string; dealer: Party; distributor: Party;
};
```

**`admin_approve_dealer`** `{ requestId }` / **`admin_reject_dealer`** `{ requestId, reason? }` →
`DealerRequestRow`. 60/min, 2,000/day, **audited**. Errors as for the distributor's.
The "Approval requests" page shows these beside `admin_list_electrician_requests`.

### Changed operations

- **`admin_pay_claim`** `{ id, notes?, paymentRef? }` → `Claim`: both optional now. `notes` ≤200
  (the panel's "Notes (optional)"), `paymentRef` ≤60 (kept for old UTRs). Over-long:
  `VALIDATION` `{ field, max }`.
- **`admin_list_users`**: `status` may be `TERMINATED`.
- **`admin_get_user`**, **`admin_dashboard`**, **`admin_list_qr_batches`**,
  **`admin_get_qr_batch`**, **`admin_generate_qr_batch`**, **`admin_void_qr_batch`**,
  **`admin_list_disputes`**, **`admin_resolve_dispute`**, **`admin_list_claims`** and the other
  claim actions: the shapes above.

---

## 8. Flags, settings, limits

| Flag | Default | Effect |
|---|---|---|
| `dealer_distributor_approval` (new) | on | Off: new dealers are `ACTIVE` at once |

None of the new operations is gated by a flag (they finish something already started, or are
admin/alerts).

| Setting | Default | Meaning |
|---|---|---|
| `receiver_answer_minutes` (new) | 15 | Receiver's time to answer before `EXPIRED` |
| `auto_complete_hours` | 2 | Now counted from Give cash |
| `cancel_return_hours`, `report_window_hours` | 24, 24 | Only old `CANCELLED_RETURNING` rows |
| `dealer_requests_per_day` (new) | 3 | Distributor requests one dealer may send per IST day |
| `distributor_pending_requests_max` (new) | 100 | Waiting dealer requests per distributor |
| `user_per_day` | 8000 (was 3000) | All operations per signed-in user per day |

| Op | Access | Roles | /min | /day | Fail limit | Audited |
|---|---|---|---|---|---|---|
| `answer_redemption` | user | DEALER, DISTRIBUTOR | 20 | 300 | — | — |
| `report_cash_not_received` | user | ELECTRICIAN, DEALER | 10 | 60 | — | — |
| `get_my_distributor_request` | guest | DEALER | 30 | 1000 | — | — |
| `change_distributor` | guest | DEALER | 5 | 20 | NOT_FOUND, NOT_ACTIVE 20/h | — |
| `list_dealer_requests` | user | DISTRIBUTOR | 30 | 1000 | — | — |
| `approve_dealer`, `reject_dealer` | user | DISTRIBUTOR | 30 | 300 | — | — |
| `get_alerts_since` | guest | any | 8 | 4000 | — | — |
| `check_signup_details` | anon | — | 10 | 60 | — | — |
| `register_dealer` (changed) | signup | — | 5 | 20 | NOT_FOUND, NOT_ACTIVE 20/h | — |
| `admin_list_dealer_requests` | admin | — | 60 | 3000 | — | — |
| `admin_approve_dealer`, `admin_reject_dealer` | admin | — | 60 | 2000 | — | yes |
| `admin_alerts_since` | admin | — | 6 | 5000 | — | — |
| `admin_list_transactions` | admin | — | 60 | 3000 | — | — |
| `admin_set_user_status` | admin | — | 30 | 500 | — | yes |
| `admin_set_qr_batch_active` | admin | — | 10 | 200 | — | yes |

---

## 9. Compatibility and deploy

- **Ship the backend with the new app.** The released app has no Give cash button and its slide
  calls `confirm_cash_received` on `HELD`, which is now refused, so its new redemptions would
  expire after 15 minutes. With `dealer_distributor_approval` on, a dealer who signs up on the
  released app starts pending with no screen to explain it.
- **On deploy:** `HELD` rows get `answerBy` = deploy time + 15 min. `CANCELLED_RETURNING` and
  `DISPUTED` rows finish on their old paths. Existing dealers stay `ACTIVE`. Voided batches read
  as `active: false` and can be switched on.
- **Mobile needs:** a `DistDealers` route (the distributor's "New dealers (N)" list); a dealer
  "waiting for your distributor" guest state and a change-distributor screen (like ADR-0013's
  electrician ones); Give cash / Decline on `DealerRequestDetail` and `DistRequestDetail`; the
  slide and "I didn't get the cash" on `RedeemWaiting` / `DealerSettleWaiting`; the 15-s
  `get_alerts_since` poll and banner; sign-out with the message on `UNAUTHENTICATED` with
  `meta.reason` `PAUSED`/`TERMINATED`; `check_signup_details` on the details step.
- **Free plan egress:** the 15-s poll is ~5,760 calls per user per day if the app stayed open
  all day; capped at 4,000/day per user by the op limit. The poll is cheap (an indexed read of
  ≤20 rows), but watch egress as the user count grows.
- **Push notifications (§8)** are not built.
