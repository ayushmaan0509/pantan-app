# Pantan admin panel

The basic admin panel from [ADR-0011](../../spec/decisions/0011-basic-admin-panel.md): a React,
Vite and TypeScript web app for Pantan's office staff, working against the live Supabase project.

## What it does

| Section | What the admin can do |
|---|---|
| Dashboard | See what needs attention, points totals and users |
| Alarm (every page) | Checks for new claims, applications, approval requests and disputes every 20 seconds; on anything new it opens a pop-up, plays a sound, flashes the tab title and, if allowed, shows a desktop notification (ADR-0014) |
| Distributor applications | Approve (creates the Distributor ID) or reject with a reason |
| Approval requests | Electricians: each new electrician's request to his dealer (ADR-0013). Dealers: each new dealer's request to his distributor (ADR-0014). Approve or reject one when the approver isn't responding |
| Claims | View the invoice, then mark under review, approve, mark paid (with optional notes) or reject |
| Disputes | Resolve in favour of the receiver or the redeemer, with a note |
| Users | Filter by role and status, then see a user's wallet, ledger, redemptions, claims and (for a distributor) dealers; pause, resume or permanently close the account with a reason |
| Transactions | Every points movement, filtered by type, role, date range or search |
| QR batches | Generate product codes (inside the box) and box codes (on top) together, print each A4 sheet, switch a batch's scanning on or off |
| Activity log | Every admin action: who, what, when and the outcome, filtered by kind |
| **App customisation** (ADR-0012) | |
| Home banners | Upload picture banners, set what each opens and when it shows, reorder, switch off, delete |
| PDFs & brochures | Upload, replace or remove each group's catalogue and the "All products" one; add, edit or delete brochures |
| Catalogue & points | Create, edit, reorder, hide or delete (empty) groups; create and edit products; electrician and dealer points |
| Feature switches | Pause sign-ups, scanning, redemptions, claims, offers or the catalogue, and turn the dealer-approves-electrician and distributor-approves-dealer steps on or off, without an app update |

Banner pictures and PDFs are checked in the browser (type, size, picture dimensions, PDF page
count), uploaded straight to the public `banners` and `catalogue` Storage buckets with the admin's
session, and then saved through an admin operation. Each new version gets a new path; the file it
replaces is deleted once the new one is saved. Both buckets together stay under 500 MB; the
customisation pages show a meter.

## How it talks to the backend

- **One entry point.** Every call goes through `public.api(op, args)` (ADR-0009 §12), using only
  the `admin_*` operations, and every one of them has usage limits.
- **One contract.** `src/api/types.ts` is the contract for those operations, and
  `supabase/migrations/*_admin*.sql` implements it.
- **Admins are marked in Supabase.** An admin is a Supabase Auth user whose `app_metadata`
  is `{"role": "admin"}`. Any other account is signed straight out.
- **Everything is logged.** Each admin action is written to the activity log
  (`app.admin_audit`).

## Run it

```bash
cd apps/admin-panel
npm install
npm run dev        # http://localhost:5174
npm run build      # type-check, then build static files into dist/
```

`.env` holds the project URL and the publishable key. Both are public by design. Never put the
secret key or the database password here.

## Deploy

The panel is hosted on Cloudflare Pages' free plan, in the Cloudflare Pages project
`pantan-admin`. To deploy, build it on this PC and upload `dist/` with Wrangler:

```bash
cd apps/admin-panel
npm run build                      # the .env values are built into the files
npx wrangler@4 login               # once per PC; opens the browser
npx wrangler@4 pages deploy dist --project-name pantan-admin --branch main
```

Each deploy replaces the live site. Cloudflare Pages sends any unknown path to `index.html`
(there's no `404.html`), so reloading a page such as `/claims` works.

## Adding an admin

1. In the Supabase dashboard, go to **Authentication → Users → Add user → Create new user**.
   Enter the email and password, and tick **Auto Confirm User**.
2. Give the account the admin role in the SQL editor:

   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'
   where email = 'admin@example.com';
   ```

3. Sign in to the panel with that email and password.

## Not built yet

These parts of build spec §14.2 aren't built yet:

- changing a dealer's distributor
- fraud flags
- offers and schemes (the Offers tab's hero stays the built-in designed banner)
- broadcasts
- content and settings editing
- CSV reports
- multiple admin roles
