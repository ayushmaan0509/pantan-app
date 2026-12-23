# ADR-0020: Home banners can be shown to chosen roles only

- **Status:** Accepted (2026-12-23, owner: home-screen banners must be targetable per user role)
- **Date:** 2026-12-23
- **Extends:** ADR-0012 §1 (picture banners from the admin panel). Nothing in ADR-0012 is
  reversed; a banner simply gains an audience.
- **Unchanged:**
  - Clients call only `public.api`; no new operation is added, so no new `app.api_ops` row.
  - Every admin change is written to `app.admin_audit` (`admin_save_banner` is already audited).
  - When nothing is showing for someone, the app shows its bundled banners, so Home is never
    empty.

## Decision

**Who sees a banner.** Each banner has a set of roles: **Electrician**, **Dealer**,
**Distributor**, at least one.

- A new banner is for **all three** unless the admin unticks some.
- Every banner that exists before this change is for all three, so nothing that shows today
  disappears.
- The designed banners (the built-in ones in the database, not edited from the panel) are for
  all three.

**The panel.** The Home banners page's add/edit dialog has a "Show to" choice with three
checkboxes, all ticked by default. At least one must stay ticked. Each banner in the list says
who sees it ("Everyone" or, e.g., "Electricians, Dealers").

**The server filters.** `get_home_banners` returns only the banners whose roles include the
caller's role. The app doesn't filter anything itself, so an older app installed on a phone also
gets the right banners.

- A caller with no role (not logged in, or signed up but not registered) gets only the banners
  meant for everyone.
- A guest (an electrician or dealer waiting for approval) sees his role's banners: he can
  browse (ADR-0013).

**Falling back.** The bundled banners show **per person**: if no banner in the database is for
dealers right now, a dealer's Home shows the bundled banners, even while electricians see
uploaded ones.

**Operations.**

- `admin_save_banner` accepts `roles`: an array of `"ELECTRICIAN"`, `"DEALER"`,
  `"DISTRIBUTOR"`, at least one; anything else is `VALIDATION` with `field: roles`. Left out
  on create means all three; left out on edit means unchanged.
- `admin_list_banners`, `admin_save_banner` and `admin_reorder_banners` return `roles` on each
  `AdminBanner`, always in that order.
- `get_home_banners`: the same shape as before, filtered as above.

**Unchanged.** The Offers tab's hero stays the built-in designed banner, for everyone.

## Consequences

- Pantan can run a dealer-only or electrician-only scheme banner without other roles seeing it.
- The app caches banners per session (the cache is cleared on log-in and log-out), so switching
  accounts on one phone never shows another role's banners.
- A banner turned off for a role disappears from those users' Home within a refresh. A phone
  offline with cached banners keeps them until it next loads.
- Per-person fallback means a role with no banners targeted sees the demo's bundled banners,
  which are display only (they describe schemes the backend doesn't run). Pantan should keep at
  least one live banner for each role once real banners are in use.
