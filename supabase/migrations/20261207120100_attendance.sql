-- FinchHR attendance: clock in/out with FinchTrack's rules.

create type public.attendance_status as enum ('on_time', 'grace', 'late', 'remote', 'absent', 'on_leave', 'holiday');

create table public.public_holidays (
  id uuid primary key default gen_random_uuid(),
  holiday_date date not null,
  name text not null,
  company_id uuid references public.companies (id) on delete cascade -- null = every company
);
create unique index public_holidays_uniq on public.public_holidays (
  holiday_date, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid)
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete restrict,
  work_date date not null,
  status public.attendance_status not null,
  late boolean not null default false,
  mode text not null default 'office' check (mode in ('office', 'remote')),
  check_in_at timestamptz,
  check_out_at timestamptz,
  building_id uuid references public.buildings (id) on delete set null,
  usual_building_id uuid references public.buildings (id) on delete set null,
  checkin_reason text check (checkin_reason is null or char_length(btrim(checkin_reason)) between 3 and 300),
  check_in_lat double precision,
  check_in_lng double precision,
  check_in_accuracy_m double precision,
  check_in_distance_m double precision,
  check_out_building_id uuid references public.buildings (id) on delete set null,
  check_out_lat double precision,
  check_out_lng double precision,
  check_out_accuracy_m double precision,
  check_out_distance_m double precision,
  early_checkout_reason text check (early_checkout_reason is null or char_length(btrim(early_checkout_reason)) between 3 and 300),
  device_id text,
  source text not null default 'app' check (source in ('app', 'admin', 'import', 'finchtrack')),
  flags text[] not null default '{}',
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, work_date),
  check (check_out_at is null or check_in_at is null or check_out_at >= check_in_at)
);
create index attendance_date_idx on public.attendance (work_date);
create index attendance_company_date_idx on public.attendance (company_id, work_date);
create trigger attendance_updated_at before update on public.attendance
  for each row execute function public.set_updated_at();
create trigger audit_attendance after update or delete on public.attendance
  for each row execute function public.audit_row_change();

-- Failed clock-in/out attempts, so HR can see who tried from where.
create table public.clock_attempts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  attempted_at timestamptz not null default now(),
  kind text not null check (kind in ('in', 'out')),
  error text not null,
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  nearest_building_id uuid references public.buildings (id) on delete set null,
  nearest_distance_m double precision,
  device_id text
);
create index clock_attempts_employee_idx on public.clock_attempts (employee_id, attempted_at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.distance_m(_lat1 double precision, _lng1 double precision,
                                             _lat2 double precision, _lng2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(_lat2 - _lat1) / 2), 2) +
    cos(radians(_lat1)) * cos(radians(_lat2)) * power(sin(radians(_lng2 - _lng1) / 2), 2)
  ))
$$;

-- Nearest active building with coordinates, and whether the point is inside its fence.
create or replace function public.nearest_building(_lat double precision, _lng double precision)
returns table (building_id uuid, building_name text, distance_m double precision, inside boolean)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, d.dist, d.dist <= b.geofence_radius_m
  from public.buildings b
  cross join lateral (select public.distance_m(_lat, _lng, b.latitude, b.longitude) as dist) d
  where b.active and b.latitude is not null
  order by (d.dist <= b.geofence_radius_m) desc, d.dist
  limit 1
$$;

create or replace function public.is_holiday(_company uuid, _day date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.public_holidays h
    where h.holiday_date = _day and (h.company_id is null or h.company_id = _company)
  )
$$;

-- Logs a failed attempt in its own statement so the caller can still return an error.
create or replace function public.log_clock_attempt(_emp uuid, _kind text, _error text,
  _lat double precision, _lng double precision, _accuracy double precision, _device_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare _near record;
begin
  if _lat is not null and _lng is not null then
    select * into _near from public.nearest_building(_lat, _lng);
  end if;
  insert into public.clock_attempts (employee_id, kind, error, latitude, longitude, accuracy_m,
                                     nearest_building_id, nearest_distance_m, device_id)
  values (_emp, _kind, _error, _lat, _lng, _accuracy, _near.building_id, _near.distance_m, _device_id);
end $$;

-- Is this device the employee's active bound phone?
create or replace function public.device_is_bound(_emp uuid, _device_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.devices d
    where d.employee_id = _emp and d.device_id = _device_id and d.revoked_at is null
  )
$$;

-- ---------------------------------------------------------------------------
-- Clock in
-- Errors: no_employee, device_not_registered, mock_location, holiday,
-- on_leave, window_closed, already_in, location_required, no_buildings,
-- outside_geofence, reason_required, reason_too_long
-- ---------------------------------------------------------------------------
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
    insert into public.attendance (employee_id, company_id, work_date, status, late, mode, check_in_at,
                                   check_in_lat, check_in_lng, check_in_accuracy_m, device_id, flags)
    values (_emp.id, _emp.company_id, _today, 'remote', false, 'remote', _now,
            _lat, _lng, _accuracy, _device_id, _flags)
    on conflict (employee_id, work_date) do update set
      status = excluded.status, late = false, mode = 'remote', check_in_at = excluded.check_in_at,
      check_in_lat = excluded.check_in_lat, check_in_lng = excluded.check_in_lng,
      check_in_accuracy_m = excluded.check_in_accuracy_m, device_id = excluded.device_id;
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

-- ---------------------------------------------------------------------------
-- Clock out
-- Errors: no_employee, device_not_registered, mock_location, not_in,
-- already_out, location_required, outside_geofence, early_reason_required
-- ---------------------------------------------------------------------------
create or replace function public.clock_out(
  _lat double precision,
  _lng double precision,
  _accuracy double precision,
  _device_id text,
  _mocked boolean default false,
  _early_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _emp public.employees%rowtype;
  _co public.companies%rowtype;
  _row public.attendance%rowtype;
  _near record;
  _now timestamptz := now();
  _local timestamp;
  _end time;
  _early boolean;
begin
  select * into _emp from public.employees where id = public.current_employee_id();
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_employee');
  end if;
  if _device_id is null or not public.device_is_bound(_emp.id, _device_id) then
    return jsonb_build_object('ok', false, 'error', 'device_not_registered');
  end if;
  if coalesce(_mocked, false) then
    perform public.log_clock_attempt(_emp.id, 'out', 'mock_location', _lat, _lng, _accuracy, _device_id);
    return jsonb_build_object('ok', false, 'error', 'mock_location');
  end if;

  select * into _co from public.companies where id = _emp.company_id;
  _local := _now at time zone _co.timezone;

  select * into _row from public.attendance where employee_id = _emp.id and work_date = _local::date;
  if not found or _row.check_in_at is null then
    return jsonb_build_object('ok', false, 'error', 'not_in');
  end if;
  if _row.check_out_at is not null then
    return jsonb_build_object('ok', false, 'error', 'already_out', 'time', _row.check_out_at);
  end if;

  if _row.mode = 'remote' then
    update public.attendance set check_out_at = _now, check_out_lat = _lat, check_out_lng = _lng,
      check_out_accuracy_m = _accuracy where id = _row.id;
    return jsonb_build_object('ok', true, 'mode', 'remote', 'time', _now);
  end if;

  if _lat is null or _lng is null then
    return jsonb_build_object('ok', false, 'error', 'location_required');
  end if;
  select * into _near from public.nearest_building(_lat, _lng);
  if _near.building_id is null or not _near.inside then
    perform public.log_clock_attempt(_emp.id, 'out', 'outside_geofence', _lat, _lng, _accuracy, _device_id);
    return jsonb_build_object('ok', false, 'error', 'outside_geofence',
      'nearest', _near.building_name, 'distance', round(_near.distance_m::numeric));
  end if;

  _end := _co.shift_end;
  _early := _local::time < _end;
  if _early and char_length(btrim(coalesce(_early_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'early_reason_required', 'shift_end', to_char(_end, 'HH24:MI'));
  end if;

  update public.attendance set
    check_out_at = _now, check_out_building_id = _near.building_id,
    check_out_lat = _lat, check_out_lng = _lng, check_out_accuracy_m = _accuracy,
    check_out_distance_m = _near.distance_m,
    early_checkout_reason = case when _early then left(btrim(_early_reason), 300) end
  where id = _row.id;

  return jsonb_build_object('ok', true, 'mode', 'office', 'time', _now, 'early', _early, 'building', _near.building_name);
end $$;

-- Today's state for the Home screen.
create or replace function public.my_today()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _emp public.employees%rowtype;
  _co public.companies%rowtype;
  _local timestamp;
  _row public.attendance%rowtype;
  _on_leave boolean := false;
begin
  select * into _emp from public.employees where id = public.current_employee_id();
  if not found then return null; end if;
  select * into _co from public.companies where id = _emp.company_id;
  _local := now() at time zone _co.timezone;
  select * into _row from public.attendance where employee_id = _emp.id and work_date = _local::date;
  select exists (
    select 1 from public.leave_requests l
    where l.employee_id = _emp.id and l.status = 'approved' and _local::date between l.start_date and l.end_date
  ) into _on_leave;
  return jsonb_build_object(
    'date', _local::date,
    'local_time', to_char(_local, 'HH24:MI'),
    'work_mode', _emp.work_mode,
    'remote_today', _emp.work_mode = 'remote' or (_emp.work_mode = 'hybrid' and extract(isodow from _local)::smallint = any (_co.hybrid_remote_days)),
    'working_day', extract(isodow from _local)::smallint = any (_co.working_days),
    'holiday', (select name from public.public_holidays h where h.holiday_date = _local::date and (h.company_id is null or h.company_id = _co.id) limit 1),
    'on_leave', _on_leave,
    'window', jsonb_build_object('from', to_char(_co.check_in_from, 'HH24:MI'), 'until', to_char(_co.check_in_until, 'HH24:MI')),
    'shift', jsonb_build_object('start', to_char(_co.shift_start, 'HH24:MI'), 'end', to_char(_co.shift_end, 'HH24:MI'), 'grace', _co.grace_minutes),
    'attendance', case when _row.id is null then null else jsonb_build_object(
      'status', _row.status, 'mode', _row.mode, 'check_in_at', _row.check_in_at, 'check_out_at', _row.check_out_at,
      'building', (select name from public.buildings where id = _row.building_id)) end
  );
end $$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.public_holidays enable row level security;
alter table public.attendance enable row level security;
alter table public.clock_attempts enable row level security;

create policy holidays_read on public.public_holidays for select to authenticated
  using (public.current_employee_id() is not null);
create policy holidays_write on public.public_holidays for all to authenticated
  using (public.is_hr()) with check (public.is_hr());

create policy attendance_read on public.attendance for select to authenticated
  using (public.can_view_employee(employee_id));
-- Staff only write through clock_in/clock_out. HR corrections:
create policy attendance_hr_write on public.attendance for all to authenticated
  using (public.can_manage_employee(employee_id)) with check (public.can_manage_employee(employee_id));

create policy clock_attempts_read on public.clock_attempts for select to authenticated
  using (public.can_view_employee(employee_id));

grant select on public.public_holidays to authenticated;
grant insert, update, delete on public.public_holidays to authenticated;
grant select, insert, update, delete on public.attendance to authenticated;
grant select on public.clock_attempts to authenticated;
grant all on public.public_holidays, public.attendance, public.clock_attempts to service_role;

revoke all on function public.distance_m(double precision, double precision, double precision, double precision) from public, anon;
revoke all on function public.nearest_building(double precision, double precision) from public, anon;
revoke all on function public.is_holiday(uuid, date) from public, anon;
revoke all on function public.log_clock_attempt(uuid, text, text, double precision, double precision, double precision, text) from public, anon, authenticated;
revoke all on function public.device_is_bound(uuid, text) from public, anon, authenticated;
revoke all on function public.clock_in(double precision, double precision, double precision, text, boolean, text) from public, anon;
revoke all on function public.clock_out(double precision, double precision, double precision, text, boolean, text) from public, anon;
revoke all on function public.my_today() from public, anon;

grant execute on function public.distance_m(double precision, double precision, double precision, double precision) to authenticated, service_role;
grant execute on function public.nearest_building(double precision, double precision) to authenticated, service_role;
grant execute on function public.is_holiday(uuid, date) to authenticated, service_role;
grant execute on function public.clock_in(double precision, double precision, double precision, text, boolean, text) to authenticated;
grant execute on function public.clock_out(double precision, double precision, double precision, text, boolean, text) to authenticated;
grant execute on function public.my_today() to authenticated;

-- Anonymous callers get nothing (Supabase default privileges would otherwise grant it).
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
