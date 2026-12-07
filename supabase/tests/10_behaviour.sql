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
update public.employees set job_title = 'hacked' where staff_id = 'FGL004';
select pg_temp.assert((select job_title from public.employees where staff_id = 'FGL004') is null, 'staff cannot edit others');
commit;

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
insert into public.announcements (title, body) values ('Office closes early Friday', 'We close at 2pm for the end-of-year party.');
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

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((select count(distinct employee_id) from public.hr_leave_balances()) = 1, 'staff report covers only themselves');
select pg_temp.assert((select count(*) from public.notifications where title in ('Leave approved', 'Leave declined', 'Leave recorded')) >= 3, 'staff told about HR decisions');
commit;

select 'ALL TESTS PASSED' as result;
