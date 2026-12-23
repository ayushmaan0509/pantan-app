# Backend contract: ADR-0015 §2 (milestone levels on My Rewards)

What `supabase/migrations/20261218000024_milestones.sql` implements. Conventions, access values
and error envelopes are as in `CONTRACT-0012-0013.md`. Tests: `supabase/tests/milestones.test.ts`.

Milestones are **display only**: reaching a level gives nothing, and no other operation reads
them. The lists live in `app.settings` under the key `milestone_levels`.

```ts
type Level = { name: string; points: number }; // points: a whole number
type Milestones = { ELECTRICIAN: Level[]; DEALER: Level[] }; // both keys always present
```

A list is either empty (the app hides the card for that role) or 2–8 levels, the first at 0
points, the points rising strictly, the names 1–24 characters (trimmed) and different ignoring
case. Starting lists for both roles (placeholders for Pantan to edit): Starter 0, Bronze 500,
Silver 2,000, Gold 5,000, Platinum 10,000.

## Mobile app

### `get_app_config` — anon · 30/min, 500/day · changed

Now `{ flags, milestones: Milestones }`. Nothing else changed; an older app ignores the new key.
A user's level is the highest whose `points` ≤ their `Wallet.lifetimeEarned`.

## Admin panel

### `admin_get_milestones` — admin · 60/min, 3000/day · audited

Args: none. Returns `Milestones`. Written to `app.admin_audit`, as ADR-0015 §2 asks for both
milestone operations (unlike other admin reads).

### `admin_set_milestones` — admin · 30/min, 500/day · audited

Args: `{ role: 'ELECTRICIAN' | 'DEALER', levels: Level[] }` (role is case-insensitive). Replaces
that role's list (names trimmed) and returns both lists, `Milestones`.

Errors, all `VALIDATION`, first problem only:

| `meta.field` | When | Message |
|---|---|---|
| `role` | not ELECTRICIAN or DEALER | Choose electrician or dealer. |
| `levels` | not an array | Send the list of levels. |
| `levels` (`min: 2, max: 8`) | 1 level, or more than 8 | Use 2 to 8 levels, or none to hide milestones. |
| `levels.<i>.name` (`index`) | not an object or not a string name / blank | Each level needs a name and points. / Enter a name. |
| `levels.<i>.name` (`index`, `max: 24`) | over 24 characters | Use at most 24 characters. |
| `levels.<i>.name` (`index`) | same name as an earlier level, ignoring case | Each level needs a different name. |
| `levels.<i>.points` (`index`) | not a whole number from 0 to 100,000,000 | Points must be a whole number. |
| `levels.0.points` (`index`) | first level not at 0 | The first level starts at 0 points. |
| `levels.<i>.points` (`index`) | not more than the level before | Each level needs more points than the one before. |

`<i>` counts from 0.
