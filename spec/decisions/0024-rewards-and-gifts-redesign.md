# ADR-0024: My Rewards and Gifts redesign, gift descriptions and sample gifts

- **Status:** Accepted (2026-12-25, owner)
- **Date:** 2026-12-25
- **Source:** Owner feedback, 2026-12-25, after seeing a skeleton of the redesign in chat and
  approving it the same day:
  - the My Rewards balance takes too much room: the coin, "My Points", the number and its worth
    are four lines
  - gifts should be easier to find on My Rewards: a bigger card under the balance, under the
    heading "Avail Gifts", with a running line of what the points can buy
  - on Gifts, a milestone timeline from top to bottom showing where the user is
  - a gift's picture on the left with the name (e.g. "Steam Iron") on the right; "don't make it
    extremely big": a tap makes the picture bigger and the details open downward, on the card
  - Pantan can write a gift's details (e.g. a holiday trip: the place, the days, what it's worth)
  - The owner's answer the same day: **yes, add sample gifts** to the live admin panel, with
    placeholder pictures, for Pantan to edit later: Steam Iron 500, Electric Kettle 1,000,
    Bicycle 1,500, Smartphone 3,000, Holiday Trip 5,000, Motorcycle 10,000
- **Supersedes, in ADR-0022:**
  - §1 "No gifts are seeded on the live database" and the demo's two gifts (§6 below)
  - §3 "My Rewards: a one-line link card" and the Gifts screen's gift list layout (one progress
    bar per gift)
- **Extends:** ADR-0022 §1's field table with a **description**; §7's `list_gifts` and the panel's
  gift shape carry it.
- **Unchanged:** everything else in ADR-0022: points, checks, requests, notifications, the panel's
  requests section, the `gifts` switch and what guests see. The cash flow, earning and the
  redemption handshake (ADR-0014) don't change. Clients still call only `public.api`, and every
  admin change is still audited.

## Decision

### 1. My Rewards (electricians, dealers, distributors)

**Balance card: one row.** The ₹ coin on the left, the points number beside it, and "= ₹X" (its
worth, 1 point = ₹1) on the same row. The "MY POINTS" label and the separate worth line go; the
screen's title already says My Rewards, and the card is labelled "My points" for screen readers.

- **Count-up.** Each time the screen comes into focus the number (and the worth with it) counts up
  from 0 to the balance, about 1 second, easing out. A balance that changes while the screen is
  open counts from the old value to the new. With "reduce motion" on, the number appears at once.
- The role's action button (Redeem Points, Scan Distributor QR, Claim from Pantan) and the note
  under it stay exactly as they are, with the same rules.

**"Avail Gifts" (electricians and dealers).** Under the balance card, a section headed **Avail
Gifts** holds one bigger gift card, replacing ADR-0022's one-line link:

- A subtle 3D look: a warm gold-to-red gradient edge and a soft layered shadow.
- Header: the gift icon, "Milestone Gifts", a chevron, and "N ready" when any gift is reachable.
- **The next gift**: the cheapest gift he can't reach yet; when he can reach them all, the dearest.
  Its picture (64 px) on the left; its name and points on the right.
- The animated progress bar of available / its points ("450 / 500 pts"), as on Home.
- At the bottom, a line that **keeps running** (a marquee that never stops): "Use your points for:
  Steam Iron • Electric Kettle • Bicycle • …", every gift on his list in Pantan's order. With
  "reduce motion" on, the line stands still and is cut off with "…".
- Tapping anywhere on the card opens Gifts.
- Hidden, as before, when the `gifts` switch is off, while loading, or when the role has no gifts.
  Distributors have no gifts, so no section.

How it works and Recent activity stay as they are.

### 2. Gifts screen

The Available / Redeemed / Total earned row, the guest and paused notes, the confirm sheet, the
success sound and toast, and **My requests** stay as ADR-0022 §3 has them. The gift list becomes a
**vertical milestone timeline**:

- A line runs down the left side, starting at a **"0 pts"** node.
- **Order: fewest points first.** A timeline only reads one way, so this screen lists gifts by
  points, low to high; gifts with the same points keep Pantan's order. (The Home card's spotlight,
  the Avail Gifts card and the marquee keep Pantan's order.)
- A node beside each gift: filled when his available points reach it, hollow when not.
- **"You are here: 1,250 pts"**: a marker row placed between the last gift he has reached and the
  next one (straight after "0 pts" if he has reached none, last if he has reached all).
- The line is red from the top down to the marker and grey and dashed after it. Each time the
  screen comes into focus, the red runs down from the top (about 1.2 s); with "reduce motion" on,
  it is drawn at once.

**Each gift is a card beside its node:**

- **Folded:** the picture on the left (64 px, the gift icon when there is none), and on the right
  the name, the points, and either **Redeem gift** (when he has the points) or "N more points".
  Text a little smaller than ADR-0022's.
- **Tap to open it in place, downward** (no new screen): the picture grows to 120 px, a
  **Details** section shows the gift's description, then the progress bar and "450 / 500 pts", and
  Redeem gift when he has the points. Tapping again folds it. One card is open at a time. The
  change animates unless "reduce motion" is on.
- Redeem gift is off (greyed) for a guest or with the switch off, as before.

### 3. Home

ADR-0022's Home card stays, with the same spotlight rule, restyled to match: the gradient edge and
layered shadow, and a 64 px picture. No marquee on Home.

### 4. The gift's description

| Field | Rule |
|---|---|
| Description | Optional. Plain text, 0–1,000 characters, line breaks kept. Default empty. |

- The panel's gift editor gets a **Description** box with a character counter. Saving trims it.
- The app shows it under "Details" when a gift card is opened; an empty description shows
  "Pantan will add the details soon."
- `list_gifts` includes it (left out when empty, as other optional fields are). The panel's gift
  shape always has it (`''` when empty). A gift request doesn't copy it.
- Requests keep working as before; old apps ignore the new field.

### 5. Picture size

ADR-0022's limit stays (JPG, PNG or WebP, at most 300 KB, in the public `banners` bucket under
`gifts/`). The app shows pictures at most 120 px wide, so the panel's hint asks for a square
picture of about 400 × 400 px.

### 6. Sample gifts

**Live database.** A script, `supabase/scripts/sample-gifts/seed.mjs`, adds six sample gifts to
**both** lists (electricians and dealers), each with a placeholder picture and a short description
that says it is a sample:

| Gift | Points |
|---|---|
| Steam Iron | 500 |
| Electric Kettle | 1,000 |
| Bicycle | 1,500 |
| Smartphone | 3,000 |
| Holiday Trip | 5,000 |
| Motorcycle | 10,000 |

- The owner runs it once migration `20261225000032` is live. It is safe to run again: a gift whose
  name is already on a list is skipped, and a list never goes over 20.
- Pictures: 400 × 400, flat illustrations on a light background, each under 60 KB, generated by
  `supabase/scripts/sample-gifts/build-images.mjs` and uploaded under `gifts/` as the panel does.
  Each list gets its own copy, so deleting one list's gift doesn't remove the other's picture.
- Each insert is written to the activity log as an `admin_save_gift` by "sample-gifts script".
- Pantan edits or deletes them in the panel like any gift.

**Demo (mock) app.** The same six gifts, with the same descriptions, on both lists, without
pictures.

## Consequences

- The balance card is about half as tall, so the gift card and How it works move up.
- The marquee and the timeline animate all the time the screen is open; both stop when the screen
  loses focus and respect "reduce motion".
- The Gifts screen's order can differ from the panel's (points, not Pantan's order). The panel's
  ordering still decides the Home card's ties, the Avail Gifts marquee and the app already on phones.
- Sample gifts are live for real users as soon as the script runs: a user could redeem a sample
  gift, so Pantan should update or switch them off before launch if they aren't real offers.
- Descriptions add at most 1,000 characters a gift (at most 20 gifts a role), well inside
  `public.api`'s 16 KB argument limit for `admin_save_gift`, which doesn't change.
