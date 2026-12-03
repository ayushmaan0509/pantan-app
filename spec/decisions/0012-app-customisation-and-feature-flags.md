# ADR-0012: App customisation and feature flags from the admin panel

- **Status:** Accepted (2026-12-01, owner)
- **Date:** 2026-11-29
- **Source:** Owner request, 2026-11-29. They asked for:
  - a way for the admin to drop in banner images and PDF brochures
  - full editing of the product catalogue
  - feature flags, "so that the admin can tweak almost all the features present in the app"
  - "Let's not make it too much complex."
- **Builds on:**
  - ADR-0009: `public.api`, usage limits and the free plan
  - ADR-0010: the catalogue and points
  - ADR-0011: the basic admin panel. This ADR takes three items off ADR-0011's deferred list:
    offers/banners (banners only), PDF uploads, and catalogue editing.
- **Changes:** the owner's 2026-11-29 decision to bundle the demo banners in the app. Those
  stay as the fallback whenever the database has no active banners.

## Context

Everything a customer sees in the app is either data in the database or bundled in the app:

- **Banners:** the demo's three designed cards, bundled.
- **PDFs:** bundled sample files.
- **Catalogue:** the database, loaded once from Pantan's sheet.

Pantan can't change any of it without a developer. They also can't switch a feature off: for
example, pausing distributor sign-ups or redemptions while they fix something.

**The free plan has hard limits** (ADR-0009): roughly 5 GB of downloads a month and 1 GB of
file storage. Going over can block the whole project until the month resets, rather than
sending a bill. So every new file the app downloads needs a size cap, and the app must keep
what it has downloaded.

## Decision

A new **App customisation** area in the admin panel, with four parts.

### 1. Banners (Home carousel)

- **Adding a banner:** the admin uploads a picture, and Supabase Storage keeps it in the public
  `catalogue` bucket.
  - Formats: JPG, PNG or WebP, at most 300 KB.
  - Recommended size: 1080 × 600 px. The picture fills the banner card.
- **Each banner has:**
  - an order
  - on/off
  - optional start and end dates (it shows only between them)
  - a short label (for accessibility and the panel's list)
  - an optional tap target: nothing, a product group, a product, a PDF, or the Scan screen
- **Changes:** the admin can reorder, edit and delete banners.
- **What the app shows:** the Home carousel shows the database's active banners. When there
  are none, it shows the bundled demo banners exactly as today, so the Home screen never goes
  empty.
- **The Offers screen's hero** stays the bundled designed banner. Editing offers and schemes
  (with their points rules) stays deferred.
- **Data:** banners are rows in `app.banners`. A new picture-banner form sits beside the
  existing designed one. The app's `Banner` type gains a picture variant (`imageUrl`).

### 2. PDFs (category catalogues and brochures)

- **Uploading:** for each product group, the admin can upload its PDF catalogue, plus the "All
  products" catalogue and brochures.
  - PDF only, at most **8 MB**.
  - The panel works out the size and page count and stores the "last updated" date.
- **What the app does with an uploaded PDF:** it downloads the file once, on first tap, keeps it
  on the phone, and opens it in the phone's own PDF viewer. Share uses the same kept file. It
  downloads again only when the admin uploads a new version.
- **When there's no upload yet,** the app's built-in sample pages and files stay as they are
  today.
- **Removing:** the admin can replace or remove a PDF.

### 3. Catalogue (groups and products)

- **Groups:**
  - add a group (name, illustration type, search keywords)
  - rename
  - reorder
  - hide or show
  - delete, but only a group with no products
- **Products:**
  - add a new model number (e.g. `P-1107`), with the next free QR number assigned
    automatically
  - edit its name, full name, series, description, specs, MRP and points override
  - switch "earns points" and active on or off
  - move it to another group
- **No deleting products:** a product with printed or scanned codes can't be deleted; switching
  it off hides it. Model numbers and QR numbers never change once saved, because printed
  codes depend on them (ADR-0010).
- **After launch, the database is the catalogue's source of truth.** Pantan's sheet becomes a
  one-time initial load.
  - Re-running the seed only adds products and groups that don't exist yet; it never
    overwrites an admin's edits.
  - The demo build keeps reading `catalogue.json` as now.

### 4. Feature flags

On/off switches the admin flips in the panel. They take effect within a few minutes, with no app
update.

| Flag | Off means |
|---|---|
| `signup_electrician` | New electricians can't sign up |
| `signup_dealer` | New dealers can't sign up |
| `signup_distributor` | No new distributor applications |
| `scanning` | Product scanning is paused: nobody earns |
| `redeem_electrician` | Electricians can't start a cash redemption at a dealer |
| `redeem_dealer` | Dealers can't start a redemption at their distributor |
| `distributor_claims` | Distributors can't submit new claims to Pantan |
| `offers` | The Offers tab and Home banners are hidden |
| `catalogue` | The Products tab and PDFs are hidden |

- **Enforced by the server, not just hidden.**
  - Each flag is listed against the operations it controls, in `app.api_ops`.
  - When it's off, `public.api` refuses those operations with a new error, `FEATURE_OFF`, and
    a friendly message: "This is paused for now. Please try again later."
  - The app also hides or disables the matching buttons, so people rarely see that message.
- **Things already in progress always finish.** A redemption already on hold can still be
  confirmed, cancelled or auto-completed, and a submitted claim can still be paid. Flags only
  stop new starts.
- **How the app reads them:** a new operation, `get_app_config`, open before login because the
  sign-up screens need it.
  - It's rate-limited like every other operation (ADR-0009 §12).
  - The app reads it at start-up and every 5 minutes at most while open.
- **Every flag starts on.** Flipping one is an audited admin action, logged like the others
  (ADR-0011 §5).
- **Out of scope:** numbers and texts (minimum redeem, auto-complete hours, support phone)
  stay as they are. Making them editable is a later decision.

### 5. Limits (ADR-0009 §12)

- **Admin-only uploads:**
  - Only admins can upload to, or delete from, the `catalogue` bucket.
  - Files are capped by type and size: 300 KB per image, 8 MB per PDF.
  - The bucket as a whole stays under 500 MB, half the free plan's storage.
  - The panel shows the current total.
- **New operations:** every new admin operation is an `api_ops` row with limits and audit on.
  `get_app_config` is limited per IP and per user, like the other open operations.
- **The app downloads as little as possible:**
  - Banner pictures are cached by the image loader.
  - PDFs are downloaded once and kept.
  - Nothing is prefetched.

### 6. Build order

- One agent at a time, unless the owner asks for parallel agents for this task:
  1. the backend (with tests)
  2. the admin panel's App customisation pages
  3. the app changes: picture banners, uploaded PDFs and feature flags
  4. a review
- The dashboard redesign is visual only and isn't part of this ADR.

## Consequences

- **Accepted cost: the app needs a new build** for picture banners, uploaded PDFs and flags. After
  that, banners, PDFs, catalogue and flags change without one.
- **Accepted cost: the sheet stops being the catalogue's source** once the admin edits it.
  Re-importing the sheet can't undo admin edits, by design.
- **Accepted cost: PDFs open in the phone's PDF viewer** rather than inside the app. That's the
  simplest reliable way, with no new native module.
- **Accepted risk: free-plan file traffic.** The caps and caching keep normal use well under it,
  but a heavy PDF campaign to all users at once could approach it. The panel shows storage use;
  watching traffic is a manual check in the Supabase dashboard.

## Open questions

- Whether the Offers screen's hero and the offers/schemes themselves become editable (deferred).
- Product photos (deferred: the app uses illustrations per group today).
