# FinchHR build spec

FinchHR is the Finchglow Holdings HRMS. It replaces SeamlessHR and absorbs FinchTrack attendance.

- **Staff and line managers** use the mobile app (iOS + Android, from the App Store and Play Store).
- **HR (People & Culture), GMD and admins** use the web console.
- **One backend**: Supabase (Postgres + RLS + Edge Functions).

Built with Claude Code. Lovable is reference only.

## Goals

1. Every staff member clocks in, requests leave, sees their records and does appraisals from one app.
2. HR runs people operations without SeamlessHR, so the licence can be cancelled.
3. Nobody can sign in as somebody else. Identity is tied to a person's phone, not a shared email or a password.

## Companies in scope

Finchglow Holdings (The Group), Finchglow Travels, FCM Nigeria (South Oak Aviation), Finchglow Holidays, Travelden, Lagos Aviation Academy, Finchglobal, and the affiliate PRYSM Facilities.

## Phases

| Phase | Mobile (staff + managers) | Web console (HR) |
|---|---|---|
| **1. Pilot** | Sign-in + device lock, Home, Clock in/out, Attendance history, Leave (request, balances, approvals), Team today, Directory, Announcements, Notifications, Profile + change requests | Employees, import, companies/departments/buildings, roles, leave policy + entitlements, HR leave approvals, attendance reports, device resets, audit log |
| **2. Talent** | Appraisals (self-review, goals/KPIs, manager review), Policies (read + acknowledge), Claims, Duty rosters for station/airport staff, Organogram | Appraisal cycles + forms, calibration, claims approval, roster builder, documents |
| **3. Payroll** | Payslips, loans | Payroll runs (PAYE, pension, NHF, NSITF), bank schedules, Recruitment (link careers portal), onboarding/exits |
| **Cutover** | Staff onboarded from FinchTrack | FinchTrack + SeamlessHR data imported, parallel run, then switch off both |

Payroll is deliberately last: SeamlessHR keeps running payroll until everything else is live.

## Sign-in: Staff ID + phone code + device lock

Shared work emails rule out Google sign-in and email links. Passwords get shared. So:

1. Staff enter their **Staff ID**.
2. A 6-digit code goes to the **personal phone number HR has on file** (WhatsApp through WATI, SMS fallback). The app only ever sees a masked number.
3. Code accepted → the account is **bound to that phone**. One active phone per staff member, and one staff member per phone.
4. After that, the app opens with **Face ID / fingerprint** (device passcode fallback). No password exists.
5. New phone → HR resets the device in the console → staff sign in again.

Mechanics (edge functions, service role):

- `auth-start`: Staff ID + device ID → checks employee is active, has a phone, device rules, rate limit (5 codes/hour) → stores a hashed code (10 min expiry) → sends it.
- `auth-verify`: challenge + code + device → max 5 attempts, constant-time compare → creates/links the auth user (synthetic email, never mailed) → binds device → mints a session via `generateLink` + `verifyOtp` → returns tokens.
- Sessions are stored encrypted on the phone (key in Keychain/Keystore). Clock-in RPCs also require the bound device ID.
- Later hardening: App Attest / Play Integrity on sign-in and clock-in.

## Roles and scope

Mirrors FinchTrack's lessons: role assignments are authoritative, read-only is enforced in the database, hiding a button is never the only guard.

| Role | Scope | Can |
|---|---|---|
| Employee | self | everything about themselves |
| Line manager | direct reports (derived from `line_manager_id`) | see team, approve leave (first stage) |
| Department head | department | see department, approve leave (first stage) |
| `hr_admin` | company or group | manage employees, final leave approval, reset devices |
| `super_admin` | group | everything, incl. roles |
| `gmd` | group | read everything |
| `subsidiary_head` | company | read company |
| `branch_manager` | building | read building staff |
| `operations_admin` | group | daily attendance operations, no policy/access writes |
| `internal_audit` | group | read everything + audit log |

## Attendance rules (ported from FinchTrack)

- Clock-in window per company: default **06:00 to 11:00** Lagos time. Outside it: `window_closed`.
- Geofence: staff can clock in at **any** Finchglow building within its radius (default **150 m**).
- Not at their assigned building and not roving → must give a **reason** (3 to 300 chars). Usual building is snapshotted.
- **Roving** staff: any building, no reason.
- **Remote** staff (contract, no fixed hours): "Start work / End work", no geofence, no lateness.
- **Hybrid** staff: remote on the company's configured WFH weekdays, office rules otherwise.
- Lateness: shift start (building override, else company, default **08:00**) plus grace (default **15 min**). After start = `grace`, after start + grace = `late`.
- Clock-out: same geofence; before shift end (default 17:00) needs an early-departure reason.
- On approved leave or a public holiday: no clock-in needed, shown as such.
- GPS accuracy worse than 100 m is flagged. Android mock locations are rejected.
- Failed attempts are logged with position, nearest building and distance.

## Leave rules (ported from FinchTrack's leave plan)

- Flow: staff request → line manager (or department head) → HR final approval. Statuses: `pending → manager_approved → approved`, plus `declined`, `cancelled`. No line manager → goes straight to HR.
- Working days only: company working days, minus public holidays.
- Requests start today or later (HR can back-date). Reason required.
- Balance per type per calendar year: entitlement (employee override, else company default, else leave-type default) − approved − pending. Pending days are reserved.
- Overlapping pending/approved requests are rejected.
- Gender-restricted types (maternity/paternity).
- Approved leave suppresses absence.

## Data model (phase 1)

`companies`, `buildings`, `departments`, `grades`, `employees` (work info, readable by all active staff), `employee_private` (personal, bank, pension, next of kin: self + HR only), `profile_change_requests`, `role_assignments`, `devices`, `otp_challenges` (service role only), `attendance`, `clock_attempts`, `public_holidays`, `leave_types`, `leave_entitlements`, `leave_requests`, `announcements`, `announcement_reads`, `notifications`, `audit_log`.

Every table has RLS. Writes to attendance and leave only happen through `SECURITY DEFINER` RPCs that enforce the rules above. Exited staff are locked out by `current_employee_id()`, even with a live token. Sensitive changes are audited by trigger.

## Stack

- **Mobile**: Expo (React Native, TypeScript, expo-router), TanStack Query, expo-secure-store, expo-local-authentication, expo-location, expo-haptics, expo-notifications. Builds with EAS.
- **Web console**: Next.js (App Router), shadcn/ui, styled from the FinchHR prototype (`techsupportcode/hrms`).
- **Backend**: Supabase (build project for now, new paid project before go-live). Migrations in `supabase/migrations`, edge functions in `supabase/functions`.
- **Messaging**: WATI (WhatsApp) for codes and alerts, SMS provider fallback, Expo push.

## Data protection

Personal and financial data falls under the Nigeria Data Protection Act 2023: collect only what HR needs, keep it in `employee_private`, restrict access by RLS, log access-changing actions, and publish a staff privacy notice before go-live.

## Migration and cutover

1. Export from FinchTrack (Lovable Cloud): employees, departments, buildings (with coordinates), building assignments, attendance history, leave records and entitlements.
2. Export from SeamlessHR: personal details, bank, pension, next of kin, leave balances, grades.
3. Collect every staff member's personal phone number (needed for sign-in).
4. Import into the production project, reconcile counts, pilot with one building, then roll out building by building like FinchTrack did.
