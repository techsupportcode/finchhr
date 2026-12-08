# FinchHR

The Finchglow Holdings HR app: attendance, leave, team and profile on iOS and Android, backed by Supabase. Replaces SeamlessHR and FinchTrack. The full plan is in [docs/SPEC.md](docs/SPEC.md).

## What works today (phase 1, build)

- **Sign-in:** Staff ID → 6-digit code → account locked to that phone → Face ID / fingerprint unlock. No passwords.
- **Clock in/out:** FinchTrack's screen, so staff feel at home (the app opens on it: tap the circle to clock in, a countdown until closing time, leave-early reasons, late banner, attendance log, live weather, spoken greeting) and FinchTrack's rules (any Finchglow building within 150 m, 06:00 to 11:00 window, 08:00 + 15 min grace, reason when at another building, early clock-out reason, remote "start work", mock-location block, failed attempts logged).
- **Leave:** balances by type, request with a calendar (working days exclude weekends and public holidays), manager → HR approval, cancel, notifications.
- **Team (managers):** who's in, late, on leave; approve or decline leave.
- **Me:** profile, personal details with change requests (HR approves), directory, notifications, sign out.
- **Push notifications:** leave requests and decisions, announcements, profile changes.
- **Leave documents:** photo or PDF attached to leave (required for maternity).
- **HR console (web):** Staff ID + code sign-in for HR and admins, today's dashboard (who's in, late, on leave, what needs attention, app sign-ups by company), employees (search, filter, export, add, edit, exit, reactivate, change status, reset phone) with attendance, leave, personal and access tabs, and leave (HR approvals with documents and team overlap, who's-away calendar, balances with personal entitlements, company leave policy, recording leave for staff), staff requests (approve or decline personal detail changes, with a now vs new comparison and a check before bank changes), attendance (day view, monthly summary, failed clock-ins, fixing a day), organisation (buildings on a map, companies and working hours, departments, grades, public holidays), roles and access, announcements, audit log, reports, and staff import from Excel.

## Run the app

iPhone testing uses the Xcode iOS Simulator. Android runs on a phone or the Android Studio emulator. Needs Node 22+.

```bash
cd apps/mobile
npm install
npx expo run:ios      # opens in the iOS Simulator; add --device to pick a model
npx expo run:android  # Android phone over USB, or the emulator
```

Sign in with Staff ID **TEST002** (Ada, remote worker, reports to TEST001) or **TEST001** (Kitan, super admin + HR). The code shows on screen for `TEST` accounts. Each account locks to the first device that signs in; to move it, use **Reset phone** on their profile in the HR console. Erasing the simulator counts as a new device.

In the iOS Simulator:
- **Face ID:** Features > Face ID > Enrolled before signing in, then Features > Face ID > Matching Face when the app asks. Without it the app asks for a screen lock.
- **Clock in at a building:** Features > Location > Custom Location, and enter the building's pin from the console.
- **Push notifications** don't reach the simulator. Test them on Android.

## Run the HR console

```bash
cd apps/admin
npm install
npm run dev           # http://localhost:3000, sign in with TEST001
```

Browser sign-in is limited to staff with an HR or admin role, never binds a phone, and ends after 8 hours.

## Before staff can use it

1. **Building coordinates:** in the console, Organisation > Buildings, open each building and click its spot on the map.
2. **Codes by WhatsApp/SMS:** set edge function secrets `WATI_API_URL`, `WATI_API_TOKEN`, `WATI_OTP_TEMPLATE` (approved authentication template with one `{{1}}`), and optionally `TERMII_API_KEY` for SMS.
3. **Staff data:** import employees from FinchTrack and SeamlessHR, plus every staff member's personal phone number (`employee_private.phone_e164`).
4. **Push notifications:** run `npx eas-cli@latest init` in `apps/mobile`, then add Apple (APNs) and Google (FCM) push keys with `npx eas-cli credentials`. iPhone push needs the paid Apple Developer account.
5. **Production Supabase:** new paid project, run every migration in `supabase/migrations`, deploy `auth-start` and `auth-verify`.

## Repo

```
apps/mobile          Expo app (SDK 58, expo-router)
apps/admin           HR web console (Next.js 16)
supabase/migrations  schema, RLS, RPCs, seed data
supabase/functions   auth-start, auth-verify (sign-in), send-push
supabase/tests       database behaviour tests (plain Postgres 16)
docs/                spec and FinchTrack / prototype reference
```
