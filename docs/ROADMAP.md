# FinchHR roadmap

Tick items off as they ship. Spec: [SPEC.md](SPEC.md).

## Stage 0. Foundation ✅
- [x] Build spec, FinchTrack and prototype reference
- [x] Database: people, roles, devices, attendance, leave, notifications, audit (RLS + tests)
- [x] Sign-in: Staff ID + phone code + device lock + Face ID
- [x] Mobile app: home, clock in/out, attendance, leave, team, approvals, directory, profile
- [x] GitHub repo

## Stage 1. Test and finish the app core
- [ ] Run in the iOS Simulator (TEST002) and on Android (TEST001)
- [ ] Add building coordinates (from FinchTrack)
- [ ] Fix everything found in testing
- [x] Push notifications: queue, sender, app registration and tap routing (live once the EAS project and Apple/Google push keys exist)
- [x] Profile change requests (staff ask, HR approves)
- [x] Leave attachments (photo or PDF; required for maternity)
- [x] Attendance screen matches FinchTrack (clock circle, locked countdown, leave early, late banner, attendance log, weather, voice greeting); app opens on it

## Stage 2. HR web console (`apps/admin`)
- [x] HR sign-in
- [x] Dashboard: today's attendance, needs attention, app adoption, by company
- [x] Employees: list, search, filters, export, add, edit, exit, reactivate, profile tabs
- [x] Staff requests: review profile changes (now vs new, bank change check)
- [x] Employees: bulk import from Excel or CSV (checked first, all or nothing)
- [x] Attendance: history import (FinchTrack export or spreadsheet; existing days skipped)
- [x] Organisation: companies, departments, buildings (map pin + radius), grades, public holidays
- [x] Roles and access
- [x] Leave: HR approvals, entitlements, balances report, team calendar, record leave for staff
- [x] Attendance: daily view, monthly summary, lateness, failed clock-ins, corrections, exports
- [x] Phone resets
- [x] Announcements (reach and reads)
- [x] Audit log
- [x] Reports: headcount, attendance, lateness, leave balances, joiners and leavers, app sign-ups
- [x] Deploy on Vercel (behind Vercel login until go-live; hr.finchglowholdings.com waits on DNS)

## Stage 3. Data and messaging
- [x] FinchTrack checked and mapped (docs/migration); buildings and departments loaded
- [x] FinchTrack attendance export written and checked (7,347 days for 229 people)
- [ ] Export from FinchTrack at cut-over: staff, attendance history, leave
- [ ] Export from SeamlessHR: personal, bank, pension, next of kin, grades, leave balances
- [ ] Collect every staff member's personal phone number
- [ ] Import scripts + reconciliation report (counts must match)
- [ ] WhatsApp sign-in codes through WATI (approved template), SMS fallback

## Stage 4. Production and app stores
- [ ] New paid Supabase project: migrations, functions, secrets, backups
- [ ] Company Apple Developer and Google Play accounts
- [ ] EAS builds, store listings, screenshots, privacy policy, review demo account
- [ ] Decide distribution: public listing vs private (Apple Business Manager / managed Google Play)
- [ ] Staff privacy notice (NDPA 2023)
- [ ] Security review before launch

## Stage 5. Pilot and rollout
- [ ] Pilot at LAA building, running alongside FinchTrack for 2 weeks
- [ ] Fix pilot feedback
- [ ] Roll out building by building every 2 weeks (Aviation House, Saka, Ademola, Apapa, upstate)
- [ ] Switch off FinchTrack

## Stage 6. Talent
- [ ] Appraisals and KPIs (cycles, self-review, manager review, calibration)
- [ ] Policies and documents with acknowledgement
- [ ] Claims and expenses
- [ ] Duty rosters for station and airport staff
- [ ] Organogram
- [ ] Learning
- [ ] FinchAI "Ask" tab

## Stage 7. Payroll and leaving SeamlessHR
- [ ] Payroll engine: PAYE, pension, NHF, NSITF, deductions, loans
- [ ] Run payroll alongside SeamlessHR for 2 to 3 months and reconcile
- [ ] Payslips in the app, bank payment schedules
- [ ] Recruitment (link careers portal), onboarding and exits
- [ ] Cancel SeamlessHR

## Later
- [ ] Dynamic Island clock-in timer (iPhone Live Activity)
- [ ] Offline clock-in queue
- [ ] App attestation (App Attest / Play Integrity)
- [ ] Feed HR data into the GMD Executive Cockpit
