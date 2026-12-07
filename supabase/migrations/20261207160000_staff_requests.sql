-- Staff requests (profile changes) in the HR console.
-- 1. Reviews only happen through review_profile_change: HR can no longer
--    update the request rows directly (that would skip validation and
--    let a request be marked approved without being applied).
-- 2. Personal values are kept only while a request is open. After a decision
--    or cancellation the row keeps which fields were asked for, not the values,
--    so bank and ID numbers live only in employee_private.

drop policy if exists pcr_review on public.profile_change_requests;
revoke update on public.profile_change_requests from authenticated;

create or replace function public.profile_change_keys_only(_changes jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, null), '{}'::jsonb) from jsonb_object_keys(_changes) k
$$;

-- HR decision. Errors: not_found, not_allowed, already_decided, note_required, phone_in_use
-- Once decided, the requested values are dropped (approved ones now live in employee_private).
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
    review_note = left(nullif(btrim(coalesce(_note, '')), ''), 500),
    changes = public.profile_change_keys_only(_r.changes)
  where id = _id;

  perform public.notify(_r.employee_id, 'profile_change',
    case when _approve then 'Details updated' else 'Change not approved' end,
    case when _approve then 'HR approved the change to your personal details.'
         else 'HR did not approve your change: ' || btrim(_note) end,
    jsonb_build_object('profile_change_id', _id));
  return jsonb_build_object('ok', true, 'status', case when _approve then 'approved' else 'declined' end);
end $$;

create or replace function public.cancel_profile_change(_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _count integer;
begin
  update public.profile_change_requests set status = 'cancelled', changes = public.profile_change_keys_only(changes)
  where id = _id and employee_id = public.current_employee_id() and status = 'pending';
  get diagnostics _count = row_count;
  return case when _count = 1 then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'error', 'not_allowed') end;
end $$;

-- Clear values from requests already decided.
update public.profile_change_requests set changes = public.profile_change_keys_only(changes)
where status <> 'pending' and exists (select 1 from jsonb_each(changes) e where e.value <> 'null'::jsonb);

revoke all on function public.profile_change_keys_only(jsonb) from public, anon;
grant execute on function public.profile_change_keys_only(jsonb) to authenticated, service_role;
revoke all on function public.review_profile_change(uuid, boolean, text) from public, anon;
grant execute on function public.review_profile_change(uuid, boolean, text) to authenticated;
revoke all on function public.cancel_profile_change(uuid) from public, anon;
grant execute on function public.cancel_profile_change(uuid) to authenticated;

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
