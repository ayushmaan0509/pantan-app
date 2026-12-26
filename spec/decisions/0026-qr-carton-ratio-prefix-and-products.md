# ADR-0026: One dealer code per carton, a changeable code prefix, and product pictures

- **Status:** Accepted (2026-12-25, owner)
- **Date:** 2026-12-25
- **Source:** Owner requests, 2026-12-25:
  - **Cartons:** "one big carton holds many small boxes, e.g. a switch carton holds 20 switches.
    Each small box gets an electrician QR; the outer carton gets ONE dealer QR."
  - **Prefix:** "change the QR naming", answered as: the admin can change the code prefix
    (`PAN` → e.g. `PTN`) used for new codes; codes already printed keep working.
  - **Products:** the admin panel's Products section is the place to manage products, with QR
    counts per product and edits audited ("fix 6A to 7A").
  - **Pictures:** an optional uploaded picture per product, replacing the drawn graphic for that
    product only, small enough not to load the database or the app: "50 KB, 70 KB", with size
    and dimension limits shown and enforced.
- **Supersedes, in ADR-0013 §1:** "Generating a batch for N boxes creates N box codes and N
  product codes" (now N product codes and ⌈N ÷ units per carton⌉ dealer codes), and the "lighter
  variant, not chosen" (one dealer code per carton) becomes a per-product setting.
- **Supersedes, in ADR-0010 §3:** the fixed `PAN-` in `PAN-XXXX-XXXX-XXXX`, for codes generated
  after the admin changes the prefix.
- **Extends:** ADR-0012 §3 (catalogue editing) with a product picture and units per carton;
  the owner's 2026-12-01 Products note ("pictures drawn per product … until there are real
  photos") now has its real-photo path.
- **Unchanged:**
  - **ADR-0006:** the QR module (`supabase/migrations/*_qr.sql`; the mock's `qrCodeService.ts`)
    is still the only code that creates, checks, uses or counts codes. No second "is this code
    used" check is added anywhere.
  - **ADR-0013:** two kinds of code. Product codes are electrician-only, dealer codes
    dealer-only; scanning the wrong kind is `WRONG_CODE_KIND` and doesn't use the code up. Each
    code works once. Pantan sets electrician and dealer points separately.
  - The QR payload `PANTAN:P:<code>`; partner QRs `PANTAN:D:` / `PANTAN:S:`; `EL-`, `DL-`, `DS-`
    IDs (ADR-0021).
  - Points are set by Pantan in the database, never in code. Clients call only `public.api`;
    every new operation has an `app.api_ops` row with limits; every admin change is in
    `app.admin_audit`.

## 1. One dealer code per carton

**The setting.** Each product has **units per carton**: a whole number from 1 to 2,000, set in
the admin panel's Products section. It starts at **1** for every product, which is exactly
today's behaviour: one dealer code per box.

**Generating a batch.** The admin asks for N electrician codes, as today. The batch gets:

- **N electrician codes**, one for each unit (each small box), as before.
- **⌈N ÷ units per carton⌉ dealer codes**, one for each carton. Examples with 20 per carton:
  200 → 10 cartons; 205 → 11 cartons (the last carton holds 5).
- Dealer code #j belongs on the carton holding electrician codes #(20·(j−1)+1) to #(20·j).

The panel shows the ratio before generating ("200 electrician QRs → 10 dealer carton QRs").

**A batch keeps its ratio.** The batch records the units per carton it was generated with.
Changing a product's setting later changes only batches generated afterwards; regenerating an
old batch's labels gives the same codes as before.

**Points.** A dealer code earns the product's **dealer points**, once, as today; with cartons
that's per carton, so the panel calls them "dealer points per carton". Pantan sets them, as
before. Electrician points don't change.

**Printing.** The print page has two clearly labelled sheets, each with its count:
**Electrician labels** (one per box, N) and **Dealer carton labels** (one per carton, ⌈N ÷ r⌉).
A carton label also reads which boxes it covers ("Boxes #1–20").

**Technically.** Dealer codes still use the top half of the product's serials (ADR-0013 §1: box
serial = product serial + 2²⁴). A batch with first serial F, N codes and C cartons issues product
serials F … F+N−1 and dealer serials F+2²⁴ … F+2²⁴+C−1. The serials between are never issued,
and the next batch starts at F+N as today, so no serial is ever issued twice. A batch generated
before this ADR has C = N and units per carton 1: its codes, printed or not, work exactly as
before.

## 2. A changeable code prefix

**The setting.** Codes read `<prefix>-XXXX-XXXX-XXXX`. The prefix starts as **PAN**. The admin
can change it for **new** batches on the QR batches page.

- 2 to 4 capital letters A–Z.
- **Not allowed:** prefixes of IDs the system gives people or records, so a code is never
  confused with one: `EL`, `DL`, `DS`, `AP` (electricians, dealers, distributors, applicants),
  and `BN`, `CL`, `DR`, `ER`, `GF`, `GR`, `RD`, `ST`.
- Every prefix ever set is kept, with who set it and when.

**Old codes keep working forever.** Each batch records the prefix it was generated with. Its
codes, on the labels already printed and whenever the batch is opened again, carry that
prefix. Changing the prefix (or changing it back) never touches an existing batch.

**One spelling per code.** The 12 characters after the prefix are what's signed (ADR-0010 §3);
the prefix isn't. So the server accepts a code only with **its own batch's prefix**: an old
`PAN-…` code typed as `PTN-…` is `INVALID`. That way no code has two valid spellings and can't be
used twice.

**Reading codes.** The app and the server read any `[A-Z]{2,4}-XXXX-XXXX-XXXX` as a product or
dealer code (dashes optional, I/L/O read as 1/1/0 in the 12 characters, as today) and the server
decides. The app needs no update when the prefix changes, and apps already on phones send
scanned and typed codes to the server unchanged, so they keep working too. The shapes don't
overlap with IDs: `EL-`/old `PAN-` electrician IDs have 5 digits, `DL-`/`DS-` IDs 4, a code 12
characters.

## 3. The Products section

The admin panel's **Catalogue & points** page is where products are managed (ADR-0012 §3). Per
product it lists:

- electrician codes generated / scanned, dealer carton codes generated / scanned (codes in
  batches switched off don't count as generated; scanned ones always count);
- units per carton;
- points (electrician, dealer per carton), as today;
- its picture, if uploaded.

Editing covers name, full name, series, description, specifications (e.g. a "Rating" row: 6A →
7A), group, points, MRP, earning and active switches, as today, plus **units per carton** and
the **picture**. The model number and QR number still never change. Every edit goes through
`admin_update_product` / `admin_create_product`, which are audited.

## 4. Product pictures

- **Optional, per product.** With no picture the app shows the drawn graphic it shows today
  (`ProductArt`). An uploaded picture replaces the graphic for that product only, in the product
  list and on the product page. Removing it brings the graphic back.
- **Limits (owner: keep storage and data small):** JPG, PNG or WebP; at most **60 KB**;
  **square**, from **200 × 200 to 400 × 400 px**. The upload box states them ("Square image,
  200–400 px, max 60 KB").
  - The **server** enforces size and type: a public `products` Storage bucket with
    `file_size_limit` 60 KB and only those three types, writable by admins only.
  - The **panel** checks all four before uploading (real type from the file's bytes, size,
    squareness, pixel size) and says exactly why a file is refused.
- **Files, not database rows.** The picture is a Storage file; the product row stores only its
  path (≤ 200 characters). Each upload gets a new path, so the app's image cache (keyed by URL)
  fetches a new picture once and then keeps it; the replaced file is deleted.
- **The app** gets an optional `imageUrl` on its `Product`. An app without this field simply
  ignores it and keeps drawing, so older APKs don't break. If a picture fails to load, the app
  draws the graphic instead.

## Operations

- `admin_update_product` (audited): adds `unitsPerCarton` (1–2,000) and `imagePath` (a path in
  the `products` bucket, or null to remove the picture).
- `admin_create_product` (audited): adds optional `unitsPerCarton` (default 1).
- `admin_list_products`: each product adds `unitsPerCarton`, `imagePath`, `imageUrl`.
- `admin_generate_qr_batch`, `admin_get_qr_batch`, `admin_set_qr_batch_active`,
  `admin_void_qr_batch`: the batch adds `unitsPerCarton`, `cartonCount` and `prefix`;
  `boxCodes` holds the dealer carton codes (`cartonCount` of them).
- `admin_list_qr_batches`: each row adds `unitsPerCarton`, `cartonCount`, `prefix`.
- New `admin_get_qr_settings` (read) and `admin_set_qr_prefix` (audited), each with its own
  `app.api_ops` limits.
- `get_product`, `get_products`, scan previews: `Product` adds optional `imageUrl`.

Details: `supabase/CONTRACT-0026.md`.

## Consequences

- **Accepted cost: coarser stock data where a carton holds many boxes.** A dealer scan says which
  dealer received a carton, not each box. This is the trade-off ADR-0013 named; Pantan now
  chooses it per product.
- **Accepted cost: dealer points mean "per carton" once a product's ratio is above 1.** Pantan
  must set dealer points with that in mind; the panel labels them accordingly. A dealer earns
  nothing extra for boxes he takes out of a carton: their codes are electrician-only.
- **Accepted cost: a carton's dealer code must reach the right carton.** Packing follows the
  print sheet's order (carton #j holds boxes #(r·(j−1)+1) … #(r·j)); a carton labelled out of
  order still earns the dealer correctly, only the stock data is off.
- **Accepted cost: an old code typed with a new prefix is refused.** The label shows the right
  prefix, so this only bites someone retyping from memory.
- **Accepted cost: the prefix isn't signed.** Anyone can print a code with any prefix, but only
  the batch's own prefix validates, and the 12 signed characters are unforgeable as before.
- **Accepted cost: one more public bucket.** At most ~60 KB per product: 250 products is under
  15 MB of Storage, and each phone downloads a picture once.
- **Enabled:** factories label cartons instead of every box for the dealer; Pantan can rebrand
  codes without reprinting; real product photos in the app without an update.
- **Code changes:** the QR module (ratio, prefix binding, prefix history), the normalisers in
  `app.normalise_code` / `app.parse_qr` and `apps/mobile/src/utils/qr.ts`, the admin panel
  (Products, QR batches, print sheets, the prefix setting), and the app's product rows and page.

## Open questions

- Whether the dealer's "Scan box" screens should say "carton" once Pantan uses ratios above 1.
  Left as "box" until the owner decides; the server doesn't care.
- Whether a carton should also be able to carry electrician-only bonus points. Not asked; not
  built.
