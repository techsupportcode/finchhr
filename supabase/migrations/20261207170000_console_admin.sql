-- HR console, remaining Stage 2 modules:
-- attendance views and corrections, organisation settings, roles, announcements,
-- employee import. Also closes direct table writes: from here on every change
-- to people, attendance, settings, roles and announcements goes through an RPC
-- that validates it and returns a stable error code.

-- ===========================================================================
-- Close direct writes (RPCs below are SECURITY DEFINER and keep working)
-- ===========================================================================
drop policy if exists attendance_hr_write on public.attendance;
drop policy if exists companies_write on public.companies;
drop policy if exists buildings_write on public.buildings;
drop policy if exists grades_write on public.grades;
drop policy if exists departments_write on public.departments;
drop policy if exists holidays_write on public.public_holidays;
drop policy if exists employees_insert on public.employees;
drop policy if exists employees_update on public.employees;
drop policy if exists employees_delete on public.employees;
drop policy if exists employee_private_write on public.employee_private;
drop policy if exists roles_write on public.role_assignments;
drop policy if exists announcements_write on public.announcements;

revoke insert, update, delete on public.attendance, public.companies, public.buildings, public.grades,
  public.departments, public.public_holidays, public.employees, public.employee_private,
  public.role_assignments, public.announcements from authenticated;

create trigger audit_grades after insert or update or delete on public.grades
  for each row execute function public.audit_row_change();
create trigger audit_public_holidays after insert or update or delete on public.public_holidays
  for each row execute function public.audit_row_change();
create trigger audit_announcements after insert or update or delete on public.announcements
  for each row execute function public.audit_row_change();

create index if not exists audit_log_actor_idx on public.audit_log (actor_employee_id, created_at desc);
create index if not exists clock_attempts_time_idx on public.clock_attempts (attempted_at desc);

-- ===========================================================================
-- Attendance
-- ===========================================================================

-- One row per person the caller can see for a day, with a status for everyone:
-- on_time, grace, late, remote, absent, on_leave, holiday, off_day, not_in (today, no clock-in yet).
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
      and (e.date_joined is null or e.date_joined <= d.day)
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

-- Totals per person for a date range (up to today): expected working days, present,
-- on time, late, remote, leave, absent, minutes late and average office arrival.
create or replace function public.attendance_summary(_from date, _to date)
returns table (employee_id uuid, expected integer, present integer, on_time integer, late integer, remote integer,
               on_leave integer, absent integer, minutes_late integer, avg_check_in text)
language sql stable security definer set search_path = '' as $$
  with d as (select (now() at time zone 'Africa/Lagos')::date as today),
  rng as (select _from as f, least(_to, d.today) as t from d),
  people as (
    select e.id, e.company_id, e.date_joined, e.exit_date, e.status, c.working_days, c.timezone, c.shift_start as co_start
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
      and (p.date_joined is null or p.date_joined <= g.day)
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

-- HR fixes a day for someone. _kind: office (times at a building), remote, absent, clear (remove the record).
-- Office status is worked out from the check-in time like a real clock-in.
-- Errors: not_allowed, invalid_date, note_required, invalid_value, missing_fields
create or replace function public.hr_correct_attendance(_employee uuid, _date date, _kind text,
  _check_in time default null, _check_out time default null, _building uuid default null, _note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _me uuid := public.current_employee_id();
  _emp public.employees%rowtype;
  _co public.companies%rowtype;
  _before public.attendance%rowtype;
  _after public.attendance%rowtype;
  _bld uuid;
  _start time;
  _grace integer;
  _status public.attendance_status;
  _in timestamptz;
  _out timestamptz;
  _note_clean text := left(nullif(btrim(coalesce(_note, '')), ''), 300);
begin
  if _me is null or _employee is null or _employee = _me or not public.can_manage_employee(_employee) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  select * into _emp from public.employees where id = _employee;
  select * into _co from public.companies where id = _emp.company_id;
  if _date is null or _date > (now() at time zone _co.timezone)::date then
    return jsonb_build_object('ok', false, 'error', 'invalid_date');
  end if;
  if _kind is null or _kind not in ('office', 'remote', 'absent', 'clear') then
    return jsonb_build_object('ok', false, 'error', 'invalid_value', 'field', 'kind');
  end if;
  if char_length(coalesce(_note_clean, '')) < 3 then
    return jsonb_build_object('ok', false, 'error', 'note_required');
  end if;

  select * into _before from public.attendance where employee_id = _employee and work_date = _date for update;

  if _kind = 'clear' then
    delete from public.attendance where employee_id = _employee and work_date = _date;
  else
    if _kind in ('office', 'remote') then
      if _check_in is null then return jsonb_build_object('ok', false, 'error', 'missing_fields', 'field', 'check_in'); end if;
      if _check_out is not null and _check_out <= _check_in then
        return jsonb_build_object('ok', false, 'error', 'invalid_value', 'field', 'check_out');
      end if;
      _in := (_date + _check_in) at time zone _co.timezone;
      _out := case when _check_out is not null then (_date + _check_out) at time zone _co.timezone end;
    end if;
    if _kind = 'office' then
      _bld := coalesce(_building, _emp.building_id);
      if _bld is null or not exists (select 1 from public.buildings where id = _bld) then
        return jsonb_build_object('ok', false, 'error', 'missing_fields', 'field', 'building');
      end if;
      select coalesce(b.shift_start, _co.shift_start), coalesce(b.grace_minutes, _co.grace_minutes)
        into _start, _grace from public.buildings b where b.id = _bld;
      _status := case
        when _check_in > _start + make_interval(mins => _grace) then 'late'
        when _check_in > _start then 'grace'
        else 'on_time' end;
    elsif _kind = 'remote' then
      _status := 'remote';
    else
      _status := 'absent';
    end if;

    insert into public.attendance (employee_id, company_id, work_date, status, late, mode, check_in_at, check_out_at,
      building_id, usual_building_id, source, note, flags)
    values (_employee, _emp.company_id, _date, _status, _status = 'late',
      case when _kind = 'remote' then 'remote' else 'office' end, _in, _out,
      case when _kind = 'office' then _bld end, _emp.building_id, 'admin', _note_clean, array['corrected'])
    on conflict (employee_id, work_date) do update set
      status = excluded.status, late = excluded.late, mode = excluded.mode,
      check_in_at = excluded.check_in_at, check_out_at = excluded.check_out_at,
      building_id = excluded.building_id, source = 'admin', note = excluded.note,
      checkin_reason = case when excluded.status = 'absent' then null else public.attendance.checkin_reason end,
      early_checkout_reason = case when excluded.check_out_at is null then null else public.attendance.early_checkout_reason end,
      check_out_building_id = case when excluded.check_out_at is null then null else public.attendance.check_out_building_id end,
      flags = array_append(array_remove(public.attendance.flags, 'corrected'), 'corrected')
    returning * into _after;

    -- New rows are not covered by the update/delete audit trigger.
    if _before.id is null then
      insert into public.audit_log (actor_auth_id, actor_employee_id, action, entity, entity_id, before, after)
      values (auth.uid(), _me, 'insert', 'attendance', _after.id::text, null, to_jsonb(_after));
    end if;
  end if;

  perform public.notify(_employee, 'attendance_update', 'Attendance updated',
    'HR updated your attendance for ' || to_char(_date, 'Dy DD Mon') || '.',
    jsonb_build_object('work_date', _date));
  return jsonb_build_object('ok', true, 'status', case when _kind = 'clear' then null else _status::text end);
end $$;

-- ===========================================================================
-- Organisation
-- ===========================================================================

-- Companies (group HR). Errors: not_allowed, invalid_field, missing_fields, invalid_value, code_taken
create or replace function public.hr_save_company(_id uuid, _data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _allowed text[] := array['code', 'name', 'kind', 'brand_color', 'shift_start', 'shift_end', 'grace_minutes',
    'check_in_from', 'check_in_until', 'working_days', 'hybrid_remote_days', 'active'];
  _k text;
  _c public.companies%rowtype;
begin
  if not public.is_group_hr() then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  _data := coalesce(_data, '{}'::jsonb);
  for _k in select jsonb_object_keys(_data) loop
    if not (_k = any (_allowed)) then return jsonb_build_object('ok', false, 'error', 'invalid_field', 'field', _k); end if;
  end loop;
  if _data ? 'code' then _data := _data || jsonb_build_object('code', upper(btrim(_data ->> 'code'))); end if;
  if _data ? 'name' then _data := _data || jsonb_build_object('name', btrim(_data ->> 'name')); end if;
  if _data ? 'brand_color' and coalesce(_data ->> 'brand_color', '') = '' then _data := _data || '{"brand_color": null}'; end if;

  begin
    if _id is null then
      if coalesce(_data ->> 'code', '') = '' or coalesce(_data ->> 'name', '') = '' then
        return jsonb_build_object('ok', false, 'error', 'missing_fields');
      end if;
      insert into public.companies (code, name) values (_data ->> 'code', _data ->> 'name') returning id into _id;
    end if;
    select * into _c from public.companies where id = _id;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    _c := jsonb_populate_record(_c, _data);
    if coalesce(btrim(_c.name), '') = '' or coalesce(_c.code, '') = '' or cardinality(_c.working_days) = 0
       or exists (select 1 from unnest(_c.working_days) w where w not between 1 and 7)
       or exists (select 1 from unnest(_c.hybrid_remote_days) w where not (w = any (_c.working_days))) then
      return jsonb_build_object('ok', false, 'error', 'invalid_value');
    end if;
    update public.companies set code = _c.code, name = _c.name, kind = _c.kind, brand_color = _c.brand_color,
      shift_start = _c.shift_start, shift_end = _c.shift_end, grace_minutes = _c.grace_minutes,
      check_in_from = _c.check_in_from, check_in_until = _c.check_in_until,
      working_days = (select array_agg(distinct w order by w) from unnest(_c.working_days) w),
      hybrid_remote_days = coalesce((select array_agg(distinct w order by w) from unnest(_c.hybrid_remote_days) w), '{}'),
      active = _c.active
    where id = _id;
  exception
    when unique_violation then return jsonb_build_object('ok', false, 'error', 'code_taken');
    when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format
      or datetime_field_overflow or numeric_value_out_of_range or invalid_parameter_value then
      return jsonb_build_object('ok', false, 'error', 'invalid_value');
  end;
  return jsonb_build_object('ok', true, 'id', _id);
end $$;

-- Buildings (any HR). Errors: not_allowed, invalid_field, missing_fields, invalid_value, code_taken
create or replace function public.hr_save_building(_id uuid, _data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _allowed text[] := array['name', 'code', 'address', 'latitude', 'longitude', 'geofence_radius_m',
    'shift_start', 'grace_minutes', 'active'];
  _k text;
  _b public.buildings%rowtype;
begin
  if not public.is_hr() then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  _data := coalesce(_data, '{}'::jsonb);
  for _k in select jsonb_object_keys(_data) loop
    if not (_k = any (_allowed)) then return jsonb_build_object('ok', false, 'error', 'invalid_field', 'field', _k); end if;
    -- empty strings mean "clear" for optional fields
    if jsonb_typeof(_data -> _k) = 'string' and btrim(_data ->> _k) = '' then _data := _data || jsonb_build_object(_k, null); end if;
  end loop;
  if _data ? 'code' and _data ->> 'code' is not null then _data := _data || jsonb_build_object('code', upper(btrim(_data ->> 'code'))); end if;

  begin
    if _id is null then
      if coalesce(btrim(_data ->> 'name'), '') = '' then return jsonb_build_object('ok', false, 'error', 'missing_fields'); end if;
      insert into public.buildings (name) values (btrim(_data ->> 'name')) returning id into _id;
    end if;
    select * into _b from public.buildings where id = _id;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    _b := jsonb_populate_record(_b, _data);
    if coalesce(btrim(_b.name), '') = '' then return jsonb_build_object('ok', false, 'error', 'missing_fields'); end if;
    update public.buildings set name = btrim(_b.name), code = _b.code, address = _b.address,
      latitude = _b.latitude, longitude = _b.longitude, geofence_radius_m = _b.geofence_radius_m,
      shift_start = _b.shift_start, grace_minutes = _b.grace_minutes, active = _b.active
    where id = _id;
  exception
    when unique_violation then return jsonb_build_object('ok', false, 'error', 'code_taken');
    when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format
      or datetime_field_overflow or numeric_value_out_of_range then
      return jsonb_build_object('ok', false, 'error', 'invalid_value');
  end;
  return jsonb_build_object('ok', true, 'id', _id);
end $$;

-- Departments (group HR, or HR for that company). The head must work in that company.
-- Errors: not_allowed, invalid_field, missing_fields, invalid_value, name_taken, not_found
create or replace function public.hr_save_department(_id uuid, _data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _k text;
  _d public.departments%rowtype;
  _old_company uuid;
begin
  _data := coalesce(_data, '{}'::jsonb);
  for _k in select jsonb_object_keys(_data) loop
    if not (_k = any (array['name', 'company_id', 'head_employee_id'])) then
      return jsonb_build_object('ok', false, 'error', 'invalid_field', 'field', _k);
    end if;
  end loop;
  if _data ? 'head_employee_id' and coalesce(_data ->> 'head_employee_id', '') = '' then
    _data := _data || '{"head_employee_id": null}';
  end if;

  if _id is null then
    _d.company_id := public.try_uuid(_data ->> 'company_id');
    _d.name := btrim(coalesce(_data ->> 'name', ''));
    _d.head_employee_id := public.try_uuid(_data ->> 'head_employee_id');
    if _d.company_id is null or _d.name = '' then return jsonb_build_object('ok', false, 'error', 'missing_fields'); end if;
  else
    select * into _d from public.departments where id = _id;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    _old_company := _d.company_id;
    if not public.can_hire_into(_old_company) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
    if _data ? 'name' then _d.name := btrim(coalesce(_data ->> 'name', '')); end if;
    if _data ? 'company_id' then _d.company_id := public.try_uuid(_data ->> 'company_id'); end if;
    if _data ? 'head_employee_id' then _d.head_employee_id := public.try_uuid(_data ->> 'head_employee_id'); end if;
    if _d.name = '' or _d.company_id is null then return jsonb_build_object('ok', false, 'error', 'missing_fields'); end if;
    if _d.company_id <> _old_company and exists (select 1 from public.employees where department_id = _id) then
      return jsonb_build_object('ok', false, 'error', 'in_use');
    end if;
  end if;
  if not public.can_hire_into(_d.company_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if _d.head_employee_id is not null and not exists (
    select 1 from public.employees e where e.id = _d.head_employee_id and e.company_id = _d.company_id and e.status <> 'exited'
  ) then
    return jsonb_build_object('ok', false, 'error', 'invalid_value', 'field', 'head_employee_id');
  end if;

  begin
    if _id is null then
      insert into public.departments (company_id, name, head_employee_id) values (_d.company_id, _d.name, _d.head_employee_id)
      returning id into _id;
    else
      update public.departments set company_id = _d.company_id, name = _d.name, head_employee_id = _d.head_employee_id where id = _id;
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'name_taken');
  end;
  return jsonb_build_object('ok', true, 'id', _id);
end $$;

-- Errors: not_allowed, not_found, in_use
create or replace function public.hr_delete_department(_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _company uuid;
begin
  select company_id into _company from public.departments where id = _id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not public.can_hire_into(_company) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if exists (select 1 from public.employees where department_id = _id and status <> 'exited')
     or exists (select 1 from public.role_assignments where department_id = _id) then
    return jsonb_build_object('ok', false, 'error', 'in_use');
  end if;
  delete from public.departments where id = _id;
  return jsonb_build_object('ok', true);
end $$;

-- Grades (group HR). Errors: not_allowed, missing_fields, invalid_value, code_taken, not_found, in_use
create or replace function public.hr_save_grade(_id uuid, _code text, _name text, _level integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_group_hr() then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if coalesce(btrim(_code), '') = '' or coalesce(btrim(_name), '') = '' or _level is null then
    return jsonb_build_object('ok', false, 'error', 'missing_fields');
  end if;
  if _level not between 0 and 100 then return jsonb_build_object('ok', false, 'error', 'invalid_value'); end if;
  begin
    if _id is null then
      insert into public.grades (code, name, level) values (upper(btrim(_code)), btrim(_name), _level) returning id into _id;
    else
      update public.grades set code = upper(btrim(_code)), name = btrim(_name), level = _level where id = _id;
      if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'code_taken');
  end;
  return jsonb_build_object('ok', true, 'id', _id);
end $$;

create or replace function public.hr_delete_grade(_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_group_hr() then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if exists (select 1 from public.employees where grade_id = _id and status <> 'exited') then
    return jsonb_build_object('ok', false, 'error', 'in_use');
  end if;
  delete from public.grades where id = _id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Public holidays. Group-wide ones need group HR; a company's own need HR for that company.
-- Errors: not_allowed, missing_fields, date_taken, not_found
create or replace function public.hr_save_holiday(_id uuid, _date date, _name text, _company uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _old public.public_holidays%rowtype;
begin
  if _date is null or coalesce(btrim(_name), '') = '' then return jsonb_build_object('ok', false, 'error', 'missing_fields'); end if;
  if (_company is null and not public.is_group_hr()) or (_company is not null and not public.can_hire_into(_company)) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if _id is not null then
    select * into _old from public.public_holidays where id = _id;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    if (_old.company_id is null and not public.is_group_hr()) or (_old.company_id is not null and not public.can_hire_into(_old.company_id)) then
      return jsonb_build_object('ok', false, 'error', 'not_allowed');
    end if;
  end if;
  begin
    if _id is null then
      insert into public.public_holidays (holiday_date, name, company_id) values (_date, left(btrim(_name), 120), _company) returning id into _id;
    else
      update public.public_holidays set holiday_date = _date, name = left(btrim(_name), 120), company_id = _company where id = _id;
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'date_taken');
  end;
  return jsonb_build_object('ok', true, 'id', _id);
end $$;

create or replace function public.hr_delete_holiday(_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _h public.public_holidays%rowtype;
begin
  select * into _h from public.public_holidays where id = _id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if (_h.company_id is null and not public.is_group_hr()) or (_h.company_id is not null and not public.can_hire_into(_h.company_id)) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  delete from public.public_holidays where id = _id;
  return jsonb_build_object('ok', true);
end $$;

-- ===========================================================================
-- Roles (super admins only)
-- ===========================================================================
-- Errors: not_allowed, invalid_value, exited_locked, invalid_scope, already_has
create or replace function public.hr_grant_role(_employee uuid, _role text, _company uuid default null,
  _department uuid default null, _building uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _r public.app_role;
  _status public.employment_status;
  _id uuid;
  _label text;
begin
  if not public.has_role('super_admin') then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  begin
    _r := _role::public.app_role;
  exception when invalid_text_representation then
    return jsonb_build_object('ok', false, 'error', 'invalid_value', 'field', 'role');
  end;
  select status into _status from public.employees where id = _employee;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if _status = 'exited' then return jsonb_build_object('ok', false, 'error', 'exited_locked'); end if;
  begin
    insert into public.role_assignments (employee_id, role, company_id, department_id, building_id, created_by)
    values (_employee, _r, _company, _department, _building, public.current_employee_id())
    returning id into _id;
  exception
    when check_violation then return jsonb_build_object('ok', false, 'error', 'invalid_scope');
    when unique_violation then return jsonb_build_object('ok', false, 'error', 'already_has');
    when foreign_key_violation then return jsonb_build_object('ok', false, 'error', 'invalid_scope');
  end;
  _label := case _r
    when 'super_admin' then 'Super admin' when 'hr_admin' then 'HR admin' when 'gmd' then 'GMD'
    when 'subsidiary_head' then 'Subsidiary head' when 'department_head' then 'Department head'
    when 'branch_manager' then 'Branch manager' when 'operations_admin' then 'Operations admin'
    else 'Internal audit' end;
  perform public.notify(_employee, 'access', 'New access',
    'You now have ' || _label || ' access to the FinchHR console.', jsonb_build_object('role', _r));
  return jsonb_build_object('ok', true, 'id', _id);
end $$;

-- Errors: not_allowed, not_found, last_super_admin
create or replace function public.hr_revoke_role(_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _ra public.role_assignments%rowtype;
begin
  if not public.has_role('super_admin') then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  select * into _ra from public.role_assignments where id = _id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if _ra.role = 'super_admin' and not exists (
    select 1 from public.role_assignments r join public.employees e on e.id = r.employee_id
    where r.role = 'super_admin' and r.id <> _id and e.status <> 'exited'
  ) then
    return jsonb_build_object('ok', false, 'error', 'last_super_admin');
  end if;
  delete from public.role_assignments where id = _id;
  return jsonb_build_object('ok', true);
end $$;

-- ===========================================================================
-- Announcements
-- ===========================================================================
create or replace function public.can_post_to(_company uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when _company is null then public.is_group_hr() else public.can_hire_into(_company) end
$$;

-- Errors: not_allowed, missing_fields, invalid_value
create or replace function public.hr_post_announcement(_title text, _body text, _company uuid default null,
  _pinned boolean default false, _expires_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  if not public.can_post_to(_company) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if char_length(btrim(coalesce(_title, ''))) < 3 or char_length(btrim(coalesce(_body, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'missing_fields');
  end if;
  if char_length(btrim(_title)) > 140 or char_length(_body) > 5000 or (_expires_at is not null and _expires_at <= now()) then
    return jsonb_build_object('ok', false, 'error', 'invalid_value');
  end if;
  insert into public.announcements (title, body, company_id, pinned, expires_at, created_by)
  values (btrim(_title), btrim(_body), _company, coalesce(_pinned, false), _expires_at, public.current_employee_id())
  returning id into _id;
  return jsonb_build_object('ok', true, 'id', _id);
end $$;

-- Pin, unpin or end an announcement. Errors: not_allowed, not_found, invalid_value
create or replace function public.hr_update_announcement(_id uuid, _pinned boolean default null, _end_now boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _a public.announcements%rowtype;
begin
  select * into _a from public.announcements where id = _id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not public.can_post_to(_a.company_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  update public.announcements set
    pinned = coalesce(_pinned, pinned),
    expires_at = case when coalesce(_end_now, false) then now() else expires_at end
  where id = _id;
  return jsonb_build_object('ok', true);
end $$;

-- Deleting also removes the unread notifications it created.
create or replace function public.hr_delete_announcement(_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _a public.announcements%rowtype;
begin
  select * into _a from public.announcements where id = _id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not public.can_post_to(_a.company_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  delete from public.notifications where kind = 'announcement' and data ->> 'announcement_id' = _id::text and read_at is null;
  delete from public.announcements where id = _id;
  return jsonb_build_object('ok', true);
end $$;

-- Reach of each announcement: people it went to (signed up, in scope) and how many opened it.
create or replace function public.announcement_stats()
returns table (announcement_id uuid, audience integer, reads integer)
language sql stable security definer set search_path = '' as $$
  select a.id,
    (select count(*) from public.employees e where e.status <> 'exited' and e.auth_user_id is not null
       and (a.company_id is null or e.company_id = a.company_id))::integer,
    (select count(*) from public.announcement_reads r where r.announcement_id = a.id)::integer
  from public.announcements a
  where public.is_hr()
$$;

-- ===========================================================================
-- Employee import (from a spreadsheet, validated and applied in one go)
-- Each row: staff_id, first_name, last_name, other_names, preferred_name, gender, job_title,
-- company (code or name), department (name, created if new), grade (code or name),
-- building (code or name), line_manager (Staff ID), employment_type, work_mode, date_joined,
-- work_email, work_phone, and any personal field (phone_e164, bank_account_number, ...).
-- Nothing is saved unless every row is valid and _commit is true.
-- Errors (whole call): not_allowed, too_many_rows, no_rows. Row errors are in "rows".
-- ===========================================================================
create or replace function public.hr_import_employees(_rows jsonb, _commit boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _work_keys text[] := array['staff_id', 'first_name', 'last_name', 'other_names', 'preferred_name', 'gender',
    'job_title', 'employment_type', 'work_mode', 'date_joined', 'work_email', 'work_phone'];
  _lookup_keys text[] := array['company', 'department', 'grade', 'building', 'line_manager'];
  _row jsonb;
  _i integer := 0;
  _k text;
  _v text;
  _sid text;
  _seen text[] := '{}';
  _company uuid;
  _dept uuid;
  _grade uuid;
  _bld uuid;
  _mgr uuid;
  _existing uuid;
  _work jsonb;
  _priv jsonb;
  _res jsonb;
  _out jsonb := '[]'::jsonb;
  _ids jsonb := '{}'::jsonb;
  _errors integer := 0;
  _created integer := 0;
  _updated integer := 0;
  _new_depts text[] := '{}';
  _result jsonb;
begin
  if not public.is_hr() then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if _rows is null or jsonb_typeof(_rows) <> 'array' or jsonb_array_length(_rows) = 0 then
    return jsonb_build_object('ok', false, 'error', 'no_rows');
  end if;
  if jsonb_array_length(_rows) > 2000 then return jsonb_build_object('ok', false, 'error', 'too_many_rows'); end if;

  begin
    -- Pass 1: create or update each person (without line managers).
    for _row in select value from jsonb_array_elements(_rows) loop
      _i := _i + 1;
      _sid := upper(btrim(coalesce(_row ->> 'staff_id', '')));
      _res := null;
      _work := '{}'::jsonb;
      _priv := '{}'::jsonb;

      if _sid = '' then
        _res := jsonb_build_object('error', 'missing_fields', 'field', 'staff_id');
      elsif _sid = any (_seen) then
        _res := jsonb_build_object('error', 'duplicate_in_file', 'field', 'staff_id');
      end if;
      _seen := _seen || _sid;

      if _res is null then
        _v := btrim(coalesce(_row ->> 'company', ''));
        select id into _company from public.companies
        where active and (code = upper(_v) or lower(name) = lower(_v)) limit 1;
        if _company is null then
          select company_id into _company from public.employees where staff_id = _sid;
          if _company is null then _res := jsonb_build_object('error', 'unknown_company', 'field', 'company'); end if;
        end if;
      end if;

      if _res is null then
        for _k in select jsonb_object_keys(_row) loop
          _v := btrim(coalesce(_row ->> _k, ''));
          if _k = any (_lookup_keys) then
            continue;
          elsif _k = any (_work_keys) then
            if _v <> '' then _work := _work || jsonb_build_object(_k, _v); end if;
          elsif _k = 'mobile' then
            if _v <> '' then _priv := _priv || jsonb_build_object('phone_e164', _v); end if;
          elsif _k = any (public.profile_change_fields()) then
            if _v <> '' then _priv := _priv || jsonb_build_object(_k, _v); end if;
          else
            _res := jsonb_build_object('error', 'invalid_field', 'field', _k);
            exit;
          end if;
        end loop;
      end if;

      if _res is null then
        _work := _work || jsonb_build_object('staff_id', _sid, 'company_id', _company);
        if _work ? 'gender' then
          _work := _work || jsonb_build_object('gender', case lower(left(_work ->> 'gender', 1)) when 'f' then 'female' when 'm' then 'male' else _work ->> 'gender' end);
        end if;
        if _work ? 'employment_type' then
          _work := _work || jsonb_build_object('employment_type', case regexp_replace(lower(_work ->> 'employment_type'), '[^a-z]', '', 'g')
            when 'fulltime' then 'full_time' when 'permanent' then 'full_time' when 'contract' then 'contract'
            when 'intern' then 'intern' when 'internship' then 'intern' when 'nysc' then 'nysc' when 'corper' then 'nysc'
            else _work ->> 'employment_type' end);
        end if;
        if _work ? 'work_mode' then
          _work := _work || jsonb_build_object('work_mode', case regexp_replace(lower(_work ->> 'work_mode'), '[^a-z]', '', 'g')
            when 'onsite' then 'onsite' when 'inoffice' then 'onsite' when 'office' then 'onsite'
            when 'hybrid' then 'hybrid' when 'remote' then 'remote' else _work ->> 'work_mode' end);
        end if;

        _v := btrim(coalesce(_row ->> 'department', ''));
        if _v <> '' then
          select id into _dept from public.departments where company_id = _company and lower(name) = lower(_v);
          if _dept is null then
            insert into public.departments (company_id, name) values (_company, _v) returning id into _dept;
            _new_depts := _new_depts || _v;
          end if;
          _work := _work || jsonb_build_object('department_id', _dept);
        end if;
        _v := btrim(coalesce(_row ->> 'grade', ''));
        if _v <> '' then
          select id into _grade from public.grades where code = upper(_v) or lower(name) = lower(_v) limit 1;
          if _grade is null then _res := jsonb_build_object('error', 'unknown_grade', 'field', 'grade'); end if;
          _work := _work || jsonb_build_object('grade_id', _grade);
        end if;
        _v := btrim(coalesce(_row ->> 'building', ''));
        if _res is null and _v <> '' then
          select id into _bld from public.buildings where code = upper(_v) or lower(name) = lower(_v) limit 1;
          if _bld is null then _res := jsonb_build_object('error', 'unknown_building', 'field', 'building'); end if;
          _work := _work || jsonb_build_object('building_id', _bld);
        end if;
      end if;

      if _res is null then
        select id into _existing from public.employees where staff_id = _sid;
        _res := public.hr_save_employee(_existing, _work, _priv);
        if (_res ->> 'ok')::boolean then
          _ids := _ids || jsonb_build_object(_sid, _res ->> 'id');
          if _existing is null then _created := _created + 1; else _updated := _updated + 1; end if;
          _res := jsonb_build_object('action', case when _existing is null then 'create' else 'update' end);
        else
          _res := jsonb_build_object('error', _res ->> 'error', 'field', _res ->> 'field');
        end if;
      end if;

      if _res ? 'error' then _errors := _errors + 1; end if;
      _out := _out || jsonb_build_array(jsonb_build_object('row', _i, 'staff_id', _sid) || _res);
      _company := null; _dept := null; _grade := null; _bld := null; _existing := null;
    end loop;

    -- Pass 2: line managers (they can be anywhere in the file or already in FinchHR).
    _i := 0;
    for _row in select value from jsonb_array_elements(_rows) loop
      _i := _i + 1;
      _v := upper(btrim(coalesce(_row ->> 'line_manager', '')));
      _sid := upper(btrim(coalesce(_row ->> 'staff_id', '')));
      if _v = '' or not (_ids ? _sid) then continue; end if;
      select id into _mgr from public.employees where staff_id = _v;
      if _mgr is null then
        _res := jsonb_build_object('error', 'unknown_manager', 'field', 'line_manager');
      else
        _res := public.hr_save_employee((_ids ->> _sid)::uuid, jsonb_build_object('line_manager_id', _mgr), '{}');
        _res := case when (_res ->> 'ok')::boolean then null else jsonb_build_object('error', _res ->> 'error', 'field', 'line_manager') end;
      end if;
      if _res is not null then
        _errors := _errors + 1;
        _out := jsonb_set(_out, array[(_i - 1)::text], (_out -> (_i - 1)) - 'action' || _res);
      end if;
      _mgr := null;
    end loop;

    _result := jsonb_build_object('ok', true, 'committed', _commit and _errors = 0, 'created', _created, 'updated', _updated,
      'errors', _errors, 'new_departments', to_jsonb(_new_depts), 'rows', _out);
    if not _commit or _errors > 0 then
      raise exception 'import_rollback';
    end if;
  exception when raise_exception then
    if sqlerrm <> 'import_rollback' then raise; end if;
  end;
  return _result;
end $$;

-- ===========================================================================
-- Grants
-- ===========================================================================
revoke all on function public.attendance_day(date) from public, anon;
revoke all on function public.attendance_summary(date, date) from public, anon;
revoke all on function public.hr_correct_attendance(uuid, date, text, time, time, uuid, text) from public, anon;
revoke all on function public.hr_save_company(uuid, jsonb) from public, anon;
revoke all on function public.hr_save_building(uuid, jsonb) from public, anon;
revoke all on function public.hr_save_department(uuid, jsonb) from public, anon;
revoke all on function public.hr_delete_department(uuid) from public, anon;
revoke all on function public.hr_save_grade(uuid, text, text, integer) from public, anon;
revoke all on function public.hr_delete_grade(uuid) from public, anon;
revoke all on function public.hr_save_holiday(uuid, date, text, uuid) from public, anon;
revoke all on function public.hr_delete_holiday(uuid) from public, anon;
revoke all on function public.hr_grant_role(uuid, text, uuid, uuid, uuid) from public, anon;
revoke all on function public.hr_revoke_role(uuid) from public, anon;
revoke all on function public.can_post_to(uuid) from public, anon;
revoke all on function public.hr_post_announcement(text, text, uuid, boolean, timestamptz) from public, anon;
revoke all on function public.hr_update_announcement(uuid, boolean, boolean) from public, anon;
revoke all on function public.hr_delete_announcement(uuid) from public, anon;
revoke all on function public.announcement_stats() from public, anon;
revoke all on function public.hr_import_employees(jsonb, boolean) from public, anon;

grant execute on function public.attendance_day(date) to authenticated;
grant execute on function public.attendance_summary(date, date) to authenticated;
grant execute on function public.hr_correct_attendance(uuid, date, text, time, time, uuid, text) to authenticated;
grant execute on function public.hr_save_company(uuid, jsonb) to authenticated;
grant execute on function public.hr_save_building(uuid, jsonb) to authenticated;
grant execute on function public.hr_save_department(uuid, jsonb) to authenticated;
grant execute on function public.hr_delete_department(uuid) to authenticated;
grant execute on function public.hr_save_grade(uuid, text, text, integer) to authenticated;
grant execute on function public.hr_delete_grade(uuid) to authenticated;
grant execute on function public.hr_save_holiday(uuid, date, text, uuid) to authenticated;
grant execute on function public.hr_delete_holiday(uuid) to authenticated;
grant execute on function public.hr_grant_role(uuid, text, uuid, uuid, uuid) to authenticated;
grant execute on function public.hr_revoke_role(uuid) to authenticated;
grant execute on function public.can_post_to(uuid) to authenticated, service_role;
grant execute on function public.hr_post_announcement(text, text, uuid, boolean, timestamptz) to authenticated;
grant execute on function public.hr_update_announcement(uuid, boolean, boolean) to authenticated;
grant execute on function public.hr_delete_announcement(uuid) to authenticated;
grant execute on function public.announcement_stats() to authenticated;
grant execute on function public.hr_import_employees(jsonb, boolean) to authenticated;

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
