# Backend contract: ADR-0026 (cartons, the code prefix, product pictures)

What `supabase/migrations/20261225000034_ratio_prefix_products_qr.sql` implements. Conventions,
access values and error envelopes are as in `CONTRACT-0012-0013.md`. Tests:
`supabase/tests/qr_ratio_prefix.test.ts` (plus the updated shapes in `admin.test.ts` and
`box_codes.test.ts`).

The migration's name ends in `_qr.sql` because it changes the QR module's tables (ADR-0006,
`security.test.ts`: only `*_qr.sql` files may touch `qr.keys`, `qr.batches` or `qr.used`). Its
app-schema parts only call `qr.*` functions. `public.api` is unchanged.

## Data

- `app.skus.units_per_carton integer not null default 1`, 1–2,000. Every existing product: 1.
- `app.skus.image_path text` (≤ 200 characters): a path in the public `products` bucket, or null.
- `qr.batches` gains `prefix` (`^[A-Z]{2,4}$`, default `'PAN'`), `units_per_carton` (default 1)
  and `carton_count` (1 … `count`; a batch inserted without it gets ⌈count ÷ units⌉). Every
  existing batch: `PAN`, 1, `carton_count = count`.
- `qr.prefixes (id, prefix, set_at, set_by)`: every prefix ever set; the newest is the one new
  batches get. Starts with one row, `PAN` by `system`.
- Storage bucket `products`: public, `file_size_limit` 61,440 bytes (60 KB),
  `allowed_mime_types` `{image/jpeg,image/png,image/webp}`. Only admins (`app.is_admin()`) may
  list, upload, replace or delete files in it; anyone can download by public URL.

## Codes

- A code is `<prefix>-XXXX-XXXX-XXXX`; the 12 characters are as in ADR-0010 §3 (product number,
  serial, signature). The prefix isn't signed.
- **A code is valid only with its own batch's prefix.** `qr.check` looks for an issued batch of
  the code's product whose `prefix` equals the code's and whose range holds the serial:
  product codes `first_serial … first_serial + count − 1`, dealer codes
  `first_serial + 2²⁴ … first_serial + 2²⁴ + carton_count − 1`. Anything else is `INVALID` ("This
  is not a Pantan product QR code."), a failed attempt as before.
- `app.normalise_code`: `^[A-Z]{2,4}-?XXXX-?XXXX-?XXXX$` (spaces removed, upper-cased) →
  `<PREFIX>-XXXX-XXXX-XXXX` with I/L/O → 1/1/0 in the 12 characters only. `DL-`/`DS-` (4 digits)
  and `EL-`/old `PAN-` electrician IDs (5 digits) read as before.
- `app.parse_qr`: a bare `^[A-Z]{2,4}-XXXX-XXXX-XXXX$` is `PRODUCT`; `PANTAN:P|D|S:` payloads as
  before.
- `get_product` by code finds the product for a correctly signed code whose prefix is any prefix
  ever set (`qr.prefixes`); another prefix is `NOT_FOUND`.

## Mobile app

### `Product` (in `get_product`, `get_products`, scan previews, claim results) · changed

Adds optional `imageUrl: string`: `<storage_public_url>/products/<image_path>`, left out when the
product has no picture. Apps that don't know the field ignore it; apps that do show the picture
instead of the drawn graphic.

### `verify_product_code`, `claim_product_points`, `verify_box_code`, `claim_box_points` · changed

Same arguments, shapes, limits and errors. Codes with any prefix in use are read as above; a
carton code is a box code (dealer only). `WRONG_CODE_KIND`, `ALREADY_USED`, `NOT_ELIGIBLE`,
`WRONG_ROLE` are unchanged.

## Admin panel

### `ProductRow` (`admin_list_products`, `admin_create_product`) · changed

Adds `unitsPerCarton: number`, `imagePath: string | null`, `imageUrl: string | null` (always
present). `boxCodesIssued` now counts dealer carton codes in batches that are on
(`Σ carton_count`), so it no longer always equals `codesIssued`.

### `admin_update_product` · 60/min, 2,000/day · audited · changed

New optional arguments:

- `unitsPerCarton`: a whole number 1–2,000; else `VALIDATION` "Units per carton is a whole number
  from 1 to 2,000." with `meta.field: "unitsPerCarton"`. Applies to batches generated afterwards.
- `imagePath`: a path in the `products` bucket (letters, digits, `. _ - /`, ending in `.jpg`,
  `.jpeg`, `.png` or `.webp`, no `..` or `//`), or `null` to remove the picture; else
  `VALIDATION` with `meta.field: "imagePath"`. The server doesn't open the file: the panel
  uploads it first (the bucket enforces 60 KB and the type), then saves the path.

Returns the app's `Product`, as before (now with `imageUrl` when set).

### `admin_create_product` · 30/min, 500/day · audited · changed

New optional `unitsPerCarton` (as above; default 1). A new product has no picture.

### `BatchDetail` (`admin_generate_qr_batch`, `admin_get_qr_batch`, `admin_set_qr_batch_active`, `admin_void_qr_batch`) · changed

Adds `prefix: string`, `unitsPerCarton: number`, `cartonCount: number`. `codes` are the `count`
electrician codes; `boxCodes` are the `cartonCount` dealer carton codes, where `boxCodes[j]` goes
on the carton holding `codes[j·unitsPerCarton]` … `codes[j·unitsPerCarton + unitsPerCarton − 1]`
(the last carton may hold fewer). For `unitsPerCarton` 1, `boxCodes[k]` belongs with `codes[k]`
as before. `admin_generate_qr_batch`'s arguments are unchanged: the batch takes the product's
units per carton and the prefix in force.

### `BatchRow` (`admin_list_qr_batches`) · changed

Adds `prefix`, `unitsPerCarton`, `cartonCount`. `boxUsed` counts the batch's dealer carton codes
scanned.

### `admin_get_qr_settings` · new · 60/min, 3,000/day · not audited

No arguments. Returns `QrSettings`:

```ts
{
  prefix: string;                                    // in force for new batches, e.g. "PAN"
  inUse: { prefix: string; batches: number }[];      // prefixes on batches (printed labels), oldest first
  history: { prefix: string; setAt: string; setBy: string }[]; // newest first, at most 50
  reserved: string[];                                // can't be used
}
```

### `admin_set_qr_prefix` · new · 10/min, 100/day · audited

`{ prefix }` → `QrSettings`. Trimmed and upper-cased; must be 2–4 letters A–Z, else `VALIDATION`
"Use 2 to 4 capital letters, A to Z." (`meta.field: "prefix"`). A reserved prefix (`AP`, `BN`,
`CL`, `DL`, `DR`, `DS`, `EL`, `ER`, `GF`, `GR`, `RD`, `ST`) is `VALIDATION` with
`meta.reason: "reserved"`. Setting the prefix already in force changes nothing (no history row).
Batches already made keep their prefix.

### Storage paths

`<model>-<time>.<jpg|png|webp>` in the `products` bucket (e.g. `p-101-20261225-060000-k3x.webp`,
public URL `<storage_public_url>/products/p-101-20261225-060000-k3x.webp`): every upload a new
path, so the app's image cache refetches once; the replaced file is deleted after the new path
is saved.
