# Backend contract: ADR-0024 (gift descriptions and sample gifts)

What `supabase/migrations/20261225000032_gift_description.sql` implements, on top of
`CONTRACT-0022.md` (milestone gifts). Conventions, access values and error envelopes are as in
`CONTRACT-0012-0013.md`. Tests: `supabase/tests/gift_description.test.ts`, and
`supabase/tests/sample_gifts.test.ts` for the sample-gifts script's SQL.

**Table.** `app.gifts` gains `description text not null default ''`, at most 1,000 characters.
Gifts that existed before the migration get `''`. Gift requests don't copy it.

No new operations, no `app.api_ops` changes and no new feature switch. `admin_save_gift`'s
arguments still have `public.api`'s 16 KB cap: a 1,000-character description is at most 4,000 bytes
of UTF-8.

## Mobile app

```ts
type Gift = {
  id: string; name: string; points: number; imageUrl?: string;
  /** ADR-0024: Pantan's details, plain text with line breaks; left out when empty. */
  description?: string;
};
```

### `list_gifts`

Unchanged apart from each `Gift` carrying `description` when Pantan has written one. Optional fields
are left out, never null. Apps before ADR-0024 ignore it.

`redeem_gift`, `list_my_gift_requests`: unchanged (a `GiftRequest` has no description).

## Admin panel

```ts
type AdminGift = {
  id: string; role: GiftRole; name: string; points: number; order: number;
  imagePath: string | null; imageUrl: string | null; active: boolean;
  /** ADR-0024: always present, '' when empty. */
  description: string;
  pending: number; delivered: number; updatedAt: string;
};
```

### `admin_save_gift` — admin · 30/min, 500/day · audited

Args: `{ id?, role?, name?, points?, imagePath?, description?, active? }`, as in CONTRACT-0022, plus
`description`:

- A string, or `null` for none. Leaving it out keeps the current description (a new gift gets
  `''`).
- Tidied before it's checked and saved:
  - Windows line breaks (`\r\n`, `\r`) become `\n`; line breaks are kept
  - tabs become spaces, and other control characters are dropped
  - leading and trailing spaces and line breaks are trimmed
- `''` (or only spaces) clears it.

| `meta.field` | When | Message |
|---|---|---|
| `description` | not a string or null | The description must be text. |
| `description` (`max: 1000`) | over 1,000 characters once tidied | Use at most 1,000 characters. |

`admin_list_gifts` and `admin_reorder_gifts` return the new `AdminGift` shape too.

## Sample gifts (`supabase/scripts/sample-gifts/`)

Not part of the migration. ADR-0024 §6: six sample gifts for both roles, which the owner adds to the
live project once this migration is pushed:

```sh
cd supabase/scripts/sample-gifts
SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<personal access token> node seed.mjs
```

- `--dry-run` lists what it would add, and changes nothing.
- It reads the project's `service_role` key from the Management API
  (`GET /v1/projects/{ref}/api-keys`) and keeps it in memory only. It never prints a key or token.
- It checks that `app.gifts.description` exists (migration `20261225000032`); without it, it stops
  before changing anything.
- For each role and gift whose name (any case) isn't on that role's list yet, and while the list
  has fewer than 20:
  1. It uploads the picture to the public `banners` bucket at
     `gifts/<name>-20261225-000000-<ele|dlr>.png`. That is the panel's `gifts/<name>-<time>.<ext>`
     scheme, with one copy per role, so deleting one role's gift doesn't remove the other's picture.
  2. It inserts the gift through `POST /v1/projects/{ref}/database/query`, as `admin_save_gift`
     would: a `GF-` id from `app.unique_id`, last in the role's order, on, with the sample
     description.
  3. It writes an `admin_save_gift` row to `app.admin_audit` by "sample-gifts script", so the panel's
     Activity log shows it.
- Running it again adds nothing. It prints only a summary: added, skipped (already there), and
  skipped (list full).
- Its SQL lives in `sql.mjs`; `supabase/tests/sample_gifts.test.ts` runs the same statements on
  PGlite.

Pictures: 400 × 400 PNG, flat illustrations on a light background, each at most 60 KB. They are
rebuilt with `node build-images.mjs`, which needs `apps/mobile`'s Playwright and Microsoft Edge, as
`apps/mobile/scripts/make-brand-assets.mjs` does.
