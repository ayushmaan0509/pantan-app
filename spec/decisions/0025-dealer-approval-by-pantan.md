# ADR-0025: Pantan approves each new dealer, not his distributor

- **Status:** Accepted (2026-12-25, owner: approval of a new dealer moves from the distributor to
  the Pantan admin panel. Asked "should a new dealer still choose his distributor at sign-up?",
  the owner answered "Keep distributor choice".)
- **Date:** 2026-12-25
- **Supersedes:** ADR-0014 §2 on **who decides**. "The distributor approves each new dealer" becomes
  "Pantan's admin approves each new dealer". The distributor no longer sees or decides dealer
  requests. ADR-0014 §2's admin "on the distributor's behalf" path becomes the only path.
- **Unchanged:**
  - A new dealer still names **one distributor** at sign-up (DS- ID, the distributor's QR, or an
    approved AP- application ID). He is linked to him, and redeems cash only with him (ADR-0014 §1).
  - Until he's approved he's a **guest**: he can browse, but box scans, cash requests, redeeming and
    approving electricians are locked, and the server enforces it (ADR-0014 §2).
  - **Dealers still approve new electricians** (ADR-0013 §2). Nothing changes there.
  - Pause and terminate (ADR-0014 §3), and the 3-requests-a-day limit.
  - Clients call only `public.api`. The new operation has an `app.api_ops` row with limits, and
    every admin decision is written to `app.admin_audit`.

## Context

Under ADR-0014 §2 a new dealer waited for the distributor he named. The admin could decide only for
a distributor who wasn't responding. The owner now wants Pantan to decide who becomes a Pantan
dealer. The dealer–distributor link stays, because a dealer cashes out his points with his one
distributor.

## Decision

### 1. Who approves

| Step | Before (ADR-0014 §2) | Now |
|---|---|---|
| Sign-up | Names his distributor; starts `PENDING_APPROVAL`; request `DR-xxxxxx` to that distributor | The same, but the request waits for **Pantan**. The distributor isn't notified yet. |
| Who sees the request | The distributor's "New dealers" list (and the admin) | The admin panel's **Dealer requests** page only |
| Approve / Reject | The distributor (or the admin for him) | **The admin**, with an optional reason (≤300 characters) on Reject |

### 2. The admin panel

- **Dealer requests**: a page of its own in the sidebar, with a red badge for waiting requests.
  - Tabs: Waiting (oldest first), Approved, Rejected, Cancelled.
  - Each row shows the request ID, the dealer's shop and owner's name, city, mobile and email, the
    **chosen distributor**, when he asked and how long he has waited.
  - Opening a row shows the full details (address, state, PIN code, GSTIN) and **Approve… /
    Reject…**, each with a confirmation step. Reject takes an optional reason, which the dealer
    sees.
  - A filter by distributor ID (DS-xxxx) stays.
- The alarm (ADR-0014 §6) and the Dashboard already count waiting dealer requests. Opening a
  "Dealer awaiting approval" alarm now lands on this page.
- "Approval requests" keeps only electricians, and is renamed **Electrician requests**. The admin
  still decides there only for a dealer who isn't responding.

### 3. Notifications

| When | Who | Title | Text | Opens |
|---|---|---|---|---|
| Approved | the dealer | You're approved | "Pantan approved your dealer account. Your distributor is ⟨distributor⟩. You can now scan box codes, take cash requests and redeem points." | Main |
| Approved | the distributor (new, for information) | New Dealer Linked | "⟨shop⟩ (DL-xxxx, ⟨city⟩) is now your dealer. Pantan approved his account." | My Dealers |
| Rejected | the dealer | Request Not Approved | "Pantan didn't approve your dealer account. Reason: ⟨reason⟩ You can choose a distributor and send a new request." (no "Reason:" without one) | Main |

- The distributor hears nothing at sign-up or on a rejection.
- **Push stays as it is today.** These are in-app notifications, and the live alert banner
  (ADR-0014 §4) shows them while the app is open. ADR-0016 and ADR-0018 don't push approval
  events, and this ADR doesn't add one.
- A distributor whose account is closed still rejects the dealers waiting on him (ADR-0014 §3). They
  get the rejection above with the reason "This distributor's account was closed."

### 4. The distributor's app

- **Removed:** the "New dealers (N)" Home card, the side menu's "New dealers", and Approve /
  Reject.
- **My Dealers** (route `DistDealers`, from the side menu, and from the "New Dealer Linked"
  notification) is now a read-only list of the dealers linked to him:
  - active and paused ones, by shop name, at most 200;
  - shop, owner, DL- ID, city and mobile (tap to call), with a "Paused" chip.

  It uses a new operation, `list_my_dealers`. Old "New Dealer" notifications still open it.
- **Apps already installed:** `list_dealer_requests` returns nothing waiting, and `approve_dealer` /
  `reject_dealer` refuse with `INVALID_STATE` "Pantan approves new dealers now." Those apps then
  show "already handled" and refresh. The "Decided" list still shows the distributor's own past
  decisions.

### 5. The waiting dealer's app

- Home, the locked screens and sign-up's last step say **"Waiting for Pantan's approval"**. They
  still name his chosen distributor.
- The guest lock's message is now "Pantan hasn't approved your account yet." Its `meta.reason`
  stays `AWAITING_DISTRIBUTOR_APPROVAL`. That's only an identifier, kept so the installed apps
  still recognise it.

### 6. Changing distributor

- **`change_distributor`** (a guest dealer, while he waits or after a rejection) runs the same
  code as sign-up (`app.open_dealer_request`). It cancels his waiting request and opens a new one
  naming the new distributor. So **it now goes to Pantan too**, and the admin sees the distributor
  he chose last. It keeps its 3-requests-a-day limit.
- There is no "change distributor" for an **active** dealer, in the app or the backend, before or
  after this ADR. Nothing to keep or move there.
- The cap of 100 waiting requests per distributor (`distributor_pending_requests_max`) stays. It
  now limits Pantan's queue against sign-up spam that names one distributor. The dealer's message
  is unchanged: "⟨distributor⟩ has too many requests waiting. Choose another distributor or try
  again later."

### 7. Requests already waiting when this ships

- They stay in `app.dealer_requests` and show in the admin's Waiting tab in their original order.
  Nothing is sent again, and each dealer keeps the distributor he chose.
- The distributor's "New Dealer … Approve or reject." notifications for requests still waiting
  are reworded to "… Pantan will approve or reject the request." They still open My Dealers.
- Requests already decided keep `decided_by = 'DISTRIBUTOR'`, and the panel still shows "the
  distributor" for them.

### 8. Feature switch

`dealer_distributor_approval` keeps its key, which the apps and panel know. It is relabelled
**"Pantan approves new dealers"**. Off: new dealers are active at once, with no approval, as before.

### 9. Operations

| Op | Access, roles | Args → result | Limits | Change |
|---|---|---|---|---|
| `list_my_dealers` | `user`, `DISTRIBUTOR` | `{}` → `MyDealer[]` | 30/min, 1,000/day | **new** |
| `admin_list_dealer_requests` | `admin` | `{ status?, distributorId?, cursor? }` → `Page<DealerRequestRow>` | 60/min, 3,000/day | `dealer` gains `email?`, `address?`, `state?`, `pincode?`, `gstin?` |
| `admin_approve_dealer` | `admin`, audited | `{ requestId }` → `DealerRequestRow` | 60/min, 2,000/day | new texts (§3) |
| `admin_reject_dealer` | `admin`, audited | `{ requestId, reason? }` → `DealerRequestRow` | 60/min, 2,000/day | new texts (§3) |
| `list_dealer_requests` | `user`, `DISTRIBUTOR` | as before | as before | `PENDING` is always `[]`; `DECIDED` only his own past decisions |
| `approve_dealer`, `reject_dealer` | `user`, `DISTRIBUTOR` | as before | as before | always `INVALID_STATE` `{ reason: 'PANTAN_APPROVES' }` |
| `register_dealer`, `change_distributor` | as before | as before | as before | the distributor isn't notified |

```ts
type MyDealer = {
  uid: string; publicId: string;          // DL-2231
  name: string;                           // owner
  shopName: string; mobile: string; city: string; state?: string;
  status: 'ACTIVE' | 'BLOCKED';           // BLOCKED = paused by Pantan
  linkedAt: string;                       // when Pantan (or, before this ADR, he) approved him; else when he signed up
};
```

Built in migration `20261225000033_dealer_approval_admin.sql`. Tests:
`supabase/tests/dealer_approval_admin.test.ts`, plus the updated `distributor_approval` and
`user_status` tests.

## Consequences

- **More work for Pantan.** Every new dealer waits for an admin. There's no timeout and no
  automatic approval. The badge, the alarm and the Dashboard show the queue.
- **The distributor no longer vets his dealers.** He learns about a new dealer from the
  notification and My Dealers. If he objects, he tells Pantan, and the admin can pause or close
  the account (ADR-0014 §3).
- `public.api` is redefined for one message (§5). Any later migration that redefines it must copy
  this version.
- An old distributor app still has its "New dealers" screen, but it's always empty, and Approve /
  Reject are refused (§4).
- The CLAUDE.md line "A distributor approves each new dealer (ADR-0014)" is out of date and needs
  updating to point here.
