# ADR-0022: Milestone gifts: redeem points for a gift Pantan delivers

- **Status:** Accepted (2026-12-23, owner)
- **Date:** 2026-12-23
- **Source:** Owner request, 2026-12-23:
  - real gifts set in the admin panel, e.g. a Bicycle at 500 points and a Motorcycle at 1,000
  - "make the UI very simple, minimalist, clean, tidy; show the card on the first page (Home)
    and route to a reward section on a second page with all details"
  - The owner's answers the same day:
    - gifts use the **same points** as cash redemption
    - the progress bar shows the **points left** after a gift is redeemed
    - the user **redeems in the app** and the admin delivers
- **Supersedes:** ADR-0015 §2 (display-only milestone levels on My Rewards). ADR-0015 §1 (the
  optional claim invoice) is unchanged.
- **Changes:** rule 12 (`redemption_catalogue`): cash, plus milestone gifts.
- **Unchanged:**
  - Clients call only `public.api`, and every new operation gets an `app.api_ops` row with limits.
  - Every admin change is written to `app.admin_audit`.
  - Earning, the cash handshake (ADR-0014) and distributor claims.
  - Points are set by Pantan in the database (the panel), never in code.

## Decision

### 1. What a gift is

A gift is something physical Pantan hands over, such as a bicycle, a motorcycle or a toolkit. Pantan
sets each gift in the admin panel:

| Field | Rule |
|---|---|
| Name | 1–40 characters |
| Points | A whole number, 1–10,000,000 |
| Picture | Optional. JPG, PNG or WebP, at most 300 KB, uploaded like a banner picture (ADR-0012 §1) |
| On / off | An off gift is hidden from the app; requests already made keep going |
| Order | The order the app lists the gifts in |

- **Two lists**, one for electricians and one for dealers, as ADR-0015's levels were.
  Distributors have no gifts.
- A list has at most 20 gifts.
- **No gifts are seeded** on the live database. Pantan adds them. The mock app's demo seeds a
  Bicycle (500) and a Motorcycle (1,000), with no pictures.
- A gift with no picture shows a gift icon.

### 2. Points

**Gifts spend the same balance as cash.** Redeeming a gift takes its points from the user's
**available** points at once. A user can redeem the 500-point gift, or keep saving for the
1,000-point one.

- **Request.** Redeeming creates a **gift request** (`PENDING`) and debits the points: available
  goes down by the gift's points.
  - The ledger gets one row: `GIFT_DEBIT`, "Gift: Bicycle", `pending`.
- **Delivered.** The admin marks it `DELIVERED`. No points move; the ledger row shows `done`.
- **Rejected.** The admin marks it `REJECTED`, with a reason. The points go back to available,
  and the ledger row is struck through (`rejected`), as a rejected claim is.
- The request keeps the gift's name and points as they were when redeemed, so later edits or
  deleting the gift don't change it.

**Checks** (server-enforced, in this order):

1. The caller is an **active** electrician or dealer.
   - A guest (ADR-0013 §3, ADR-0014 §2) can **see** the gifts but can't redeem: `NOT_ACTIVE`, as
     for other locked actions.
   - A distributor gets `WRONG_ROLE`.
2. The `gifts` feature switch is on (§5), else `FEATURE_OFF`.
3. The gift exists, is on, and is for the caller's role, else `NOT_FOUND`.
4. Enough available points, else `INSUFFICIENT` (meta `available`, `points`).

**No double spend.** The redeem locks the user's wallet row first, the same way a cash redemption
does, so two taps or two phones can't both spend the same points.

### 3. What the user sees

**Home** (electricians and dealers, guests included): one compact card, under the points card.

- The **spotlight gift**:
  - if any gift is affordable, the dearest one he can afford, with a **Redeem** button;
  - otherwise, the cheapest gift.
- Its picture (or the gift icon), its name, and a progress bar of **available / its points**
  (e.g. "450 / 500 pts"), with "50 more points" under it when it isn't reached.
- Tapping the card opens **Gifts**. Redeem also opens Gifts, which asks to confirm.
- Hidden when the role has no gifts, while loading, and when the `gifts` switch is off.

**Gifts** (a new full-screen route, `Gifts`):

1. Three figures:
   - **Available**: points he can spend now
   - **Redeemed**: points spent on gifts, not counting rejected requests
   - **Total earned**: lifetime points earned
2. **The gift list**, each with:
   - its picture (or the gift icon), name and points
   - a progress bar of available / its points
   - **Redeem** when affordable; otherwise "N more points"
3. **Redeeming:**
   - A confirm sheet: "Redeem Bicycle for 500 points? Your points go down to 200. Pantan will
     contact you to deliver it."
   - On success: the success sound and haptic (`feedback.success`), a toast, and every view of the
     balance refreshes.
4. **My gift requests**, newest first (at most 50): name, points, date, and the status
   (Requested / Delivered / Rejected, with the admin's reason).

**Guests** see the list and progress, with Redeem disabled and a line explaining that redeeming
opens once their dealer (or distributor) approves them.

**Progress animation.** Every time the screen comes into focus, the bars run from empty to their
value (about 1.2 s, easing out), as ADR-0015's track did. If "reduce motion" is on, they appear in
place.

**My Rewards** (electricians and dealers): the milestone track is replaced by a one-line link card,
"Milestone gifts · N ready to redeem" (or "Next: Bicycle · 450 / 500"), which opens Gifts. The app
never shows both the old track and gifts.

**Notifications.** When the admin delivers or rejects a request, the user gets an in-app alert and
a push (ADR-0016's outbox, Android), each opening Gifts:

- "Gift Delivered": "Pantan has delivered your Bicycle."
- "Gift Rejected": "Your Bicycle request was rejected: ‹reason›. 500 points are back."

### 4. Admin panel

The **Milestones** page becomes **Gifts**, under App customisation (the old address redirects
there). It has:

- **Tabs for Electrician and Dealer**, each listing that role's gifts with:
  - picture, name, points and on/off
  - up/down ordering, edit and delete
  - **Add gift**: name, points, picture upload, on/off
- **Gift requests:**
  - **Pending**, oldest first, each with the person (name, ID, mobile, role), gift, points and
    date. Actions: **Mark delivered** (optional note) and **Reject** (reason required, points go
    back).
  - **Delivered** and **Rejected** history.

Deleting a gift deletes its picture. Requests for it keep their name and points.

### 5. Feature switch

A new switch, `gifts` ("Milestone gifts"), **on** by default:

- Off: the app hides the Home card and the My Rewards link, and the server refuses new redeems
  (`FEATURE_OFF`).
- Pending requests can still be delivered or rejected while it's off.

### 6. The old milestone levels

- The app no longer reads `get_app_config.milestones`.
- The server keeps serving them, unchanged, so the app already on phones keeps its card until it is
  updated: nothing visible disappears.
- The panel can no longer edit them. `admin_get_milestones` and `admin_set_milestones` are
  removed.

### 7. Operations

App:

- `list_gifts`: the caller's role's gifts that are on, plus his available, redeemed and lifetime
  earned points. Guests may call it.
- `redeem_gift({ giftId })`: the request. Gated by the `gifts` switch.
- `list_my_gift_requests`: his newest 50 requests. Guests may call it.

Admin (all audited except the reads):

- `admin_list_gifts`
- `admin_save_gift`
- `admin_reorder_gifts`
- `admin_delete_gift`
- `admin_list_gift_requests`
- `admin_deliver_gift_request`
- `admin_reject_gift_request`

Shapes, errors and limits are in `supabase/CONTRACT-0022.md`.

## Consequences

- Gifts are a second way to spend points. Pantan pays for gifts itself, so this is **outside**
  ADR-0004's "Pantan is never reimbursed" chain: a dealer or distributor never pays for a gift, and
  a gift's points never move to anyone else. They simply leave the user's balance.
- The balance users see everywhere (Home, My Rewards, History, cash redemption) already counts
  gift requests, because the debit uses the same wallet and ledger.
- Pantan must keep delivering on time: the points are gone from the user's balance while a request
  is pending. A rejected request returns them.
- Old APKs see the new `GIFT_DEBIT` row in History as an ordinary debit ("Gift: Bicycle"), which
  can't be tapped. They keep the old milestone card until updated.
- The admin panel's Transactions page doesn't list gift debits; the Gifts page is where requests
  are handled.
- Pictures live in the public `banners` bucket under `gifts/`, so they count towards the same 500
  MB customisation cap (ADR-0012 §5).
