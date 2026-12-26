# Backend contract: ADR-0025 (Pantan approves new dealers)

What `supabase/migrations/20261225000033_dealer_approval_admin.sql` changes in
[`CONTRACT-0014.md`](CONTRACT-0014.md) §2. Conventions, access values and error envelopes are as in
`CONTRACT-0012-0013.md`. Tests: `supabase/tests/dealer_approval_admin.test.ts`, and the updated
`distributor_approval` and `user_status` tests.

Not deployed.

**Who decides.** A new dealer still names one distributor at sign-up (`register_dealer`) or later
(`change_distributor`), and approval still links him to that distributor. Only the admin decides,
with the existing `admin_approve_dealer` / `admin_reject_dealer` (audited). Every limit in
CONTRACT-0014 stays, including the 100 waiting requests per distributor.

**Notifications.** Sign-up and `change_distributor` no longer notify the distributor.

| When | To | Type | Title | Body | Opens |
|---|---|---|---|---|---|
| Admin approves | dealer | `DEALER_APPROVED` | You're approved | Pantan approved your dealer account. Your distributor is ⟨distributor⟩. You can now scan box codes, take cash requests and redeem points. | `Main` |
| Admin approves | distributor | `DEALER_LINKED` (new) | New Dealer Linked | ⟨shop⟩ (⟨DL-xxxx⟩, ⟨city⟩) is now your dealer. Pantan approved his account. | `DistDealers` |
| Admin rejects | dealer | `DEALER_REJECTED` | Request Not Approved | Pantan didn't approve your dealer account. Reason: ⟨reason⟩ You can choose a distributor and send a new request. ("Reason: …" left out when none) | `Main` |

No push is sent for these, as before.

**The guest dealer's lock.** `NOT_ACTIVE` "Pantan hasn't approved your account yet." The
`meta.reason` stays `AWAITING_DISTRIBUTOR_APPROVAL`, which installed apps recognise.

### New operation

| Op | Access, roles | Args → result | Limits |
|---|---|---|---|
| `list_my_dealers` | `user`, `DISTRIBUTOR` | `{}` → `MyDealer[]` | 30/min, 1000/day, not audited |

```ts
type MyDealer = {
  uid: string; publicId: string;     // DL-xxxx
  name: string; shopName: string; mobile: string; city: string; state?: string;
  status: 'ACTIVE' | 'BLOCKED';      // BLOCKED = paused by Pantan
  linkedAt: string;                  // when Pantan approved him for this distributor, else his sign-up
};
```

His linked dealers, active or paused, sorted by shop name (case ignored), at most 200. A dealer
paused while still waiting for approval isn't listed.

### Changed operations

- **`list_dealer_requests`** (DISTRIBUTOR): `PENDING` always returns `[]`. `DECIDED` returns only
  his own decisions from before ADR-0025.
- **`approve_dealer`, `reject_dealer`** (DISTRIBUTOR): always `INVALID_STATE` "Pantan approves new
  dealers now." `{ reason: 'PANTAN_APPROVES' }`. Kept so installed apps fail cleanly.
- **`admin_list_dealer_requests`**: `DealerRequestRow.dealer` adds `email?`, `address?`, `state?`,
  `pincode?` and `gstin?`, each left out when empty. `decidedBy` is the admin's email, or
  `'DISTRIBUTOR'` on requests decided before ADR-0025.
- **Feature switch** `dealer_distributor_approval`: same key, relabelled "Pantan approves new
  dealers". Off: new dealers are active at once.

### Requests already waiting

None move: the admin queue is every `PENDING` row. The distributor's notifications about requests
still waiting are reworded from "… Approve or reject." to "… Pantan will approve or reject the
request.". Notifications about decided requests keep their wording.
