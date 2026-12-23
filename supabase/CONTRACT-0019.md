# Backend contract: ADR-0019 (the admin edits Terms, Privacy, FAQs and Help & Support)

What `supabase/migrations/20261221000027_admin_content.sql` implements. Conventions, access values
and error envelopes are as in `CONTRACT-0012-0013.md`. Tests: `supabase/tests/admin_content.test.ts`.

Everything lives in `app.content`, which the app already reads:

| Row | Read by the app with | Edited with |
|---|---|---|
| `block` `terms`, `privacy` | `get_content({ key })` | `admin_set_content` |
| `block` `support` | `get_content({ key: 'support' })` | `admin_set_support` |
| `faq` rows | `get_faqs` | `admin_save_faqs` |

**The text format** (Terms and Privacy): plain text, no HTML. Blank lines separate paragraphs; a
line starting with `# ` is a heading; lines starting with `- ` are bullet points. The app and the
panel's preview parse it the same way (`apps/mobile/src/utils/simpleText.ts`,
`apps/admin-panel/src/lib/simpleText.ts`).

**Seeding.** The migration gives the `support` block the app's current placeholders
(`1800-XXX-XXXX`, `Mon–Sat, 9 AM – 7 PM`) only where it has no `support` details yet. `seed.sql`
now adds the FAQs only when there are none, and the `terms`, `privacy` and `support` blocks only
when missing, so re-running it never overwrites the admin's edits.

**Bigger arguments.** `public.api` caps arguments at 16 KB. `app.api_ops` has a new column,
`max_args_bytes`, that raises the cap for one operation, for admins only (everyone else still gets
16 KB): 256 KB for `admin_set_content` (50,000 characters of Hindi is about 150 KB) and 512 KB for
`admin_save_faqs`. Over the cap is `VALIDATION` "Bad request." with no `meta`.

## Mobile app

### `get_content` — anon · 30/min, 500/day · changed

Same op, same `ContentBlock`, with additions an older app ignores:

- `terms` / `privacy`, once the admin has saved them: `body` (the admin's text, as above),
  `lastUpdated` (e.g. `"21 Dec 2026"`, India time, set on save), `updatedAt` (ISO), `isSample: false`,
  and `sections` split from the body at its headings (`{ heading?, body }`, bullets left as
  written) for apps before ADR-0019. A new app renders `body` when present, otherwise `sections`.
- `support`: `support: { phone, hours, email, whatsapp }`, each `string | null`; null means the
  admin left it empty and the app hides that row. `hours` is shown whole ("Support hours: …").
  `sections` repeats the details (Call Support with a `tel:` url, Support hours, Email with
  `mailto:`, WhatsApp with a `https://wa.me/` url).

If the server has no row (`NOT_FOUND`) or can't be reached (`NETWORK`), the app shows its bundled
text and support details, as before ADR-0019.

### `get_faqs` — unchanged

`Faq[]` (`{ id, q, a }`) in the admin's order; ids are `faq-1`, `faq-2`, … after a save. An empty
list (the admin removed every question) hides the FAQ section.

## Admin panel

Shapes are in `apps/admin-panel/src/api/types.ts`:

```ts
type LegalText = { body: string; lastUpdated: string | null; updatedAt: string | null; isSample: boolean };
type SupportDetails = { phone: string | null; hours: string | null; email: string | null; whatsapp: string | null; isSample: boolean };
type FaqItem = { id: string; question: string; answer: string };
```

### `admin_get_content` — admin · 60/min, 3000/day

Args: none. Returns `{ terms: LegalText, privacy: LegalText, support: SupportDetails }`. Text saved
before ADR-0019 (sections only) comes back rebuilt as `# heading`, a blank line, then the body.
`isSample` is true while the app still shows the starting sample text or placeholders.

### `admin_set_content` — admin · 30/min, 500/day · audited · args up to 256 KB

Args: `{ key: 'terms' | 'privacy', body: string }` (key case-insensitive). Line breaks become
`\n` and the text is trimmed. Sets `lastUpdated` to today. Returns the `LegalText`.

| `meta.field` | When | Message |
|---|---|---|
| `key` | not terms or privacy | Choose Terms & Conditions or Privacy Policy. |
| `body` | missing, not a string, or blank | Enter the text. |
| `body` (`max: 50000`) | over 50,000 characters | Use at most 50,000 characters. |

### `admin_set_support` — admin · 30/min, 500/day · audited

Args: `{ phone?, hours?, email?, whatsapp? }`. Replaces all four: a missing, null or blank field is
cleared. Values are trimmed. Returns `SupportDetails` (`isSample: false`).

| `meta.field` | When | Message |
|---|---|---|
| `phone`, `whatsapp` (`min: 6, max: 20`) | not 6–20 of digits, spaces, `+`, `-` | Use 6 to 20 characters: digits, spaces, + and - only. |
| `email` | not a valid address, or over 254 characters | Enter a valid email address. |
| `hours` (`max: 60`) | over 60 characters | Use at most 60 characters. |

### `admin_list_faqs` — admin · 60/min, 3000/day

Args: none. Returns `FaqItem[]` in the app's order.

### `admin_save_faqs` — admin · 30/min, 500/day · audited · args up to 512 KB

Args: `{ items: { question, answer }[] }`. Replaces every FAQ, in this order. Questions are put on
one line (runs of spaces and line breaks become one space); answers keep their line breaks. Both
are trimmed. An empty list is allowed. Returns `FaqItem[]`.

Errors, all `VALIDATION`, first problem only (`<i>` counts from 0):

| `meta.field` | When | Message |
|---|---|---|
| `items` | not an array | Send the list of questions. |
| `items` (`max: 50`) | more than 50 | Use at most 50 questions. |
| `items.<i>.question` (`index`) | item not an object, question not a string, or blank | Enter the question. |
| `items.<i>.question` (`index`, `max: 200`) | over 200 characters | Use at most 200 characters. |
| `items.<i>.answer` (`index`) | not a string, or blank | Enter the answer. |
| `items.<i>.answer` (`index`, `max: 2000`) | over 2,000 characters | Use at most 2,000 characters. |

All three changes are written to `app.admin_audit` with their arguments, so earlier versions of
the text can be found in the activity log.
