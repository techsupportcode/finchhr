# FinchTrack reference (pulled from Lovable, 2026-12-07)

Source: Lovable project `03d1c06e-6517-4860-b69d-62e15ce63299` (TanStack Start + Lovable Cloud Supabase `tmvmpxtgvhxsrujkrmxt`). Live at finchtrack.finchglowholdings.com. The database is managed by Lovable Cloud, so data has to be exported, not migrated in place.

## Size (from its release log)

- Staff workbook: 445 rows, 260 active, 174 exited (6 unresolved Staff ID collisions, one FINCHGLOBAL reference to clarify).
- ~5,280 attendance rows (Nov 2026), 7,659 audit entries.
- 20 departments across 4 subsidiaries.

## Tables worth migrating

`companies`, `branches`, `buildings` (lat, lng, `geofence_radius_m` default 150, `shift_start`, `grace_minutes`), `employee_building_assignments`, `departments`, `employees` (staff_id, status active/on_leave/exited, exit reason, roving, line manager, building), `attendance` (work_date, check_in_at/out, late, status, building_id, usual_building_id, checkin_reason, distance, accuracy, device id, flags), `leave_records`, `leave_entitlements`, `public_holidays`, `remote_work_declarations`, `timesheet_entries`, `company_settings` (timezone, check_in_from/until, shift_start, grace_minutes, working_days).

Not needed: kiosk/QR tables, biometric devices, computer-link tables, selfies (retired), email/push plumbing.

## Clock-in logic (phone_check_in, latest)

- Employee must be active. Company settings give timezone (Africa/Lagos), `check_in_from` (06:00), `check_in_until` (settings-based cutoff, 11:00 fallback).
- `phone_match_building` finds the building within radius. Low accuracy (>100 m) flagged.
- Non-roving staff at a building other than their usual one must give a 3 to 300 char reason; usual building snapshotted.
- Already clocked in today → `already_in`.
- Start = building.shift_start ?? company.shift_start ?? 08:00; grace = building.grace ?? company.grace ?? 15. `late` when local time is strictly after start + grace; `grace` when after start; else `on_time`.
- Check-out uses the check-in building's times; early check-out has its own function with a reason.

## Leave flow

Staff → manager/HOD recommends → HR final. Statuses `pending → manager_approved → approved`, `declined`, `cancelled`. Working days skip weekends and public holidays. Pending days reserved. Overlaps rejected. Staff request from today; HR can back-date. Note: staff self-service leave requests were switched off in FinchTrack in Nov 2026 (HR records leave); FinchHR turns them back on with the full flow.

## Lessons to keep (from FinchTrack AGENTS.md)

- Role assignments are authoritative; read-only roles enforced by database triggers/policies, not just hidden UI.
- Exited staff locked at the database level, because tokens outlive bans.
- Audit admin mutations transactionally by trigger.
- Never let a presentation mode (Staff/Admin view) grant permissions.
- Shared pure modules for lateness/report rules so screens and exports agree.
- Paginate every complete read; Supabase caps rows per request.

## Roles in use

Super Admin, People & Culture (HR), Subsidiary HOB (read-only company head, 5 pages), Department Admin (read-only), Branch Manager (read-only, one branch), Operations Admin (daily ops, no policy writes), Internal Audit (read-only + audit log), GMD view-only.
