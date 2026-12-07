-- FinchHR foundation: organisation, people, roles, devices, audit.
-- Every table has RLS. Staff never write core tables directly; HR writes go
-- through RLS-checked statements, and rule-heavy writes go through RPCs.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.employment_status as enum ('active', 'probation', 'on_leave', 'notice', 'exited');
create type public.employment_type as enum ('full_time', 'contract', 'intern', 'nysc');
create type public.work_mode as enum ('onsite', 'hybrid', 'remote');
create type public.app_role as enum (
  'super_admin', 'hr_admin', 'gmd', 'subsidiary_head', 'department_head',
  'branch_manager', 'operations_admin', 'internal_audit'
);

-- ---------------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Organisation
-- ---------------------------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code)),
  name text not null,
  kind text not null default 'subsidiary' check (kind in ('group', 'subsidiary', 'affiliate')),
  brand_color text check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  timezone text not null default 'Africa/Lagos',
  shift_start time not null default '08:00',
  shift_end time not null default '17:00',
  grace_minutes integer not null default 15 check (grace_minutes between 0 and 180),
  check_in_from time not null default '06:00',
  check_in_until time not null default '11:00',
  working_days smallint[] not null default '{1,2,3,4,5}', -- ISO weekday, Monday = 1
  hybrid_remote_days smallint[] not null default '{}',     -- weekdays hybrid staff work from home
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_in_from < check_in_until),
  check (shift_start < shift_end)
);
create trigger companies_updated_at before update on public.companies
  for each row execute function public.set_updated_at();

create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text unique,
  address text,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  geofence_radius_m integer not null default 150 check (geofence_radius_m between 25 and 2000),
  shift_start time,
  grace_minutes integer check (grace_minutes between 0 and 180),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((latitude is null) = (longitude is null))
);
create trigger buildings_updated_at before update on public.buildings
  for each row execute function public.set_updated_at();

create table public.grades (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  level integer not null
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete restrict,
  name text not null,
  head_employee_id uuid, -- FK added after employees exists
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index departments_company_name_uniq on public.departments (company_id, lower(name));
create trigger departments_updated_at before update on public.departments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  staff_id text not null unique check (staff_id = upper(btrim(staff_id)) and staff_id <> ''),
  first_name text not null,
  last_name text not null,
  other_names text,
  preferred_name text,
  work_email text,             -- not unique: some staff share a mailbox
  work_phone text,
  job_title text,
  company_id uuid not null references public.companies (id) on delete restrict,
  department_id uuid references public.departments (id) on delete set null,
  building_id uuid references public.buildings (id) on delete set null,
  grade_id uuid references public.grades (id) on delete set null,
  line_manager_id uuid references public.employees (id) on delete set null,
  employment_type public.employment_type not null default 'full_time',
  work_mode public.work_mode not null default 'onsite',
  roving boolean not null default false,
  status public.employment_status not null default 'active',
  date_joined date,
  exit_date date,
  exit_reason text,
  gender text check (gender in ('female', 'male')),
  birthday_month smallint check (birthday_month between 1 and 12), -- day + month only, for celebrations
  birthday_day smallint check (birthday_day between 1 and 31),
  photo_path text,
  auth_user_id uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (line_manager_id is null or line_manager_id <> id),
  check (status <> 'exited' or exit_reason is not null)
);
create index employees_company_idx on public.employees (company_id);
create index employees_department_idx on public.employees (department_id);
create index employees_building_idx on public.employees (building_id);
create index employees_manager_idx on public.employees (line_manager_id);
create trigger employees_updated_at before update on public.employees
  for each row execute function public.set_updated_at();

alter table public.departments
  add constraint departments_head_fk foreign key (head_employee_id)
  references public.employees (id) on delete set null;

-- Personal and financial details: self + HR only.
create table public.employee_private (
  employee_id uuid primary key references public.employees (id) on delete cascade,
  phone_e164 text unique check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'), -- sign-in codes go here
  personal_email text,
  date_of_birth date,
  marital_status text,
  home_address text,
  state_of_origin text,
  next_of_kin_name text,
  next_of_kin_phone text,
  next_of_kin_relationship text,
  emergency_contact_name text,
  emergency_contact_phone text,
  bank_name text,
  bank_account_name text,
  bank_account_number text check (bank_account_number ~ '^[0-9]{10}$'),
  pension_pfa text,
  pension_rsa_pin text,
  tax_id text,
  nhf_number text,
  updated_at timestamptz not null default now()
);
create trigger employee_private_updated_at before update on public.employee_private
  for each row execute function public.set_updated_at();

create table public.profile_change_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  changes jsonb not null check (jsonb_typeof(changes) = 'object' and changes <> '{}'::jsonb),
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  reviewed_by uuid references public.employees (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create index profile_change_requests_employee_idx on public.profile_change_requests (employee_id);

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
create table public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  role public.app_role not null,
  company_id uuid references public.companies (id) on delete cascade,
  department_id uuid references public.departments (id) on delete cascade,
  building_id uuid references public.buildings (id) on delete cascade,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now(),
  check (
    (role = 'subsidiary_head' and company_id is not null) or
    (role = 'department_head' and department_id is not null) or
    (role = 'branch_manager' and building_id is not null) or
    (role in ('super_admin', 'gmd', 'operations_admin', 'internal_audit') and company_id is null and department_id is null and building_id is null) or
    (role = 'hr_admin' and department_id is null and building_id is null)
  )
);
create unique index role_assignments_uniq on public.role_assignments (
  employee_id, role,
  coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(building_id, '00000000-0000-0000-0000-000000000000'::uuid)
);

-- ---------------------------------------------------------------------------
-- Devices and sign-in codes
-- ---------------------------------------------------------------------------
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  device_id text not null check (char_length(device_id) between 16 and 128),
  platform text not null check (platform in ('ios', 'android')),
  model text,
  os_version text,
  app_version text,
  push_token text,
  bound_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.employees (id) on delete set null,
  revoke_reason text
);
create unique index devices_one_active_per_employee on public.devices (employee_id) where revoked_at is null;
create unique index devices_one_employee_per_device on public.devices (device_id) where revoked_at is null;

create table public.otp_challenges (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  device_id text not null,
  code_hash text not null,
  channel text not null check (channel in ('whatsapp', 'sms', 'dev')),
  attempts smallint not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index otp_challenges_employee_recent_idx on public.otp_challenges (employee_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_auth_id uuid,
  actor_employee_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);
create index audit_log_created_idx on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Identity and permission helpers
-- (SECURITY DEFINER so RLS policies can call them without recursion.)
-- ---------------------------------------------------------------------------

-- The signed-in employee. Exited staff get null, which locks them out of every
-- policy even while an old token is still valid.
create or replace function public.current_employee_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.employees e
  where e.auth_user_id = auth.uid() and e.status <> 'exited'
$$;

create or replace function public.has_role(_role public.app_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments r
    where r.employee_id = public.current_employee_id() and r.role = _role
  )
$$;

-- Can the caller read this employee's records (attendance, leave, profile)?
create or replace function public.can_view_employee(_emp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  with me as (select public.current_employee_id() as id),
  target as (select e.id, e.company_id, e.department_id, e.building_id from public.employees e where e.id = _emp)
  select coalesce((
    select
      t.id = me.id
      -- direct and indirect reports (up to 6 levels)
      or exists (
        with recursive chain(id, depth) as (
          select e.line_manager_id, 1 from public.employees e where e.id = t.id
          union all
          select e.line_manager_id, c.depth + 1 from public.employees e join chain c on e.id = c.id
          where c.depth < 6 and e.line_manager_id is not null
        )
        select 1 from chain where chain.id = me.id
      )
      or exists (select 1 from public.departments d where d.id = t.department_id and d.head_employee_id = me.id)
      or exists (
        select 1 from public.role_assignments r
        where r.employee_id = me.id and (
          r.role in ('super_admin', 'gmd', 'internal_audit', 'operations_admin')
          or (r.role = 'hr_admin' and (r.company_id is null or r.company_id = t.company_id))
          or (r.role = 'subsidiary_head' and r.company_id = t.company_id)
          or (r.role = 'department_head' and r.department_id = t.department_id)
          or (r.role = 'branch_manager' and r.building_id = t.building_id)
        )
      )
    from target t, me
    where me.id is not null
  ), false)
$$;

-- Can the caller change this employee's HR records? HR within scope, or super admin.
create or replace function public.can_manage_employee(_emp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.role_assignments r
    join public.employees t on t.id = _emp
    where r.employee_id = public.current_employee_id() and (
      r.role = 'super_admin'
      or (r.role = 'hr_admin' and (r.company_id is null or r.company_id = t.company_id))
    )
  )
$$;

-- HR anywhere (for org-wide settings like companies, buildings, leave types).
create or replace function public.is_hr()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments r
    where r.employee_id = public.current_employee_id() and r.role in ('super_admin', 'hr_admin')
  )
$$;

create or replace function public.is_group_hr()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments r
    where r.employee_id = public.current_employee_id()
      and (r.role = 'super_admin' or (r.role = 'hr_admin' and r.company_id is null))
  )
$$;

-- ---------------------------------------------------------------------------
-- Audit trigger
-- ---------------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  _before jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  _after jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  _id text := coalesce(_after ->> 'id', _before ->> 'id', _after ->> 'employee_id', _before ->> 'employee_id');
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
end $$;

create trigger audit_employees after insert or update or delete on public.employees
  for each row execute function public.audit_row_change();
create trigger audit_employee_private after insert or update or delete on public.employee_private
  for each row execute function public.audit_row_change();
create trigger audit_role_assignments after insert or update or delete on public.role_assignments
  for each row execute function public.audit_row_change();
create trigger audit_devices after insert or update or delete on public.devices
  for each row execute function public.audit_row_change();
create trigger audit_companies after insert or update or delete on public.companies
  for each row execute function public.audit_row_change();
create trigger audit_buildings after insert or update or delete on public.buildings
  for each row execute function public.audit_row_change();
create trigger audit_departments after insert or update or delete on public.departments
  for each row execute function public.audit_row_change();

-- Exited staff records are locked; only HR may reactivate (by changing status).
create or replace function public.guard_exited_employee()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'exited' and new.status = 'exited' then
    raise exception 'Exited employee records are locked. Reactivate first.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger employees_guard_exited before update on public.employees
  for each row execute function public.guard_exited_employee();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.buildings enable row level security;
alter table public.grades enable row level security;
alter table public.departments enable row level security;
alter table public.employees enable row level security;
alter table public.employee_private enable row level security;
alter table public.profile_change_requests enable row level security;
alter table public.role_assignments enable row level security;
alter table public.devices enable row level security;
alter table public.otp_challenges enable row level security; -- no policies: service role only
alter table public.audit_log enable row level security;

-- Reference data: any active staff member can read; HR writes.
create policy companies_read on public.companies for select to authenticated
  using (public.current_employee_id() is not null);
create policy companies_write on public.companies for all to authenticated
  using (public.is_group_hr()) with check (public.is_group_hr());

create policy buildings_read on public.buildings for select to authenticated
  using (public.current_employee_id() is not null);
create policy buildings_write on public.buildings for all to authenticated
  using (public.is_hr()) with check (public.is_hr());

create policy grades_read on public.grades for select to authenticated
  using (public.current_employee_id() is not null);
create policy grades_write on public.grades for all to authenticated
  using (public.is_group_hr()) with check (public.is_group_hr());

create policy departments_read on public.departments for select to authenticated
  using (public.current_employee_id() is not null);
create policy departments_write on public.departments for all to authenticated
  using (public.is_group_hr() or exists (
    select 1 from public.role_assignments r
    where r.employee_id = public.current_employee_id() and r.role = 'hr_admin' and r.company_id = departments.company_id))
  with check (public.is_group_hr() or exists (
    select 1 from public.role_assignments r
    where r.employee_id = public.current_employee_id() and r.role = 'hr_admin' and r.company_id = departments.company_id));

-- Employees hold work info only, so the whole directory is visible to active staff.
create policy employees_read on public.employees for select to authenticated
  using (public.current_employee_id() is not null);
create policy employees_insert on public.employees for insert to authenticated
  with check (public.is_group_hr() or exists (
    select 1 from public.role_assignments r
    where r.employee_id = public.current_employee_id() and r.role = 'hr_admin' and r.company_id = employees.company_id));
create policy employees_update on public.employees for update to authenticated
  using (public.can_manage_employee(id)) with check (public.can_manage_employee(id));
create policy employees_delete on public.employees for delete to authenticated
  using (public.has_role('super_admin'));

create policy employee_private_read on public.employee_private for select to authenticated
  using (employee_id = public.current_employee_id() or public.can_manage_employee(employee_id));
create policy employee_private_write on public.employee_private for all to authenticated
  using (public.can_manage_employee(employee_id)) with check (public.can_manage_employee(employee_id));

create policy pcr_read on public.profile_change_requests for select to authenticated
  using (employee_id = public.current_employee_id() or public.can_manage_employee(employee_id));
create policy pcr_insert_own on public.profile_change_requests for insert to authenticated
  with check (employee_id = public.current_employee_id() and status = 'pending' and reviewed_by is null);
create policy pcr_review on public.profile_change_requests for update to authenticated
  using (public.can_manage_employee(employee_id)) with check (public.can_manage_employee(employee_id));

create policy roles_read on public.role_assignments for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_hr() or public.has_role('internal_audit'));
create policy roles_write on public.role_assignments for all to authenticated
  using (public.has_role('super_admin')) with check (public.has_role('super_admin'));

create policy devices_read on public.devices for select to authenticated
  using (employee_id = public.current_employee_id() or public.can_manage_employee(employee_id));
-- Device writes happen in edge functions (service role) and the HR reset RPC.

create policy audit_read on public.audit_log for select to authenticated
  using (public.has_role('super_admin') or public.has_role('internal_audit'));

-- ---------------------------------------------------------------------------
-- Grants (explicit; RLS still decides which rows)
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon, public;

grant usage on schema public to authenticated, service_role;
grant select on public.companies, public.buildings, public.grades, public.departments, public.employees to authenticated;
grant insert, update, delete on public.companies, public.buildings, public.grades, public.departments to authenticated;
grant insert, update, delete on public.employees to authenticated;
grant select, insert, update on public.employee_private to authenticated;
grant select, insert, update on public.profile_change_requests to authenticated;
grant select, insert, update, delete on public.role_assignments to authenticated;
grant select on public.devices to authenticated;
grant select on public.audit_log to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

grant execute on function public.current_employee_id() to authenticated, service_role;
grant execute on function public.has_role(public.app_role) to authenticated, service_role;
grant execute on function public.can_view_employee(uuid) to authenticated, service_role;
grant execute on function public.can_manage_employee(uuid) to authenticated, service_role;
grant execute on function public.is_hr() to authenticated, service_role;
grant execute on function public.is_group_hr() to authenticated, service_role;
