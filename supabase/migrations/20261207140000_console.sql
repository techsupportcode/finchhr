-- HR console: dashboard, create/edit employees, employment status changes.

-- Validates and normalises one personal field. Returns {ok, value} or {ok:false, error}.
create or replace function public.clean_private_field(_key text, _value text)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare _v text := btrim(coalesce(_value, ''));
begin
  if not (_key = any (public.profile_change_fields())) then
    return jsonb_build_object('ok', false, 'error', 'invalid_field');
  end if;
  if _v = '' then
    return jsonb_build_object('ok', true, 'value', null);
  end if;
  if char_length(_v) > 300 then
    return jsonb_build_object('ok', false, 'error', 'invalid_value');
  end if;
  if _key in ('phone_e164', 'next_of_kin_phone', 'emergency_contact_phone') then
    _v := regexp_replace(_v, '[\s\-\(\)]', '', 'g');
    if _v ~ '^0[0-9]{10}$' then _v := '+234' || substr(_v, 2); end if;
    if _v !~ '^\+[1-9][0-9]{7,14}$' then return jsonb_build_object('ok', false, 'error', 'invalid_phone'); end if;
  elsif _key = 'personal_email' and _v !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  elsif _key = 'bank_account_number' and _v !~ '^[0-9]{10}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_bank_account');
  elsif _key = 'date_of_birth' then
    begin
      perform _v::date;
    exception when others then
      return jsonb_build_object('ok', false, 'error', 'invalid_date');
    end;
  end if;
  return jsonb_build_object('ok', true, 'value', _v);
end $$;

-- Can the caller create staff in this company?
create or replace function public.can_hire_into(_company uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments r
    where r.employee_id = public.current_employee_id()
      and (r.role = 'super_admin' or (r.role = 'hr_admin' and (r.company_id is null or r.company_id = _company)))
  )
$$;

-- Create (_id null) or update an employee's work details and personal details in one go.
-- Errors: not_allowed, missing_fields, invalid_field, invalid_value, invalid_phone,
-- invalid_email, invalid_bank_account, invalid_date, staff_id_taken, phone_in_use,
-- department_mismatch, invalid_manager, exited_locked
create or replace function public.hr_save_employee(_id uuid, _work jsonb default '{}', _private jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _allowed text[] := array['staff_id', 'first_name', 'last_name', 'other_names', 'preferred_name', 'work_email',
    'work_phone', 'job_title', 'company_id', 'department_id', 'building_id', 'grade_id', 'line_manager_id',
    'employment_type', 'work_mode', 'roving', 'date_joined', 'gender', 'birthday_month', 'birthday_day'];
  _key text;
  _clean jsonb;
  _priv jsonb := '{}'::jsonb;
  _emp public.employees%rowtype;
  _company uuid;
  _is_new boolean := _id is null;
begin
  _work := coalesce(_work, '{}'::jsonb);
  _private := coalesce(_private, '{}'::jsonb);
  for _key in select jsonb_object_keys(_work) loop
    if not (_key = any (_allowed)) then
      return jsonb_build_object('ok', false, 'error', 'invalid_field', 'field', _key);
    end if;
  end loop;
  for _key in select jsonb_object_keys(_private) loop
    _clean := public.clean_private_field(_key, _private ->> _key);
    if not (_clean ->> 'ok')::boolean then
      return _clean || jsonb_build_object('field', _key);
    end if;
    _priv := _priv || jsonb_build_object(_key, _clean -> 'value');
  end loop;

  if _is_new then
    if coalesce(btrim(_work ->> 'staff_id'), '') = '' or coalesce(btrim(_work ->> 'first_name'), '') = ''
       or coalesce(btrim(_work ->> 'last_name'), '') = '' or coalesce(_work ->> 'company_id', '') = '' then
      return jsonb_build_object('ok', false, 'error', 'missing_fields');
    end if;
    _company := public.try_uuid(_work ->> 'company_id');
    if _company is null or not public.can_hire_into(_company) then
      return jsonb_build_object('ok', false, 'error', 'not_allowed');
    end if;
  else
    select * into _emp from public.employees where id = _id;
    if not found or not public.can_manage_employee(_id) then
      return jsonb_build_object('ok', false, 'error', 'not_allowed');
    end if;
    if _emp.status = 'exited' then
      return jsonb_build_object('ok', false, 'error', 'exited_locked');
    end if;
    _company := coalesce(public.try_uuid(_work ->> 'company_id'), _emp.company_id);
    if _company <> _emp.company_id and not public.can_hire_into(_company) then
      return jsonb_build_object('ok', false, 'error', 'not_allowed');
    end if;
  end if;

  if _work ? 'department_id' and nullif(_work ->> 'department_id', '') is not null and not exists (
    select 1 from public.departments d where d.id = public.try_uuid(_work ->> 'department_id') and d.company_id = _company
  ) then
    return jsonb_build_object('ok', false, 'error', 'department_mismatch');
  end if;
  if _work ? 'line_manager_id' and nullif(_work ->> 'line_manager_id', '') is not null and (
    public.try_uuid(_work ->> 'line_manager_id') is null
    or public.try_uuid(_work ->> 'line_manager_id') = _id
    or not exists (select 1 from public.employees m where m.id = public.try_uuid(_work ->> 'line_manager_id') and m.status <> 'exited')
  ) then
    return jsonb_build_object('ok', false, 'error', 'invalid_manager');
  end if;
  if _priv ? 'phone_e164' and _priv ->> 'phone_e164' is not null and exists (
    select 1 from public.employee_private p where p.phone_e164 = _priv ->> 'phone_e164' and p.employee_id is distinct from _id
  ) then
    return jsonb_build_object('ok', false, 'error', 'phone_in_use');
  end if;

  begin
    if _is_new then
      insert into public.employees (staff_id, first_name, last_name, company_id)
      values (upper(btrim(_work ->> 'staff_id')), btrim(_work ->> 'first_name'), btrim(_work ->> 'last_name'), _company)
      returning id into _id;
    end if;

    update public.employees e set
      staff_id = case when _work ? 'staff_id' then upper(btrim(_work ->> 'staff_id')) else e.staff_id end,
      first_name = case when _work ? 'first_name' then btrim(_work ->> 'first_name') else e.first_name end,
      last_name = case when _work ? 'last_name' then btrim(_work ->> 'last_name') else e.last_name end,
      other_names = case when _work ? 'other_names' then nullif(btrim(_work ->> 'other_names'), '') else e.other_names end,
      preferred_name = case when _work ? 'preferred_name' then nullif(btrim(_work ->> 'preferred_name'), '') else e.preferred_name end,
      work_email = case when _work ? 'work_email' then nullif(lower(btrim(_work ->> 'work_email')), '') else e.work_email end,
      work_phone = case when _work ? 'work_phone' then nullif(btrim(_work ->> 'work_phone'), '') else e.work_phone end,
      job_title = case when _work ? 'job_title' then nullif(btrim(_work ->> 'job_title'), '') else e.job_title end,
      company_id = _company,
      department_id = case when _work ? 'department_id' then public.try_uuid(nullif(_work ->> 'department_id', ''))
                           when _company <> e.company_id then null else e.department_id end,
      building_id = case when _work ? 'building_id' then public.try_uuid(nullif(_work ->> 'building_id', '')) else e.building_id end,
      grade_id = case when _work ? 'grade_id' then public.try_uuid(nullif(_work ->> 'grade_id', '')) else e.grade_id end,
      line_manager_id = case when _work ? 'line_manager_id' then public.try_uuid(nullif(_work ->> 'line_manager_id', '')) else e.line_manager_id end,
      employment_type = case when _work ? 'employment_type' then (_work ->> 'employment_type')::public.employment_type else e.employment_type end,
      work_mode = case when _work ? 'work_mode' then (_work ->> 'work_mode')::public.work_mode else e.work_mode end,
      roving = case when _work ? 'roving' then (_work ->> 'roving')::boolean else e.roving end,
      date_joined = case when _work ? 'date_joined' then nullif(_work ->> 'date_joined', '')::date else e.date_joined end,
      gender = case when _work ? 'gender' then nullif(_work ->> 'gender', '') else e.gender end,
      birthday_month = case when _work ? 'birthday_month' then nullif(_work ->> 'birthday_month', '')::smallint else e.birthday_month end,
      birthday_day = case when _work ? 'birthday_day' then nullif(_work ->> 'birthday_day', '')::smallint else e.birthday_day end
    where e.id = _id;

    if _priv <> '{}'::jsonb then
      insert into public.employee_private (employee_id) values (_id) on conflict (employee_id) do nothing;
      update public.employee_private p set
        phone_e164 = case when _priv ? 'phone_e164' then _priv ->> 'phone_e164' else p.phone_e164 end,
        personal_email = case when _priv ? 'personal_email' then _priv ->> 'personal_email' else p.personal_email end,
        date_of_birth = case when _priv ? 'date_of_birth' then (_priv ->> 'date_of_birth')::date else p.date_of_birth end,
        marital_status = case when _priv ? 'marital_status' then _priv ->> 'marital_status' else p.marital_status end,
        home_address = case when _priv ? 'home_address' then _priv ->> 'home_address' else p.home_address end,
        state_of_origin = case when _priv ? 'state_of_origin' then _priv ->> 'state_of_origin' else p.state_of_origin end,
        next_of_kin_name = case when _priv ? 'next_of_kin_name' then _priv ->> 'next_of_kin_name' else p.next_of_kin_name end,
        next_of_kin_phone = case when _priv ? 'next_of_kin_phone' then _priv ->> 'next_of_kin_phone' else p.next_of_kin_phone end,
        next_of_kin_relationship = case when _priv ? 'next_of_kin_relationship' then _priv ->> 'next_of_kin_relationship' else p.next_of_kin_relationship end,
        emergency_contact_name = case when _priv ? 'emergency_contact_name' then _priv ->> 'emergency_contact_name' else p.emergency_contact_name end,
        emergency_contact_phone = case when _priv ? 'emergency_contact_phone' then _priv ->> 'emergency_contact_phone' else p.emergency_contact_phone end,
        bank_name = case when _priv ? 'bank_name' then _priv ->> 'bank_name' else p.bank_name end,
        bank_account_name = case when _priv ? 'bank_account_name' then _priv ->> 'bank_account_name' else p.bank_account_name end,
        bank_account_number = case when _priv ? 'bank_account_number' then _priv ->> 'bank_account_number' else p.bank_account_number end,
        pension_pfa = case when _priv ? 'pension_pfa' then _priv ->> 'pension_pfa' else p.pension_pfa end,
        pension_rsa_pin = case when _priv ? 'pension_rsa_pin' then _priv ->> 'pension_rsa_pin' else p.pension_rsa_pin end,
        tax_id = case when _priv ? 'tax_id' then _priv ->> 'tax_id' else p.tax_id end,
        nhf_number = case when _priv ? 'nhf_number' then _priv ->> 'nhf_number' else p.nhf_number end
      where p.employee_id = _id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', case when sqlerrm like '%staff_id%' then 'staff_id_taken' else 'phone_in_use' end);
    when invalid_text_representation or check_violation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range then
      return jsonb_build_object('ok', false, 'error', 'invalid_value');
    when foreign_key_violation then
      return jsonb_build_object('ok', false, 'error', 'invalid_value');
  end;

  return jsonb_build_object('ok', true, 'id', _id, 'created', _is_new);
end $$;

-- Exit, reactivate or change status. Exiting also unlinks the phone.
-- Errors: not_allowed, invalid_status, reason_required, no_change
create or replace function public.hr_set_employment_status(_id uuid, _status text, _reason text default null, _date date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _emp public.employees%rowtype;
  _new public.employment_status;
begin
  select * into _emp from public.employees where id = _id;
  if not found or not public.can_manage_employee(_id) or _id = public.current_employee_id() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  begin
    _new := _status::public.employment_status;
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end;
  if _new = _emp.status then return jsonb_build_object('ok', false, 'error', 'no_change'); end if;

  if _new = 'exited' then
    if char_length(btrim(coalesce(_reason, ''))) < 3 then
      return jsonb_build_object('ok', false, 'error', 'reason_required');
    end if;
    update public.employees set status = 'exited', exit_reason = btrim(_reason),
      exit_date = coalesce(_date, (now() at time zone 'Africa/Lagos')::date)
    where id = _id;
    update public.devices set revoked_at = now(), revoked_by = public.current_employee_id(), revoke_reason = 'Exited'
    where employee_id = _id and revoked_at is null;
    update public.leave_requests set status = 'cancelled', cancelled_at = now(), hr_note = 'Cancelled on exit'
    where employee_id = _id and status in ('pending', 'manager_approved') ;
  else
    update public.employees set status = _new, exit_reason = null, exit_date = null where id = _id;
  end if;
  return jsonb_build_object('ok', true, 'status', _new);
end $$;

-- Today at a glance, for everyone the caller is allowed to see.
create or replace function public.dashboard_today()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  _today date := (now() at time zone 'Africa/Lagos')::date;
  _res jsonb;
begin
  if public.current_employee_id() is null then return null; end if;
  with scope as (
    select e.* from public.employees e where e.status <> 'exited' and public.can_view_employee(e.id)
  ),
  att as (
    select a.* from public.attendance a join scope s on s.id = a.employee_id where a.work_date = _today
  ),
  lv as (
    select distinct l.employee_id from public.leave_requests l join scope s on s.id = l.employee_id
    where l.status = 'approved' and _today between l.start_date and l.end_date
  )
  select jsonb_build_object(
    'date', _today,
    'working_day', extract(isodow from _today) < 6 and not exists (select 1 from public.public_holidays h where h.holiday_date = _today and h.company_id is null),
    'headcount', (select count(*) from scope),
    'signed_up', (select count(*) from scope where auth_user_id is not null),
    'clocked_in', (select count(*) from att where check_in_at is not null),
    'on_time', (select count(*) from att where status in ('on_time', 'grace')),
    'late', (select count(*) from att where status = 'late'),
    'remote', (select count(*) from att where status = 'remote'),
    'on_leave', (select count(*) from lv),
    'not_in', (select count(*) from scope s
               where not exists (select 1 from att where att.employee_id = s.id and att.check_in_at is not null)
                 and not exists (select 1 from lv where lv.employee_id = s.id)),
    'new_joiners', (select count(*) from scope where date_joined >= _today - 30),
    'pending_leave_hr', (select count(*) from public.leave_requests r where r.status = 'manager_approved' and public.can_manage_employee(r.employee_id)),
    'pending_leave_manager', (select count(*) from public.leave_requests r join scope s on s.id = r.employee_id where r.status = 'pending'),
    'pending_profile_changes', (select count(*) from public.profile_change_requests p where p.status = 'pending' and public.can_manage_employee(p.employee_id)),
    'failed_attempts', (select count(*) from public.clock_attempts c join scope s on s.id = c.employee_id
                        where (c.attempted_at at time zone 'Africa/Lagos')::date = _today),
    'companies', (
      select coalesce(jsonb_agg(t.x order by t.x ->> 'name'), '[]'::jsonb) from (
        select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'color', c.brand_color,
          'headcount', count(s.id),
          'in', count(a.id) filter (where a.check_in_at is not null),
          'late', count(a.id) filter (where a.status = 'late')) as x
        from public.companies c join scope s on s.company_id = c.id left join att a on a.employee_id = s.id
        group by c.id
      ) t
    ),
    'trend', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', g.d::date,
        'present', (select count(*) from public.attendance a join scope s on s.id = a.employee_id where a.work_date = g.d::date and a.check_in_at is not null),
        'late', (select count(*) from public.attendance a join scope s on s.id = a.employee_id where a.work_date = g.d::date and a.status = 'late')
      ) order by g.d), '[]'::jsonb)
      from generate_series(_today - 13, _today, interval '1 day') g(d)
      where extract(isodow from g.d) < 6
    )
  ) into _res;
  return _res;
end $$;

revoke all on function public.clean_private_field(text, text) from public, anon;
revoke all on function public.can_hire_into(uuid) from public, anon;
revoke all on function public.hr_save_employee(uuid, jsonb, jsonb) from public, anon;
revoke all on function public.hr_set_employment_status(uuid, text, text, date) from public, anon;
revoke all on function public.dashboard_today() from public, anon;
grant execute on function public.clean_private_field(text, text) to authenticated, service_role;
grant execute on function public.can_hire_into(uuid) to authenticated, service_role;
grant execute on function public.hr_save_employee(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.hr_set_employment_status(uuid, text, text, date) to authenticated;
grant execute on function public.dashboard_today() to authenticated;

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
