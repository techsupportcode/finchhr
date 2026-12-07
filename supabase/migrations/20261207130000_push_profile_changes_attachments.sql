-- Stage 1: push delivery, announcement fan-out, profile change requests, leave attachments.

-- ---------------------------------------------------------------------------
-- Server-side settings (service role only). Set per environment, e.g.
--   insert into public.app_config values ('push_sender_url', 'https://<ref>.supabase.co/functions/v1/send-push');
-- ---------------------------------------------------------------------------
create table public.app_config (
  key text primary key,
  value text not null
);
alter table public.app_config enable row level security; -- no policies: service role only
grant all on public.app_config to service_role;

-- ---------------------------------------------------------------------------
-- Push delivery: notifications are queued, then the send-push function drains
-- them. Each insert statement pokes the function once (pg_net, async).
-- ---------------------------------------------------------------------------
alter table public.notifications
  add column push_status text not null default 'pending' check (push_status in ('pending', 'sending', 'sent', 'skipped', 'failed')),
  add column pushed_at timestamptz;
create index notifications_push_pending_idx on public.notifications (created_at) where push_status = 'pending';

create or replace function public.kick_push_sender()
returns trigger language plpgsql security definer set search_path = '' as $$
declare _url text;
begin
  if to_regnamespace('net') is null then
    return null; -- pg_net not installed (local tests)
  end if;
  select value into _url from public.app_config where key = 'push_sender_url';
  if _url is null then
    return null;
  end if;
  perform net.http_post(url := _url, body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb);
  return null;
end $$;
create trigger notifications_kick_push after insert on public.notifications
  for each statement execute function public.kick_push_sender();

-- Announcements notify everyone in scope who has signed in.
create or replace function public.fan_out_announcement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.published_at > now() + interval '1 minute' then
    return new; -- scheduled announcements are sent when they go live (later)
  end if;
  insert into public.notifications (employee_id, kind, title, body, data)
  select e.id, 'announcement', new.title, left(new.body, 180), jsonb_build_object('announcement_id', new.id)
  from public.employees e
  where e.status <> 'exited' and e.auth_user_id is not null
    and (new.company_id is null or e.company_id = new.company_id);
  return new;
end $$;
create trigger announcements_fan_out after insert on public.announcements
  for each row execute function public.fan_out_announcement();

-- Claims a batch for the sender (service role only), so two runs never send twice.
create or replace function public.claim_push_batch(_limit integer default 200)
returns table (id uuid, employee_id uuid, kind text, title text, body text, data jsonb, push_token text)
language sql security definer set search_path = '' as $$
  with picked as (
    select n.id from public.notifications n
    where n.push_status = 'pending' and n.created_at > now() - interval '1 day'
    order by n.created_at
    limit _limit
    for update skip locked
  ),
  claimed as (
    update public.notifications n set push_status = 'sending'
    from picked where n.id = picked.id
    returning n.id, n.employee_id, n.kind, n.title, n.body, n.data
  )
  select c.id, c.employee_id, c.kind, c.title, c.body, c.data, d.push_token
  from claimed c
  left join public.devices d on d.employee_id = c.employee_id and d.revoked_at is null
$$;

create or replace function public.finish_push_batch(_sent uuid[], _skipped uuid[], _failed uuid[], _dead_tokens text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set push_status = 'sent', pushed_at = now() where id = any (_sent);
  update public.notifications set push_status = 'skipped' where id = any (_skipped);
  update public.notifications set push_status = 'failed' where id = any (_failed);
  update public.devices set push_token = null where push_token = any (_dead_tokens);
end $$;

revoke all on function public.kick_push_sender() from public, anon, authenticated;
revoke all on function public.fan_out_announcement() from public, anon, authenticated;
revoke all on function public.claim_push_batch(integer) from public, anon, authenticated;
revoke all on function public.finish_push_batch(uuid[], uuid[], uuid[], text[]) from public, anon, authenticated;
grant execute on function public.claim_push_batch(integer) to service_role;
grant execute on function public.finish_push_batch(uuid[], uuid[], uuid[], text[]) to service_role;

-- ---------------------------------------------------------------------------
-- Profile change requests: staff ask, HR approves, approved values are written
-- to employee_private. Values never go into notifications.
-- ---------------------------------------------------------------------------
drop policy if exists pcr_insert_own on public.profile_change_requests;
revoke insert on public.profile_change_requests from authenticated;

create or replace function public.profile_change_fields()
returns text[] language sql immutable set search_path = '' as $$
  select array[
    'phone_e164', 'personal_email', 'date_of_birth', 'marital_status', 'home_address', 'state_of_origin',
    'next_of_kin_name', 'next_of_kin_phone', 'next_of_kin_relationship',
    'emergency_contact_name', 'emergency_contact_phone',
    'bank_name', 'bank_account_name', 'bank_account_number',
    'pension_pfa', 'pension_rsa_pin', 'tax_id', 'nhf_number'
  ]
$$;

-- Errors: no_employee, no_changes, invalid_field, invalid_value, invalid_phone,
-- invalid_email, invalid_bank_account, invalid_date, pending_exists
create or replace function public.submit_profile_change(_changes jsonb, _note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _me uuid := public.current_employee_id();
  _clean jsonb := '{}'::jsonb;
  _key text;
  _val jsonb;
  _text text;
  _id uuid;
begin
  if _me is null then return jsonb_build_object('ok', false, 'error', 'no_employee'); end if;
  if _changes is null or jsonb_typeof(_changes) <> 'object' or _changes = '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'no_changes');
  end if;
  if exists (select 1 from public.profile_change_requests where employee_id = _me and status = 'pending') then
    return jsonb_build_object('ok', false, 'error', 'pending_exists');
  end if;

  for _key, _val in select * from jsonb_each(_changes) loop
    if not (_key = any (public.profile_change_fields())) then
      return jsonb_build_object('ok', false, 'error', 'invalid_field', 'field', _key);
    end if;
    if jsonb_typeof(_val) <> 'string' then
      return jsonb_build_object('ok', false, 'error', 'invalid_value', 'field', _key);
    end if;
    _text := btrim(_val #>> '{}');
    if _text = '' or char_length(_text) > 300 then
      return jsonb_build_object('ok', false, 'error', 'invalid_value', 'field', _key);
    end if;
    if _key in ('phone_e164', 'next_of_kin_phone', 'emergency_contact_phone') then
      _text := regexp_replace(_text, '[\s\-\(\)]', '', 'g');
      if _text ~ '^0[0-9]{10}$' then _text := '+234' || substr(_text, 2); end if; -- Nigerian local format
      if _text !~ '^\+[1-9][0-9]{7,14}$' then
        return jsonb_build_object('ok', false, 'error', 'invalid_phone', 'field', _key);
      end if;
    elsif _key = 'personal_email' and _text !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      return jsonb_build_object('ok', false, 'error', 'invalid_email', 'field', _key);
    elsif _key = 'bank_account_number' and _text !~ '^[0-9]{10}$' then
      return jsonb_build_object('ok', false, 'error', 'invalid_bank_account', 'field', _key);
    elsif _key = 'date_of_birth' then
      begin
        if _text::date > current_date - interval '15 years' or _text::date < date '1940-01-01' then
          return jsonb_build_object('ok', false, 'error', 'invalid_date', 'field', _key);
        end if;
      exception when others then
        return jsonb_build_object('ok', false, 'error', 'invalid_date', 'field', _key);
      end;
    end if;
    _clean := _clean || jsonb_build_object(_key, _text);
  end loop;

  insert into public.profile_change_requests (employee_id, changes, note)
  values (_me, _clean, nullif(btrim(coalesce(_note, '')), ''))
  returning id into _id;

  perform public.notify(h, 'profile_change', 'Profile change request',
    public.employee_name(_me) || ' asked to update their personal details.', jsonb_build_object('profile_change_id', _id))
  from public.hr_approvers_for(_me) h;

  return jsonb_build_object('ok', true, 'id', _id);
end $$;

create or replace function public.cancel_profile_change(_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _count integer;
begin
  update public.profile_change_requests set status = 'cancelled'
  where id = _id and employee_id = public.current_employee_id() and status = 'pending';
  get diagnostics _count = row_count;
  return case when _count = 1 then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'error', 'not_allowed') end;
end $$;

-- HR decision. Errors: not_found, not_allowed, already_decided, note_required, phone_in_use
create or replace function public.review_profile_change(_id uuid, _approve boolean, _note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _r public.profile_change_requests%rowtype;
  _c jsonb;
begin
  select * into _r from public.profile_change_requests where id = _id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not public.can_manage_employee(_r.employee_id) or _r.employee_id = public.current_employee_id() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if _r.status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'already_decided'); end if;
  if not _approve and char_length(btrim(coalesce(_note, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'note_required');
  end if;

  if _approve then
    _c := _r.changes;
    if _c ? 'phone_e164' and exists (
      select 1 from public.employee_private where phone_e164 = _c ->> 'phone_e164' and employee_id <> _r.employee_id
    ) then
      return jsonb_build_object('ok', false, 'error', 'phone_in_use');
    end if;
    insert into public.employee_private (employee_id) values (_r.employee_id) on conflict (employee_id) do nothing;
    update public.employee_private p set
      phone_e164 = case when _c ? 'phone_e164' then _c ->> 'phone_e164' else p.phone_e164 end,
      personal_email = case when _c ? 'personal_email' then _c ->> 'personal_email' else p.personal_email end,
      date_of_birth = case when _c ? 'date_of_birth' then (_c ->> 'date_of_birth')::date else p.date_of_birth end,
      marital_status = case when _c ? 'marital_status' then _c ->> 'marital_status' else p.marital_status end,
      home_address = case when _c ? 'home_address' then _c ->> 'home_address' else p.home_address end,
      state_of_origin = case when _c ? 'state_of_origin' then _c ->> 'state_of_origin' else p.state_of_origin end,
      next_of_kin_name = case when _c ? 'next_of_kin_name' then _c ->> 'next_of_kin_name' else p.next_of_kin_name end,
      next_of_kin_phone = case when _c ? 'next_of_kin_phone' then _c ->> 'next_of_kin_phone' else p.next_of_kin_phone end,
      next_of_kin_relationship = case when _c ? 'next_of_kin_relationship' then _c ->> 'next_of_kin_relationship' else p.next_of_kin_relationship end,
      emergency_contact_name = case when _c ? 'emergency_contact_name' then _c ->> 'emergency_contact_name' else p.emergency_contact_name end,
      emergency_contact_phone = case when _c ? 'emergency_contact_phone' then _c ->> 'emergency_contact_phone' else p.emergency_contact_phone end,
      bank_name = case when _c ? 'bank_name' then _c ->> 'bank_name' else p.bank_name end,
      bank_account_name = case when _c ? 'bank_account_name' then _c ->> 'bank_account_name' else p.bank_account_name end,
      bank_account_number = case when _c ? 'bank_account_number' then _c ->> 'bank_account_number' else p.bank_account_number end,
      pension_pfa = case when _c ? 'pension_pfa' then _c ->> 'pension_pfa' else p.pension_pfa end,
      pension_rsa_pin = case when _c ? 'pension_rsa_pin' then _c ->> 'pension_rsa_pin' else p.pension_rsa_pin end,
      tax_id = case when _c ? 'tax_id' then _c ->> 'tax_id' else p.tax_id end,
      nhf_number = case when _c ? 'nhf_number' then _c ->> 'nhf_number' else p.nhf_number end
    where p.employee_id = _r.employee_id;
  end if;

  update public.profile_change_requests set
    status = case when _approve then 'approved' else 'declined' end,
    reviewed_by = public.current_employee_id(), reviewed_at = now(),
    review_note = nullif(btrim(coalesce(_note, '')), '')
  where id = _id;

  perform public.notify(_r.employee_id, 'profile_change',
    case when _approve then 'Details updated' else 'Change not approved' end,
    case when _approve then 'HR approved the change to your personal details.'
         else 'HR did not approve your change: ' || btrim(_note) end,
    jsonb_build_object('profile_change_id', _id));
  return jsonb_build_object('ok', true, 'status', case when _approve then 'approved' else 'declined' end);
end $$;

revoke all on function public.profile_change_fields() from public, anon;
revoke all on function public.submit_profile_change(jsonb, text) from public, anon;
revoke all on function public.cancel_profile_change(uuid) from public, anon;
revoke all on function public.review_profile_change(uuid, boolean, text) from public, anon;
grant execute on function public.profile_change_fields() to authenticated, service_role;
grant execute on function public.submit_profile_change(jsonb, text) to authenticated;
grant execute on function public.cancel_profile_change(uuid) to authenticated;
grant execute on function public.review_profile_change(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Leave attachments: private bucket, one folder per employee.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('leave-attachments', 'leave-attachments', false, 10485760,
        array['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

create or replace function public.try_uuid(_v text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return _v::uuid;
exception when others then
  return null;
end $$;
grant execute on function public.try_uuid(text) to authenticated, service_role;

create policy leave_attachments_upload_own on storage.objects for insert to authenticated
  with check (bucket_id = 'leave-attachments'
              and (storage.foldername(name))[1] = public.current_employee_id()::text);
create policy leave_attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'leave-attachments'
         and public.can_view_employee(public.try_uuid((storage.foldername(name))[1])));

-- Sick notes often come after the first day, so they are optional; maternity needs one.
update public.leave_types set requires_attachment = false where code = 'sick';

-- request_leave gains an attachment (replaces the 5-argument version).
drop function public.request_leave(text, date, date, text, uuid);
create or replace function public.request_leave(
  _leave_type text,
  _start date,
  _end date,
  _reason text,
  _relief_employee_id uuid default null,
  _attachment_path text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _emp public.employees%rowtype;
  _type public.leave_types%rowtype;
  _days integer;
  _today date;
  _remaining numeric;
  _id uuid;
  _approver uuid;
  _status public.leave_status := 'pending';
begin
  select * into _emp from public.employees where id = public.current_employee_id();
  if not found then return jsonb_build_object('ok', false, 'error', 'no_employee'); end if;

  select * into _type from public.leave_types where code = _leave_type and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'invalid_type'); end if;
  if _type.gender is not null and _type.gender is distinct from _emp.gender then
    return jsonb_build_object('ok', false, 'error', 'not_eligible');
  end if;

  if _start is null or _end is null or _end < _start then
    return jsonb_build_object('ok', false, 'error', 'invalid_dates');
  end if;
  _today := (now() at time zone (select timezone from public.companies where id = _emp.company_id))::date;
  if _start < _today then return jsonb_build_object('ok', false, 'error', 'past_date'); end if;
  if extract(year from _start) <> extract(year from _end) then
    return jsonb_build_object('ok', false, 'error', 'spans_years');
  end if;
  if char_length(btrim(coalesce(_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;

  if _attachment_path is not null then
    if split_part(_attachment_path, '/', 1) <> _emp.id::text or not exists (
      select 1 from storage.objects o where o.bucket_id = 'leave-attachments' and o.name = _attachment_path
    ) then
      return jsonb_build_object('ok', false, 'error', 'invalid_attachment');
    end if;
  elsif _type.requires_attachment then
    return jsonb_build_object('ok', false, 'error', 'attachment_required');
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

  _approver := coalesce(
    (select m.id from public.employees m where m.id = _emp.line_manager_id and m.status <> 'exited'),
    (select d.head_employee_id from public.departments d
      join public.employees h on h.id = d.head_employee_id and h.status <> 'exited'
      where d.id = _emp.department_id and d.head_employee_id <> _emp.id)
  );
  if _approver is null then _status := 'manager_approved'; end if;

  insert into public.leave_requests (employee_id, leave_type, start_date, end_date, working_days, reason,
    relief_employee_id, attachment_path, status, manager_id, created_by)
  values (_emp.id, _type.code, _start, _end, _days, btrim(_reason), _relief_employee_id, _attachment_path,
    _status, _approver, _emp.id)
  returning id into _id;

  if _approver is not null then
    perform public.notify(_approver, 'leave_request', 'Leave request',
      public.employee_name(_emp.id) || ' requested ' || _days || ' day(s) of ' || lower(_type.name) || ' leave.',
      jsonb_build_object('leave_request_id', _id));
  else
    perform public.notify(h, 'leave_request', 'Leave request for HR',
      public.employee_name(_emp.id) || ' requested ' || _days || ' day(s) of ' || lower(_type.name) || ' leave.',
      jsonb_build_object('leave_request_id', _id))
    from public.hr_approvers_for(_emp.id) h;
  end if;

  return jsonb_build_object('ok', true, 'id', _id, 'working_days', _days, 'status', _status);
end $$;
revoke all on function public.request_leave(text, date, date, text, uuid, text) from public, anon;
grant execute on function public.request_leave(text, date, date, text, uuid, text) to authenticated;

-- Approvers see the attachment path too.
drop function public.my_pending_approvals();
create or replace function public.my_pending_approvals()
returns table (id uuid, employee_id uuid, employee_name text, staff_id text, leave_type text, leave_type_name text,
               start_date date, end_date date, working_days numeric, reason text, status public.leave_status,
               stage text, attachment_path text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.employee_id, public.employee_name(r.employee_id), e.staff_id, r.leave_type, t.name,
         r.start_date, r.end_date, r.working_days, r.reason, r.status,
         case when r.status = 'pending' then 'manager' else 'hr' end, r.attachment_path, r.created_at
  from public.leave_requests r
  join public.employees e on e.id = r.employee_id
  join public.leave_types t on t.code = r.leave_type
  where r.employee_id <> public.current_employee_id() and (
    (r.status = 'pending' and (
      r.manager_id = public.current_employee_id()
      or exists (select 1 from public.departments d where d.id = e.department_id and d.head_employee_id = public.current_employee_id())))
    or (r.status = 'manager_approved' and public.can_manage_employee(r.employee_id))
  )
  order by r.created_at
$$;
revoke all on function public.my_pending_approvals() from public, anon;
grant execute on function public.my_pending_approvals() to authenticated;

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
