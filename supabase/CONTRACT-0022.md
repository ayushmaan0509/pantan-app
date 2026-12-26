# Backend contract: ADR-0022 (milestone gifts)

What `supabase/migrations/20261223000030_milestone_gifts.sql` implements. Conventions, access values
and error envelopes are as in `CONTRACT-0012-0013.md`. Tests: `supabase/tests/gifts.test.ts`.

**Tables.**

- `app.gifts`: Pantan's gifts, one list per role (`ELECTRICIAN`, `DEALER`), at most 20 each. IDs
  look like `GF-12345`.
- `app.gift_requests`: one row per redeem, `GR-123456`. A request keeps the gift's name and points
  as they were when redeemed. It loses only its `giftId` (and picture) if Pantan deletes the gift.

**Points.**

- `redeem_gift` locks the caller's wallet row before reading the balance, as `create_redemption`
  does, so concurrent redeems can't both spend the same points.
- It takes the points from `available` and writes one ledger row:
  - `id`: `led_<GR-id>`
  - `type`: `GIFT_DEBIT` (new)
  - `points`: `−points`
  - `title`: `Gift: <name>`
  - `subtitle`: `<GR-id> · Requested`
  - `status`: `pending`
  - `icon`: `redeem`
  - `refType`: `GIFT` (new), `refId` the request's ID
- **Delivered:** the row's subtitle becomes `· Delivered` and its status `done`. No points move.
- **Rejected:** the subtitle becomes `· Rejected`, the status `rejected` and `struck` true. The
  points go back to `available`.
- The ledger invariant holds throughout: rows that aren't struck sum to `available`.

**Pictures** are in the public `banners` bucket, uploaded by the panel under
`gifts/<name>-<time>.<jpg|png|webp>` (as banners are, `apps/admin-panel/src/lib/uploads.ts`), so
the existing admin-only Storage policies and the 300 KB limit apply. `imageUrl` is built from the
`storage_public_url` setting.

**Feature switch.** `gifts` ("Milestone gifts"), on by default. It gates `redeem_gift` only
(`FEATURE_OFF`, meta `{ flag: 'gifts' }`). `get_app_config.flags.gifts` tells the app to hide
the Home card and the My Rewards link. Admin decisions always run.

**Notifications.** When the admin delivers or rejects a request, the user gets an in-app
notification (`app.notifications`) and a push (`app.push_outbox`), with the same title and body,
each opening `Gifts`. There is no push for a paused or closed user, or one with no device.

| Event | Title | Body | Tone |
|---|---|---|---|
| `GIFT_DELIVERED` | Gift Delivered | Pantan has delivered your ‹name›. | green |
| `GIFT_REJECTED` | Gift Rejected | Your ‹name› request was rejected: ‹reason›. ‹points› points are back. | red |

- Icon `gift`. `deepLink` `{ screen: 'Gifts' }`.
- Push `data` `{ kind, giftRequestId, screen: 'Gifts' }`. `push_outbox` gains `gift_request_id`.

**ADR-0015 §2's levels.** `get_app_config.milestones` is still served, unchanged, for apps before
ADR-0022. `admin_get_milestones` and `admin_set_milestones` are removed (their `app.api_ops` rows
and functions): calling them is `NOT_FOUND` "Unknown operation.".

## Mobile app

```ts
type Gift = { id: string; name: string; points: number; imageUrl?: string };
type GiftsOverview = { gifts: Gift[]; available: number; redeemed: number; lifetimeEarned: number };
type GiftRequestStatus = 'PENDING' | 'DELIVERED' | 'REJECTED';
type GiftRequest = {
  id: string; giftId?: string; name: string; points: number; imageUrl?: string;
  status: GiftRequestStatus; createdAt: ISODate; decidedAt?: ISODate;
  /** DELIVERED: the admin's optional note. REJECTED: the reason. */
  note?: string;
};
```

Optional fields are left out, never null.

### `list_gifts` — guest · ELECTRICIAN, DEALER · 30/min, 1000/day

Args: none. Returns `GiftsOverview`:

- `gifts`: the caller's role's gifts that are on, in Pantan's order
- `available`: the wallet's available points
- `redeemed`: points of his requests that aren't rejected
- `lifetimeEarned`: the wallet's lifetime earned points

Guests (awaiting approval) may call it. A distributor gets `WRONG_ROLE`.

### `redeem_gift` — user · ELECTRICIAN, DEALER · 5/min, 20/day · switch `gifts`

Args: `{ giftId }` (case-insensitive). Returns `{ request: GiftRequest, wallet: Wallet }`, the
wallet after the debit.

| Code | When | Message / meta |
|---|---|---|
| `VALIDATION` (`field: giftId`) | missing | Missing giftId. |
| `NOT_FOUND` | no such gift, another role's, or switched off | This gift isn't available any more. |
| `INSUFFICIENT` | `points > available` | You have 450 points. This gift needs 500. · `{ available, points }` |
| `NOT_ACTIVE` | a guest | as every locked action · `{ reason: 'AWAITING_DEALER_APPROVAL' \| 'AWAITING_DISTRIBUTOR_APPROVAL' }` |
| `FEATURE_OFF` | the `gifts` switch is off | `{ flag: 'gifts' }` |

Points on hold for an open cash redemption aren't available, so they can't be spent on a gift.

### `list_my_gift_requests` — guest · ELECTRICIAN, DEALER · 30/min, 1000/day

Args: none. Returns `GiftRequest[]`, the newest 50, newest first. The ledger has every one.

## Admin panel

Shapes are in `apps/admin-panel/src/api/types.ts`:

```ts
type GiftRole = 'ELECTRICIAN' | 'DEALER';
type AdminGift = {
  id: string; role: GiftRole; name: string; points: number; order: number;
  imagePath: string | null; imageUrl: string | null; active: boolean;
  /** Requests for this gift waiting, and delivered. */
  pending: number; delivered: number; updatedAt: string;
};
type AdminGiftRequest = {
  id: string; status: 'PENDING' | 'DELIVERED' | 'REJECTED'; giftId: string | null; name: string; points: number;
  imageUrl: string | null; role: GiftRole; user: Party; createdAt: string; decidedAt: string | null;
  decidedBy: string | null; note: string | null;
};
```

### `admin_list_gifts` — admin · 60/min, 3000/day

Args: none. Returns `{ gifts: AdminGift[], pendingRequests: number }`:

- `gifts`: the electricians' list, then the dealers', each in order, switched-off gifts included
- `pendingRequests`: every pending request

### `admin_save_gift` — admin · 30/min, 500/day · audited

Args: `{ id?, role?, name?, points?, imagePath?, active? }`.

- No `id`: creates a gift. `role`, `name` and `points` are required; `active` defaults to on. The
  new gift goes last in its role's list.
- With an `id`: changes only the fields sent. The role never changes, and is ignored on edit.
- `imagePath: null` removes the picture.

Returns `AdminGift`.

| `meta.field` | When | Message |
|---|---|---|
| `role` | not ELECTRICIAN or DEALER (create) | Choose electrician or dealer. |
| `role` (`max: 20`) | the list already has 20 | A list can have at most 20 gifts. Delete one first. |
| `name` | missing, not a string, or blank (runs of spaces become one) | Enter a name. |
| `name` (`max: 40`) | over 40 characters | Use at most 40 characters. |
| `points` | not a whole number 1–10,000,000 | Points must be a whole number. |
| `imagePath` | not a bucket path ending .jpg/.jpeg/.png/.webp | Upload the file first. |
| `active` | not a boolean | On or off? |

`NOT_FOUND` "Gift not found." for an unknown `id`.

### `admin_reorder_gifts` — admin · 30/min, 500/day · audited

Args: `{ role, ids }`, where `ids` is every gift of that role once, in the new order. Returns that
role's `AdminGift[]`. Errors: `VALIDATION`, with `field: role` or `field: ids` ("List every item
once.").

### `admin_delete_gift` — admin · 30/min, 500/day · audited

Args: `{ id }`. Returns `null`. Requests for it keep their name and points, and their `giftId`
becomes null. The panel deletes the picture from Storage afterwards. `NOT_FOUND` "Gift not
found.".

### `admin_list_gift_requests` — admin · 60/min, 3000/day

Args: `{ status?, cursor? }`. Returns `Page<AdminGiftRequest>` (50 a page, cursor as the other admin
lists).

- `status` is `PENDING` (the default) or a history status, `DELIVERED` or `REJECTED`
  (case-insensitive).
- Pending: oldest first. History: newest decided first.
- `VALIDATION` with `field: status` or `field: cursor`.

### `admin_deliver_gift_request` — admin · 60/min, 2000/day · audited

Args: `{ id, note? }`. The note is optional, at most 300 characters, and the user sees it. Returns
`AdminGiftRequest`.

- `decidedBy` is the admin's email.
- No points move.

| Code | When | Message / meta |
|---|---|---|
| `NOT_FOUND` | unknown request | Request not found. |
| `INVALID_STATE` | already decided | This request is already delivered. · `{ state }` |
| `VALIDATION` (`field: note`, `max: 300`) | note too long | Too long. |

### `admin_reject_gift_request` — admin · 60/min, 2000/day · audited

Args: `{ id, reason }`. The reason is required, at most 300 characters, and shown to the user.
Returns `AdminGiftRequest`. The points go back to the user's `available`.

Errors: as `admin_deliver_gift_request`, plus:

- `VALIDATION` with `field: reason`: "Give a reason; the user sees it." when it's blank.
- `VALIDATION` with `field: reason`, `max: 300`: "Too long." when it's too long.

## Not changed

- The admin panel's Transactions list (`admin_list_transactions`) doesn't include `GIFT_DEBIT`
  rows. Requests are handled on the Gifts page.
- The alarm counts (`admin_alerts_since`) don't include gift requests. The Gifts page shows
  `pendingRequests`.
