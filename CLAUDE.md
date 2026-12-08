# FinchHR

Finchglow Holdings' HRMS, replacing SeamlessHR and FinchTrack. Read `docs/SPEC.md` before building a feature; FinchTrack's rules and lessons are in `docs/reference/finchtrack.md`.

## Layout

- `apps/mobile`: Expo SDK 58 app (expo-router, routes in `src/app`). Staff and line managers.
- `apps/admin`: HR web console (Next.js 16), deployed on Vercel (project `finchhr-console`, hr.finchglowholdings.com).
- `supabase/migrations`: database schema, RLS and RPCs. `supabase/functions`: edge functions (sign-in).
- `supabase/tests`: database behaviour tests that run on plain Postgres 16.

## Commands

```bash
# mobile
cd apps/mobile && npm install
npx tsc --noEmit && npx eslint src      # must pass before committing
npx expo run:ios | npx expo run:android  # iOS: Xcode Simulator (no physical iPhone). Android: phone

# database tests (needs a local Postgres 16)
PGHOST=... PGPORT=... supabase/tests/run.sh
```

## Rules

- **Database first.** Rules live in Postgres (RLS + `SECURITY DEFINER` RPCs), never only in the app. Hiding a button is not access control.
- Every new table: RLS on, explicit grants, `revoke ... from anon`, `revoke insert, update, delete ... from authenticated` (Supabase grants them by default), audit trigger if HR edits it.
- Signed-in users never write tables directly (only `notifications.read_at` and their own `announcement_reads`). Every change goes through a `SECURITY DEFINER` RPC.
- Every new RPC: `set search_path = ''`, check the caller with `current_employee_id()` / `can_view_employee()` / `can_manage_employee()`, return `{ ok, error }` with a stable error code, add the code to `apps/mobile/src/lib/messages.ts`.
- Add a test to `supabase/tests/10_behaviour.sql` for every rule. Run the suite before applying a migration to Supabase.
- Exited staff must stay locked out (`current_employee_id()` returns null for them).
- Personal and bank data lives only in `employee_private` (self + HR). Never copy it into logs, audit rows or notifications.
- Mobile: Expo modules first, `npx expo install` for native packages, no hand edits to `ios/` or `android/` (they are generated).
- UI copy: plain English, short, no em dashes.

## Environments

- Build: Supabase project `cqplckalopcngwkeupow` (shared with the careers portal in the `assessment` schema; don't touch that schema).
- Production: new paid project before go-live. Re-run all migrations there, never copy the build database.
- Test accounts: Staff IDs starting with `TEST` get their sign-in code on screen until WhatsApp/SMS is configured. Never create `TEST` staff in production.
