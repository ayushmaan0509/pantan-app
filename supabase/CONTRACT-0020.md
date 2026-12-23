# Backend contract: ADR-0020 (Home banners per role)

What `supabase/migrations/20261223000028_banner_roles.sql` implements. Conventions, access values
and error envelopes are as in `CONTRACT-0012-0013.md`. Tests: `supabase/tests/banner_roles.test.ts`.

No new operation and no new `app.api_ops` row; `public.api` is unchanged.

**Data.** `app.banners.roles text[] not null default '{ELECTRICIAN,DEALER,DISTRIBUTOR}'`, checked to
be 1–3 of those roles. Existing rows (picture and designed) get all three.

## Mobile app

### `get_home_banners` — anon · flag `offers` · changed

Same arguments and shapes as before. The result now holds only the banners whose `roles` include
the caller's role (designed and picture banners alike). A caller with no role (anonymous, or a
verified auth user with no profile yet) gets only banners meant for all three roles. A guest
(awaiting approval) gets his role's banners. `[]` still means the app shows its bundled banners.

`get_offers`' hero is unchanged and not filtered.

## Admin panel

`AdminBanner` gains `roles: ("ELECTRICIAN" | "DEALER" | "DISTRIBUTOR")[]`, at least one, always in
that order. Returned by `admin_list_banners`, `admin_save_banner` and `admin_reorder_banners`.

### `admin_save_banner` · 30/min, 500/day · audited · changed

New optional argument `roles`: a non-empty array of `"ELECTRICIAN"`, `"DEALER"`, `"DISTRIBUTOR"`
(exact, upper case; duplicates are collapsed; stored in the order above). Left out on create means
all three; left out on edit means unchanged. Anything else (not an array, empty, more than three
entries, an unknown or non-string entry) is `VALIDATION` "Choose who sees the banner." with
`meta.field: "roles"`.
