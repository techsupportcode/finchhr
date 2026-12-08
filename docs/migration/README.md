# Moving from FinchTrack to FinchHR

Checked against FinchTrack's live database on 7 Dec 2026 (Lovable project `03d1c06e-6517-4860-b69d-62e15ce63299`). Counts only; no personal data is kept in this repo.

## What FinchTrack holds

| | Count | Notes |
|---|---|---|
| Current staff | 257 | 249 active, 8 on leave |
| Exited staff | 185 | All have a reason, only 11 have an exit date |
| Companies | 7 | Mapped below |
| Buildings | 21 | All pinned. Loaded into FinchHR by `20261207180000_reference_data.sql` |
| Departments | 60 | Typos and duplicates. Merged into 38 clean ones in the same migration |
| Attendance | 7,931 rows | May to 7 Dec 2026. 4,055 have no status (older rows), 1,441 "incomplete" (no clock-out) |
| Leave records | 15 | 13 annual approved, 1 compassionate, 1 sick pending |
| Public holidays | 36 | 2026 only. FinchHR already has 2026 and 2027 |
| Remote declarations, timesheets | 105, 103 | Not migrated (FinchHR doesn't use them) |

## Company codes

| FinchTrack | FinchHR |
|---|---|
| FCM | FCM (FCM Nigeria) |
| GLOBAL (FINCHGLOBAL) | FGB (Finchglobal) |
| FGH (Finchglow Holidays) | **FHL** (Finchglow Holidays) |
| FGT | FGT |
| HOLDINGS | **FGH** (Finchglow Holdings) |
| LAA | LAA |
| TVD | TVD |

Careful: FinchTrack's FGH is Holidays; FinchHR's FGH is Holdings.

## Staff readiness (current staff)

- 257 rows map cleanly to a company. Names are "First Last" (checked against work emails) and get title case.
- **Sign-in phones:** 249 usable. 8 people need a number in FinchHR before they can sign in: 2 have none, 6 have an invalid or shared number (3 numbers are used by 2 people each).
- 240 have a department; 17 have none in FinchTrack.
- 255 have a building; 2 have none.
- 116 have a line manager. Everyone else's leave goes straight to HR until managers are set.
- 10 are roving and 8 are on leave: set these after the import (the import file lists them).
- Grades in FinchTrack are free text (mostly empty), so they are not carried over. Set FinchHR grades later.
- Staff IDs: 439 FGL###, 2 FGLC###, 1 with a space (fixed by the export).

## Attendance history

Checked on 8 Dec 2026: the export gives **7,347 days for 229 people** (15 May to 8 Dec 2026): 4,446 clock-ins (3,854 on time, 38 grace, 444 late, 110 remote) and 2,901 absences.

- Kept: every clock-in with its times, building, reasons and the status FinchTrack showed, plus days FinchTrack marked absent.
- Left out: exited staff, weekend absences (a FinchTrack quirk), absences on holidays or approved leave, absences before a person's first clock-in (551 days when they weren't on the app yet), and "remote_no_log" or "flagged_remote" days with no clock-in.
- About 2,000 days have no clock-out in FinchTrack. They come over the same way.
- FinchHR only counts a missing clock-in as absent from the day a person is added. Earlier days count only when they hold a record, so imported history sets the record straight without inventing absences.

## Cut-over steps

1. Run `finchtrack_staff_export.sql` in FinchTrack. It returns the FinchHR import template columns.
2. Save it as CSV and use Employees > Import in the console. Check, fix anything flagged, then import.
3. Set roving and on-leave staff, and department heads (FinchTrack HODs).
4. Run `finchtrack_attendance_export.sql` in FinchTrack, save as CSV and use Attendance > Import history. Days already in FinchHR are skipped, so running it twice is safe. Record FinchTrack's approved leave (about 14 records) with Leave > Record leave.
5. Freeze FinchTrack on the day staff switch, so nothing is recorded twice.

Real staff data goes into the **production** Supabase project, not the build one. The build project has TEST accounts that get sign-in codes on screen, so anyone with a TEST Staff ID could see real staff data there.
