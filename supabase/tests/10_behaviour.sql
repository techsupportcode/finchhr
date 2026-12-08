-- Behaviour tests for FinchHR RPCs and RLS. Runs on the shim + migrations.
-- Every assertion raises on failure; the script stops at the first one.
\set ON_ERROR_STOP 1
\pset tuples_only on

create or replace function pg_temp.assert(_ok boolean, _msg text) returns void language plpgsql as $$
begin
  if not coalesce(_ok, false) then raise exception 'ASSERT FAILED: %', _msg; end if;
end $$;

-- ---------- fixtures (as postgres) ----------
-- Open the clock-in window all day so tests don't depend on the time they run.
update public.companies set check_in_from = '00:00', check_in_until = '23:59', shift_start = '00:00', shift_end = '23:59';
update public.buildings set latitude = 6.5965, longitude = 3.3421 where code = 'AVH';
update public.buildings set latitude = 6.6018, longitude = 3.3515 where code = 'LAA';

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'hr@test'),
  ('00000000-0000-0000-0000-0000000000a2', 'mgr@test'),
  ('00000000-0000-0000-0000-0000000000a3', 'staff@test'),
  ('00000000-0000-0000-0000-0000000000a4', 'other@test'),
  ('00000000-0000-0000-0000-0000000000a5', 'remote@test');

insert into public.employees (id, staff_id, first_name, last_name, company_id, building_id, gender, auth_user_id, work_mode)
select v.id::uuid, v.sid, v.fn, 'Test', (select id from public.companies where code = 'FGH'),
       (select id from public.buildings where code = 'AVH'), v.g, v.uid::uuid, v.mode::public.work_mode
from (values
  ('10000000-0000-0000-0000-0000000000e1', 'FGL001', 'Hana', 'female', '00000000-0000-0000-0000-0000000000a1', 'onsite'),
  ('10000000-0000-0000-0000-0000000000e2', 'FGL002', 'Musa', 'male',   '00000000-0000-0000-0000-0000000000a2', 'onsite'),
  ('10000000-0000-0000-0000-0000000000e3', 'FGL003', 'Sade', 'female', '00000000-0000-0000-0000-0000000000a3', 'onsite'),
  ('10000000-0000-0000-0000-0000000000e4', 'FGL004', 'Obi',  'male',   '00000000-0000-0000-0000-0000000000a4', 'onsite'),
  ('10000000-0000-0000-0000-0000000000e5', 'FGL005', 'Rita', 'female', '00000000-0000-0000-0000-0000000000a5', 'remote')
) v(id, sid, fn, g, uid, mode);
update public.employees set line_manager_id = '10000000-0000-0000-0000-0000000000e2' where staff_id = 'FGL003';
insert into public.role_assignments (employee_id, role) values ('10000000-0000-0000-0000-0000000000e1', 'hr_admin');
insert into public.employee_private (employee_id, phone_e164, bank_account_number) values
  ('10000000-0000-0000-0000-0000000000e3', '+2348030000003', '0123456789');
insert into public.devices (employee_id, device_id, platform) values
  ('10000000-0000-0000-0000-0000000000e3', 'device-sade-000000001', 'ios'),
  ('10000000-0000-0000-0000-0000000000e5', 'device-rita-000000001', 'android');

-- ---------- RLS: staff ----------
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert(public.current_employee_id() = '10000000-0000-0000-0000-0000000000e3', 'staff identity');
select pg_temp.assert((select count(*) from public.employees) = 5, 'directory visible to staff');
select pg_temp.assert((select count(*) from public.employee_private) = 1, 'staff sees only own private row');
do $$ begin
  begin
    perform 1 from public.otp_challenges;
    raise exception 'ASSERT FAILED: otp table readable';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.assert((select count(*) from public.role_assignments) = 0, 'staff cannot list others roles');
commit;
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
  begin
    update public.employees set job_title = 'hacked' where staff_id = 'FGL004';
    raise exception 'ASSERT FAILED: staff edited another employee';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.assert((select job_title from public.employees where staff_id = 'FGL004') is null, 'staff cannot edit others');

-- Staff cannot insert attendance directly
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
  begin
    insert into public.attendance (employee_id, company_id, work_date, status)
    values ('10000000-0000-0000-0000-0000000000e3', (select company_id from public.employees where staff_id = 'FGL003'), current_date, 'on_time');
    raise exception 'ASSERT FAILED: direct attendance insert allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- Clock in ----------
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.clock_in(6.5965, 3.3421, 10, 'wrong-device-0000000', false, null) ->> 'error') = 'device_not_registered', 'unbound device rejected');
select pg_temp.assert((public.clock_in(6.5965, 3.3421, 10, 'device-sade-000000001', true, null) ->> 'error') = 'mock_location', 'mock rejected');
select pg_temp.assert((public.clock_in(6.6500, 3.4000, 10, 'device-sade-000000001', false, null) ->> 'error') = 'outside_geofence', 'outside fence rejected');
-- At LAA (not her building) without a reason
select pg_temp.assert((public.clock_in(6.6018, 3.3515, 10, 'device-sade-000000001', false, null) ->> 'error') = 'reason_required', 'different building needs reason');
-- At her building
select pg_temp.assert((public.clock_in(6.5966, 3.3422, 10, 'device-sade-000000001', false, null) ->> 'ok')::boolean, 'clock in ok');
select pg_temp.assert((public.clock_in(6.5966, 3.3422, 10, 'device-sade-000000001', false, null) ->> 'error') = 'already_in', 'double clock-in blocked');
select pg_temp.assert((public.my_today() -> 'attendance' ->> 'building') = 'Aviation House', 'my_today shows building');
select pg_temp.assert((public.clock_out(6.5966, 3.3422, 10, 'device-sade-000000001', false, null) ->> 'error') = 'early_reason_required', 'early clock-out needs reason');
select pg_temp.assert((public.clock_out(6.5966, 3.3422, 10, 'device-sade-000000001', false, 'Doctor appointment') ->> 'ok')::boolean, 'clock out ok');
select pg_temp.assert((public.clock_out(6.5966, 3.3422, 10, 'device-sade-000000001', false, null) ->> 'error') = 'already_out', 'double clock-out blocked');
commit;

select pg_temp.assert((select count(*) from public.clock_attempts where employee_id = '10000000-0000-0000-0000-0000000000e3') = 3, 'failed attempts logged');
select pg_temp.assert((select nearest_building_id is not null from public.clock_attempts where error = 'outside_geofence' limit 1), 'nearest building recorded');

-- Remote staff: no geofence
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select pg_temp.assert((public.clock_in(9.07, 7.49, 30, 'device-rita-000000001', false, null) ->> 'mode') = 'remote', 'remote start work anywhere');
commit;

-- Lateness: shift starts at 00:00 with 15 min grace, so any time after 00:15 is late
select pg_temp.assert(
  (select status from public.attendance where employee_id = '10000000-0000-0000-0000-0000000000e3')
  = case when (now() at time zone 'Africa/Lagos')::time > '00:15' then 'late'::public.attendance_status
         when (now() at time zone 'Africa/Lagos')::time > '00:00' then 'grace'::public.attendance_status
         else 'on_time'::public.attendance_status end, 'lateness computed');

-- ---------- Leave ----------
-- Use dates far enough ahead to be future, same year, on weekdays.
create temp table t_dates as
select min(d)::date as d1, (min(d) + interval '2 day')::date as d3
from generate_series((now() at time zone 'Africa/Lagos')::date + 1,
                     date_trunc('year', (now() at time zone 'Africa/Lagos'))::date + interval '1 year' - interval '7 day', interval '1 day') g(d)
where extract(isodow from d) = 1
  and not exists (select 1 from public.public_holidays h where h.holiday_date between d::date and (d + interval '2 day')::date);
grant select on t_dates to authenticated;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.request_leave('paternity', (select d1 from t_dates), (select d3 from t_dates), 'Baby') ->> 'error') = 'not_eligible', 'gender restriction');
select pg_temp.assert((public.request_leave('annual', (select d1 from t_dates), (select d3 from t_dates), 'x') ->> 'error') = 'reason_required', 'reason needed');
select pg_temp.assert((public.request_leave('annual', (select d1 from t_dates), (select d3 from t_dates), 'Family trip') ->> 'working_days')::int = 3, 'three working days');
select pg_temp.assert((public.request_leave('annual', (select d1 from t_dates), (select d1 from t_dates), 'Again') ->> 'error') = 'overlap', 'overlap blocked');
select pg_temp.assert((select remaining from public.leave_balances() where leave_type = 'annual') = 17, 'pending days reserved');
select pg_temp.assert((select count(*) from public.leave_balances() where leave_type = 'paternity') = 0, 'paternity hidden for female staff');
commit;

-- Manager sees it and recommends; staff cannot approve their own
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.assert((select count(*) from public.my_pending_approvals()) = 1, 'manager sees request');
select pg_temp.assert((select count(*) from public.team_today()) = 1, 'manager sees team');
select pg_temp.assert((select count(*) from public.attendance) = 1, 'manager reads report attendance');
select pg_temp.assert((public.decide_leave((select id from public.leave_requests limit 1), true, null) ->> 'status') = 'manager_approved', 'manager recommends');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.assert((select count(*) from public.leave_requests) = 0, 'unrelated staff cannot see leave');
select pg_temp.assert((public.decide_leave((select id from public.leave_requests limit 1), true, null) ->> 'error') is not null, 'unrelated staff cannot decide');
commit;

-- HR final approval
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((select count(*) from public.my_pending_approvals()) = 1, 'HR sees request at HR stage');
select pg_temp.assert((public.decide_leave((select id from public.leave_requests limit 1), true, 'Enjoy') ->> 'status') = 'approved', 'HR approves');
select pg_temp.assert((select count(*) from public.employee_private) = 1, 'HR reads private data');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((select taken from public.leave_balances() where leave_type = 'annual') = 3, 'approved days taken');
select pg_temp.assert((select count(*) from public.notifications) >= 2, 'staff notified');
select pg_temp.assert((public.cancel_leave((select id from public.leave_requests limit 1)) ->> 'error') = 'not_allowed', 'staff cannot cancel approved leave');
commit;

-- Exited staff are locked out
update public.employees set status = 'exited', exit_reason = 'Resigned' where staff_id = 'FGL004';
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.assert(public.current_employee_id() is null, 'exited identity null');
select pg_temp.assert((select count(*) from public.employees) = 0, 'exited sees nothing');
commit;

-- HR resets a device
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.reset_device('10000000-0000-0000-0000-0000000000e3', 'New phone') ->> 'revoked')::int = 1, 'device reset');
commit;

-- Audit trail captured without bank numbers
select pg_temp.assert((select count(*) from public.audit_log where entity = 'devices' and action = 'update') = 1, 'device reset audited');
select pg_temp.assert((select count(*) from public.audit_log where after ? 'bank_account_number' or before ? 'bank_account_number') = 0, 'bank numbers kept out of audit');

-- Anonymous gets nothing
begin;
set local role anon;
do $$ begin
  begin
    perform 1 from public.employees;
    raise exception 'ASSERT FAILED: anon can read employees';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;


-- ---------- Stage 1: push queue ----------
select pg_temp.assert((select count(*) from public.notifications where push_status = 'pending') > 0, 'new notifications queue for push');
update public.devices set push_token = 'ExponentPushToken[test-sade]' where employee_id = '10000000-0000-0000-0000-0000000000e5';
begin;
set local role service_role;
create temp table t_batch on commit drop as select * from public.claim_push_batch(500);
select pg_temp.assert((select count(*) from t_batch) > 0, 'batch claimed');
select pg_temp.assert((select count(*) from public.notifications where push_status = 'pending') = 0, 'claimed rows leave pending');
select public.finish_push_batch(
  array(select id from t_batch where push_token is not null), array(select id from t_batch where push_token is null),
  '{}', array['ExponentPushToken[test-sade]']);
commit;
select pg_temp.assert((select count(*) from public.notifications where push_status = 'sending') = 0, 'batch finished');
select pg_temp.assert((select push_token from public.devices where employee_id = '10000000-0000-0000-0000-0000000000e5' and revoked_at is null) is null, 'dead push token cleared');
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
  begin
    perform public.claim_push_batch(10);
    raise exception 'ASSERT FAILED: staff can claim push batch';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- Stage 1: announcement fan-out ----------
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.hr_post_announcement('Office closes early Friday', 'We close at 2pm for the end-of-year party.') ->> 'ok')::boolean, 'HR posts an announcement');
commit;
select pg_temp.assert((select count(*) from public.notifications where kind = 'announcement')
  = (select count(*) from public.employees where status <> 'exited' and auth_user_id is not null), 'announcement reaches every signed-in employee');

-- ---------- Stage 1: profile change requests ----------
create temp table t_pcr (id uuid);
grant select, insert on t_pcr to authenticated;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.submit_profile_change('{"salary":"1"}') ->> 'error') = 'invalid_field', 'unknown field rejected');
select pg_temp.assert((public.submit_profile_change('{"phone_e164":"12345"}') ->> 'error') = 'invalid_phone', 'bad phone rejected');
select pg_temp.assert((public.submit_profile_change('{"bank_account_number":"12AB"}') ->> 'error') = 'invalid_bank_account', 'bad account rejected');
select pg_temp.assert((public.submit_profile_change('{"next_of_kin_name":"Bola Test","next_of_kin_phone":"0803 111 2222","bank_account_number":"9876543210"}') ->> 'ok')::boolean, 'change submitted');
select pg_temp.assert((select changes ->> 'next_of_kin_phone' from public.profile_change_requests limit 1) = '+2348031112222', 'local phone normalised');
insert into pg_temp.t_pcr select id from public.profile_change_requests limit 1;
select pg_temp.assert((public.submit_profile_change('{"tax_id":"123"}') ->> 'error') = 'pending_exists', 'one pending request at a time');
select pg_temp.assert((public.review_profile_change((select id from public.profile_change_requests limit 1), true) ->> 'error') = 'not_allowed', 'staff cannot approve own change');
commit;
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
  begin
    insert into public.profile_change_requests (employee_id, changes) values ('10000000-0000-0000-0000-0000000000e3', '{"tax_id":"x"}');
    raise exception 'ASSERT FAILED: direct change insert allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.assert((select count(*) from public.notifications where kind = 'profile_change' and body ~ '[0-9]{6}') = 0, 'no personal values in notifications');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.assert((select count(*) from public.profile_change_requests) = 0, 'manager cannot see report''s private changes');
select pg_temp.assert((public.review_profile_change((select id from pg_temp.t_pcr), true) ->> 'error') = 'not_allowed', 'manager cannot approve profile change');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.review_profile_change((select id from public.profile_change_requests limit 1), false) ->> 'error') = 'note_required', 'decline needs a note');
select pg_temp.assert((public.review_profile_change((select id from public.profile_change_requests limit 1), true) ->> 'status') = 'approved', 'HR approves change');
select pg_temp.assert((select next_of_kin_name from public.employee_private where employee_id = '10000000-0000-0000-0000-0000000000e3') = 'Bola Test', 'change applied');
select pg_temp.assert((select bank_account_number from public.employee_private where employee_id = '10000000-0000-0000-0000-0000000000e3') = '9876543210', 'bank change applied');
select pg_temp.assert((select changes ? 'bank_account_number' and changes ->> 'bank_account_number' is null from public.profile_change_requests where id = (select id from pg_temp.t_pcr)), 'decided request keeps field names, not values');
commit;
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  begin
    update public.profile_change_requests set status = 'pending';
    raise exception 'ASSERT FAILED: HR can edit change requests directly';
  exception when insufficient_privilege then null;
  end;
end $$;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.cancel_profile_change((public.submit_profile_change('{"tax_id":"TIN-778899"}') ->> 'id')::uuid) ->> 'ok')::boolean, 'staff cancels own change');
select pg_temp.assert((select count(*) from public.profile_change_requests where changes ->> 'tax_id' = 'TIN-778899') = 0, 'cancelled request drops values');
commit;
select pg_temp.assert((select count(*) from public.audit_log where entity = 'employee_private' and (after ? 'bank_account_number' or before ? 'bank_account_number')) = 0, 'bank numbers still kept out of audit');

-- ---------- Stage 1: leave attachments ----------
insert into storage.buckets (id, name) values ('leave-attachments', 'leave-attachments') on conflict do nothing;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into storage.objects (bucket_id, name) values ('leave-attachments', '10000000-0000-0000-0000-0000000000e3/note.pdf');
commit;
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
  begin
    insert into storage.objects (bucket_id, name) values ('leave-attachments', '10000000-0000-0000-0000-0000000000e2/fake.pdf');
    raise exception 'ASSERT FAILED: upload into someone else''s folder allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.request_leave('maternity', (select d1 + 7 from t_dates), (select d3 + 7 from t_dates), 'Baby due') ->> 'error') = 'attachment_required', 'maternity needs a document');
select pg_temp.assert((public.request_leave('maternity', (select d1 + 7 from t_dates), (select d3 + 7 from t_dates), 'Baby due', null, '10000000-0000-0000-0000-0000000000e3/missing.pdf') ->> 'error') = 'invalid_attachment', 'missing file rejected');
select pg_temp.assert((public.request_leave('maternity', (select d1 + 7 from t_dates), (select d3 + 7 from t_dates), 'Baby due', null, '10000000-0000-0000-0000-0000000000e3/note.pdf') ->> 'ok')::boolean, 'maternity with document ok');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.assert((select count(*) from storage.objects where bucket_id = 'leave-attachments') = 1, 'manager can open report''s attachment');
select pg_temp.assert((select attachment_path from public.my_pending_approvals() where leave_type = 'maternity') is not null, 'approver sees attachment');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select pg_temp.assert((select count(*) from storage.objects where bucket_id = 'leave-attachments') = 0, 'unrelated staff cannot open attachment');
commit;


-- ---------- Console: create / edit / exit employees, dashboard ----------
create temp table t_new (id uuid);
grant select, insert on t_new to authenticated;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.hr_save_employee(null, '{"first_name":"Nkem"}') ->> 'error') = 'missing_fields', 'create needs core fields');
select pg_temp.assert((public.hr_save_employee(null, jsonb_build_object('staff_id','FGL003','first_name','Dup','last_name','Licate','company_id',(select id from public.companies where code='FGH'))) ->> 'error') = 'staff_id_taken', 'duplicate staff ID rejected');
select pg_temp.assert((public.hr_save_employee(null, jsonb_build_object('staff_id','fgl900','first_name','Nkem','last_name','Obi','company_id',(select id from public.companies where code='FGH'),'salary','1')) ->> 'error') = 'invalid_field', 'unknown work field rejected');
select pg_temp.assert((public.hr_save_employee(null, jsonb_build_object('staff_id','fgl900','first_name','Nkem','last_name','Obi','company_id',(select id from public.companies where code='FGH')), '{"phone_e164":"080"}') ->> 'error') = 'invalid_phone', 'bad phone rejected on create');
insert into pg_temp.t_new select (public.hr_save_employee(null,
  jsonb_build_object('staff_id','fgl900','first_name','Nkem','last_name','Obi','company_id',(select id from public.companies where code='FGH'),
    'job_title','Accountant','work_mode','hybrid','line_manager_id','10000000-0000-0000-0000-0000000000e2','date_joined','2026-12-01'),
  '{"phone_e164":"0809 000 1111","bank_account_number":"0001112223"}') ->> 'id')::uuid;
select pg_temp.assert((select staff_id from public.employees where id = (select id from pg_temp.t_new)) = 'FGL900', 'staff ID upper-cased');
select pg_temp.assert((select phone_e164 from public.employee_private where employee_id = (select id from pg_temp.t_new)) = '+2348090001111', 'phone normalised on create');
select pg_temp.assert((public.hr_save_employee((select id from pg_temp.t_new), '{"work_mode":"spaceship"}') ->> 'error') = 'invalid_value', 'bad enum rejected');
select pg_temp.assert((public.hr_save_employee((select id from pg_temp.t_new), jsonb_build_object('line_manager_id', (select id from pg_temp.t_new))) ->> 'error') = 'invalid_manager', 'cannot manage yourself');
select pg_temp.assert((public.hr_save_employee((select id from pg_temp.t_new), '{"job_title":"Senior Accountant"}') ->> 'ok')::boolean, 'HR edits work details');
select pg_temp.assert((public.dashboard_today() ->> 'headcount')::int = (select count(*) from public.employees where status <> 'exited'), 'HR dashboard covers everyone');
select pg_temp.assert((public.dashboard_today() ->> 'new_joiners')::int >= 1, 'new joiner counted');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.hr_save_employee(null, jsonb_build_object('staff_id','FGL901','first_name','Sneaky','last_name','Add','company_id',(select id from public.companies where code='FGH'))) ->> 'error') = 'not_allowed', 'staff cannot create employees');
select pg_temp.assert((public.hr_save_employee('10000000-0000-0000-0000-0000000000e3', '{"job_title":"CEO"}') ->> 'error') = 'not_allowed', 'staff cannot edit themselves');
select pg_temp.assert((public.hr_set_employment_status('10000000-0000-0000-0000-0000000000e2', 'exited', 'Prank') ->> 'error') = 'not_allowed', 'staff cannot exit others');
select pg_temp.assert((public.dashboard_today() ->> 'headcount')::int = 1, 'staff dashboard only covers themselves');
commit;

-- Exit locks the person out and unbinds the phone; reactivation restores
insert into public.devices (employee_id, device_id, platform) select id, 'device-nkem-0000000001', 'android' from pg_temp.t_new;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.hr_set_employment_status((select id from pg_temp.t_new), 'exited', null) ->> 'error') = 'reason_required', 'exit needs a reason');
select pg_temp.assert((public.hr_set_employment_status((select id from pg_temp.t_new), 'exited', 'Resigned') ->> 'ok')::boolean, 'HR exits staff');
select pg_temp.assert((select count(*) from public.devices where device_id = 'device-nkem-0000000001' and revoked_at is null) = 0, 'exit unbinds phone');
select pg_temp.assert((public.hr_save_employee((select id from pg_temp.t_new), '{"job_title":"x"}') ->> 'error') = 'exited_locked', 'exited record locked');
select pg_temp.assert((public.hr_set_employment_status((select id from pg_temp.t_new), 'active') ->> 'ok')::boolean, 'HR reactivates');
select pg_temp.assert((select exit_reason from public.employees where id = (select id from pg_temp.t_new)) is null, 'reactivation clears exit');
commit;

-- ---------- Console: leave ----------
-- Free weekdays after Sade's approved leave, plus a past weekday this year (HR can back-date).
create temp table t_free as
select d::date as d, row_number() over (order by d) as n
from generate_series((select d3 from t_dates) + 1, date_trunc('year', (select d1 from t_dates))::date + interval '1 year' - interval '1 day', interval '1 day') g(d)
where extract(isodow from d) between 1 and 5
  and not exists (select 1 from public.public_holidays h where h.holiday_date = d::date)
limit 3;
create temp table t_past as
select coalesce(
  (select max(d)::date from generate_series(date_trunc('year', (now() at time zone 'Africa/Lagos'))::date, (now() at time zone 'Africa/Lagos')::date - 1, interval '1 day') g(d)
   where extract(isodow from d) between 1 and 5 and not exists (select 1 from public.public_holidays h where h.holiday_date = d::date)),
  (select d from t_free where n = 3)) as d;
create temp table t_lv (k text, id uuid);
grant select on t_free, t_past to authenticated;
grant select, insert on t_lv to authenticated;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into pg_temp.t_lv select 'f1', (public.request_leave('annual', (select d from t_free where n = 1), (select d from t_free where n = 1), 'Doctor visit') ->> 'id')::uuid;
insert into pg_temp.t_lv select 'f2', (public.request_leave('annual', (select d from t_free where n = 2), (select d from t_free where n = 2), 'Errand') ->> 'id')::uuid;
select pg_temp.assert((select count(*) from pg_temp.t_lv where id is not null) = 2, 'two pending requests');
select pg_temp.assert((public.hr_decide_leave((select id from pg_temp.t_lv where k = 'f1'), true) ->> 'error') = 'not_allowed', 'staff cannot use HR decide');
select pg_temp.assert((public.hr_record_leave('10000000-0000-0000-0000-0000000000e3', 'annual', (select d from t_past), (select d from t_past), 'Sneaky') ->> 'error') = 'not_allowed', 'staff cannot record leave');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.assert((public.hr_record_leave('10000000-0000-0000-0000-0000000000e3', 'annual', (select d from t_past), (select d from t_past), 'Manager try') ->> 'error') = 'not_allowed', 'manager cannot record leave');
select pg_temp.assert((public.hr_decide_leave((select id from pg_temp.t_lv where k = 'f1'), true) ->> 'error') = 'not_allowed', 'manager cannot give final approval');
select pg_temp.assert((public.hr_set_entitlement('annual', 2026, 30, null, '10000000-0000-0000-0000-0000000000e3') ->> 'error') = 'not_allowed', 'manager cannot change entitlement');
select pg_temp.assert((public.hr_set_leave_default('annual', 30) ->> 'error') = 'not_allowed', 'manager cannot change defaults');
select pg_temp.assert(not exists (select 1 from public.hr_leave_balances() where employee_id = '10000000-0000-0000-0000-0000000000e1'), 'manager balances limited to their people');
select pg_temp.assert(exists (select 1 from public.hr_leave_balances() where employee_id = '10000000-0000-0000-0000-0000000000e3'), 'manager sees report balances');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.hr_decide_leave((select id from pg_temp.t_lv where k = 'f1'), true) ->> 'status') = 'approved', 'HR approves without waiting for manager');
select pg_temp.assert((select manager_decided_at is null and hr_decided_by = '10000000-0000-0000-0000-0000000000e1' from public.leave_requests where id = (select id from pg_temp.t_lv where k = 'f1')), 'HR decision recorded');
select pg_temp.assert((public.hr_decide_leave((select id from pg_temp.t_lv where k = 'f1'), false, 'Changed mind') ->> 'error') = 'already_decided', 'no second decision');
select pg_temp.assert((public.hr_decide_leave((select id from pg_temp.t_lv where k = 'f2'), false) ->> 'error') = 'note_required', 'decline needs a note');
select pg_temp.assert((public.hr_decide_leave((select id from pg_temp.t_lv where k = 'f2'), false, 'Busy week') ->> 'status') = 'declined', 'HR declines');
select pg_temp.assert((public.hr_record_leave('10000000-0000-0000-0000-0000000000e3', 'annual', (select d from t_past), (select d from t_past), 'Was off sick at home') ->> 'working_days')::int = 1, 'HR records back-dated leave');
select pg_temp.assert((select status = 'approved' and created_by = '10000000-0000-0000-0000-0000000000e1' from public.leave_requests where employee_id = '10000000-0000-0000-0000-0000000000e3' and start_date = (select d from t_past)), 'recorded leave is approved');
select pg_temp.assert((public.hr_record_leave('10000000-0000-0000-0000-0000000000e3', 'annual', (select d from t_past), (select d from t_past), 'Again') ->> 'error') = 'overlap', 'recorded leave cannot overlap');
select pg_temp.assert((public.hr_record_leave('10000000-0000-0000-0000-0000000000e3', 'paternity', (select d from t_free where n = 3), (select d from t_free where n = 3), 'Wrong type') ->> 'error') = 'not_eligible', 'recording respects gender types');
select pg_temp.assert((public.hr_record_leave('10000000-0000-0000-0000-0000000000e3', 'annual', make_date(extract(year from (select d1 from t_dates))::int, 12, 31), make_date(extract(year from (select d1 from t_dates))::int + 1, 1, 2), 'New year') ->> 'error') = 'spans_years', 'recording cannot span years');
select pg_temp.assert((public.hr_record_leave('10000000-0000-0000-0000-0000000000e1', 'annual', (select d from t_free where n = 3), (select d from t_free where n = 3), 'My own') ->> 'error') = 'not_allowed', 'HR cannot record own leave');
select pg_temp.assert((public.hr_record_leave('10000000-0000-0000-0000-0000000000e4', 'annual', (select d from t_free where n = 3), (select d from t_free where n = 3), 'Gone') ->> 'error') = 'exited_locked', 'no leave for exited staff');

select pg_temp.assert((select taken from public.hr_leave_balances() where employee_id = '10000000-0000-0000-0000-0000000000e3' and leave_type = 'annual') = 5, 'balances report: taken');
select pg_temp.assert((select remaining from public.hr_leave_balances() where employee_id = '10000000-0000-0000-0000-0000000000e3' and leave_type = 'annual') = 15, 'balances report: remaining');
select pg_temp.assert(not exists (select 1 from public.hr_leave_balances() where employee_id = '10000000-0000-0000-0000-0000000000e4'), 'exited staff left out of report');
select pg_temp.assert(not exists (select 1 from public.hr_leave_balances() where employee_id = '10000000-0000-0000-0000-0000000000e3' and leave_type = 'paternity'), 'report hides other-gender types');

select pg_temp.assert((public.hr_set_entitlement('annual', extract(year from (select d1 from t_dates))::int, 25, null, '10000000-0000-0000-0000-0000000000e3') ->> 'ok')::boolean, 'HR sets personal entitlement');
select pg_temp.assert((select entitled = 25 and overridden from public.hr_leave_balances() where employee_id = '10000000-0000-0000-0000-0000000000e3' and leave_type = 'annual'), 'override shows in report');
select pg_temp.assert((select entitled from public.leave_balances('10000000-0000-0000-0000-0000000000e3') where leave_type = 'annual') = 25, 'override used by staff balances');
select pg_temp.assert((public.hr_set_entitlement('annual', extract(year from (select d1 from t_dates))::int, 26.5, null, '10000000-0000-0000-0000-0000000000e3') ->> 'ok')::boolean, 'HR updates override');
select pg_temp.assert((select count(*) from public.leave_entitlements where employee_id = '10000000-0000-0000-0000-0000000000e3') = 1, 'override updated in place');
select pg_temp.assert((public.hr_set_entitlement('annual', extract(year from (select d1 from t_dates))::int, null, null, '10000000-0000-0000-0000-0000000000e3') ->> 'ok')::boolean, 'HR clears override');
select pg_temp.assert((public.hr_set_entitlement('annual', extract(year from (select d1 from t_dates))::int, 22, (select id from public.companies where code = 'FGH')) ->> 'ok')::boolean, 'HR sets company entitlement');
select pg_temp.assert((select entitled = 22 and not overridden from public.hr_leave_balances() where employee_id = '10000000-0000-0000-0000-0000000000e3' and leave_type = 'annual'), 'company entitlement applies');
select pg_temp.assert((public.hr_set_entitlement('annual', 2026, 10) ->> 'error') = 'invalid_scope', 'entitlement needs a scope');
select pg_temp.assert((public.hr_set_entitlement('annual', 2026, -1, null, '10000000-0000-0000-0000-0000000000e3') ->> 'error') = 'invalid_value', 'negative days rejected');
select pg_temp.assert((public.hr_set_entitlement('holiday', 2026, 5, null, '10000000-0000-0000-0000-0000000000e3') ->> 'error') = 'invalid_type', 'unknown type rejected');
select pg_temp.assert((public.hr_set_leave_default('study', 12) ->> 'ok')::boolean, 'group HR sets type default');
select pg_temp.assert((public.hr_set_leave_default('study', 999) ->> 'error') = 'invalid_value', 'silly default rejected');
commit;

select pg_temp.assert((select default_days from public.leave_types where code = 'study') = 12, 'type default saved');
select pg_temp.assert(exists (select 1 from public.audit_log where entity = 'leave_types' and entity_id = 'study'), 'type change audited');
select pg_temp.assert(exists (select 1 from public.audit_log where entity = 'leave_entitlements'), 'entitlement change audited');
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  begin
    insert into public.leave_entitlements (leave_type, year, days, employee_id) values ('annual', 2026, 99, '10000000-0000-0000-0000-0000000000e3');
    raise exception 'ASSERT FAILED: direct entitlement insert allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((select count(distinct employee_id) from public.hr_leave_balances()) = 1, 'staff report covers only themselves');
select pg_temp.assert((select count(*) from public.notifications where title in ('Leave approved', 'Leave declined', 'Leave recorded')) >= 3, 'staff told about HR decisions');
commit;

-- ---------- Reference data ----------
select pg_temp.assert((select count(*) from public.buildings where latitude is not null) >= 21, 'FinchTrack buildings pinned');
select pg_temp.assert((select geofence_radius_m = 300 and shift_start = '07:00' from public.buildings where code = 'GAT'), 'building overrides kept');
select pg_temp.assert((select count(*) from public.departments d join public.companies c on c.id = d.company_id where c.code = 'FCM') = 11, 'clean department list');

-- ---------- Console: attendance views and corrections ----------
create temp table t_wd as
select max(d)::date as d from generate_series((now() at time zone 'Africa/Lagos')::date - 14, (now() at time zone 'Africa/Lagos')::date - 1, interval '1 day') g(d)
where extract(isodow from d) < 6 and not exists (select 1 from public.public_holidays h where h.holiday_date = d::date);
grant select on t_wd to authenticated;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e2', (select d from t_wd), 'office', '08:40', '17:00') ->> 'error') = 'note_required', 'correction needs a note');
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e2', (now() at time zone 'Africa/Lagos')::date + 2, 'office', '08:40', null, null, 'Future') ->> 'error') = 'invalid_date', 'no corrections in the future');
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e1', (select d from t_wd), 'office', '08:00', null, null, 'Myself') ->> 'error') = 'not_allowed', 'HR cannot correct own attendance');
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e2', (select d from t_wd), 'office', '08:40', '08:00', null, 'Backwards') ->> 'error') = 'invalid_value', 'check-out after check-in');
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e2', (select d from t_wd), 'office', '08:40', '17:00', null, 'Forgot to clock in') ->> 'status') = 'late', 'office correction worked out as late');
select pg_temp.assert((select source = 'admin' and 'corrected' = any (flags) from public.attendance where employee_id = '10000000-0000-0000-0000-0000000000e2' and work_date = (select d from t_wd)), 'correction marked');
select pg_temp.assert((select status = 'late' and minutes_late = 520 from public.attendance_day((select d from t_wd)) where employee_id = '10000000-0000-0000-0000-0000000000e2'), 'day view shows late minutes');
select pg_temp.assert((select status from public.attendance_day((select d from t_wd)) where employee_id = '10000000-0000-0000-0000-0000000000e4') is null, 'exited staff left out of day view');
select pg_temp.assert((select late = 1 and present = 1 and minutes_late = 520 and expected = 1 from public.attendance_summary((select d from t_wd), (select d from t_wd)) where employee_id = '10000000-0000-0000-0000-0000000000e2'), 'summary counts the late day');
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e2', (select d from t_wd), 'remote', '09:00', null, null, 'Was working from home') ->> 'status') = 'remote', 'remote correction');
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e2', (select d from t_wd), 'absent', null, null, null, 'Did not come in') ->> 'status') = 'absent', 'absent correction');
select pg_temp.assert((select status from public.attendance_day((select d from t_wd)) where employee_id = '10000000-0000-0000-0000-0000000000e2') = 'absent', 'day view shows absent');
select pg_temp.assert((select absent from public.attendance_summary((select d from t_wd), (select d from t_wd)) where employee_id = '10000000-0000-0000-0000-0000000000e2') = 1, 'summary counts absence');
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e2', (select d from t_wd), 'clear', null, null, null, 'Entered by mistake') ->> 'ok')::boolean, 'HR clears a record');
select pg_temp.assert(not exists (select 1 from public.attendance where employee_id = '10000000-0000-0000-0000-0000000000e2' and work_date = (select d from t_wd)), 'record removed');
commit;
select pg_temp.assert(exists (select 1 from public.audit_log where entity = 'attendance' and action = 'insert' and actor_employee_id = '10000000-0000-0000-0000-0000000000e1'), 'admin attendance insert audited');
select pg_temp.assert(exists (select 1 from public.audit_log where entity = 'attendance' and action = 'delete'), 'attendance removal audited');
select pg_temp.assert(exists (select 1 from public.notifications where employee_id = '10000000-0000-0000-0000-0000000000e2' and kind = 'attendance_update'), 'staff told about corrections');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.hr_correct_attendance('10000000-0000-0000-0000-0000000000e2', (select d from t_wd), 'office', '08:00', null, null, 'Helping') ->> 'error') = 'not_allowed', 'staff cannot correct attendance');
select pg_temp.assert((select count(*) from public.attendance_day()) = 1, 'staff day view is just themselves');
commit;

-- ---------- Console: organisation ----------
create temp table t_org (k text, id uuid);
grant select, insert on t_org to authenticated;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into pg_temp.t_org select 'bld', (public.hr_save_building(null, '{"name":"Test Annex","code":"tan","latitude":6.6,"longitude":3.3,"geofence_radius_m":200}') ->> 'id')::uuid;
select pg_temp.assert((select code from public.buildings where id = (select id from pg_temp.t_org where k = 'bld')) = 'TAN', 'building saved, code upper-cased');
select pg_temp.assert((public.hr_save_building(null, '{"name":"Copy","code":"TAN"}') ->> 'error') = 'code_taken', 'building code unique');
select pg_temp.assert((public.hr_save_building((select id from pg_temp.t_org where k = 'bld'), '{"longitude":null}') ->> 'error') = 'invalid_value', 'pin needs both coordinates');
select pg_temp.assert((public.hr_save_building((select id from pg_temp.t_org where k = 'bld'), '{"geofence_radius_m":10}') ->> 'error') = 'invalid_value', 'radius has a minimum');
select pg_temp.assert((public.hr_save_building((select id from pg_temp.t_org where k = 'bld'), '{"colour":"red"}') ->> 'error') = 'invalid_field', 'unknown building field');
select pg_temp.assert((public.hr_save_building((select id from pg_temp.t_org where k = 'bld'), '{"address":"","shift_start":"08:30"}') ->> 'ok')::boolean, 'building edited');
select pg_temp.assert((select address is null and shift_start = '08:30' from public.buildings where id = (select id from pg_temp.t_org where k = 'bld')), 'empty text clears a field');

select pg_temp.assert((public.hr_save_company((select id from public.companies where code = 'FGH'), '{"grace_minutes":20,"working_days":[1,2,3,4,5,6]}') ->> 'ok')::boolean, 'company settings saved');
select pg_temp.assert((select grace_minutes = 20 and working_days = '{1,2,3,4,5,6}' from public.companies where code = 'FGH'), 'company settings applied');
select pg_temp.assert((public.hr_save_company((select id from public.companies where code = 'FGH'), '{"hybrid_remote_days":[7]}') ->> 'error') = 'invalid_value', 'hybrid days must be working days');
select pg_temp.assert((public.hr_save_company((select id from public.companies where code = 'FGH'), '{"shift_end":"00:00"}') ->> 'error') = 'invalid_value', 'shift must start before it ends');
select pg_temp.assert((public.hr_save_company(null, '{"code":"fgt","name":"Duplicate"}') ->> 'error') = 'code_taken', 'company code unique');
select pg_temp.assert((public.hr_save_company((select id from public.companies where code = 'FGH'), '{"grace_minutes":15,"working_days":[1,2,3,4,5]}') ->> 'ok')::boolean, 'company settings restored');

insert into pg_temp.t_org select 'dept', (public.hr_save_department(null, jsonb_build_object('company_id', (select id from public.companies where code = 'FGH'), 'name', 'Treasury')) ->> 'id')::uuid;
select pg_temp.assert((select id from pg_temp.t_org where k = 'dept') is not null, 'department created');
select pg_temp.assert((public.hr_save_department(null, jsonb_build_object('company_id', (select id from public.companies where code = 'FGH'), 'name', 'treasury')) ->> 'error') = 'name_taken', 'department names unique per company');
select pg_temp.assert((public.hr_save_department((select id from pg_temp.t_org where k = 'dept'), '{"head_employee_id":"10000000-0000-0000-0000-0000000000e4"}') ->> 'error') = 'invalid_value', 'exited staff cannot head a department');
select pg_temp.assert((public.hr_save_department((select id from pg_temp.t_org where k = 'dept'), '{"head_employee_id":"10000000-0000-0000-0000-0000000000e2"}') ->> 'ok')::boolean, 'department head set');
select pg_temp.assert((public.hr_save_employee('10000000-0000-0000-0000-0000000000e2', jsonb_build_object('department_id', (select id from pg_temp.t_org where k = 'dept'))) ->> 'ok')::boolean, 'staff moved into department');
select pg_temp.assert((public.hr_delete_department((select id from pg_temp.t_org where k = 'dept')) ->> 'error') = 'in_use', 'department with staff not deleted');

insert into pg_temp.t_org select 'grade', (public.hr_save_grade(null, 'g9', 'Director', 9) ->> 'id')::uuid;
select pg_temp.assert((public.hr_save_grade(null, 'G9', 'Again', 9) ->> 'error') = 'code_taken', 'grade code unique');
select pg_temp.assert((public.hr_delete_grade((select id from pg_temp.t_org where k = 'grade')) ->> 'ok')::boolean, 'unused grade deleted');

insert into pg_temp.t_org select 'hol', (public.hr_save_holiday(null, make_date(extract(year from now())::int, 7, 7), 'Company day', (select id from public.companies where code = 'FGH')) ->> 'id')::uuid;
select pg_temp.assert((public.hr_save_holiday(null, make_date(extract(year from now())::int, 7, 7), 'Twice', (select id from public.companies where code = 'FGH')) ->> 'error') = 'date_taken', 'one holiday per day per company');
select pg_temp.assert((public.hr_delete_holiday((select id from pg_temp.t_org where k = 'hol')) ->> 'ok')::boolean, 'holiday deleted');
commit;

do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  begin
    update public.buildings set name = 'Renamed';
    raise exception 'ASSERT FAILED: direct building edit allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.hr_save_building(null, '{"name":"Sneaky"}') ->> 'error') = 'not_allowed', 'staff cannot add buildings');
select pg_temp.assert((public.hr_save_company((select id from public.companies where code = 'FGH'), '{"grace_minutes":60}') ->> 'error') = 'not_allowed', 'staff cannot change company rules');
select pg_temp.assert((public.hr_save_department(null, jsonb_build_object('company_id', (select id from public.companies where code = 'FGH'), 'name', 'Mine')) ->> 'error') = 'not_allowed', 'staff cannot add departments');
select pg_temp.assert((public.hr_save_holiday(null, current_date, 'Day off') ->> 'error') = 'not_allowed', 'staff cannot add holidays');
commit;

-- ---------- Console: roles ----------
insert into public.role_assignments (employee_id, role) values ('10000000-0000-0000-0000-0000000000e1', 'super_admin');
create temp table t_role (id uuid);
grant select, insert on t_role to authenticated;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into pg_temp.t_role select (public.hr_grant_role('10000000-0000-0000-0000-0000000000e2', 'hr_admin', (select id from public.companies where code = 'FGH')) ->> 'id')::uuid;
select pg_temp.assert((select id from pg_temp.t_role) is not null, 'super admin grants a role');
select pg_temp.assert((public.hr_grant_role('10000000-0000-0000-0000-0000000000e2', 'hr_admin', (select id from public.companies where code = 'FGH')) ->> 'error') = 'already_has', 'no duplicate roles');
select pg_temp.assert((public.hr_grant_role('10000000-0000-0000-0000-0000000000e2', 'department_head') ->> 'error') = 'invalid_scope', 'department head needs a department');
select pg_temp.assert((public.hr_grant_role('10000000-0000-0000-0000-0000000000e2', 'gmd', (select id from public.companies where code = 'FGH')) ->> 'error') = 'invalid_scope', 'group roles take no scope');
select pg_temp.assert((public.hr_grant_role('10000000-0000-0000-0000-0000000000e2', 'emperor') ->> 'error') = 'invalid_value', 'unknown role');
select pg_temp.assert((public.hr_grant_role('10000000-0000-0000-0000-0000000000e4', 'gmd') ->> 'error') = 'exited_locked', 'no roles for exited staff');
select pg_temp.assert((public.hr_revoke_role((select id from public.role_assignments where role = 'super_admin')) ->> 'error') = 'last_super_admin', 'last super admin kept');
select pg_temp.assert((public.hr_revoke_role((select id from pg_temp.t_role)) ->> 'ok')::boolean, 'super admin removes a role');
commit;
select pg_temp.assert(exists (select 1 from public.notifications where employee_id = '10000000-0000-0000-0000-0000000000e2' and kind = 'access'), 'person told about new access');
select pg_temp.assert((select count(*) from public.audit_log where entity = 'role_assignments' and action in ('insert', 'delete')) >= 2, 'role changes audited');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.hr_grant_role('10000000-0000-0000-0000-0000000000e3', 'super_admin') ->> 'error') = 'not_allowed', 'staff cannot grant themselves access');
commit;

-- ---------- Console: announcements ----------
create temp table t_ann (id uuid);
grant select, insert on t_ann to authenticated;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.hr_post_announcement('Hi', 'Body') ->> 'error') = 'missing_fields', 'announcement title too short');
select pg_temp.assert((public.hr_post_announcement('Town hall', 'Friday', null, false, now() - interval '1 day') ->> 'error') = 'invalid_value', 'cannot expire in the past');
insert into pg_temp.t_ann select (public.hr_post_announcement('Town hall on Friday', 'All staff, 3pm in the main hall.', null, true) ->> 'id')::uuid;
select pg_temp.assert((select created_by = '10000000-0000-0000-0000-0000000000e1' and pinned from public.announcements where id = (select id from pg_temp.t_ann)), 'announcement posted by HR');
select pg_temp.assert((select audience >= 3 and reads = 0 from public.announcement_stats() where announcement_id = (select id from pg_temp.t_ann)), 'announcement reach counted');
select pg_temp.assert((public.hr_update_announcement((select id from pg_temp.t_ann), false, true) ->> 'ok')::boolean, 'announcement ended');
select pg_temp.assert((select not pinned and expires_at <= now() from public.announcements where id = (select id from pg_temp.t_ann)), 'announcement unpinned and ended');
commit;
select pg_temp.assert((select count(*) from public.notifications where kind = 'announcement' and data ->> 'announcement_id' = (select id::text from pg_temp.t_ann)) >= 3, 'announcement fanned out');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((public.hr_delete_announcement((select id from pg_temp.t_ann)) ->> 'ok')::boolean, 'announcement deleted');
commit;
select pg_temp.assert((select count(*) from public.notifications where kind = 'announcement' and data ->> 'announcement_id' = (select id::text from pg_temp.t_ann)) = 0, 'unread notifications removed with it');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.hr_post_announcement('Free lunch for all', 'Just kidding') ->> 'error') = 'not_allowed', 'staff cannot post announcements');
select pg_temp.assert((select count(*) from public.announcement_stats()) = 0, 'staff get no announcement stats');
commit;

-- ---------- Console: import employees ----------
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
create temp table t_imp as select public.hr_import_employees('[
  {"staff_id":"fgl950","first_name":"Ife","last_name":"Ade","company":"FGH","department":"Logistics","grade":"G2","building":"avh","line_manager":"FGL951","gender":"F","employment_type":"Full-time","work_mode":"In office","mobile":"0809 555 0001","date_joined":"2026-01-05"},
  {"staff_id":"FGL951","first_name":"Tola","last_name":"Ade","company":"fgh","department":"logistics"}
]'::jsonb, false) as r;
select pg_temp.assert((select (r ->> 'ok')::boolean and not (r ->> 'committed')::boolean and (r ->> 'created')::int = 2 and (r ->> 'errors')::int = 0 from t_imp), 'dry run validates');
select pg_temp.assert(not exists (select 1 from public.employees where staff_id = 'FGL950'), 'dry run saves nothing');
select pg_temp.assert(not exists (select 1 from public.departments where lower(name) = 'logistics'), 'dry run creates no departments');
select pg_temp.assert((public.hr_import_employees('[
  {"staff_id":"FGL950","first_name":"Ife","last_name":"Ade","company":"FGH","department":"Logistics","grade":"G2","building":"AVH","line_manager":"FGL951","gender":"female","mobile":"08095550001"},
  {"staff_id":"FGL951","first_name":"Tola","last_name":"Ade","company":"FGH","department":"Logistics"}
]'::jsonb, true) ->> 'committed')::boolean, 'import commits');
select pg_temp.assert((select m.staff_id from public.employees e join public.employees m on m.id = e.line_manager_id where e.staff_id = 'FGL950') = 'FGL951', 'line manager linked from the file');
select pg_temp.assert((select p.phone_e164 from public.employee_private p join public.employees e on e.id = p.employee_id where e.staff_id = 'FGL950') = '+2348095550001', 'imported phone normalised');
select pg_temp.assert((select count(*) from public.departments where lower(name) = 'logistics') = 1, 'new department created once');
select pg_temp.assert((public.hr_import_employees('[{"staff_id":"FGL950","company":"FGH","job_title":"Dispatch lead"}]'::jsonb, true) ->> 'updated')::int = 1, 're-import updates');
create temp table t_bad as select public.hr_import_employees('[
  {"staff_id":"FGL960","first_name":"Good","last_name":"Row","company":"FGH"},
  {"staff_id":"FGL961","first_name":"Bad","last_name":"Company","company":"XYZ"},
  {"staff_id":"FGL960","first_name":"Dup","last_name":"Row","company":"FGH"},
  {"staff_id":"FGL962","first_name":"Bad","last_name":"Phone","company":"FGH","mobile":"123"},
  {"staff_id":"FGL963","first_name":"Bad","last_name":"Grade","company":"FGH","grade":"Z99"},
  {"staff_id":"FGL964","first_name":"Bad","last_name":"Boss","company":"FGH","line_manager":"NOPE1"}
]'::jsonb, true) as r;
select pg_temp.assert((select not (r ->> 'committed')::boolean and (r ->> 'errors')::int = 5 from t_bad), 'bad rows counted, nothing committed');
select pg_temp.assert((select string_agg(x ->> 'error', ',' order by (x ->> 'row')::int) from t_bad, jsonb_array_elements(r -> 'rows') x where x ? 'error') = 'unknown_company,duplicate_in_file,invalid_phone,unknown_grade,unknown_manager', 'each bad row explained');
select pg_temp.assert(not exists (select 1 from public.employees where staff_id = 'FGL960'), 'good rows not saved when others fail');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.hr_import_employees('[{"staff_id":"FGL970","first_name":"A","last_name":"B","company":"FGH"}]'::jsonb, true) ->> 'error') = 'not_allowed', 'staff cannot import');
commit;

-- ---------- Attendance history import ----------
update public.buildings set shift_start = '08:00', grace_minutes = 15 where code in ('AVH', 'LAA');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
create temp table t_att as select public.hr_import_attendance('[
  {"staff_id":"fgl003","date":"2026-11-02","check_in":"07:55","check_out":"17:10","building":"AVH","source":"finchtrack"},
  {"staff_id":"FGL003","date":"2026-11-03","check_in":"08:40","check_out":"2026-11-03 17:30","building":"avh","status":"Late","early_reason":"ok"},
  {"staff_id":"FGL003","date":"2026-11-04","status":"absent"},
  {"staff_id":"FGL005","date":"2026-11-04","check_in":"9:00 AM","mode":"Remote","note":"Q4 report"},
  {"staff_id":"FGL950","date":"2026-11-05","check_in":"08:10","check_out":"18:00","building":"Lagos Aviation Academy","usual_building":"AVH","reason":"Training day","auto_check_out":"yes"}
]'::jsonb, false) as r;
select pg_temp.assert((select (r ->> 'ok')::boolean and not (r ->> 'committed')::boolean and (r ->> 'ready')::int = 5
  and (r ->> 'errors')::int = 0 and (r ->> 'people')::int = 3 and r ->> 'from' = '2026-11-02' from t_att), 'attendance import dry run');
select pg_temp.assert(not exists (select 1 from public.attendance where work_date = '2026-11-02'), 'dry run saves no attendance');
select pg_temp.assert((public.hr_import_attendance((select '[' || string_agg(x, ',') || ']' from (values
  ('{"staff_id":"fgl003","date":"2026-11-02","check_in":"07:55","check_out":"17:10","building":"AVH","source":"finchtrack"}'),
  ('{"staff_id":"FGL003","date":"2026-11-03","check_in":"08:40","check_out":"2026-11-03 17:30","building":"avh","status":"Late","early_reason":"ok"}'),
  ('{"staff_id":"FGL003","date":"2026-11-04","status":"absent"}'),
  ('{"staff_id":"FGL005","date":"2026-11-04","check_in":"9:00 AM","mode":"Remote","note":"Q4 report"}'),
  ('{"staff_id":"FGL950","date":"2026-11-05","check_in":"08:10","check_out":"18:00","building":"Lagos Aviation Academy","usual_building":"AVH","reason":"Training day","auto_check_out":"yes"}')
) v(x))::jsonb, true) ->> 'added')::int = 5, 'attendance import commits');
commit;
select pg_temp.assert((select a.status = 'on_time' and a.source = 'finchtrack' and a.check_in_at = '2026-11-02 07:55+01' and a.check_out_at = '2026-11-02 17:10+01'
  from public.attendance a join public.employees e on e.id = a.employee_id where e.staff_id = 'FGL003' and work_date = '2026-11-02'), 'imported day keeps times, status worked out');
select pg_temp.assert((select a.status = 'late' and a.late and a.early_checkout_reason is null and a.source = 'import'
  from public.attendance a join public.employees e on e.id = a.employee_id where e.staff_id = 'FGL003' and work_date = '2026-11-03'), 'imported status kept, short reason dropped');
select pg_temp.assert((select a.status = 'absent' and a.check_in_at is null
  from public.attendance a join public.employees e on e.id = a.employee_id where e.staff_id = 'FGL003' and work_date = '2026-11-04'), 'imported absence');
select pg_temp.assert((select a.status = 'remote' and a.mode = 'remote' and not a.late and a.note = 'Q4 report' and a.check_in_at = '2026-11-04 09:00+01'
  from public.attendance a join public.employees e on e.id = a.employee_id where e.staff_id = 'FGL005' and work_date = '2026-11-04'), 'imported remote day');
select pg_temp.assert((select a.status = 'grace' and b.code = 'LAA' and u.code = 'AVH' and o.code = 'LAA' and a.checkin_reason = 'Training day' and 'auto_check_out' = any (a.flags)
  from public.attendance a join public.employees e on e.id = a.employee_id
  join public.buildings b on b.id = a.building_id join public.buildings u on u.id = a.usual_building_id
  join public.buildings o on o.id = a.check_out_building_id
  where e.staff_id = 'FGL950' and work_date = '2026-11-05'), 'imported buildings, reason and auto clock-out');
select pg_temp.assert(exists (select 1 from public.audit_log where entity = 'attendance' and action = 'import' and (after ->> 'added')::int = 5), 'import audited once');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((select (r ->> 'added')::int = 0 and (r ->> 'skipped')::int = 2 from (select public.hr_import_attendance('[
  {"staff_id":"FGL003","date":"2026-11-02","check_in":"09:30"},
  {"staff_id":"FGL005","date":"2026-11-04","check_in":"10:00","mode":"remote"}
]'::jsonb, true) as r) q), 'existing days skipped, never overwritten');
create temp table t_att_bad as select public.hr_import_attendance('[
  {"staff_id":"NOPE9","date":"2026-11-02","check_in":"08:00"},
  {"staff_id":"FGL003","date":"2026-02-30","check_in":"08:00"},
  {"staff_id":"FGL003","date":"2099-01-05","check_in":"08:00"},
  {"staff_id":"FGL951","date":"2026-11-09","check_in":"08:00"},
  {"staff_id":"FGL951","date":"2026-11-09","check_in":"08:05"},
  {"staff_id":"FGL951","date":"2026-11-10","check_in":"25:00"},
  {"staff_id":"FGL951","date":"2026-11-11","check_in":"08:00","status":"absent"},
  {"staff_id":"FGL951","date":"2026-11-12"},
  {"staff_id":"FGL951","date":"2026-11-13","check_in":"09:00","check_out":"08:00"},
  {"staff_id":"FGL951","date":"2026-11-16","check_in":"09:00","building":"Moon Base"},
  {"staff_id":"FGL951","date":"2026-11-17","check_in":"09:00","status":"sleeping"},
  {"staff_id":"FGL951","date":"2026-11-18","check_in":"09:00"}
]'::jsonb, true) as r;
select pg_temp.assert((select not (r ->> 'committed')::boolean and (r ->> 'errors')::int = 10 from t_att_bad), 'bad attendance rows counted, nothing committed');
select pg_temp.assert((select string_agg((x ->> 'error') || ':' || (x ->> 'field'), ',' order by (x ->> 'row')::int) from t_att_bad, jsonb_array_elements(r -> 'problems') x)
  = 'unknown_staff:staff_id,invalid_date:date,invalid_date:date,duplicate_in_file:date,invalid_value:check_in,invalid_value:status,missing_fields:check_in,invalid_value:check_out,unknown_building:building,invalid_value:status', 'each bad attendance row explained');
commit;
select pg_temp.assert(not exists (select 1 from public.attendance a join public.employees e on e.id = a.employee_id where e.staff_id = 'FGL951'), 'good attendance rows not saved when others fail');

-- Absence only counts from when FinchHR started tracking someone, unless a day has a record.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((select expected = 3 and present = 2 and late = 1 and absent = 1 from public.attendance_summary('2026-11-02', '2026-11-06')
  where employee_id = '10000000-0000-0000-0000-0000000000e3'), 'history counted, untracked days not absent');
select pg_temp.assert(not exists (select 1 from public.attendance_day('2026-11-06') where employee_id = '10000000-0000-0000-0000-0000000000e3'), 'untracked day not shown as absent');
select pg_temp.assert((select status from public.attendance_day('2026-11-04') where employee_id = '10000000-0000-0000-0000-0000000000e3') = 'absent', 'imported absence shown on its day');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((public.hr_import_attendance('[{"staff_id":"FGL003","date":"2026-11-09","check_in":"08:00"}]'::jsonb, true) ->> 'error') = 'not_allowed', 'staff cannot import attendance');
select pg_temp.assert((public.my_today() ->> 'building') = 'Aviation House' and (public.my_today() -> 'shift' ->> 'start') = '08:00'
  and (public.my_today() -> 'leave') = 'null'::jsonb, 'my_today has usual building and building shift');
commit;

-- Remote staff can say what they're working on.
delete from public.attendance where employee_id = '10000000-0000-0000-0000-0000000000e5' and work_date = (now() at time zone 'Africa/Lagos')::date;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select pg_temp.assert((public.clock_in(null, null, null, 'device-rita-000000001', false, '  Writing the Q4 report ') ->> 'mode') = 'remote', 'remote start work with a note');
select pg_temp.assert((public.my_today() -> 'attendance' ->> 'note') = 'Writing the Q4 report', 'remote note saved');
commit;

-- ---------- Signed-in users write nothing directly, except marking things read ----------
select pg_temp.assert((select coalesce(string_agg(table_name || ' ' || privilege_type, ', ' order by table_name, privilege_type), '')
  from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('authenticated', 'anon') and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'))
  = 'announcement_reads DELETE, announcement_reads INSERT', 'only announcement reads are writable by signed-in users');
select pg_temp.assert((select string_agg(table_name || '.' || column_name, ', ' order by table_name, column_name)
  from information_schema.column_privileges
  where table_schema = 'public' and grantee = 'authenticated' and privilege_type = 'UPDATE') = 'notifications.read_at', 'only notifications.read_at is updatable');
select pg_temp.assert(not exists (select 1 from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon'), 'anon gets no tables');
select pg_temp.assert((select string_agg(table_name, ', ' order by table_name) from information_schema.tables t
  where table_schema = 'public' and table_type = 'BASE TABLE'
    and not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public'
                    and g.table_name = t.table_name and g.grantee = 'authenticated' and g.privilege_type = 'SELECT'))
  = 'app_config, otp_challenges', 'sign-in codes and app settings not readable');

select 'ALL TESTS PASSED' as result;
