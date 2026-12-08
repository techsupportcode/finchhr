-- Attendance history from FinchTrack, and what the FinchTrack-style attendance screen needs.

-- ===========================================================================
-- When FinchHR starts counting a missing clock-in as absent.
-- Defaults to the day the person was added: nobody could clock in before that.
-- Earlier days only count when they hold a record (imported history or an HR fix).
-- ===========================================================================
alter table public.employees add column attendance_from date;
update public.employees set attendance_from = (created_at at time zone 'Africa/Lagos')::date;
alter table public.employees alter column attendance_from set default ((now() at time zone 'Africa/Lagos')::date);
alter table public.employees alter column attendance_from set not null;
comment on column public.employees.attendance_from is
  'First day a missing clock-in counts as absent. Days before it only count when they have an attendance record.';

create or replace function public.attendance_day(_date date default null)
returns table (employee_id uuid, status text, attendance_id uuid, check_in_at timestamptz, check_out_at timestamptz,
               building text, mode text, checkin_reason text, early_checkout_reason text, flags text[], source text,
               note text, minutes_late integer, failed_attempts integer, last_failure text)
language sql stable security definer set search_path = '' as $$
  with d as (
    select coalesce(_date, (now() at time zone 'Africa/Lagos')::date) as day,
           (now() at time zone 'Africa/Lagos')::date as today
  ),
  people as (
    select e.id, e.company_id, c.working_days, c.timezone, c.shift_start as co_start
    from public.employees e join public.companies c on c.id = e.company_id, d
    where public.current_employee_id() is not null
      and (e.status <> 'exited' or e.exit_date >= d.day)
      and (greatest(e.date_joined, e.attendance_from) <= d.day
           or exists (select 1 from public.attendance a0 where a0.employee_id = e.id and a0.work_date = d.day))
      and public.can_view_employee(e.id)
  )
  select p.id,
    case
      when a.check_in_at is not null then a.status::text
      when a.status = 'absent' then 'absent'
      when exists (select 1 from public.leave_requests l where l.employee_id = p.id and l.status = 'approved'
                   and d.day between l.start_date and l.end_date) then 'on_leave'
      when exists (select 1 from public.public_holidays h where h.holiday_date = d.day
                   and (h.company_id is null or h.company_id = p.company_id)) then 'holiday'
      when not (extract(isodow from d.day)::smallint = any (p.working_days)) then 'off_day'
      when d.day >= d.today then 'not_in'
      else 'absent'
    end,
    a.id, a.check_in_at, a.check_out_at, b.name, a.mode, a.checkin_reason, a.early_checkout_reason,
    coalesce(a.flags, '{}'), a.source, a.note,
    case when a.status = 'late' then greatest(0, floor(extract(epoch from
      ((a.check_in_at at time zone p.timezone)::time - coalesce(b.shift_start, p.co_start))) / 60))::integer end,
    coalesce(f.n, 0)::integer, f.last_error
  from people p
  cross join d
  left join public.attendance a on a.employee_id = p.id and a.work_date = d.day
  left join public.buildings b on b.id = a.building_id
  left join lateral (
    select count(*) as n, (array_agg(ca.error order by ca.attempted_at desc))[1] as last_error
    from public.clock_attempts ca
    where ca.employee_id = p.id and (ca.attempted_at at time zone p.timezone)::date = d.day
  ) f on true
$$;

create or replace function public.attendance_summary(_from date, _to date)
returns table (employee_id uuid, expected integer, present integer, on_time integer, late integer, remote integer,
               on_leave integer, absent integer, minutes_late integer, avg_check_in text)
language sql stable security definer set search_path = '' as $$
  with d as (select (now() at time zone 'Africa/Lagos')::date as today),
  rng as (select _from as f, least(_to, d.today) as t from d),
  people as (
    select e.id, e.company_id, e.date_joined, e.attendance_from, e.exit_date, e.status, c.working_days, c.timezone,
           c.shift_start as co_start
    from public.employees e join public.companies c on c.id = e.company_id, rng
    where public.current_employee_id() is not null and _from is not null and _to is not null
      and (e.status <> 'exited' or e.exit_date >= rng.f)
      and (e.date_joined is null or e.date_joined <= rng.t)
      and public.can_view_employee(e.id)
  ),
  days as (
    select p.*, g.day::date as day
    from people p, rng, generate_series(rng.f, rng.t, interval '1 day') g(day)
    where rng.t - rng.f <= 400
      and extract(isodow from g.day)::smallint = any (p.working_days)
      and (greatest(p.date_joined, p.attendance_from) <= g.day
           or exists (select 1 from public.attendance a0 where a0.employee_id = p.id and a0.work_date = g.day::date))
      and (p.status <> 'exited' or p.exit_date is null or p.exit_date >= g.day)
      and not exists (select 1 from public.public_holidays h where h.holiday_date = g.day::date
                      and (h.company_id is null or h.company_id = p.company_id))
  ),
  x as (
    select dd.id, dd.day, dd.timezone, a.status, a.check_in_at, a.mode,
      coalesce(bl.shift_start, dd.co_start) as start_at,
      exists (select 1 from public.leave_requests l where l.employee_id = dd.id and l.status = 'approved'
              and dd.day between l.start_date and l.end_date) as leave,
      dd.day < (select today from d) as past
    from days dd
    left join public.attendance a on a.employee_id = dd.id and a.work_date = dd.day
    left join public.buildings bl on bl.id = a.building_id
  )
  select p.id,
    count(x.day)::integer,
    count(x.day) filter (where x.check_in_at is not null)::integer,
    count(x.day) filter (where x.status in ('on_time', 'grace'))::integer,
    count(x.day) filter (where x.status = 'late')::integer,
    count(x.day) filter (where x.status = 'remote')::integer,
    count(x.day) filter (where x.check_in_at is null and x.leave)::integer,
    count(x.day) filter (where x.check_in_at is null and not x.leave and x.past)::integer,
    coalesce(sum(greatest(0, floor(extract(epoch from ((x.check_in_at at time zone x.timezone)::time - x.start_at)) / 60)))
      filter (where x.status = 'late'), 0)::integer,
    to_char(make_time(0, 0, 0) + avg((x.check_in_at at time zone x.timezone)::time - make_time(0, 0, 0))
      filter (where x.check_in_at is not null and x.mode = 'office'), 'HH24:MI')
  from people p
  left join x on x.id = p.id
  group by p.id
$$;

-- ===========================================================================
-- Clock in: unchanged, except remote staff can say what they're working on.
-- ===========================================================================
create or replace function public.clock_in(
  _lat double precision,
  _lng double precision,
  _accuracy double precision,
  _device_id text,
  _mocked boolean default false,
  _reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _emp public.employees%rowtype;
  _co public.companies%rowtype;
  _bld public.buildings%rowtype;
  _near record;
  _now timestamptz := now();
  _local timestamp;
  _today date;
  _dow smallint;
  _remote boolean;
  _start time;
  _grace integer;
  _status public.attendance_status;
  _flags text[] := '{}';
  _reason_needed boolean := false;
  _existing public.attendance%rowtype;
begin
  select * into _emp from public.employees where id = public.current_employee_id();
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_employee');
  end if;

  if _device_id is null or not public.device_is_bound(_emp.id, _device_id) then
    perform public.log_clock_attempt(_emp.id, 'in', 'device_not_registered', _lat, _lng, _accuracy, _device_id);
    return jsonb_build_object('ok', false, 'error', 'device_not_registered');
  end if;

  if coalesce(_mocked, false) then
    perform public.log_clock_attempt(_emp.id, 'in', 'mock_location', _lat, _lng, _accuracy, _device_id);
    return jsonb_build_object('ok', false, 'error', 'mock_location');
  end if;

  select * into _co from public.companies where id = _emp.company_id;
  _local := _now at time zone _co.timezone;
  _today := _local::date;
  _dow := extract(isodow from _local)::smallint;

  if public.is_holiday(_co.id, _today) then
    return jsonb_build_object('ok', false, 'error', 'holiday');
  end if;

  if exists (
    select 1 from public.leave_requests l
    where l.employee_id = _emp.id and l.status = 'approved' and _today between l.start_date and l.end_date
  ) then
    return jsonb_build_object('ok', false, 'error', 'on_leave');
  end if;

  select * into _existing from public.attendance where employee_id = _emp.id and work_date = _today;
  if found and _existing.check_in_at is not null then
    return jsonb_build_object('ok', false, 'error', 'already_in', 'time', _existing.check_in_at);
  end if;

  _remote := _emp.work_mode = 'remote'
          or (_emp.work_mode = 'hybrid' and _dow = any (_co.hybrid_remote_days));

  if _remote then
    -- Remote staff: start work any time, no geofence, no lateness.
    -- For remote work, _reason is the optional "what are you working on today" note.
    insert into public.attendance (employee_id, company_id, work_date, status, late, mode, check_in_at,
                                   check_in_lat, check_in_lng, check_in_accuracy_m, device_id, flags, note)
    values (_emp.id, _emp.company_id, _today, 'remote', false, 'remote', _now,
            _lat, _lng, _accuracy, _device_id, _flags, left(nullif(btrim(coalesce(_reason, '')), ''), 200))
    on conflict (employee_id, work_date) do update set
      status = excluded.status, late = false, mode = 'remote', check_in_at = excluded.check_in_at,
      check_in_lat = excluded.check_in_lat, check_in_lng = excluded.check_in_lng,
      check_in_accuracy_m = excluded.check_in_accuracy_m, device_id = excluded.device_id, note = excluded.note;
    return jsonb_build_object('ok', true, 'mode', 'remote', 'status', 'remote', 'time', _now);
  end if;

  if _local::time < _co.check_in_from or _local::time > _co.check_in_until then
    perform public.log_clock_attempt(_emp.id, 'in', 'window_closed', _lat, _lng, _accuracy, _device_id);
    return jsonb_build_object('ok', false, 'error', 'window_closed',
      'from', to_char(_co.check_in_from, 'HH24:MI'), 'until', to_char(_co.check_in_until, 'HH24:MI'));
  end if;

  if _lat is null or _lng is null then
    return jsonb_build_object('ok', false, 'error', 'location_required');
  end if;

  select * into _near from public.nearest_building(_lat, _lng);
  if _near.building_id is null then
    return jsonb_build_object('ok', false, 'error', 'no_buildings');
  end if;
  if not _near.inside then
    perform public.log_clock_attempt(_emp.id, 'in', 'outside_geofence', _lat, _lng, _accuracy, _device_id);
    return jsonb_build_object('ok', false, 'error', 'outside_geofence',
      'nearest', _near.building_name, 'distance', round(_near.distance_m::numeric));
  end if;
  select * into _bld from public.buildings where id = _near.building_id;

  _reason_needed := not _emp.roving and _emp.building_id is not null and _emp.building_id <> _bld.id;
  if _reason_needed then
    if char_length(btrim(coalesce(_reason, ''))) < 3 then
      return jsonb_build_object('ok', false, 'error', 'reason_required', 'building', _bld.name,
        'usual_building', (select name from public.buildings where id = _emp.building_id));
    end if;
    if char_length(btrim(_reason)) > 300 then
      return jsonb_build_object('ok', false, 'error', 'reason_too_long');
    end if;
  end if;

  if _accuracy is null or _accuracy > 100 then
    _flags := _flags || 'low_gps_accuracy';
  end if;

  _start := coalesce(_bld.shift_start, _co.shift_start);
  _grace := coalesce(_bld.grace_minutes, _co.grace_minutes);
  _status := case
    when _local::time > _start + make_interval(mins => _grace) then 'late'
    when _local::time > _start then 'grace'
    else 'on_time'
  end;

  insert into public.attendance (employee_id, company_id, work_date, status, late, mode, check_in_at,
    building_id, usual_building_id, checkin_reason, check_in_lat, check_in_lng, check_in_accuracy_m,
    check_in_distance_m, device_id, flags)
  values (_emp.id, _emp.company_id, _today, _status, _status = 'late', 'office', _now,
    _bld.id, _emp.building_id, case when _reason_needed then btrim(_reason) end, _lat, _lng, _accuracy,
    _near.distance_m, _device_id, _flags)
  on conflict (employee_id, work_date) do update set
    status = excluded.status, late = excluded.late, mode = 'office', check_in_at = excluded.check_in_at,
    building_id = excluded.building_id, usual_building_id = excluded.usual_building_id,
    checkin_reason = excluded.checkin_reason, check_in_lat = excluded.check_in_lat,
    check_in_lng = excluded.check_in_lng, check_in_accuracy_m = excluded.check_in_accuracy_m,
    check_in_distance_m = excluded.check_in_distance_m, device_id = excluded.device_id, flags = excluded.flags;

  return jsonb_build_object('ok', true, 'mode', 'office', 'status', _status, 'late', _status = 'late',
    'time', _now, 'building', _bld.name, 'distance', round(_near.distance_m::numeric), 'flags', to_jsonb(_flags));
end $$;

-- ===========================================================================
-- Today's state for the attendance screen. Adds the person's usual building,
-- the shift times that apply to them (building first, then company) and the
-- leave they're on, if any.
-- ===========================================================================
create or replace function public.my_today()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _emp public.employees%rowtype;
  _co public.companies%rowtype;
  _local timestamp;
  _row public.attendance%rowtype;
  _bld public.buildings%rowtype;
  _leave record;
begin
  select * into _emp from public.employees where id = public.current_employee_id();
  if not found then return null; end if;
  select * into _co from public.companies where id = _emp.company_id;
  _local := now() at time zone _co.timezone;
  select * into _row from public.attendance where employee_id = _emp.id and work_date = _local::date;
  select * into _bld from public.buildings where id = coalesce(_row.building_id, _emp.building_id);
  select l.start_date, l.end_date, t.name into _leave
  from public.leave_requests l join public.leave_types t on t.code = l.leave_type
  where l.employee_id = _emp.id and l.status = 'approved' and _local::date between l.start_date and l.end_date
  order by l.start_date limit 1;
  return jsonb_build_object(
    'date', _local::date,
    'local_time', to_char(_local, 'HH24:MI'),
    'work_mode', _emp.work_mode,
    'remote_today', _emp.work_mode = 'remote' or (_emp.work_mode = 'hybrid' and extract(isodow from _local)::smallint = any (_co.hybrid_remote_days)),
    'working_day', extract(isodow from _local)::smallint = any (_co.working_days),
    'holiday', (select name from public.public_holidays h where h.holiday_date = _local::date and (h.company_id is null or h.company_id = _co.id) limit 1),
    'on_leave', _leave.start_date is not null,
    'leave', case when _leave.start_date is null then null else
      jsonb_build_object('name', _leave.name, 'start_date', _leave.start_date, 'end_date', _leave.end_date) end,
    'building', (select name from public.buildings where id = _emp.building_id),
    'window', jsonb_build_object('from', to_char(_co.check_in_from, 'HH24:MI'), 'until', to_char(_co.check_in_until, 'HH24:MI')),
    'shift', jsonb_build_object('start', to_char(coalesce(_bld.shift_start, _co.shift_start), 'HH24:MI'),
      'end', to_char(_co.shift_end, 'HH24:MI'), 'grace', coalesce(_bld.grace_minutes, _co.grace_minutes)),
    'attendance', case when _row.id is null then null else jsonb_build_object(
      'status', _row.status, 'mode', _row.mode, 'check_in_at', _row.check_in_at, 'check_out_at', _row.check_out_at,
      'building', (select name from public.buildings where id = _row.building_id), 'note', _row.note) end
  );
end $$;

-- ===========================================================================
-- Attendance history import (FinchTrack export or any spreadsheet).
-- Each row: staff_id, date (YYYY-MM-DD), check_in, check_out ("08:05" on that date,
-- or a full date and time), mode (office/remote), status (on_time, grace, late,
-- remote, absent; worked out from the clock-in time when blank), building,
-- check_out_building, usual_building (code or name), reason, early_reason, note,
-- auto_check_out (yes/no), source (finchtrack/import), in_lat, in_lng, in_accuracy,
-- in_distance, out_lat, out_lng.
-- Days that already have a record in FinchHR are skipped, never overwritten, so
-- running the same file twice adds nothing. Nothing is saved unless every row is
-- valid and _commit is true. Up to 5,000 rows a call.
-- Errors (whole call): not_allowed, no_rows, too_many_rows.
-- Row errors: missing_fields, unknown_staff, not_allowed, invalid_date,
-- duplicate_in_file, invalid_value, unknown_building.
-- ===========================================================================
create or replace function public.import_date(_t text)
returns date language plpgsql immutable set search_path = '' as $$
begin
  if _t is null or btrim(_t) !~ '^\d{4}-\d{1,2}-\d{1,2}$' then return null; end if;
  return btrim(_t)::date;
exception when others then return null;
end $$;

create or replace function public.import_moment(_t text, _day date, _tz text)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare _s text := btrim(coalesce(_t, ''));
begin
  if _s = '' or _day is null or _tz is null then return null; end if;
  if _s ~* '^\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(am|pm)?$' then
    return (_day + _s::time) at time zone _tz;
  end if;
  if _s ~ '^\d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$' then
    return replace(_s, 'T', ' ')::timestamp at time zone _tz;
  end if;
  if _s ~ '^\d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}(:?\d{2})?)$' then
    return replace(_s, 'T', ' ')::timestamptz;
  end if;
  return null;
exception when others then return null;
end $$;

create or replace function public.hr_import_attendance(_rows jsonb, _commit boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _me uuid := public.current_employee_id();
  _today date := (now() at time zone 'Africa/Lagos')::date;
  _errors integer;
  _added integer := 0;
  _result jsonb;
begin
  if _me is null or not public.is_hr() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if _rows is null or jsonb_typeof(_rows) <> 'array' or jsonb_array_length(_rows) = 0 then
    return jsonb_build_object('ok', false, 'error', 'no_rows');
  end if;
  if jsonb_array_length(_rows) > 5000 then
    return jsonb_build_object('ok', false, 'error', 'too_many_rows');
  end if;

  if to_regclass('pg_temp.attendance_import') is not null then drop table pg_temp.attendance_import; end if;
  create temp table attendance_import on commit drop as
  select t.ord::integer as rn,
    upper(regexp_replace(coalesce(t.r ->> 'staff_id', ''), '\s', '', 'g')) as staff_id,
    btrim(coalesce(t.r ->> 'date', '')) as date_text,
    btrim(coalesce(t.r ->> 'check_in', '')) as in_text,
    btrim(coalesce(t.r ->> 'check_out', '')) as out_text,
    lower(regexp_replace(coalesce(t.r ->> 'mode', ''), '[^a-zA-Z]', '', 'g')) as mode_text,
    lower(regexp_replace(coalesce(t.r ->> 'status', ''), '[^a-zA-Z]', '', 'g')) as status_text,
    btrim(coalesce(t.r ->> 'building', '')) as building_text,
    btrim(coalesce(t.r ->> 'check_out_building', '')) as out_building_text,
    btrim(coalesce(t.r ->> 'usual_building', '')) as usual_text,
    nullif(btrim(coalesce(t.r ->> 'reason', '')), '') as reason,
    nullif(btrim(coalesce(t.r ->> 'early_reason', '')), '') as early_reason,
    nullif(btrim(coalesce(t.r ->> 'note', '')), '') as note,
    lower(btrim(coalesce(t.r ->> 'auto_check_out', ''))) in ('yes', 'y', 'true', '1') as auto_out,
    case when lower(btrim(coalesce(t.r ->> 'source', ''))) = 'finchtrack' then 'finchtrack' else 'import' end as source,
    case when btrim(t.r ->> 'in_lat') ~ '^-?\d+(\.\d+)?$' then btrim(t.r ->> 'in_lat')::double precision end as in_lat,
    case when btrim(t.r ->> 'in_lng') ~ '^-?\d+(\.\d+)?$' then btrim(t.r ->> 'in_lng')::double precision end as in_lng,
    case when btrim(t.r ->> 'in_accuracy') ~ '^\d+(\.\d+)?$' then btrim(t.r ->> 'in_accuracy')::double precision end as in_accuracy,
    case when btrim(t.r ->> 'in_distance') ~ '^\d+(\.\d+)?$' then btrim(t.r ->> 'in_distance')::double precision end as in_distance,
    case when btrim(t.r ->> 'out_lat') ~ '^-?\d+(\.\d+)?$' then btrim(t.r ->> 'out_lat')::double precision end as out_lat,
    case when btrim(t.r ->> 'out_lng') ~ '^-?\d+(\.\d+)?$' then btrim(t.r ->> 'out_lng')::double precision end as out_lng,
    public.import_date(t.r ->> 'date') as work_date,
    null::uuid as employee_id, null::uuid as company_id, null::text as tz,
    null::uuid as building_id, null::uuid as out_building_id, null::uuid as usual_building_id,
    null::timestamptz as in_at, null::timestamptz as out_at,
    null::text as mode, null::text as status, false as dup, false as existing,
    null::text as error, null::text as field
  from jsonb_array_elements(_rows) with ordinality as t(r, ord);

  update pg_temp.attendance_import i set employee_id = e.id, company_id = e.company_id, tz = c.timezone
  from public.employees e join public.companies c on c.id = e.company_id
  where e.staff_id = i.staff_id;

  update pg_temp.attendance_import i set
    building_id = (select b.id from public.buildings b where i.building_text <> ''
                   and (b.code = upper(i.building_text) or lower(b.name) = lower(i.building_text)) limit 1),
    out_building_id = (select b.id from public.buildings b where i.out_building_text <> ''
                   and (b.code = upper(i.out_building_text) or lower(b.name) = lower(i.out_building_text)) limit 1),
    usual_building_id = (select b.id from public.buildings b where i.usual_text <> ''
                   and (b.code = upper(i.usual_text) or lower(b.name) = lower(i.usual_text)) limit 1),
    in_at = public.import_moment(i.in_text, i.work_date, i.tz),
    out_at = public.import_moment(i.out_text, i.work_date, i.tz),
    status = case i.status_text when '' then null when 'ontime' then 'on_time' when 'grace' then 'grace'
      when 'late' then 'late' when 'remote' then 'remote' when 'absent' then 'absent' else '?' end,
    mode = case i.mode_text when '' then case when i.status_text = 'remote' then 'remote' else 'office' end
      when 'office' then 'office' when 'onsite' then 'office' when 'inoffice' then 'office'
      when 'remote' then 'remote' when 'wfh' then 'remote' when 'home' then 'remote' end;

  update pg_temp.attendance_import i set dup = true
  from (select rn, row_number() over (partition by staff_id, work_date order by rn) as k
        from pg_temp.attendance_import where work_date is not null) d
  where d.rn = i.rn and d.k > 1;

  update pg_temp.attendance_import i set existing = true
  where exists (select 1 from public.attendance a where a.employee_id = i.employee_id and a.work_date = i.work_date);

  -- Remote days are never late; status "remote" means a remote day.
  update pg_temp.attendance_import set mode = 'remote' where status = 'remote';
  update pg_temp.attendance_import set status = 'remote' where mode = 'remote' and status is distinct from 'absent';
  -- Office days without a status: worked out from the clock-in time, like a real clock-in.
  update pg_temp.attendance_import i set status = case
      when (i.in_at at time zone i.tz)::time > s.start_at + make_interval(mins => s.grace) then 'late'
      when (i.in_at at time zone i.tz)::time > s.start_at then 'grace'
      else 'on_time' end
  from (select i2.rn, coalesce(b.shift_start, c.shift_start) as start_at, coalesce(b.grace_minutes, c.grace_minutes) as grace
        from pg_temp.attendance_import i2
        join public.companies c on c.id = i2.company_id
        left join public.buildings b on b.id = i2.building_id) s
  where s.rn = i.rn and i.status is null and i.in_at is not null;

  update pg_temp.attendance_import i set error = x.error, field = x.field
  from (
    select rn,
      case
        when staff_id = '' then 'missing_fields'
        when employee_id is null then 'unknown_staff'
        when not public.can_manage_employee(employee_id) then 'not_allowed'
        when date_text = '' then 'missing_fields'
        when work_date is null or work_date > _today then 'invalid_date'
        when dup then 'duplicate_in_file'
        when mode is null or status = '?' then 'invalid_value'
        when in_text <> '' and in_at is null then 'invalid_value'
        when out_text <> '' and out_at is null then 'invalid_value'
        when status = 'absent' and in_at is not null then 'invalid_value'
        when in_at is null and status is distinct from 'absent' then 'missing_fields'
        when out_at is not null and in_at is null then 'invalid_value'
        when out_at < in_at then 'invalid_value'
        when building_text <> '' and building_id is null then 'unknown_building'
        when out_building_text <> '' and out_building_id is null then 'unknown_building'
        when usual_text <> '' and usual_building_id is null then 'unknown_building'
      end as error,
      case
        when staff_id = '' or employee_id is null then 'staff_id'
        when not public.can_manage_employee(employee_id) then 'staff_id'
        when date_text = '' or work_date is null or work_date > _today or dup then 'date'
        when mode is null then 'mode'
        when status = '?' then 'status'
        when in_text <> '' and in_at is null then 'check_in'
        when out_text <> '' and out_at is null then 'check_out'
        when status = 'absent' and in_at is not null then 'status'
        when in_at is null and status is distinct from 'absent' then 'check_in'
        when out_at is not null and (in_at is null or out_at < in_at) then 'check_out'
        when building_text <> '' and building_id is null then 'building'
        when out_building_text <> '' and out_building_id is null then 'check_out_building'
        when usual_text <> '' and usual_building_id is null then 'usual_building'
      end as field
    from pg_temp.attendance_import
  ) x
  where x.rn = i.rn and x.error is not null;

  select count(*) filter (where error is not null) into _errors from pg_temp.attendance_import;

  select jsonb_build_object('ok', true, 'committed', false, 'added', 0,
      'rows', count(*),
      'ready', count(*) filter (where error is null and not existing),
      'skipped', count(*) filter (where error is null and existing),
      'errors', _errors,
      'people', count(distinct employee_id) filter (where error is null and not existing),
      'from', min(work_date) filter (where error is null and not existing),
      'to', max(work_date) filter (where error is null and not existing),
      'problems', coalesce((
        select jsonb_agg(jsonb_build_object('row', p.rn, 'staff_id', p.staff_id, 'date', p.date_text,
                                            'error', p.error, 'field', p.field) order by p.rn)
        from (select * from pg_temp.attendance_import where error is not null order by rn limit 500) p), '[]'::jsonb))
  into _result
  from pg_temp.attendance_import;

  if _commit and _errors = 0 then
    insert into public.attendance (employee_id, company_id, work_date, status, late, mode, check_in_at, check_out_at,
      building_id, usual_building_id, checkin_reason, check_in_lat, check_in_lng, check_in_accuracy_m,
      check_in_distance_m, check_out_building_id, check_out_lat, check_out_lng, early_checkout_reason,
      source, flags, note)
    select employee_id, company_id, work_date, status::public.attendance_status, status = 'late', mode, in_at, out_at,
      building_id, usual_building_id,
      case when char_length(reason) >= 3 then left(reason, 300) end,
      in_lat, in_lng, in_accuracy, in_distance,
      case when out_at is not null then coalesce(out_building_id, building_id) end, out_lat, out_lng,
      case when out_at is not null and char_length(early_reason) >= 3 then left(early_reason, 300) end,
      source, case when auto_out then array['auto_check_out'] else '{}'::text[] end, left(note, 500)
    from pg_temp.attendance_import
    where error is null and not existing
    order by rn
    on conflict (employee_id, work_date) do nothing;
    get diagnostics _added = row_count;

    insert into public.audit_log (actor_auth_id, actor_employee_id, action, entity, entity_id, before, after)
    values (auth.uid(), _me, 'import', 'attendance', null, null,
      jsonb_build_object('added', _added, 'skipped', _result -> 'skipped', 'people', _result -> 'people',
                         'from', _result -> 'from', 'to', _result -> 'to'));
    _result := _result || jsonb_build_object('committed', true, 'added', _added);
  end if;

  drop table pg_temp.attendance_import;
  return _result;
end $$;

-- ===========================================================================
-- Grants
-- ===========================================================================
revoke all on function public.import_date(text) from public, anon, authenticated;
revoke all on function public.import_moment(text, date, text) from public, anon, authenticated;
revoke all on function public.hr_import_attendance(jsonb, boolean) from public, anon;
grant execute on function public.hr_import_attendance(jsonb, boolean) to authenticated;
