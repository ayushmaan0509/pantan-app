# ADR-0019: The admin edits Terms, Privacy, FAQs and Help & Support details

- **Status:** Accepted (2026-12-21, owner: "the terms and conditions screen and the help and
  support screen — give access on the admin portal to edit that, in case the owner wants to change
  them later")
- **Date:** 2026-12-21
- **Extends:** ADR-0012 (the admin panel customises the app). It follows the same pattern as
  banners and PDFs.
- **Unchanged:**
  - Clients call only `public.api`, and every new operation gets an `app.api_ops` row with limits.
  - Every admin change is written to `app.admin_audit`.

## Decision

**What the admin can edit**, on a new **Content** page under App customisation in the panel:

1. **Terms & Conditions:** the full text, plus the "last updated" date, which is set
   automatically on save.
2. **Privacy Policy:** the same as Terms. It's the same mechanism, so it costs nothing extra.
3. **Help & Support contact details:**
   - support phone number
   - support hours (e.g. "9 AM – 7 PM, Mon–Sat")
   - support email
   - WhatsApp number
   - Any of them can be left empty to hide that row in the app.
4. **FAQs** on the Help screen: add, edit, delete and reorder questions and answers.

**Format.** Plain text with simple structure: blank lines separate paragraphs; a line starting
with `# ` is a heading; lines starting with `- ` are bullet points. No HTML. The panel shows a
live preview.

**Validation.**

| Field | Rule |
|---|---|
| Terms, Privacy | 1–50,000 characters |
| Phone, WhatsApp | Digits, spaces, `+` and `-`, 6–20 characters |
| Email | Must be valid |
| Hours | Up to 60 characters |
| FAQ question | 1–200 characters |
| FAQ answer | 1–2,000 characters |
| FAQs | At most 50 |

**How the app gets it.**

- Terms and Privacy already come from the database (`get_content`); the admin now edits the same
  rows.
- The support details come from the server too, replacing the placeholders in
  `src/config/app.ts`, through `get_content('support')` or `get_app_config` (the implementer
  picks the one that changes the least).
- FAQs already come from `get_faqs`.
- If the server has nothing, or the phone is offline with nothing cached, the app shows its
  bundled text as today. Nothing visible may disappear.

**Admin operations:**

- `admin_get_content`
- `admin_set_content({ key: 'terms' | 'privacy', body })`
- `admin_set_support({ phone, hours, email, whatsapp })`
- `admin_list_faqs`
- `admin_save_faqs({ items: [{ question, answer }] })`, which replaces the list in the given
  order

Each has an `app.api_ops` row with limits like the other `admin_*` operations, and each change
is audited.

## Consequences

- Pantan can change legal text and contact details without a new APK. Users see the change the
  next time they open those screens.
- The placeholder support number (1800-XXX-XXXX) is replaced as soon as the admin enters the
  real one.
