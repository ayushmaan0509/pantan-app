# ADR-0010: Pantan's real product catalogue, admin-set points, and signed product QR codes

- **Status:** Accepted
- **Date:** 2026-11-28
- **Source:** Project owner, 2026-11-28. They supplied Pantan's product sheet
  (`apps/mobile/SUB-PRODUCTS Descriptions (1).xlsx`) and decided:
  - The app shows its 10 product groups.
  - Points are set per group or per product from the admin portal.
  - Copy errors and spellings in the sheet are corrected at import.
- **Supersedes:**
  - The prototype's demo catalogue: 6 categories (Switches, Sockets, MCBs, Wires, Fans,
    Accessories) and 25 products with fixed points (build spec §9.6, §11.4 seed).
  - The product QR code format `PAN-XX00-0000` (build spec §11.5).
- **Affects:** `apps/mobile/src/api` (types, mock seed), the catalogue screens,
  `apps/mobile/src/utils/qr.ts`, `supabase/migrations`, the admin portal brief (ADR-0007)

## Context

The prototype's catalogue was placeholder content. Pantan's sheet lists the real range:

- **10 groups:** Switches, Sockets, Support Modules, Dimmers & Fan Regulators, Plates,
  Non-Modular Switches & Sockets, Silver Series, Gang & Surface Boxes, MCB & RCCB, and Other
  Accessories.
- **Series within most groups,** e.g. Switches → Regular / Flat / Vivo / Jumbo.
- **About 230 products,** keyed by model number (P-101, P-1101, P-108K…).

**What the sheet doesn't have:**

- points
- MRP
- wires and ceiling fans
- RCCB products, despite the "MCB & RCCB" heading
- names for 11 model numbers
- descriptions for about 25 products

The real model numbers don't fit the build spec's product code format, `PAN-MS16-0421`, which
assumes a 4-character product code. That format was also easy to guess: only 4 digits vary
per product.

## Decision

1. **The catalogue is Pantan's sheet:** groups → series → products, with the model number as
   the product ID.
   - `supabase/scripts/import_catalogue.py` turns the sheet into
     `apps/mobile/src/api/catalogue.json`, applying the corrections listed in the script.
   - The mock API and the database seed both load that file.
   - Products with no name are left out until Pantan names them.
   - Products with no description are imported without one.

2. **Points are set by Pantan, not written into the app.**
   - Each group has default points, and each product can override them. The effective
     points are the product's override, or else its group's default.
   - A product with no effective points doesn't earn: scanning it says it isn't part of the
     rewards programme. On a fresh database nothing earns until Pantan sets points in the
     admin portal (`admin_set_group_points`, `admin_set_product_points`).
   - Points have no maximum: Pantan can set any value per group or product.
   - The demo build uses placeholder points per group, flagged in `config/app.ts`.
   - MRP is optional and hidden when unknown.

3. **Product QR codes are signed.** The new format is `PAN-XXXX-XXXX-XXXX`: 12 characters
   of Crockford base-32, which leaves out I, L, O and U so that codes are easy to type. The
   characters are:
   - **1–2:** the product number (up to 1,024 products)
   - **3–7:** a serial number (up to 33 million per product)
   - **8–12:** a 25-bit signature made with a secret key held in the database

   How the codes are handled:
   - **Printing:** the admin portal generates codes in batches for printing
     (`admin_generate_qr_batch`) and can void a batch.
   - **Storage:** unused codes aren't stored. The database keeps only batches and used codes,
     so printing millions of labels doesn't fill the free plan's 500 MB.
   - **Guessing:** a guess has a 1 in 33 million chance of being valid. That chance is per
     guess, and on top of the 20-failures-an-hour cap (ADR-0009 §12).
   - **Partner IDs are unchanged:** `PANTAN:D:DL-1234` and `PANTAN:S:DS-0417` stay as they
     are.
   - **ADR-0006 still holds:** the `qr` schema is the one module that creates, checks and
     consumes product codes.

4. **The Products tab** shows the 10 groups.
   - A group tile opens the group's product list, sectioned by series.
   - A group's PDF catalogue shows only where Pantan has uploaded one.
   - The full catalogue PDF stays.
   - Groups reuse the six existing product illustrations:

     | Illustration | Groups |
     |---|---|
     | switch | Switches, Plates, Non-Modular, Silver Series |
     | socket | Sockets |
     | fan | Dimmers & Fan Regulators |
     | mcb | MCB & RCCB |
     | acc | Support Modules, Gang & Surface Boxes, Other Accessories |

## Consequences

**Accepted costs**

- **Nothing earns until Pantan sets points.** On a fresh database every scan says "not part
  of the rewards programme".
- **Existing printed labels in the old format won't scan.** None exist yet; the old format
  only ever appeared in the prototype.
- **The code is 12 characters** to type by hand, instead of 8. Scanning the QR is the normal
  path.
- **Generated codes can't be recovered later from the database.** The database records the
  batch, not each code, so the admin portal must keep the file it printed from. The same
  batch can be regenerated with the same key.
- **The signing key is critical.** Leaking it lets someone mint valid codes; losing it
  invalidates every printed label. It lives only in the database, which is backed up daily
  (ADR-0009 §9).
- **The prototype's Wires and Fans screens and demo products are gone.**

**Enabled**

- Real products in the app.
- Points Pantan can change without an app update.
- Unguessable codes.
- A database that stays small however many labels are printed.

## Open questions

- Points per group and per product (Pantan, via the admin portal).
- MRP, product photos, and per-group PDF catalogues.
- Names for P-512, P-513, P-517, P-519, P-522, P-523, P-529, P-535, P-538, P-541 and P-544.
- Descriptions for the products listed in the import script's report.
- Whether Pantan also sells wires, ceiling fans or RCCBs that should be in the app.
