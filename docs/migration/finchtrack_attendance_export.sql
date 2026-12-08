-- Runs in FinchTrack's database (Lovable Cloud). Returns attendance history for
-- current staff in the FinchHR attendance import format (Attendance > Import
-- history in the console). Run it after the staff import, on the day FinchTrack
-- is frozen.
--
-- What it brings over: every day someone clocked in (office or remote), with
-- times, buildings, reasons and the late/grace/on-time status FinchTrack showed
-- them, plus days FinchTrack marked absent. What it leaves out: exited staff,
-- weekend absences (a FinchTrack quirk), absences on public holidays or approved
-- leave, absences before a person's first FinchTrack clock-in (they weren't on
-- the app yet), and rows with no clock-in that weren't marked absent
-- (remote_no_log, flagged_remote). A clock-out earlier than the clock-in is dropped.
with bmap as (
  select b.id,
    case coalesce(b.code, '')
      when 'AH' then 'AVH' when 'LAA' then 'LAA' when 'SAKA' then 'SAK' when 'FGT IKY' then 'ADM' when 'FGT APAPA' then 'APP'
      when 'ABJ' then 'ABJ' when 'ABJ IMP' then 'ABI' when 'FGT ABJ1' then 'AB1' when 'FGT ABJ2' then 'AB2'
      when 'FGT KA' then 'KAN' when 'FGT LGI' then 'LGI' when 'FGT PH' then 'PHT' when 'FMH' then 'FMH'
      when 'GAT' then 'GAT' when 'MM2' then 'MM2' when 'MMIA-INTL' then 'MIA' when 'PHC AIRPORT' then 'PHA'
      when 'PHC' then 'PHI' when 'SACHO' then 'SAH' when 'SHELL' then 'SHL'
      else case when b.name ilike 'warri%' then 'WRI' end end as code
  from buildings b
),
rows as (
  select a.*, e.employee_code, e.company_id as emp_company,
    a.check_in_at at time zone 'Africa/Lagos' as local_in,
    case when a.check_out_at >= a.check_in_at then a.check_out_at at time zone 'Africa/Lagos' end as local_out
  from attendance a
  join employees e on e.id = a.employee_id
  where e.employment_status::text <> 'exited'
    and (
      a.check_in_at is not null
      or (
        a.absent
        and extract(isodow from a.work_date) < 6
        -- Only after the person's first FinchTrack clock-in: earlier "absences" were staff not yet on the app.
        and exists (select 1 from attendance f
                    where f.employee_id = a.employee_id and f.check_in_at is not null and f.work_date < a.work_date)
        and not exists (select 1 from public_holidays h
                        where (h.company_id is null or h.company_id = e.company_id)
                          and a.work_date between h.date and coalesce(h.end_date, h.date))
        and not exists (select 1 from leave_records l
                        where l.employee_id = a.employee_id and l.status in ('approved', 'hr_approved')
                          and a.work_date between l.start_date and l.end_date)
      )
    )
)
select
  upper(regexp_replace(r.employee_code, '\s', '', 'g')) as "Staff ID",
  r.work_date as "Date",
  to_char(r.local_in, 'HH24:MI') as "Clock in",
  case when r.local_out is null then null
       when r.local_out::date = r.work_date then to_char(r.local_out, 'HH24:MI')
       else to_char(r.local_out, 'YYYY-MM-DD HH24:MI') end as "Clock out",
  case when r.check_in_at is null then null when r.checkin_type = 'remote' then 'Remote' else 'Office' end as "Mode",
  case when r.check_in_at is null then 'absent'
       when r.checkin_type = 'remote' then 'remote'
       when r.late or r.status = 'late' then 'late'
       when r.status = 'grace' then 'grace'
       else 'on_time' end as "Status",
  bi.code as "Building",
  case when r.local_out is not null then bo.code end as "Clock-out building",
  bu.code as "Usual building",
  r.checkin_reason as "Reason",
  case when r.local_out is not null then r.early_checkout_reason end as "Early clock-out reason",
  nullif(btrim(r.note), '') as "Note",
  case when r.checkout_type = 'auto' then 'yes' end as "Auto clock-out",
  'finchtrack' as "Source",
  r.checkin_lat as "In latitude",
  r.checkin_lng as "In longitude",
  r.phone_accuracy_m as "In accuracy (m)",
  r.phone_distance_m as "In distance (m)",
  case when r.local_out is not null then r.checkout_lat end as "Out latitude",
  case when r.local_out is not null then r.checkout_lng end as "Out longitude"
from rows r
left join bmap bi on bi.id = r.building_id
left join bmap bo on bo.id = r.checkout_building_id
left join bmap bu on bu.id = r.usual_building_id
order by 1, 2;
