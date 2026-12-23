# ADR-0015: Claim invoice optional, and milestone levels on My Rewards

- **Status:** Accepted (2026-12-18, owner)
- **Date:** 2026-12-18
- **Source:** Owner requests, 2026-12-18:
  - "remove Attach Invoice (pdf/photo) mandatory for points to claim from app side"
  - "add a milestone sort of thing on the My Rewards screen… levels can be configured from
    admin panel… just to show electricians where they are now… keep a running animation once I
    land on the screen"
  - Owner's answers the same day: the level is based on **lifetime points earned**; both
    **electricians and dealers** see it; start with **5 metal levels**.
- **Supersedes:** rule 18's `invoiceRequired: true` (build spec §10.3), only for §1 below.
- **Unchanged:**
  - Clients call only `public.api`, and every new operation gets an `app.api_ops` row with limits.
  - Every admin action is written to `app.admin_audit`.
  - Points, earning and redemption rules. Milestones are display only (§2).

## 1. A claim's invoice is optional

- A distributor can submit a claim without attaching an invoice. Attaching one is still
  possible, and the admin panel shows it when there is one ("No invoice attached" otherwise,
  as today).
- **Server:** Pantan's existing setting `require_claim_invoice` (build spec §10.3) is set to
  `false` (migration `20261218000023`). Setting it back to `true` restores the requirement with
  no code change.
- **App:** the Submit button no longer waits for an invoice. The picker reads "Attach invoice
  (optional)", with the hint "Optional. Attach an invoice if you have one."

## 2. Milestone levels on My Rewards

**What it is.** A card on My Rewards that shows the user's level and how far they are from the
next one. It is **display only**: reaching a level gives no points, cash or other benefit, and
nothing else in the app depends on it.

**Who sees it.** Electricians (on `Rewards`) and dealers (on `DealerRewards`). Distributors
don't.

**What decides the level.** The user's **lifetime points earned** (`Wallet.lifetimeEarned`,
already served). It only goes up, so redeeming never lowers a level. A user is at the highest
level whose `points` is ≤ their lifetime earned.

**Levels are Pantan's, set in the admin panel.**

- Two separate lists: one for electricians, one for dealers.
- Each level has a **name** (1–24 characters, unique within the list) and the **points needed**
  (a whole number).
- A list has 2–8 levels. The first level needs 0 points, and the points rise strictly.
- An empty list hides the card for that role. That's how Pantan switches milestones off.
- **Starting levels** for both lists (placeholders; Pantan edits them): Starter 0, Bronze 500,
  Silver 2,000, Gold 5,000, Platinum 10,000. Dealers earn fewer points per scan than
  electricians, so Pantan will probably lower the dealer numbers.

**How the app gets them.** `get_app_config` (anon, already called at start-up and on resume)
gains `milestones: { ELECTRICIAN: Level[]; DEALER: Level[] }`, with
`Level = { name: string; points: number }`. No new app operation.

**Admin operations** (each with an `app.api_ops` row and limits, and written to
`app.admin_audit`):

- `admin_get_milestones` → both lists.
- `admin_set_milestones({ role: 'ELECTRICIAN' | 'DEALER', levels: Level[] })` replaces one
  list, after checking the rules above. Errors are `VALIDATION`, with the bad field.

**The card.**

- A track with one node per level, evenly spaced, and the level names and points under it.
- The user's position: the filled part of their current segment equals their progress between
  their level and the next one.
- The line under the track:
  - "You're **Bronze** · 760 points to Silver", or
  - at the top level, "You've reached **Platinum**, the top level."
- **Animation on landing.** Every time the screen comes into focus, the fill runs from the start
  to the user's position (about 1.2 s, easing out). A bolt marker runs along with it, the nodes
  it passes light up, and the marker then pulses gently in place.
  - If the phone's "reduce motion" setting is on, the fill and marker appear in place without
    running.
- Hidden while the wallet or config is loading, and when the role's list is empty.

**Admin panel.** A **Milestones** page under customisation:

- tabs for Electrician and Dealer
- rows with name and points, plus add, remove and save
- a live preview of the track
- a success message on save, and the field errors shown inline

## Consequences

- The feature is cheap to run: the levels ride on a call the app already makes, and only admins
  write them.
- Old APKs ignore the new `milestones` key, so the server change is safe to deploy first.
- Because levels are display only, Pantan can rename or re-price them at any time. Users simply
  see their level move.
