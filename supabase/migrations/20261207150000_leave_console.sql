-- HR console: leave approvals, recording leave for staff, balances report,
-- entitlements and leave type defaults.

-- ---------------------------------------------------------------------------
-- Final HR decision. Works at either stage, so HR can decide without waiting
-- for a line manager. HR never decides their own leave.
-- Errors: not_allowed, not_found, already_decided, note_required
-- ---------------------------------------------------------------------------
create or replace function public.hr_decide_leave(_id uuid, _approve boolean, _note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _me uuid := public.current_employee_id();
  _r public.leave_requests%rowtype;
  _type_name text;
  _note_clean text := nullif(btrim(coalesce(_note, '')), '');
begin
  if _me is null then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  select * into _r from public.leave_requests where id = _id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if _r.employee_id = _me or not public.can_manage_employee(_r.employee_id) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if _r.status not in ('pending', 'manager_approved') then
    return jsonb_build_object('ok', false, 'error', 'already_decided', 'status', _r.status);
  end if;
  if _approve is null then return jsonb_build_object('ok', false, 'error', 'invalid_value'); end if;
  if not _approve and char_length(coalesce(_note_clean, '')) < 3 then
    return jsonb_build_object('ok', false, 'error', 'note_required');
  end if;

  update public.leave_requests set
    status = case when _approve then 'approved'::public.leave_status else 'declined'::public.leave_status end,
    hr_decided_by = _me, hr_decided_at = now(), hr_note = left(_note_clean, 500)
  where id = _id;

  select name into _type_name from public.leave_types where code = _r.leave_type;
  perform public.notify(_r.employee_id, 'leave_update',
    case when _approve then 'Leave approved' else 'Leave declined' end,
    case when _approve
      then 'Your ' || lower(_type_name) || ' leave (' || to_char(_r.start_date, 'DD Mon') || ' to ' || to_char(_r.end_date, 'DD Mon') || ') is approved.'
      else 'Your ' || lower(_type_name) || ' leave was declined by HR: ' || _note_clean end,
    jsonb_build_object('leave_request_id', _id));

  return jsonb_build_object('ok', true, 'status', case when _approve then 'approved' else 'declined' end);
end $$;

-- ---------------------------------------------------------------------------
-- HR records leave for someone (approved straight away). Can be back-dated.
-- Same checks as a staff request otherwise.
-- Errors: not_allowed, exited_locked, invalid_type, not_eligible, invalid_dates,
-- spans_years, reason_required, no_working_days, overlap, insufficient_balance
-- ---------------------------------------------------------------------------
create or replace function public.hr_record_leave(_employee uuid, _leave_type text, _start date, _end date, _reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _me uuid := public.current_employee_id();
  _emp public.employees%rowtype;
  _type public.leave_types%rowtype;
  _days integer;
  _remaining numeric;
  _id uuid;
begin
  if _me is null or _employee is null or _employee = _me or not public.can_manage_employee(_employee) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  select * into _emp from public.employees where id = _employee;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if _emp.status = 'exited' then return jsonb_build_object('ok', false, 'error', 'exited_locked'); end if;

  select * into _type from public.leave_types where code = _leave_type and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'invalid_type'); end if;
  if _type.gender is not null and _type.gender is distinct from _emp.gender then
    return jsonb_build_object('ok', false, 'error', 'not_eligible');
  end if;
  if _start is null or _end is null or _end < _start then
    return jsonb_build_object('ok', false, 'error', 'invalid_dates');
  end if;
  if extract(year from _start) <> extract(year from _end) then
    return jsonb_build_object('ok', false, 'error', 'spans_years');
  end if;
  if char_length(btrim(coalesce(_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;

  _days := public.working_days_between(_emp.company_id, _start, _end);
  if _days = 0 then return jsonb_build_object('ok', false, 'error', 'no_working_days'); end if;

  if exists (
    select 1 from public.leave_requests r
    where r.employee_id = _emp.id and r.status in ('pending', 'manager_approved', 'approved')
      and daterange(r.start_date, r.end_date, '[]') && daterange(_start, _end, '[]')
  ) then
    return jsonb_build_object('ok', false, 'error', 'overlap');
  end if;

  if _type.counts_balance then
    select b.remaining into _remaining from public.leave_balances(_emp.id, extract(year from _start)::integer) b
    where b.leave_type = _type.code;
    if coalesce(_remaining, 0) < _days then
      return jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'remaining', coalesce(_remaining, 0), 'requested', _days);
    end if;
  end if;

  insert into public.leave_requests (employee_id, leave_type, start_date, end_date, working_days, reason,
    status, hr_decided_by, hr_decided_at, hr_note, created_by)
  values (_emp.id, _type.code, _start, _end, _days, left(btrim(_reason), 1000),
    'approved', _me, now(), 'Recorded by HR', _me)
  returning id into _id;

  perform public.notify(_emp.id, 'leave_update', 'Leave recorded',
    'HR recorded ' || _days || ' day(s) of ' || lower(_type.name) || ' leave for you ('
      || to_char(_start, 'DD Mon') || ' to ' || to_char(_end, 'DD Mon') || ').',
    jsonb_build_object('leave_request_id', _id));

  return jsonb_build_object('ok', true, 'id', _id, 'working_days', _days);
end $$;

-- ---------------------------------------------------------------------------
-- Balances for everyone the caller can see, one row per person per leave type.
-- ---------------------------------------------------------------------------
create or replace function public.hr_leave_balances(_year integer default null, _company uuid default null)
returns table (employee_id uuid, leave_type text, entitled numeric, overridden boolean,
               taken numeric, pending numeric, remaining numeric)
language sql stable security definer set search_path = '' as $$
  with y as (
    select coalesce(_year, extract(year from (now() at time zone 'Africa/Lagos'))::integer) as v
  ),
  people as (
    select e.id, e.company_id, e.gender from public.employees e
    where e.status <> 'exited' and (_company is null or e.company_id = _company)
      and public.can_view_employee(e.id)
  ),
  used as (
    select r.employee_id, r.leave_type,
      sum(r.working_days) filter (where r.status = 'approved') as taken,
      sum(r.working_days) filter (where r.status in ('pending', 'manager_approved')) as pending
    from public.leave_requests r, y
    where extract(year from r.start_date) = y.v and r.employee_id in (select id from people)
    group by 1, 2
  )
  select p.id, t.code,
    coalesce(ov.days, co.days, gr.days, t.default_days) as entitled,
    ov.days is not null as overridden,
    coalesce(u.taken, 0), coalesce(u.pending, 0),
    coalesce(ov.days, co.days, gr.days, t.default_days) - coalesce(u.taken, 0) - coalesce(u.pending, 0)
  from people p
  cross join y
  join public.leave_types t on t.active and (t.gender is null or t.gender = p.gender)
  left join public.leave_entitlements ov on ov.employee_id = p.id and ov.leave_type = t.code and ov.year = y.v
  left join public.leave_entitlements co on co.company_id = p.company_id and co.employee_id is null and co.leave_type = t.code and co.year = y.v
  left join public.leave_entitlements gr on gr.company_id is null and gr.employee_id is null and gr.leave_type = t.code and gr.year = y.v
  left join used u on u.employee_id = p.id and u.leave_type = t.code
$$;

-- ---------------------------------------------------------------------------
-- Set (or clear, with _days null) a company's or a person's entitlement for a year.
-- Errors: not_allowed, invalid_scope, invalid_type, invalid_value
-- ---------------------------------------------------------------------------
create or replace function public.hr_set_entitlement(_leave_type text, _year integer, _days numeric,
  _company uuid default null, _employee uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if public.current_employee_id() is null then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if (_company is null) = (_employee is null) then return jsonb_build_object('ok', false, 'error', 'invalid_scope'); end if;
  if not exists (select 1 from public.leave_types where code = _leave_type) then
    return jsonb_build_object('ok', false, 'error', 'invalid_type');
  end if;
  if _year is null or _year not between 2020 and 2100 or (_days is not null and (_days < 0 or _days > 366)) then
    return jsonb_build_object('ok', false, 'error', 'invalid_value');
  end if;
  if _employee is not null then
    if not public.can_manage_employee(_employee) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  elsif not public.can_hire_into(_company) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;

  if _days is null then
    delete from public.leave_entitlements e
    where e.leave_type = _leave_type and e.year = _year
      and e.company_id is not distinct from (case when _employee is null then _company end)
      and e.employee_id is not distinct from _employee;
  else
    update public.leave_entitlements e set days = round(_days * 2) / 2
    where e.leave_type = _leave_type and e.year = _year
      and e.company_id is not distinct from (case when _employee is null then _company end)
      and e.employee_id is not distinct from _employee;
    if not found then
      insert into public.leave_entitlements (leave_type, year, days, company_id, employee_id)
      values (_leave_type, _year, round(_days * 2) / 2, case when _employee is null then _company end, _employee);
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Group-wide default days for a leave type (group HR only).
-- Errors: not_allowed, invalid_type, invalid_value
-- ---------------------------------------------------------------------------
create or replace function public.hr_set_leave_default(_leave_type text, _days numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_group_hr() then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if _days is null or _days < 0 or _days > 366 then return jsonb_build_object('ok', false, 'error', 'invalid_value'); end if;
  update public.leave_types set default_days = round(_days * 2) / 2 where code = _leave_type;
  if not found then return jsonb_build_object('ok', false, 'error', 'invalid_type'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Leave type defaults are configuration HR changes; keep a trail. Leave types
-- are keyed by code, so the audit trigger falls back to it for the entity id.
create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  _before jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  _after jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  _id text := coalesce(_after ->> 'id', _before ->> 'id', _after ->> 'employee_id', _before ->> 'employee_id',
                       _after ->> 'code', _before ->> 'code');
begin
  -- Never copy secrets or bank numbers into the audit trail.
  _before := _before - 'code_hash' - 'bank_account_number' - 'push_token';
  _after := _after - 'code_hash' - 'bank_account_number' - 'push_token';
  if tg_op = 'UPDATE' and _before = _after then
    return new;
  end if;
  insert into public.audit_log (actor_auth_id, actor_employee_id, action, entity, entity_id, before, after)
  values (auth.uid(), public.current_employee_id(), lower(tg_op), tg_table_name, _id, _before, _after);
  return coalesce(new, old);
end $fn$;

create trigger audit_leave_types after insert or update or delete on public.leave_types
  for each row execute function public.audit_row_change();

revoke all on function public.hr_decide_leave(uuid, boolean, text) from public, anon;
revoke all on function public.hr_record_leave(uuid, text, date, date, text) from public, anon;
revoke all on function public.hr_leave_balances(integer, uuid) from public, anon;
revoke all on function public.hr_set_entitlement(text, integer, numeric, uuid, uuid) from public, anon;
revoke all on function public.hr_set_leave_default(text, numeric) from public, anon;
grant execute on function public.hr_decide_leave(uuid, boolean, text) to authenticated;
grant execute on function public.hr_record_leave(uuid, text, date, date, text) to authenticated;
grant execute on function public.hr_leave_balances(integer, uuid) to authenticated;
grant execute on function public.hr_set_entitlement(text, integer, numeric, uuid, uuid) to authenticated;
grant execute on function public.hr_set_leave_default(text, numeric) to authenticated;

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
