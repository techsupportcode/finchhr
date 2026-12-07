-- Device management RPCs and reference data.

-- HR resets a staff member's phone so they can sign in on a new one.
create or replace function public.reset_device(_employee_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _count integer;
begin
  if not public.can_manage_employee(_employee_id) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if char_length(btrim(coalesce(_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;
  update public.devices set revoked_at = now(), revoked_by = public.current_employee_id(), revoke_reason = btrim(_reason)
  where employee_id = _employee_id and revoked_at is null;
  get diagnostics _count = row_count;
  perform public.notify(_employee_id, 'device_reset', 'Phone reset',
    'HR reset your registered phone. Sign in again on your new phone.', '{}');
  return jsonb_build_object('ok', true, 'revoked', _count);
end $$;

-- The app reports its push token and version for the bound device.
create or replace function public.register_device_info(_device_id text, _push_token text, _app_version text, _os_version text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _count integer;
begin
  update public.devices set
    push_token = coalesce(nullif(_push_token, ''), push_token),
    app_version = coalesce(nullif(_app_version, ''), app_version),
    os_version = coalesce(nullif(_os_version, ''), os_version),
    last_seen_at = now()
  where employee_id = public.current_employee_id() and device_id = _device_id and revoked_at is null;
  get diagnostics _count = row_count;
  return jsonb_build_object('ok', _count = 1, 'error', case when _count = 0 then 'device_not_registered' end);
end $$;

-- Everything the app needs about the signed-in person in one call.
create or replace function public.my_profile()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'staff_id', e.staff_id, 'first_name', e.first_name, 'last_name', e.last_name,
    'preferred_name', e.preferred_name, 'job_title', e.job_title, 'work_email', e.work_email,
    'work_mode', e.work_mode, 'roving', e.roving, 'status', e.status, 'date_joined', e.date_joined,
    'photo_path', e.photo_path, 'gender', e.gender,
    'company', jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'color', c.brand_color),
    'department', d.name,
    'building', b.name,
    'grade', g.name,
    'line_manager', case when m.id is null then null else jsonb_build_object('id', m.id, 'name', public.employee_name(m.id), 'job_title', m.job_title) end,
    'roles', coalesce((select jsonb_agg(distinct r.role) from public.role_assignments r where r.employee_id = e.id), '[]'::jsonb),
    'is_manager', exists (select 1 from public.employees x where x.line_manager_id = e.id and x.status <> 'exited')
                  or exists (select 1 from public.departments x where x.head_employee_id = e.id)
  )
  from public.employees e
  join public.companies c on c.id = e.company_id
  left join public.departments d on d.id = e.department_id
  left join public.buildings b on b.id = e.building_id
  left join public.grades g on g.id = e.grade_id
  left join public.employees m on m.id = e.line_manager_id
  where e.id = public.current_employee_id()
$$;

revoke all on function public.reset_device(uuid, text) from public, anon;
revoke all on function public.register_device_info(text, text, text, text) from public, anon;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.reset_device(uuid, text) to authenticated;
grant execute on function public.register_device_info(text, text, text, text) to authenticated;
grant execute on function public.my_profile() to authenticated;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------
insert into public.companies (code, name, kind, brand_color) values
  ('FGH', 'Finchglow Holdings', 'group', '#0B7FC1'),
  ('FGT', 'Finchglow Travels', 'subsidiary', '#E2862F'),
  ('FCM', 'FCM Nigeria', 'subsidiary', '#3BAA5C'),
  ('FHL', 'Finchglow Holidays', 'subsidiary', '#14A3A3'),
  ('TVD', 'Travelden', 'subsidiary', '#C2408F'),
  ('LAA', 'Lagos Aviation Academy', 'subsidiary', '#6A4FC9'),
  ('FGB', 'Finchglobal', 'subsidiary', '#2F6FD0'),
  ('PRY', 'PRYSM Facilities', 'affiliate', '#D0473C')
on conflict (code) do nothing;

-- Coordinates come from FinchTrack's buildings at import time.
insert into public.buildings (name, code) values
  ('Aviation House', 'AVH'),
  ('LAA Building', 'LAA'),
  ('Saka', 'SAK'),
  ('Ademola', 'ADM'),
  ('Apapa', 'APP')
on conflict (code) do nothing;

insert into public.grades (code, name, level) values
  ('G1', 'Executive', 1), ('G2', 'Senior Management', 2), ('G3', 'Manager', 3),
  ('G4', 'Senior Officer', 4), ('G5', 'Officer', 5), ('G6', 'Associate', 6), ('G7', 'Graduate Trainee', 7)
on conflict (code) do nothing;

insert into public.leave_types (code, name, default_days, paid, counts_balance, requires_attachment, gender, sort) values
  ('annual', 'Annual', 20, true, true, false, null, 10),
  ('sick', 'Sick', 10, true, true, true, null, 20),
  ('compassionate', 'Compassionate', 5, true, true, false, null, 30),
  ('study', 'Study', 10, true, true, false, null, 40),
  ('paternity', 'Paternity', 10, true, true, false, 'male', 50),
  ('maternity', 'Maternity', 84, true, true, true, 'female', 60),
  ('unpaid', 'Unpaid', 0, false, false, false, null, 90)
on conflict (code) do nothing;

-- Nigerian public holidays. Islamic dates are estimates until the FG confirms them.
insert into public.public_holidays (holiday_date, name) values
  ('2026-01-01', 'New Year''s Day'),
  ('2026-03-20', 'Eid al-Fitr'),
  ('2026-03-23', 'Eid al-Fitr holiday'),
  ('2026-04-03', 'Good Friday'),
  ('2026-04-06', 'Easter Monday'),
  ('2026-05-01', 'Workers'' Day'),
  ('2026-05-27', 'Eid al-Adha'),
  ('2026-05-28', 'Eid al-Adha holiday'),
  ('2026-06-12', 'Democracy Day'),
  ('2026-08-26', 'Eid al-Mawlid'),
  ('2026-10-01', 'Independence Day'),
  ('2026-12-25', 'Christmas Day'),
  ('2026-12-28', 'Boxing Day (observed)'),
  ('2027-01-01', 'New Year''s Day'),
  ('2027-03-10', 'Eid al-Fitr'),
  ('2027-03-26', 'Good Friday'),
  ('2027-03-29', 'Easter Monday'),
  ('2027-05-03', 'Workers'' Day (observed)'),
  ('2027-05-17', 'Eid al-Adha'),
  ('2027-06-14', 'Democracy Day (observed)'),
  ('2027-10-01', 'Independence Day'),
  ('2027-12-27', 'Christmas Day (observed)'),
  ('2027-12-28', 'Boxing Day (observed)')
on conflict do nothing;

-- Anonymous callers get nothing (Supabase default privileges would otherwise grant it).
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
